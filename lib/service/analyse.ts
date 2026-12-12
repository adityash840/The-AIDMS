import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, run, setting, tx } from "@/lib/db";
import { LANGS, isLang, languagesForState, type Lang } from "@/lib/i18n";
import { structured, type Effort } from "@/lib/llm";
import { buildQuote } from "./quote";
import { SAFETY_SYSTEMS, SEVERITY_ORDER, SEVERITY_WEIGHT, SYSTEM_KEYS, WEAR_PARTS, healthScore, systemOf, systemsFor, type Severity } from "./systems";

/**
 * Inspection analysis.
 *
 * Fast path ("split", default): the advisor waits only for the core call (English
 * findings → quote). Translations (customer's language only) and accessory picks run
 * afterwards in `enrichInspection`, off the critical path; "Send to customer" awaits it
 * only if it hasn't finished. Other languages are translated on demand.
 * "single" keeps the original one-call shape (all languages + picks) for comparison.
 */
export type ChecklistEntry = { key: string; status: "OK" | "ATTENTION" | "CRITICAL"; note?: string };
export type AnalyseMode = "split" | "single";

type VisitCtx = {
  id: string; type: string; km: number; complaint: string | null; owned_vehicle_id: string; brand: string; model: string; vehicle_type: string;
  fuel_type: string; year: number; warranty_until: string; customer: string; language: string; persona: string | null; monthly_km: number | null;
};

const RULES = `You are a senior two-wheeler service technician and service advisor at an Indian multi-brand dealership.
Turn the mechanic's inspection (checklist + free-text/voice notes, often Hinglish or Marathi-English) into clear findings for the customer.
Rules:
- One finding per real problem. Ignore items the mechanic marked OK unless the notes say otherwise.
- severity: CRITICAL = unsafe to ride / imminent failure; HIGH = fix now, safety or major damage risk; MEDIUM = fix within ~1 month; LOW = advisory.
- part_nos: choose ONLY from the provided parts catalogue (exact part_no), only parts genuinely needed. labour_code: ONLY from the provided labour list, or null.
- coverage: "WARRANTY" only for manufacturing defects (seals, electricals, motors) while the bike is under warranty; wear and tear is "PAID".
- customer_explanation: 1-2 plain sentences a non-technical rider understands. risk_if_skipped: one sentence. cost_if_delayed: one sentence naming what gets more expensive (no invented prices).`;
const SINGLE_EXTRA = `
- Translations must be natural, simple, everyday language (not formal/literary), keeping part names commonly used in English (e.g. "brake pad", "chain").
- accessory_picks: up to 3 accessories from the provided catalogue that genuinely fit this rider (persona, usage, season, vehicle type), each with a one-line reason.
Never invent part numbers, labour codes, accessory ids or prices.`;
const CORE_SYSTEM = `${RULES}\nNever invent part numbers, labour codes or prices.`;
const SINGLE_SYSTEM = `${RULES}${SINGLE_EXTRA}`;

const findingCore = {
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
};
const CoreSchema = z.object({ findings: z.array(z.object(findingCore)) });

const trObj = z.object({ title: z.string(), explanation: z.string(), risk: z.string(), delay: z.string().describe("translation of cost_if_delayed") });
function singleSchema(langs: Lang[]) {
  const translations = z.object(Object.fromEntries(langs.map((l) => [l, trObj])) as Record<string, typeof trObj>);
  const reasonTr = z.object(Object.fromEntries(langs.map((l) => [l, z.string()])) as Record<string, z.ZodString>);
  return z.object({
    findings: z.array(z.object({ ...findingCore, translations })),
    accessory_picks: z.array(z.object({ accessory_id: z.string(), reason: z.string(), reason_translations: reasonTr })),
  });
}

function loadContext(visitId: string) {
  const v = get<VisitCtx>(
    `SELECT v.id, v.type, v.km, v.complaint, v.owned_vehicle_id, o.brand, o.model, o.vehicle_type, o.fuel_type, o.year, o.warranty_until,
            c.name AS customer, c.language, c.persona, o.monthly_km
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id WHERE v.id = ?`,
    visitId
  );
  if (!v) throw new Error("Visit not found");
  const parts = all<{ part_no: string; name: string; system: string }>(
    "SELECT part_no, name, system FROM parts WHERE (brand = '*' OR brand = ?) AND (vehicle_type = '*' OR vehicle_type = ?)", v.brand, v.vehicle_type
  );
  const labour = all<{ code: string; name: string }>("SELECT code, name FROM labour_ops WHERE vehicle_type IN ('*', ?)", v.vehicle_type);
  const accessories = all<{ id: string; name: string; category: string; compatible: string; tags: string }>("SELECT id, name, category, compatible, tags FROM accessories")
    .filter((a) => { const c = JSON.parse(a.compatible) as string[]; return c.includes("*") || c.includes(v.vehicle_type); });
  const history = all<{ date: string; km: number; description: string }>("SELECT date, km, description FROM service_history WHERE owned_vehicle_id = ? ORDER BY date DESC LIMIT 6", v.owned_vehicle_id);
  return { v, parts, labour, accessories, history, underWarranty: new Date(v.warranty_until).getTime() > Date.now(), allowed: systemsFor(v.vehicle_type).map((s) => s.key as string) };
}

