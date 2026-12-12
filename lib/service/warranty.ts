import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, run } from "@/lib/db";
import { structured } from "@/lib/llm";
import { WEAR_PARTS } from "./systems";

/**
 * Warranty claim writer (dealer → OEM).
 * Code checks the hard rules OEMs reject on (warranty period, wear parts, labour
 * above standard time, missing photo evidence). Claude writes the claim in the
 * standard 3C format (Complaint → Cause → Correction) and flags weak wording.
 */
export type ClaimIssue = { severity: "HIGH" | "MEDIUM" | "LOW"; text: string; source: "rule" | "ai" };

type Ctx = {
  claim_id: string; status: string; finding_id: string; title: string; mechanic_note: string; system: string; part_nos: string; labour_code: string | null;
  photo_url: string | null; complaint_text: string | null; km: number; brand: string; model: string; vin: string; reg_no: string; purchase_date: string;
  warranty_until: string; visit_created: string; quote_id: string | null;
};

function context(claimId: string) {
  return get<Ctx>(
    `SELECT w.id AS claim_id, w.status, f.id AS finding_id, f.title, f.mechanic_note, f.system, f.part_nos, f.labour_code, f.photo_url,
            v.complaint AS complaint_text, v.km, o.brand, o.model, o.vin, o.reg_no, o.purchase_date, o.warranty_until, v.created_at AS visit_created,
            (SELECT q.id FROM quotes q WHERE q.visit_id = v.id AND q.status != 'SUPERSEDED' ORDER BY q.version DESC LIMIT 1) AS quote_id
     FROM warranty_claims w JOIN findings f ON f.id = w.finding_id JOIN service_visits v ON v.id = w.visit_id JOIN owned_vehicles o ON o.id = v.owned_vehicle_id
     WHERE w.id = ?`,
    claimId
  );
}

export function ruleIssues(c: Ctx): ClaimIssue[] {
  const issues: ClaimIssue[] = [];
  if (new Date(c.warranty_until).getTime() < new Date(c.visit_created).getTime())
    issues.push({ severity: "HIGH", text: `Out of warranty: cover ended ${c.warranty_until.slice(0, 10)}`, source: "rule" });
  const parts = parseJson<string[]>(c.part_nos, []);
  const wear = parts.filter((p) => WEAR_PARTS.has(p));
  if (wear.length) issues.push({ severity: "HIGH", text: `Wear-and-tear part(s) are not claimable: ${wear.join(", ")}`, source: "rule" });
  if (!parts.length) issues.push({ severity: "MEDIUM", text: "No replaced part listed. OEMs need the failed part number", source: "rule" });
  if (!c.photo_url) issues.push({ severity: "MEDIUM", text: "No photo of the failed part attached (most common rejection reason)", source: "rule" });
  if (c.quote_id) {
    const lab = all<{ labour_hrs: number | null; std_labour_hrs: number | null; description: string }>(
      "SELECT labour_hrs, std_labour_hrs, description FROM quote_lines WHERE quote_id = ? AND finding_id = ? AND kind = 'LABOUR'", c.quote_id, c.finding_id
    );
    for (const l of lab) if (l.std_labour_hrs && (l.labour_hrs ?? 0) > l.std_labour_hrs)
      issues.push({ severity: "MEDIUM", text: `${l.description}: ${l.labour_hrs} h claimed vs OEM standard ${l.std_labour_hrs} h`, source: "rule" });
  }
  return issues;
}

const ClaimDraft = z.object({
  complaint: z.string().describe("Customer complaint/symptom as reported, 1-2 sentences, factual"),
  cause: z.string().describe("Technical root cause found on inspection, specific (component, failure mode, evidence), 1-3 sentences"),
  correction: z.string().describe("Repair performed: parts replaced (with part numbers), procedure, verification, 1-3 sentences"),
  issues: z.array(z.object({ severity: z.enum(["HIGH", "MEDIUM", "LOW"]), text: z.string() })).describe("weaknesses an OEM warranty auditor would reject or query"),
  rejection_risk_pct: z.number().int().min(0).max(100),
});

const SYSTEM = `You are a warranty administrator at a two-wheeler dealership, writing claims for OEM warranty audit (Bajaj, TVS, Yamaha, Ola Electric).
Write in the standard 3C format: Complaint (what the customer reported), Cause (verified technical root cause), Correction (what was replaced/done and how it was verified).
Be precise and factual; use only the facts provided; include part numbers. Then audit your own claim like a strict OEM reviewer:
list anything vague, missing or contradictory (e.g. cause that sounds like wear/abuse, no failure evidence, symptom not linked to cause), and estimate rejection risk.`;

