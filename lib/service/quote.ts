import { all, get, insert, newId, nowIso, parseJson, run, settingNum, tx } from "@/lib/db";

/**
 * Quote engine: turns findings into transparent, line-level quotes.
 * Every rupee is computed here from the catalogue (OEM list price, OEM standard
 * labour time, GST from settings). The LLM never sets a price.
 */
export type QuoteLine = {
  id: string; quote_id: string; finding_id: string | null; accessory_id: string | null; kind: "PART" | "LABOUR" | "CONSUMABLE" | "ACCESSORY";
  description: string; part_no: string | null; qty: number; unit_price: number; oem_list_price: number | null;
  labour_hrs: number | null; std_labour_hrs: number | null; labour_rate: number | null; tax_rate: number; tax_amount: number; line_total: number;
  coverage: "PAID" | "FREE" | "WARRANTY"; is_aftermarket: number; fairness_flag: string | null; fairness_note: string | null; decision: string; ai_reason: string | null;
};
export type Quote = { id: string; visit_id: string; version: number; status: string; valid_until: string; gross: number; covered: number; payable: number; created_at: string };

type Part = { part_no: string; name: string; price: number; oem_list_price: number; tax_rate: number; aftermarket_price: number | null };
type LabourOp = { code: string; name: string; std_hrs: number };

export function lineMoney(kind: QuoteLine["kind"], qty: number, unit: number, hrs: number | null, rate: number | null, taxRate: number) {
  const base = kind === "LABOUR" ? Math.round((hrs ?? 0) * (rate ?? 0)) : Math.round(qty * unit);
  const tax = Math.round((base * taxRate) / 100);
  return { base, tax, total: base + tax };
}

/** Build quote v1 for a visit from its findings (replaces any existing draft). */
export function buildQuote(visitId: string) {
  return tx(() => {
    const visit = get<{ id: string; type: string; owned_vehicle_id: string; km: number }>("SELECT id, type, owned_vehicle_id, km FROM service_visits WHERE id = ?", visitId);
    if (!visit) throw new Error("Visit not found");
    const rate = settingNum("labour_rate", 400);
    const gstParts = settingNum("gst_parts", 18);
    const gstLabour = settingNum("gst_labour", 18);
    const validHours = settingNum("quote_valid_hours", 48);

    // remove old drafts
    for (const q of all<{ id: string }>("SELECT id FROM quotes WHERE visit_id = ? AND status = 'DRAFT'", visitId)) {
      run("DELETE FROM quote_lines WHERE quote_id = ?", q.id);
      run("DELETE FROM quotes WHERE id = ?", q.id);
    }
    const version = (get<{ v: number }>("SELECT MAX(version) AS v FROM quotes WHERE visit_id = ?", visitId)?.v ?? 0) + 1;
    const quoteId = newId();
    insert("quotes", { id: quoteId, visit_id: visitId, version, status: "DRAFT", valid_until: new Date(Date.now() + validHours * 36e5).toISOString(), created_at: nowIso() });

    const addLine = (l: Omit<QuoteLine, "id" | "quote_id" | "tax_amount" | "line_total" | "fairness_flag" | "fairness_note" | "decision" | "is_aftermarket" | "ai_reason"> & { decision?: string; ai_reason?: string | null }) => {
      const m = lineMoney(l.kind, l.qty, l.unit_price, l.labour_hrs, l.labour_rate, l.tax_rate);
      insert("quote_lines", { id: newId(), quote_id: quoteId, ...l, tax_amount: m.tax, line_total: m.total, is_aftermarket: 0, decision: l.decision ?? "PENDING", ai_reason: l.ai_reason ?? null });
    };

    // A labour operation is charged once per quote, even if several findings need it
    const labourAdded = new Set<string>();

    // Base service package for periodic services
    if (visit.type === "FREE" || visit.type === "PAID") {
      labourAdded.add("GEN-SVC");
      const op = get<LabourOp>("SELECT code, name, std_hrs FROM labour_ops WHERE code = 'GEN-SVC'")!;
      addLine({
        finding_id: null, accessory_id: null, kind: "LABOUR", description: visit.type === "FREE" ? `${op.name} (free service coupon)` : op.name,
        part_no: null, qty: 1, unit_price: 0, oem_list_price: null, labour_hrs: op.std_hrs, std_labour_hrs: op.std_hrs, labour_rate: rate, tax_rate: gstLabour,
        coverage: visit.type === "FREE" ? "FREE" : "PAID", decision: "APPROVED",
      });
    }

    const findings = all<{ id: string; title: string; part_nos: string; labour_code: string | null; coverage: string }>(
      "SELECT id, title, part_nos, labour_code, coverage FROM findings WHERE visit_id = ? AND removed = 0 ORDER BY rank_score DESC", visitId
    );
    for (const f of findings) {
      const coverage = (f.coverage === "WARRANTY" ? "WARRANTY" : "PAID") as QuoteLine["coverage"];
      for (const pn of parseJson<string[]>(f.part_nos, [])) {
        const p = get<Part>("SELECT part_no, name, price, oem_list_price, tax_rate, aftermarket_price FROM parts WHERE part_no = ?", pn);
        if (!p) continue;
        addLine({ finding_id: f.id, accessory_id: null, kind: "PART", description: p.name, part_no: p.part_no, qty: 1, unit_price: p.price, oem_list_price: p.oem_list_price, labour_hrs: null, std_labour_hrs: null, labour_rate: null, tax_rate: p.tax_rate ?? gstParts, coverage });
      }
      if (f.labour_code && !labourAdded.has(f.labour_code)) {
        labourAdded.add(f.labour_code);
        const op = get<LabourOp>("SELECT code, name, std_hrs FROM labour_ops WHERE code = ?", f.labour_code);
        if (op) addLine({ finding_id: f.id, accessory_id: null, kind: "LABOUR", description: op.name, part_no: null, qty: 1, unit_price: 0, oem_list_price: null, labour_hrs: op.std_hrs, std_labour_hrs: op.std_hrs, labour_rate: rate, tax_rate: gstLabour, coverage });
      }
    }
    applyFairness(quoteId, visit.owned_vehicle_id);
    recomputeTotals(quoteId);
    return quoteId;
  });
}