const rider = (v: VisitCtx) => ({ persona: v.persona, monthly_km: v.monthly_km, month: new Date().toLocaleString("en-IN", { month: "long" }) });

export async function analyseInspection(visitId: string, checklist: ChecklistEntry[], notes: string, opts: { mode?: AnalyseMode; effort?: Effort; cache?: boolean } = {}) {
  const mode = opts.mode ?? "split";
  const ctx = loadContext(visitId);
  const { v, parts, labour, accessories, history, underWarranty, allowed } = ctx;
  const langs = languagesForState(setting("dealer_state")).filter((l) => l !== "en");

  const base = {
    vehicle: { brand: v.brand, model: v.model, type: v.vehicle_type, fuel: v.fuel_type, year: v.year, km: v.km, under_warranty: underWarranty, warranty_until: v.warranty_until.slice(0, 10) },
    visit: { type: v.type, customer_complaint: v.complaint },
    checklist: checklist.filter((c) => c.status !== "OK" || c.note).map((c) => ({ item: systemOf(c.key)?.label ?? c.key, hotspot_key: c.key, status: c.status, note: c.note ?? "" })),
    mechanic_notes: notes,
    recent_service_history: history.map((h) => `${h.date.slice(0, 10)} @ ${h.km} km: ${h.description}`),
    allowed_hotspot_keys: allowed,
    parts_catalogue: parts.map((p) => ({ part_no: p.part_no, name: p.name, system: p.system })),
    labour_list: labour.map((l) => ({ code: l.code, name: l.name })),
  };

  type Raw = z.infer<typeof CoreSchema>["findings"][number] & { translations?: Record<string, unknown> };
  let raw: Raw[];
  let picks: Pick[] | null = null;
  if (mode === "single") {
    const out = await structured({
      system: SINGLE_SYSTEM,
      prompt: JSON.stringify({ ...base, rider: rider(v), translation_languages: langs.map((l) => LANGS[l].name), accessories: accessories.map((a) => ({ id: a.id, name: a.name, category: a.category, tags: JSON.parse(a.tags) })) }, null, 1),
      schema: singleSchema(langs), effort: opts.effort ?? "medium", cache: opts.cache,
    });
    raw = out.findings;
    const accSet = new Set(accessories.map((a) => a.id));
    picks = out.accessory_picks.filter((a) => accSet.has(a.accessory_id)).slice(0, 3);
  } else {
    const out = await structured({ system: CORE_SYSTEM, prompt: JSON.stringify(base, null, 1), schema: CoreSchema, effort: opts.effort ?? "medium", cache: opts.cache });
    raw = out.findings;
  }

  // ---- validate + enforce rules in code ----
  const partSet = new Set(parts.map((p) => p.part_no));
  const labourSet = new Set(labour.map((l) => l.code));
  const mechanicStatus = new Map(checklist.map((c) => [c.key, c.status]));
  const findings = raw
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
        rank_score: f.rank, customer_explanation: f.customer_explanation, translations: f.translations ?? {}, risk_if_skipped: f.risk_if_skipped,
        cost_if_delayed: f.cost_if_delayed, part_nos: f.part_nos, labour_code: f.labour_code, coverage: f.coverage, created_at: nowIso(),
      });
    run("DELETE FROM ai_cache WHERE key IN (?, ?)", `acc:${visitId}`, `enrich:${visitId}`);
    if (picks) run("INSERT INTO ai_cache (key, value, created_at) VALUES (?, ?, ?)", `acc:${visitId}`, JSON.stringify(picks), nowIso());
    run("UPDATE service_visits SET status = 'INSPECTING', health_score = ? WHERE id = ?", score, visitId);
  });
  buildQuote(visitId);
  return { findings: findings.length, healthScore: score, mode };
}

// ---------------------------------------------------------------- enrichment (off the critical path)

type Pick = { accessory_id: string; reason: string; reason_translations: Record<string, string> };

const ENRICH_SYSTEM = `You help an Indian two-wheeler dealership talk to customers in their own language.
1) Translate each finding's customer-facing text into the requested language(s): natural, simple, everyday words (not formal/literary), keeping part names commonly said in English (e.g. "brake pad", "chain"). Keep meaning exactly; do not add advice.
2) If asked, pick up to 3 accessories from the provided catalogue that genuinely fit this rider (persona, usage, season, vehicle type), each with a one-line reason in English and in the customer's language. Never invent accessory ids.`;

