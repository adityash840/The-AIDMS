import { z } from "zod";
import { all, get, insert, newId, nowIso, run, setting, tx } from "@/lib/db";
import { LANGS, languagesForState, type Lang } from "@/lib/i18n";
import { structured } from "@/lib/llm";
import { buildQuote } from "./quote";
import { SAFETY_SYSTEMS, SEVERITY_ORDER, SEVERITY_WEIGHT, SYSTEM_KEYS, WEAR_PARTS, healthScore, systemOf, systemsFor, type Severity } from "./systems";

export type ChecklistEntry = { key: string; status: "OK" | "ATTENTION" | "CRITICAL"; note?: string };

type VisitCtx = {
  id: string; type: string; km: number; complaint: string | null; owned_vehicle_id: string; brand: string; model: string; vehicle_type: string;
  fuel_type: string; year: number; warranty_until: string; customer: string; language: string; persona: string | null; monthly_km: number | null;
};

const SYSTEM = `You are a senior two-wheeler service technician and service advisor at an Indian multi-brand dealership.
Turn the mechanic's inspection (checklist + free-text/voice notes, often Hinglish or Marathi-English) into clear findings for the customer.
Rules:
- One finding per real problem. Ignore items the mechanic marked OK unless the notes say otherwise.
- severity: CRITICAL = unsafe to ride / imminent failure; HIGH = fix now, safety or major damage risk; MEDIUM = fix within ~1 month; LOW = advisory.
- part_nos: choose ONLY from the provided parts catalogue (exact part_no), only parts genuinely needed. labour_code: ONLY from the provided labour list, or null.
- coverage: "WARRANTY" only for manufacturing defects (seals, electricals, motors) while the bike is under warranty; wear and tear is "PAID".
- customer_explanation: 1-2 plain sentences a non-technical rider understands. risk_if_skipped: one sentence. cost_if_delayed: one sentence naming what gets more expensive (no invented prices).
- Translations must be natural, simple, everyday language (not formal/literary), keeping part names commonly used in English (e.g. "brake pad", "chain").
- accessory_picks: up to 3 accessories from the provided catalogue that genuinely fit this rider (persona, usage, season, vehicle type), each with a one-line reason.
Never invent part numbers, labour codes, accessory ids or prices.`;

function schemaFor(langs: Lang[]) {
  const tr = z.object({ title: z.string(), explanation: z.string(), risk: z.string(), delay: z.string().describe("translation of cost_if_delayed") });
  const translations = z.object(Object.fromEntries(langs.map((l) => [l, tr])) as Record<string, typeof tr>);
  const reasonTr = z.object(Object.fromEntries(langs.map((l) => [l, z.string()])) as Record<string, z.ZodString>);
  return z.object({
    findings: z.array(
      z.object({
        hotspot_key: z.enum(SYSTEM_KEYS),
        title: z.string().describe("short, e.g. 'Front brake pads worn out'"),
        mechanic_note: z.string().describe("technical note for the job card"),
        severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
        part_nos: z.array(z.string()),
        labour_code: z.string().nullable(),
        coverage: z.enum(["PAID", "WARRANTY"]),
        customer_explanation: z.string(),
        risk_if_skipped: z.string(),
        cost_if_delayed: z.string(),
        translations,
      })
    ),
    accessory_picks: z.array(z.object({ accessory_id: z.string(), reason: z.string(), reason_translations: reasonTr })),
  });
}

