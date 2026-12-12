import { all, get, insert, newId, nowIso, run, settingNum, tx } from "@/lib/db";
import { applyFairness, buildQuote, currentQuote, lineMoney, recomputeTotals, type Quote, type QuoteLine } from "./quote";
import { SEVERITY_WEIGHT, SAFETY_SYSTEMS, SYSTEMS, healthScore, type Severity } from "./systems";

/**
 * Advisor editing of service quotes.
 * - DRAFT quotes are edited in place.
 * - A SENT quote is never changed under the customer: editing clones it into the next
 *   version as a DRAFT (the old one is superseded); on send, the customer sees
 *   "We revised your quote" with what changed.
 * - APPROVED quotes are locked (a job card exists).
 * Prices still come from the catalogue by default and the fairness check re-runs after
 * every edit, so a manual price above OEM list is still flagged.
 */

const visitOf = (quoteId: string) =>
  get<{ visit_id: string; owned_vehicle_id: string; vehicle_type: string; status: string }>(
    `SELECT q.visit_id, v.owned_vehicle_id, o.vehicle_type, q.status FROM quotes q JOIN service_visits v ON v.id = q.visit_id
     JOIN owned_vehicles o ON o.id = v.owned_vehicle_id WHERE q.id = ?`, quoteId
  );

function refreshQuote(quoteId: string) {
  const v = visitOf(quoteId);
  if (!v) return;
  applyFairness(quoteId, v.owned_vehicle_id);
  recomputeTotals(quoteId);
  const sev = all<{ severity: Severity }>("SELECT severity FROM findings WHERE visit_id = ? AND removed = 0", v.visit_id).map((f) => f.severity);
  run("UPDATE service_visits SET health_score = ? WHERE id = ?", sev.length ? healthScore(sev) : null, v.visit_id);
}

function assertDraft(quoteId: string) {
  const q = get<{ status: string }>("SELECT status FROM quotes WHERE id = ?", quoteId);
  if (!q) throw new Error("Quote not found");
  if (q.status !== "DRAFT") throw new Error("Only a draft quote can be edited. Press “Edit quote” first.");
}

/** The draft to edit: existing draft, a new manual quote, or the next version of a sent quote. */
export function ensureDraft(visitId: string): string {
  return tx(() => {
    const q = currentQuote(visitId);
    if (!q) {
      const id = buildQuote(visitId); // manual quote: service package only, advisor adds items
      run("UPDATE service_visits SET status = 'INSPECTING' WHERE id = ? AND status = 'ARRIVED'", visitId);
      return id;
    }
    if (q.status === "DRAFT") return q.id;
    if (q.status === "APPROVED") throw new Error("This quote is approved and a job card exists; it can no longer be edited.");
    // SENT or DECLINED → clone into the next version as a draft
    const id = newId();
    insert("quotes", { id, visit_id: visitId, version: q.version + 1, status: "DRAFT", valid_until: q.valid_until, created_at: nowIso() });
    for (const l of all<QuoteLine>("SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY rowid", q.id)) {
      const { id: _old, quote_id: _q, ...rest } = l; // eslint-disable-line @typescript-eslint/no-unused-vars
      insert("quote_lines", { id: newId(), quote_id: id, ...rest, decision: l.finding_id ? "PENDING" : l.decision });
    }
    run("UPDATE quotes SET status = 'SUPERSEDED' WHERE id = ?", q.id);
    run("UPDATE service_visits SET status = 'INSPECTING' WHERE id = ?", visitId);
    recomputeTotals(id);
    return id;
  });
}

export type LinePatch = { qty?: number; unitPrice?: number; labourHrs?: number; coverage?: "PAID" | "FREE" | "WARRANTY"; description?: string };