const inflight = ((globalThis as unknown as { __aidmsEnrich?: Map<string, Promise<void>> }).__aidmsEnrich ??= new Map());

/**
 * Translate findings into `langs` (default: the customer's language) and, if missing,
 * pick accessories. Idempotent and de-duplicated: concurrent callers share one run.
 */
export function enrichInspection(visitId: string, langs?: Lang[]): Promise<void> {
  const key = `${visitId}:${(langs ?? []).join(",") || "default"}`;
  const running = inflight.get(key);
  if (running) return running;
  const p = doEnrich(visitId, langs).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function doEnrich(visitId: string, langsArg?: Lang[]) {
  const { v, accessories } = loadContext(visitId);
  const customerLang = isLang(v.language) ? v.language : "en";
  const rows = all<{ id: string; title: string; customer_explanation: string; risk_if_skipped: string; cost_if_delayed: string; translations: string }>(
    "SELECT id, title, customer_explanation, risk_if_skipped, cost_if_delayed, translations FROM findings WHERE visit_id = ?", visitId
  );
  const wanted = (langsArg ?? [customerLang]).filter((l) => l !== "en");
  const missing = wanted.filter((l) => rows.some((r) => !parseJson<Record<string, unknown>>(r.translations, {})[l]));
  const needPicks = !get("SELECT 1 FROM ai_cache WHERE key = ?", `acc:${visitId}`);
  if (!missing.length && !needPicks) return;

  const shape: Record<string, z.ZodType> = {};
  if (missing.length) {
    shape.translations = z.array(z.object({ finding_id: z.string(), lang: z.enum(missing as [Lang, ...Lang[]]), title: z.string(), explanation: z.string(), risk: z.string(), delay: z.string() }));
  }
  if (needPicks) shape.accessory_picks = z.array(z.object({ accessory_id: z.string(), reason: z.string(), reason_local: z.string().describe(`same reason in ${LANGS[customerLang].name}`) }));
  const schema = z.object(shape);

  const out = (await structured({
    system: ENRICH_SYSTEM,
    prompt: JSON.stringify({
      translate_into: missing.map((l) => ({ code: l, language: LANGS[l].name })),
      findings: missing.length ? rows.map((r) => ({ finding_id: r.id, title: r.title, explanation: r.customer_explanation, risk: r.risk_if_skipped, delay: r.cost_if_delayed })) : undefined,
      pick_accessories: needPicks,
      customer_language: LANGS[customerLang].name,
      rider: { ...rider(v), vehicle: `${v.brand} ${v.model} (${v.vehicle_type})` },
      accessories: needPicks ? accessories.map((a) => ({ id: a.id, name: a.name, category: a.category, tags: JSON.parse(a.tags) })) : undefined,
    }, null, 1),
    schema, effort: "low", maxTokens: 8000,
  })) as { translations?: { finding_id: string; lang: Lang; title: string; explanation: string; risk: string; delay: string }[]; accessory_picks?: { accessory_id: string; reason: string; reason_local: string }[] };

  tx(() => {
    for (const r of rows) {
      const mine = (out.translations ?? []).filter((t) => t.finding_id === r.id);
      if (!mine.length) continue;
      const cur = parseJson<Record<string, unknown>>(r.translations, {});
      for (const t of mine) cur[t.lang] = { title: t.title, explanation: t.explanation, risk: t.risk, delay: t.delay };
      run("UPDATE findings SET translations = ? WHERE id = ?", JSON.stringify(cur), r.id);
    }
    if (out.accessory_picks) {
      const accSet = new Set(accessories.map((a) => a.id));
      const picks: Pick[] = out.accessory_picks.filter((a) => accSet.has(a.accessory_id)).slice(0, 3)
        .map((a) => ({ accessory_id: a.accessory_id, reason: a.reason, reason_translations: customerLang === "en" ? {} : { [customerLang]: a.reason_local } }));
      run("INSERT OR REPLACE INTO ai_cache (key, value, created_at) VALUES (?, ?, ?)", `acc:${visitId}`, JSON.stringify(picks), nowIso());
    }
  });
}

/** Does this visit still need translations for `lang`? (cheap check for pages) */
export function needsTranslation(visitId: string, lang: string) {
  if (lang === "en") return false;
  return all<{ translations: string }>("SELECT translations FROM findings WHERE visit_id = ?", visitId).some((r) => !parseJson<Record<string, unknown>>(r.translations, {})[lang]);
}

/** Accessory picks stored by the analysis (accessory id + reason per language). */
export function accessoryPicks(visitId: string) {
  const row = get<{ value: string }>("SELECT value FROM ai_cache WHERE key = ?", `acc:${visitId}`);
  return row ? (JSON.parse(row.value) as Pick[]) : [];
}