/**
 * Fairness check (rules, not AI): price above OEM list, labour above OEM standard time,
 * or the same part replaced recently on this bike.
 */
export function applyFairness(quoteId: string, ownedVehicleId: string) {
  const tol = settingNum("std_time_tolerance", 15);
  const repeatDays = settingNum("recent_repeat_days", 90);
  const lines = all<QuoteLine>("SELECT * FROM quote_lines WHERE quote_id = ?", quoteId);
  for (const l of lines) {
    let flag = "OK";
    let note: string | null = null;
    if (l.kind === "PART" && l.oem_list_price && l.unit_price > l.oem_list_price) {
      flag = "ABOVE_LIST";
      note = `Charged ₹${l.unit_price} vs OEM list ₹${l.oem_list_price} (+${Math.round(((l.unit_price - l.oem_list_price) / l.oem_list_price) * 100)}%)`;
    }
    if (l.kind === "LABOUR" && l.std_labour_hrs && (l.labour_hrs ?? 0) > l.std_labour_hrs * (1 + tol / 100)) {
      flag = "ABOVE_STD_TIME";
      note = `${l.labour_hrs} h charged vs OEM standard ${l.std_labour_hrs} h`;
    }
    if (l.kind === "PART" && l.part_no) {
      const recent = get<{ date: string; km: number }>(
        "SELECT date, km FROM service_history WHERE owned_vehicle_id = ? AND part_no = ? AND julianday('now') - julianday(date) <= ? ORDER BY date DESC LIMIT 1",
        ownedVehicleId, l.part_no, repeatDays
      );
      if (recent) {
        flag = "RECENTLY_DONE";
        note = `Same part replaced ${Math.round((Date.now() - new Date(recent.date).getTime()) / 864e5)} days ago at ${recent.km.toLocaleString("en-IN")} km`;
      }
    }
    if (l.coverage !== "PAID" && flag === "OK") note = l.coverage === "WARRANTY" ? "Covered by manufacturer warranty" : "Covered by free service coupon";
    run("UPDATE quote_lines SET fairness_flag = ?, fairness_note = ? WHERE id = ?", flag, note, l.id);
  }
}

/** Totals over lines that are approved or still pending (declined lines excluded). */
export function recomputeTotals(quoteId: string) {
  const lines = all<{ line_total: number; coverage: string; decision: string }>("SELECT line_total, coverage, decision FROM quote_lines WHERE quote_id = ?", quoteId);
  const live = lines.filter((l) => l.decision !== "DECLINED");
  const gross = live.reduce((s, l) => s + l.line_total, 0);
  const covered = live.filter((l) => l.coverage !== "PAID").reduce((s, l) => s + l.line_total, 0);
  run("UPDATE quotes SET gross = ?, covered = ?, payable = ? WHERE id = ?", gross, covered, gross - covered, quoteId);
  return { gross, covered, payable: gross - covered };
}