export async function writeClaim(claimId: string) {
  const c = context(claimId);
  if (!c) throw new Error("Claim not found");
  const rules = ruleIssues(c);
  const parts = parseJson<string[]>(c.part_nos, []).map((pn) => get<{ part_no: string; name: string }>("SELECT part_no, name FROM parts WHERE part_no = ?", pn)).filter(Boolean);
  const labour = c.labour_code ? get<{ code: string; name: string; std_hrs: number }>("SELECT code, name, std_hrs FROM labour_ops WHERE code = ?", c.labour_code) : undefined;
  const prompt = JSON.stringify({
    vehicle: { brand: c.brand, model: c.model, vin: c.vin, km: c.km, sold_on: c.purchase_date.slice(0, 10), warranty_until: c.warranty_until.slice(0, 10) },
    customer_complaint: c.complaint_text,
    finding: { title: c.title, mechanic_note: c.mechanic_note, system: c.system },
    parts_replaced: parts, labour_operation: labour,
    photo_evidence_attached: !!c.photo_url,
    rule_check_issues: rules.map((r) => r.text),
  }, null, 1);
  const d = await structured({ system: SYSTEM, prompt, schema: ClaimDraft, effort: "low", maxTokens: 4000 });
  const issues: ClaimIssue[] = [...rules, ...d.issues.map((i) => ({ ...i, source: "ai" as const }))];
  const ruleRisk = rules.some((r) => r.severity === "HIGH") ? 90 : rules.length * 15;
  const risk = Math.min(100, Math.max(d.rejection_risk_pct, ruleRisk));
  run("UPDATE warranty_claims SET complaint = ?, cause = ?, correction = ?, risk_score = ?, issues = ? WHERE id = ?", d.complaint, d.cause, d.correction, risk, JSON.stringify(issues), claimId);
  return { risk, issues: issues.length };
}

/** Recompute rule issues after evidence changes (e.g. photo attached) without another LLM call. */
export function refreshRules(claimId: string) {
  const c = context(claimId);
  if (!c) return;
  const row = get<{ issues: string; risk_score: number | null }>("SELECT issues, risk_score FROM warranty_claims WHERE id = ?", claimId);
  const prev = parseJson<ClaimIssue[]>(row?.issues, []);
  const ai = c.photo_url ? prev.filter((i) => i.source === "ai" && !/photo/i.test(i.text)) : prev.filter((i) => i.source === "ai");
  const rules = ruleIssues(c);
  // Resolving evidence can only lower the risk: each removed issue takes ~12 points off the last estimate.
  const removed = prev.length - (rules.length + ai.length);
  const ruleRisk = rules.some((r) => r.severity === "HIGH") ? 90 : rules.length * 15;
  const risk = Math.min(100, Math.max(ruleRisk, (row?.risk_score ?? ruleRisk) - Math.max(0, removed) * 12));
  run("UPDATE warranty_claims SET issues = ?, risk_score = ? WHERE id = ?", JSON.stringify([...rules, ...ai]), risk, claimId);
}

export function attachPhoto(claimId: string) {
  const c = context(claimId);
  if (!c) return;
  run("UPDATE findings SET photo_url = ? WHERE id = ?", "attached", c.finding_id);
  refreshRules(claimId);
}

export function submitClaim(claimId: string) {
  run("UPDATE warranty_claims SET status = 'SUBMITTED' WHERE id = ? AND status = 'DRAFT'", claimId);
}

/** Create a claim draft for a warranty finding (if none exists). */
export function draftClaimFor(findingId: string) {
  const f = get<{ id: string; visit_id: string; coverage: string }>("SELECT id, visit_id, coverage FROM findings WHERE id = ?", findingId);
  if (!f || f.coverage !== "WARRANTY") throw new Error("Not a warranty item");
  const existing = get<{ id: string }>("SELECT id FROM warranty_claims WHERE finding_id = ?", findingId);
  if (existing) return existing.id;
  const id = newId();
  insert("warranty_claims", { id, finding_id: f.id, visit_id: f.visit_id, status: "DRAFT", issues: [], created_at: nowIso() });
  return id;
}
