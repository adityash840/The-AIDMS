import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, run, settingNum } from "@/lib/db";
import { LANGS, isLang } from "@/lib/i18n";
import { structured } from "@/lib/llm";
import { currentQuote, reviseQuote } from "./quote";

/**
 * Quote disputes: customer flags an item → evidence is gathered in code → Claude
 * gives the service manager a verdict, the evidence and a draft reply in the
 * customer's language → the manager resolves with one click (quote v2 + diff).
 */
export const DISPUTE_REASONS = ["PRICE_HIGH", "NOT_NEEDED", "DIDNT_ASK", "UNCLEAR", "OTHER"] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
export const RESOLUTIONS = ["REMOVE_ITEM", "PRICE_TO_LIST", "LABOUR_TO_STD", "GOODWILL_DISCOUNT", "EXPLAIN"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export function createDispute(token: string, findingId: string, reason: DisputeReason, comment: string) {
  const v = get<{ id: string }>("SELECT id FROM service_visits WHERE approval_token = ?", token);
  if (!v) throw new Error("Link not found");
  const q = currentQuote(v.id);
  if (!q || q.status !== "SENT") throw new Error("This quote can no longer be disputed");
  const line = get<{ id: string }>("SELECT id FROM quote_lines WHERE quote_id = ? AND finding_id = ? ORDER BY kind = 'PART' DESC LIMIT 1", q.id, findingId);
  if (!line) throw new Error("Item not found");
  const open = get<{ id: string }>("SELECT d.id FROM disputes d JOIN quote_lines l ON l.id = d.quote_line_id WHERE l.finding_id = ? AND d.status IN ('OPEN','UNDER_REVIEW')", findingId);
  if (open) return open.id;
  const id = newId();
  insert("disputes", {
    id, quote_id: q.id, quote_line_id: line.id, reason, comment: comment.trim().slice(0, 1000) || null, status: "OPEN",
    sla_due_at: new Date(Date.now() + settingNum("dispute_sla_mins", 30) * 6e4).toISOString(), created_at: nowIso(),
  });
  return id;
}

const Triage = z.object({
  evidence: z.array(z.string()).describe("short bullet facts from the data that support the decision"),
  suggested_action: z.enum(RESOLUTIONS).describe("EXPLAIN = the charge is fair and stays; GOODWILL_DISCOUNT = borderline; REMOVE_ITEM / PRICE_TO_LIST / LABOUR_TO_STD = the customer is right"),
  manager_note: z.string().describe("1-2 sentences for the service manager"),
  reply_en: z.string().describe("polite, specific reply to the customer in English, 2-3 sentences"),
  reply_local: z.string().describe("the same reply in the customer's language"),
});

const SYSTEM = `You are an impartial service-quality reviewer at a two-wheeler dealership. A customer has disputed one item on a service quote.
Judge it on the evidence only: OEM list price vs charged price, OEM standard labour time vs charged time, the bike's recent service history,
the mechanic's note and severity. Be fair to both sides: if the item is genuinely needed and fairly priced, say so and explain kindly;
if the evidence supports the customer, say so plainly. Suggested action must be one of: REMOVE_ITEM (not needed / not asked / recently done),
PRICE_TO_LIST (price above OEM list), LABOUR_TO_STD (labour above standard time), GOODWILL_DISCOUNT (borderline case), EXPLAIN (charge is fair).
Never invent facts that are not in the evidence.`;

export async function triageDispute(disputeId: string) {
  const d = get<{ id: string; quote_id: string; quote_line_id: string; reason: string; comment: string | null }>("SELECT id, quote_id, quote_line_id, reason, comment FROM disputes WHERE id = ?", disputeId);
  if (!d) return;
  const line = get<{ finding_id: string }>("SELECT finding_id FROM quote_lines WHERE id = ?", d.quote_line_id)!;
  const f = get<{ title: string; mechanic_note: string; severity: string; customer_explanation: string; part_nos: string; visit_id: string }>(
    "SELECT title, mechanic_note, severity, customer_explanation, part_nos, visit_id FROM findings WHERE id = ?", line.finding_id
  )!;
  const ctx = get<{ owned_vehicle_id: string; language: string; customer: string; km: number; complaint: string | null }>(
    `SELECT v.owned_vehicle_id, c.language, c.name AS customer, v.km, v.complaint FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id
     JOIN customers c ON c.id = o.customer_id WHERE v.id = ?`, f.visit_id
  )!;
  const lines = all<{ kind: string; description: string; part_no: string | null; unit_price: number; oem_list_price: number | null; labour_hrs: number | null; std_labour_hrs: number | null; line_total: number; fairness_flag: string | null }>(
    "SELECT kind, description, part_no, unit_price, oem_list_price, labour_hrs, std_labour_hrs, line_total, fairness_flag FROM quote_lines WHERE quote_id = ? AND finding_id = ?", d.quote_id, line.finding_id
  );
  const partNos = parseJson<string[]>(f.part_nos, []);
  const history = all<{ date: string; km: number; description: string; part_no: string | null }>(
    "SELECT date, km, description, part_no FROM service_history WHERE owned_vehicle_id = ? AND julianday('now') - julianday(date) <= 365 ORDER BY date DESC", ctx.owned_vehicle_id
  );
  const evidence = {
    dispute: { reason: d.reason, customer_comment: d.comment },
    item: { title: f.title, severity: f.severity, mechanic_note: f.mechanic_note, explanation_given: f.customer_explanation },
    customer_original_complaint: ctx.complaint,
    lines: lines.map((l) => ({
      kind: l.kind, description: l.description, charged: l.kind === "LABOUR" ? `${l.labour_hrs} h` : `₹${l.unit_price}`,
      reference: l.kind === "LABOUR" ? `OEM standard ${l.std_labour_hrs} h` : l.oem_list_price ? `OEM list ₹${l.oem_list_price}` : null, line_total_incl_gst: l.line_total, fairness_flag: l.fairness_flag,
    })),
    same_parts_in_last_year: history.filter((h) => h.part_no && partNos.includes(h.part_no)).map((h) => `${h.date.slice(0, 10)} at ${h.km} km: ${h.description}`),
    recent_history: history.slice(0, 5).map((h) => `${h.date.slice(0, 10)} at ${h.km} km: ${h.description}`),
    current_km: ctx.km,
    customer_language: isLang(ctx.language) ? LANGS[ctx.language].name : "English",
  };

  run("UPDATE disputes SET status = 'UNDER_REVIEW' WHERE id = ? AND status = 'OPEN'", disputeId);
  try {
    const r = await structured({ system: SYSTEM, prompt: JSON.stringify(evidence, null, 1), schema: Triage, effort: "low", maxTokens: 4000 });
    // The verdict is derived from the action so the label can never contradict the recommendation.
    // VALID = customer is right · PARTIAL = borderline · NOT_VALID = charge is fair.
    const verdict = r.suggested_action === "EXPLAIN" ? "NOT_VALID" : r.suggested_action === "GOODWILL_DISCOUNT" ? "PARTIAL" : "VALID";
    run(
      "UPDATE disputes SET ai_verdict = ?, ai_evidence = ?, suggested_action = ?, draft_reply = ? WHERE id = ?",
      verdict, JSON.stringify({ evidence: r.evidence, manager_note: r.manager_note, reply_en: r.reply_en }), r.suggested_action,
      ctx.language === "en" ? r.reply_en : r.reply_local, disputeId
    );
  } catch (e) {
    run("UPDATE disputes SET ai_evidence = ? WHERE id = ?", JSON.stringify({ evidence: [], manager_note: `AI triage unavailable: ${(e as Error).message}` }), disputeId);
  }
}

/** Manager resolves: apply the action (new quote version) and send the reply. */
export function resolveDispute(disputeId: string, action: Resolution, reply: string) {
  const d = get<{ id: string; quote_id: string; quote_line_id: string; status: string }>("SELECT id, quote_id, quote_line_id, status FROM disputes WHERE id = ?", disputeId);
  if (!d || d.status === "RESOLVED") return;
  const live = get<{ id: string; status: string; visit_id: string }>("SELECT id, status, visit_id FROM quotes WHERE id = ?", d.quote_id);
  // the quote may already be at a newer version: apply the change to the current one
  const current = live ? currentQuote(live.visit_id) : undefined;
  if (current && action !== "EXPLAIN" && current.status === "SENT") {
    const findingId = get<{ finding_id: string }>("SELECT finding_id FROM quote_lines WHERE id = ?", d.quote_line_id)?.finding_id;
    if (findingId) reviseQuote(current.id, { removeFindingId: findingId, action }, `Resolved dispute: ${action.replace(/_/g, " ").toLowerCase()}`);
  }
  run("UPDATE disputes SET status = 'RESOLVED', resolution = ? WHERE id = ?", reply, disputeId);
}

export function escalateDispute(disputeId: string) {
  run("UPDATE disputes SET status = 'ESCALATED' WHERE id = ? AND status IN ('OPEN','UNDER_REVIEW','RESOLVED')", disputeId);
}