export async function analyseInspection(visitId: string, checklist: ChecklistEntry[], notes: string) {
  const v = get<VisitCtx>(
    `SELECT v.id, v.type, v.km, v.complaint, v.owned_vehicle_id, o.brand, o.model, o.vehicle_type, o.fuel_type, o.year, o.warranty_until,
            c.name AS customer, c.language, c.persona, o.monthly_km
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id WHERE v.id = ?`,
    visitId
  );
  if (!v) throw new Error("Visit not found");
  const langs = languagesForState(setting("dealer_state")).filter((l) => l !== "en");
  const underWarranty = new Date(v.warranty_until).getTime() > Date.now();
  const allowed = systemsFor(v.vehicle_type).map((s) => s.key);

  const parts = all<{ part_no: string; name: string; system: string; brand: string; vehicle_type: string }>(
    "SELECT part_no, name, system, brand, vehicle_type FROM parts WHERE (brand = '*' OR brand = ?) AND (vehicle_type = '*' OR vehicle_type = ?)", v.brand, v.vehicle_type
  );
  const labour = all<{ code: string; name: string; std_hrs: number }>("SELECT code, name, std_hrs FROM labour_ops WHERE vehicle_type IN ('*', ?)", v.vehicle_type);
  const accessories = all<{ id: string; name: string; category: string; price: number; compatible: string; tags: string }>("SELECT id, name, category, price, compatible, tags FROM accessories")
    .filter((a) => { const c = JSON.parse(a.compatible) as string[]; return c.includes("*") || c.includes(v.vehicle_type); });
  const history = all<{ date: string; km: number; description: string }>("SELECT date, km, description FROM service_history WHERE owned_vehicle_id = ? ORDER BY date DESC LIMIT 6", v.owned_vehicle_id);

  const flagged = checklist.filter((c) => c.status !== "OK" || c.note);
  const prompt = JSON.stringify({
    vehicle: { brand: v.brand, model: v.model, type: v.vehicle_type, fuel: v.fuel_type, year: v.year, km: v.km, under_warranty: underWarranty, warranty_until: v.warranty_until.slice(0, 10) },
    visit: { type: v.type, customer_complaint: v.complaint },
    rider: { persona: v.persona, monthly_km: v.monthly_km, month: new Date().toLocaleString("en-IN", { month: "long" }) },
    checklist: flagged.map((c) => ({ item: systemOf(c.key)?.label ?? c.key, hotspot_key: c.key, status: c.status, note: c.note ?? "" })),
    mechanic_notes: notes,
    recent_service_history: history.map((h) => `${h.date.slice(0, 10)} @ ${h.km} km: ${h.description}`),
    allowed_hotspot_keys: allowed,
    translation_languages: langs.map((l) => LANGS[l].name),
    parts_catalogue: parts.map((p) => ({ part_no: p.part_no, name: p.name, system: p.system })),
    labour_list: labour.map((l) => ({ code: l.code, name: l.name })),
    accessories: accessories.map((a) => ({ id: a.id, name: a.name, category: a.category, tags: JSON.parse(a.tags) })),
  }, null, 1);

  const out = await structured({ system: SYSTEM, prompt, schema: schemaFor(langs), effort: "medium" });

  // ---- validate + enforce rules in code ----
  const partSet = new Set(parts.map((p) => p.part_no));
  const labourSet = new Set(labour.map((l) => l.code));
  const accSet = new Set(accessories.map((a) => a.id));
  const mechanicStatus = new Map(checklist.map((c) => [c.key, c.status]));

  const findings = out.findings
    .filter((f) => allowed.includes(f.hotspot_key))
    .map((f) => {
      const sys = systemOf(f.hotspot_key)!;
      let severity = f.severity as Severity;
      const floor = (min: Severity) => { if (SEVERITY_ORDER.indexOf(severity) > SEVERITY_ORDER.indexOf(min)) severity = min; };
      if (SAFETY_SYSTEMS.has(sys.system)) floor("HIGH");
      if (mechanicStatus.get(f.hotspot_key) === "CRITICAL") floor("HIGH");
      const part_nos = f.part_nos.filter((p) => partSet.has(p));
      const labour_code = f.labour_code && labourSet.has(f.labour_code) ? f.labour_code : null;
      const warrantyOk = underWarranty && part_nos.length > 0 && part_nos.every((p) => !WEAR_PARTS.has(p));
      const coverage = f.coverage === "WARRANTY" && warrantyOk ? "WARRANTY" : "PAID";
      const rank = SEVERITY_WEIGHT[severity] * 10 + (SAFETY_SYSTEMS.has(sys.system) ? 15 : 0);
      return { ...f, system: sys.system, severity, part_nos, labour_code, coverage, rank };
    });

  const score = healthScore(findings.map((f) => f.severity));

  tx(() => {
    run("DELETE FROM findings WHERE visit_id = ?", visitId);
    for (const f of findings)
      insert("findings", {
        id: newId(), visit_id: visitId, system: f.system, hotspot_key: f.hotspot_key, title: f.title, mechanic_note: f.mechanic_note, severity: f.severity,
        rank_score: f.rank, customer_explanation: f.customer_explanation, translations: f.translations, risk_if_skipped: f.risk_if_skipped,
        cost_if_delayed: f.cost_if_delayed, part_nos: f.part_nos, labour_code: f.labour_code, coverage: f.coverage, created_at: nowIso(),
      });
    run("DELETE FROM ai_cache WHERE key = ?", `acc:${visitId}`);
    run(
      "INSERT INTO ai_cache (key, value, created_at) VALUES (?, ?, ?)", `acc:${visitId}`,
      JSON.stringify(out.accessory_picks.filter((a) => accSet.has(a.accessory_id)).slice(0, 3)), nowIso()
    );
    run("UPDATE service_visits SET status = 'INSPECTING', health_score = ? WHERE id = ?", score, visitId);
  });
  buildQuote(visitId);
  return { findings: findings.length, healthScore: score };
}

/** Accessory picks stored by the analysis (accessory id + reason per language). */
export function accessoryPicks(visitId: string) {
  const row = get<{ value: string }>("SELECT value FROM ai_cache WHERE key = ?", `acc:${visitId}`);
  return row ? (JSON.parse(row.value) as { accessory_id: string; reason: string; reason_translations: Record<string, string> }[]) : [];
}