export function updateLine(lineId: string, patch: LinePatch) {
  return tx(() => {
    const l = get<QuoteLine>("SELECT * FROM quote_lines WHERE id = ?", lineId);
    if (!l) throw new Error("Line not found");
    assertDraft(l.quote_id);
    const qty = Math.max(0, patch.qty ?? l.qty);
    const unit = Math.max(0, Math.round(patch.unitPrice ?? l.unit_price));
    const hrs = Math.max(0, patch.labourHrs ?? l.labour_hrs ?? 0);
    const m = lineMoney(l.kind, qty, unit, l.kind === "LABOUR" ? hrs : null, l.labour_rate, l.tax_rate);
    run(
      "UPDATE quote_lines SET qty = ?, unit_price = ?, labour_hrs = ?, coverage = ?, description = ?, tax_amount = ?, line_total = ? WHERE id = ?",
      qty, unit, l.kind === "LABOUR" ? hrs : l.labour_hrs, patch.coverage ?? l.coverage, (patch.description ?? l.description).trim() || l.description, m.tax, m.total, l.id
    );
    refreshQuote(l.quote_id);
  });
}

/** Remove a line; if it was the last line of a repair item, the item leaves the customer's view too. */
export function deleteLine(lineId: string) {
  return tx(() => {
    const l = get<{ quote_id: string; finding_id: string | null }>("SELECT quote_id, finding_id FROM quote_lines WHERE id = ?", lineId);
    if (!l) return;
    assertDraft(l.quote_id);
    run("DELETE FROM quote_lines WHERE id = ?", lineId);
    if (l.finding_id && !get("SELECT 1 FROM quote_lines WHERE quote_id = ? AND finding_id = ?", l.quote_id, l.finding_id))
      run("UPDATE findings SET removed = 1 WHERE id = ?", l.finding_id);
    refreshQuote(l.quote_id);
  });
}

/** Remove a whole repair item (all its lines) from the draft. */
export function removeItem(quoteId: string, findingId: string) {
  return tx(() => {
    assertDraft(quoteId);
    run("DELETE FROM quote_lines WHERE quote_id = ? AND finding_id = ?", quoteId, findingId);
    run("UPDATE findings SET removed = 1 WHERE id = ?", findingId);
    refreshQuote(quoteId);
  });
}

export type NewLine =
  | { source: "PART"; partNo: string; qty?: number }
  | { source: "LABOUR"; code: string }
  | { source: "CUSTOM"; description: string; amount: number };
export type LineTarget = { findingId: string } | { base: true } | { newItem: { title: string; severity: Severity; note?: string } };