/** Advisor "Fix" on a flagged line: price → OEM list, hours → standard, recently-done → remove. */
export function fixLine(lineId: string) {
  return tx(() => {
    const l = get<QuoteLine>("SELECT * FROM quote_lines WHERE id = ?", lineId);
    if (!l) return;
    if (l.fairness_flag === "ABOVE_LIST" && l.oem_list_price) {
      const m = lineMoney("PART", l.qty, l.oem_list_price, null, null, l.tax_rate);
      run("UPDATE quote_lines SET unit_price = ?, tax_amount = ?, line_total = ?, fairness_flag = 'OK', fairness_note = 'Corrected to OEM list price' WHERE id = ?", l.oem_list_price, m.tax, m.total, l.id);
    } else if (l.fairness_flag === "ABOVE_STD_TIME" && l.std_labour_hrs) {
      const m = lineMoney("LABOUR", 1, 0, l.std_labour_hrs, l.labour_rate, l.tax_rate);
      run("UPDATE quote_lines SET labour_hrs = ?, tax_amount = ?, line_total = ?, fairness_flag = 'OK', fairness_note = 'Corrected to OEM standard time' WHERE id = ?", l.std_labour_hrs, m.tax, m.total, l.id);
    } else if (l.fairness_flag === "RECENTLY_DONE") {
      run("DELETE FROM quote_lines WHERE id = ?", l.id);
      // drop the finding's labour too if no parts remain for it
      if (l.finding_id && !get("SELECT 1 FROM quote_lines WHERE finding_id = ? AND quote_id = ? AND kind = 'PART'", l.finding_id, l.quote_id))
        run("DELETE FROM quote_lines WHERE finding_id = ? AND quote_id = ?", l.finding_id, l.quote_id);
    }
    recomputeTotals(l.quote_id);
  });
}

/** Current (latest non-superseded) quote for a visit. */
export const currentQuote = (visitId: string) =>
  get<Quote>("SELECT * FROM quotes WHERE visit_id = ? AND status != 'SUPERSEDED' ORDER BY version DESC LIMIT 1", visitId);

/**
 * Create the next version of a quote with a change applied (used by dispute resolution).
 * Returns the new quote id; records a human-readable diff in quote_revisions.
 */
export function reviseQuote(quoteId: string, change: { removeFindingId?: string; lineId?: string; action: "REMOVE_ITEM" | "PRICE_TO_LIST" | "LABOUR_TO_STD" | "GOODWILL_DISCOUNT"; discountPct?: number }, reason: string) {
  return tx(() => {
    const q = get<Quote>("SELECT * FROM quotes WHERE id = ?", quoteId);
    if (!q) throw new Error("Quote not found");
    const newQuoteId = newId();
    insert("quotes", { id: newQuoteId, visit_id: q.visit_id, version: q.version + 1, status: q.status === "DRAFT" ? "DRAFT" : "SENT", valid_until: q.valid_until, created_at: nowIso() });
    const diff: { description: string; before: number; after: number }[] = [];
    const target = change.lineId ? get<QuoteLine>("SELECT * FROM quote_lines WHERE id = ?", change.lineId) : undefined;
    const findingId = change.removeFindingId ?? target?.finding_id ?? null;

    for (const l of all<QuoteLine>("SELECT * FROM quote_lines WHERE quote_id = ?", quoteId)) {
      const { id: _old, quote_id: _q, ...rest } = l; // eslint-disable-line @typescript-eslint/no-unused-vars
      let row = { ...rest };
      if (change.action === "REMOVE_ITEM" && findingId && l.finding_id === findingId) {
        diff.push({ description: `Removed: ${l.description}`, before: l.line_total, after: 0 });
        continue;
      }
      if (change.action === "PRICE_TO_LIST" && l.finding_id === findingId && l.kind === "PART" && l.oem_list_price && l.unit_price > l.oem_list_price) {
        const m = lineMoney("PART", l.qty, l.oem_list_price, null, null, l.tax_rate);
        diff.push({ description: `${l.description}: price corrected to OEM list`, before: l.line_total, after: m.total });
        row = { ...row, unit_price: l.oem_list_price, tax_amount: m.tax, line_total: m.total, fairness_flag: "OK", fairness_note: "Corrected to OEM list price" };
      }
      if (change.action === "LABOUR_TO_STD" && l.finding_id === findingId && l.kind === "LABOUR" && l.std_labour_hrs && (l.labour_hrs ?? 0) > l.std_labour_hrs) {
        const m = lineMoney("LABOUR", 1, 0, l.std_labour_hrs, l.labour_rate, l.tax_rate);
        diff.push({ description: `${l.description}: labour corrected to standard time`, before: l.line_total, after: m.total });
        row = { ...row, labour_hrs: l.std_labour_hrs, tax_amount: m.tax, line_total: m.total, fairness_flag: "OK", fairness_note: "Corrected to OEM standard time" };
      }
      if (change.action === "GOODWILL_DISCOUNT" && l.finding_id === findingId && l.coverage === "PAID") {
        const pct = change.discountPct ?? 20;
        const after = Math.round(l.line_total * (1 - pct / 100));
        diff.push({ description: `${l.description}: ${pct}% goodwill discount`, before: l.line_total, after });
        row = { ...row, line_total: after, fairness_note: `${pct}% goodwill discount applied` };
      }
      insert("quote_lines", { id: newId(), quote_id: newQuoteId, ...row });
    }
    run("UPDATE quotes SET status = 'SUPERSEDED' WHERE id = ?", quoteId);
    insert("quote_revisions", { id: newId(), quote_id: newQuoteId, from_version: q.version, to_version: q.version + 1, diff: JSON.stringify(diff), reason, created_at: nowIso() });
    recomputeTotals(newQuoteId);
    return newQuoteId;
  });
}
