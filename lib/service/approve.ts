import { all, get, insert, newId, nowIso, run, tx } from "@/lib/db";
import { currentQuote, lineMoney, recomputeTotals } from "./quote";

/**
 * Customer approves a subset of findings (+ optional accessories). Creates the job card,
 * marks declined lines, and drafts warranty claims for approved warranty findings.
 * Declining a safety item requires an explicit acknowledgement (dealer liability).
 * Approving nothing at all (no repairs, no service package, no accessories) declines the
 * quote: no job card, and the bike is ready for pickup.
 */
export function approveQuote(token: string, findingIds: string[], accessoryIds: string[], ackDeclinedSafety: boolean) {
  const visit = get<{ id: string; status: string; mechanic: string | null }>(
    "SELECT v.id, v.status, m.name AS mechanic FROM service_visits v LEFT JOIN staff m ON m.id = v.mechanic_id WHERE v.approval_token = ?", token
  );
  if (!visit) return { ok: false as const, error: "Link not found" };
  const q = currentQuote(visit.id);
  if (!q || q.status !== "SENT") return { ok: false as const, error: "This quote can no longer be approved" };

  const findings = all<{ id: string; system: string; coverage: string }>("SELECT id, system, coverage FROM findings WHERE visit_id = ? AND removed = 0", visit.id);
  const chosen = new Set(findingIds.filter((id) => findings.some((f) => f.id === id)));
  const declinedSafety = findings.filter((f) => !chosen.has(f.id) && ["BRAKES", "TYRES", "LIGHTS", "CONTROLS"].includes(f.system));
  if (declinedSafety.length && !ackDeclinedSafety) return { ok: false as const, error: "Please confirm you understand the risk of skipping safety items" };

  const accessories = accessoryIds.filter((id) => get("SELECT 1 FROM accessories WHERE id = ?", id));
  const hasPackage = !!get("SELECT 1 FROM quote_lines WHERE quote_id = ? AND finding_id IS NULL AND accessory_id IS NULL", q.id);
  const declined = chosen.size === 0 && accessories.length === 0 && !hasPackage;

  tx(() => {
    // per-line decisions (base package lines stay approved)
    for (const l of all<{ id: string; finding_id: string | null }>("SELECT id, finding_id FROM quote_lines WHERE quote_id = ?", q.id))
      if (l.finding_id) run("UPDATE quote_lines SET decision = ? WHERE id = ?", chosen.has(l.finding_id) ? "APPROVED" : "DECLINED", l.id);

    if (declined) {
      recomputeTotals(q.id);
      run("UPDATE quotes SET status = 'DECLINED' WHERE id = ?", q.id);
      run("UPDATE service_visits SET status = 'READY' WHERE id = ?", visit.id);
      return;
    }

    // accessories become ACCESSORY lines
    for (const accId of accessories) {
      const a = get<{ id: string; name: string; price: number; tax_rate: number }>("SELECT id, name, price, tax_rate FROM accessories WHERE id = ?", accId);
      if (!a) continue;
      const m = lineMoney("ACCESSORY", 1, a.price, null, null, a.tax_rate);
      insert("quote_lines", {
        id: newId(), quote_id: q.id, finding_id: null, accessory_id: a.id, kind: "ACCESSORY", description: a.name, part_no: null, qty: 1, unit_price: a.price,
        oem_list_price: a.price, labour_hrs: null, std_labour_hrs: null, labour_rate: null, tax_rate: a.tax_rate, tax_amount: m.tax, line_total: m.total,
        coverage: "PAID", is_aftermarket: 0, fairness_flag: "OK", fairness_note: null, decision: "APPROVED",
      });
    }
    const totals = recomputeTotals(q.id);
    run("UPDATE quotes SET status = 'APPROVED' WHERE id = ?", q.id);
    run("UPDATE service_visits SET status = 'APPROVED', approved_at = ? WHERE id = ?", nowIso(), visit.id);

    // job card: ETA = approved labour hours + 1 h buffer, within working hours
    const hrs = all<{ labour_hrs: number | null }>("SELECT labour_hrs FROM quote_lines WHERE quote_id = ? AND kind = 'LABOUR' AND decision = 'APPROVED'", q.id).reduce((s, l) => s + (l.labour_hrs ?? 0), 0);
    const eta = new Date(Date.now() + (hrs + 1) * 36e5);
    if (eta.getHours() >= 19) { eta.setDate(eta.getDate() + 1); eta.setHours(11, 0, 0, 0); }
    const d = new Date();
    const prefix = `JC-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}`;
    const seq = (get<{ n: number }>("SELECT COUNT(*) AS n FROM job_cards WHERE number LIKE ?", `${prefix}%`)?.n ?? 0) + 1;
    run("DELETE FROM job_cards WHERE visit_id = ?", visit.id);
    insert("job_cards", { id: newId(), visit_id: visit.id, number: `${prefix}-${String(seq).padStart(4, "0")}`, technician: visit.mechanic, eta: eta.toISOString(), total: totals.payable, status: "OPEN", created_at: nowIso() });

    // warranty claims (drafted now; the claim writer fills 3C later)
    for (const f of findings.filter((x) => chosen.has(x.id) && x.coverage === "WARRANTY"))
      if (!get("SELECT 1 FROM warranty_claims WHERE finding_id = ?", f.id))
        insert("warranty_claims", { id: newId(), finding_id: f.id, visit_id: visit.id, status: "DRAFT", issues: [], created_at: nowIso() });
  });
  return { ok: true as const, declined };
}