export function addLine(quoteId: string, line: NewLine, target: LineTarget) {
  return tx(() => {
    assertDraft(quoteId);
    const v = visitOf(quoteId)!;
    const gstParts = settingNum("gst_parts", 18);
    const gstLabour = settingNum("gst_labour", 18);
    const rate = settingNum("labour_rate", 400);

    let row: Omit<QuoteLine, "id" | "quote_id" | "finding_id" | "accessory_id" | "tax_amount" | "line_total" | "fairness_flag" | "fairness_note" | "decision" | "is_aftermarket" | "ai_reason">;
    let system = "GENERAL";
    if (line.source === "PART") {
      const p = get<{ part_no: string; name: string; system: string; price: number; oem_list_price: number; tax_rate: number }>("SELECT part_no, name, system, price, oem_list_price, tax_rate FROM parts WHERE part_no = ?", line.partNo);
      if (!p) throw new Error("Part not found");
      system = p.system;
      row = { kind: "PART", description: p.name, part_no: p.part_no, qty: line.qty ?? 1, unit_price: p.price, oem_list_price: p.oem_list_price, labour_hrs: null, std_labour_hrs: null, labour_rate: null, tax_rate: p.tax_rate ?? gstParts, coverage: "PAID" };
    } else if (line.source === "LABOUR") {
      const op = get<{ code: string; name: string; system: string; std_hrs: number }>("SELECT code, name, system, std_hrs FROM labour_ops WHERE code = ?", line.code);
      if (!op) throw new Error("Labour operation not found");
      system = op.system;
      row = { kind: "LABOUR", description: op.name, part_no: null, qty: 1, unit_price: 0, oem_list_price: null, labour_hrs: op.std_hrs, std_labour_hrs: op.std_hrs, labour_rate: rate, tax_rate: gstLabour, coverage: "PAID" };
    } else {
      if (!line.description.trim()) throw new Error("Describe the custom item");
      row = { kind: "CONSUMABLE", description: line.description.trim(), part_no: null, qty: 1, unit_price: Math.max(0, Math.round(line.amount)), oem_list_price: null, labour_hrs: null, std_labour_hrs: null, labour_rate: null, tax_rate: gstParts, coverage: "PAID" };
    }

    let findingId: string | null = null;
    if ("findingId" in target) {
      findingId = target.findingId;
      run("UPDATE findings SET removed = 0 WHERE id = ?", findingId);
    } else if ("newItem" in target) {
      const title = target.newItem.title.trim() || row.description;
      const hotspot = SYSTEMS.find((s) => s.system === system && ((s.types as readonly string[]).includes("*") || (s.types as readonly string[]).includes(v.vehicle_type)))?.key ?? null;
      findingId = newId();
      insert("findings", {
        id: findingId, visit_id: v.visit_id, system, hotspot_key: hotspot, title, mechanic_note: "Added by service advisor", severity: target.newItem.severity,
        rank_score: SEVERITY_WEIGHT[target.newItem.severity] * 10 + (SAFETY_SYSTEMS.has(system) ? 15 : 0),
        customer_explanation: target.newItem.note?.trim() || title, risk_if_skipped: "", cost_if_delayed: "", part_nos: line.source === "PART" ? [line.partNo] : [],
        labour_code: line.source === "LABOUR" ? line.code : null, coverage: "PAID", translations: {}, created_at: nowIso(),
      });
    }
    const m = lineMoney(row.kind, row.qty, row.unit_price, row.labour_hrs, row.labour_rate, row.tax_rate);
    insert("quote_lines", {
      id: newId(), quote_id: quoteId, finding_id: findingId, accessory_id: null, ...row, tax_amount: m.tax, line_total: m.total,
      is_aftermarket: 0, decision: findingId ? "PENDING" : "APPROVED",
    });
    refreshQuote(quoteId);
  });
}

/**
 * Called when a quote is sent: if it replaces an earlier sent version, record what
 * changed so the customer sees "We revised your quote".
 */
export function recordRevision(q: Quote) {
  if (q.version <= 1 || get("SELECT 1 FROM quote_revisions WHERE quote_id = ?", q.id)) return;
  const prev = get<{ id: string; version: number }>("SELECT id, version FROM quotes WHERE visit_id = ? AND version < ? AND status = 'SUPERSEDED' ORDER BY version DESC LIMIT 1", q.visit_id, q.version);
  if (!prev) return;
  const key = (l: { description: string; finding_id: string | null }) => `${l.finding_id ?? "base"}|${l.description}`;
  // compare what the customer pays: covered (free / warranty) lines count as 0
  const payLines = (id: string) => all<{ description: string; finding_id: string | null; line_total: number }>(
    "SELECT description, finding_id, CASE WHEN coverage = 'PAID' THEN line_total ELSE 0 END AS line_total FROM quote_lines WHERE quote_id = ? AND accessory_id IS NULL", id
  );
  const before = new Map(payLines(prev.id).map((l) => [key(l), l]));
  const after = new Map(payLines(q.id).map((l) => [key(l), l]));
  const diff: { description: string; before: number; after: number }[] = [];
  for (const [k, a] of after) {
    const b = before.get(k);
    if (!b) diff.push({ description: `Added: ${a.description}`, before: 0, after: a.line_total });
    else if (b.line_total !== a.line_total) diff.push({ description: a.description, before: b.line_total, after: a.line_total });
  }
  for (const [k, b] of before) if (!after.has(k)) diff.push({ description: `Removed: ${b.description}`, before: b.line_total, after: 0 });
  if (diff.length)
    insert("quote_revisions", { id: newId(), quote_id: q.id, from_version: prev.version, to_version: q.version, diff, reason: "Updated by your service advisor", created_at: nowIso() });
}
