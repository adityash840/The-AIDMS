import { all, get, parseJson, setting, settingNum } from "@/lib/db";
import { LANGS, isLang, languagesForState, t, type Lang } from "@/lib/i18n";
import { model3dFor } from "@/lib/models3d";
import { upgradeFor } from "@/lib/sales/ev-bridge";
import { accessoryPicks } from "./analyse";
import { currentQuote, type QuoteLine } from "./quote";
import type { Severity } from "./systems";

/**
 * Everything the customer approval page needs, already translated and serialisable.
 * Built server-side so the client never sees internal notes or other customers' data.
 */
export type CustomerLine = Pick<QuoteLine, "id" | "kind" | "description" | "part_no" | "qty" | "unit_price" | "oem_list_price" | "labour_hrs" | "std_labour_hrs" | "labour_rate" | "tax_amount" | "line_total" | "coverage" | "fairness_flag" | "decision">;
export type CustomerFinding = {
  id: string; hotspot_key: string; severity: Severity; title: string; explanation: string; risk: string; delay: string; coverage: string;
  safety: boolean; lines: CustomerLine[]; paid: number; covered: number;
};
export type Dispute = { id: string; finding_id: string | null; reason: string; comment: string | null; status: string; reply: string | null; sla_due_at: string };

export function approvalView(token: string, langParam?: string) {
  const v = get<{
    id: string; status: string; type: string; health_score: number | null; owned_vehicle_id: string; brand: string; model: string; reg_no: string;
    vehicle_type: string; customer: string; language: string; mechanic: string | null; model3d_id: string | null;
  }>(
    `SELECT v.id, v.status, v.type, v.health_score, v.owned_vehicle_id, o.brand, o.model, o.reg_no, o.vehicle_type, c.name AS customer, c.language, m.name AS mechanic, o.model3d_id
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id
     LEFT JOIN staff m ON m.id = v.mechanic_id WHERE v.approval_token = ?`,
    token
  );
  if (!v) return null;

  const offered = languagesForState(setting("dealer_state"));
  const lang: Lang = isLang(langParam) && offered.includes(langParam) ? langParam : isLang(v.language) && offered.includes(v.language) ? v.language : offered[0];
  const q = currentQuote(v.id);
  const ready = q && q.status !== "DRAFT";

  const strings = Object.fromEntries(
    Object.keys(stringKeys).map((k) => [k, t(lang, k)])
  );

  const visit = { status: v.status, type: v.type, health_score: v.health_score, brand: v.brand, model: v.model, reg_no: v.reg_no, vehicle_type: v.vehicle_type, customer: v.customer, model3d: model3dFor(v.model3d_id, v.vehicle_type) };
  const head = { token, lang, offered: offered.map((l) => ({ code: l, label: LANGS[l].native })), dealer: setting("dealer_name") ?? "", visit, strings, slaMins: settingNum("dispute_sla_mins", 30) };
  if (!ready) {
    return { ...head, upgrade: null as null | { ev: string; km: number; save: number; exchange: number; emi: number; interested: boolean }, quote: null, findings: [] as CustomerFinding[], baseLines: [] as CustomerLine[], accessories: [] as { id: string; name: string; price: number; tax_rate: number; category: string; reason: string; added: boolean }[], revision: null, disputes: [] as Dispute[], job: null };
  }

  const lines = all<QuoteLine>("SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY rowid", q.id);
  const SAFETY = new Set(["BRAKES", "TYRES", "LIGHTS", "CONTROLS"]);
  const findings: CustomerFinding[] = all<{ id: string; system: string; hotspot_key: string; severity: Severity; title: string; customer_explanation: string; risk_if_skipped: string; cost_if_delayed: string; coverage: string; translations: string }>(
    "SELECT id, system, hotspot_key, severity, title, customer_explanation, risk_if_skipped, cost_if_delayed, coverage, translations FROM findings WHERE visit_id = ? ORDER BY rank_score DESC", v.id
  ).map((f) => {
    const tr = parseJson<Record<string, { title?: string; explanation?: string; risk?: string; delay?: string }>>(f.translations, {})[lang] ?? {};
    const fl = lines.filter((l) => l.finding_id === f.id).map(pickLine);
    return {
      id: f.id, hotspot_key: f.hotspot_key, severity: f.severity, coverage: f.coverage, safety: SAFETY.has(f.system),
      title: (lang !== "en" && tr.title) || f.title,
      explanation: (lang !== "en" && tr.explanation) || f.customer_explanation,
      risk: (lang !== "en" && tr.risk) || f.risk_if_skipped,
      delay: (lang !== "en" && tr.delay) || f.cost_if_delayed,
      lines: fl,
      paid: fl.filter((l) => l.coverage === "PAID").reduce((s, l) => s + l.line_total, 0),
      covered: fl.filter((l) => l.coverage !== "PAID").reduce((s, l) => s + l.line_total, 0),
    };
  });

  const picks = accessoryPicks(v.id);
  const accRows = all<{ id: string; name: string; price: number; tax_rate: number; category: string }>("SELECT id, name, price, tax_rate, category FROM accessories");
  const accessories = picks.flatMap((p) => {
    const a = accRows.find((x) => x.id === p.accessory_id);
    return a ? [{ ...a, reason: (lang !== "en" && p.reason_translations?.[lang]) || p.reason, added: lines.some((l) => l.accessory_id === a.id) }] : [];
  });

  const rev = get<{ diff: string; reason: string | null; from_version: number; to_version: number }>("SELECT diff, reason, from_version, to_version FROM quote_revisions WHERE quote_id = ?", q.id);
  const allQuoteIds = all<{ id: string }>("SELECT id FROM quotes WHERE visit_id = ?", v.id).map((x) => x.id);
  const disputes: Dispute[] = all<{ id: string; quote_line_id: string | null; reason: string; comment: string | null; status: string; draft_reply: string | null; resolution: string | null; sla_due_at: string }>(
    `SELECT id, quote_line_id, reason, comment, status, draft_reply, resolution, sla_due_at FROM disputes WHERE quote_id IN (${allQuoteIds.map(() => "?").join(",")}) ORDER BY created_at DESC`,
    ...allQuoteIds
  ).map((d) => ({
    id: d.id, reason: d.reason, comment: d.comment, status: d.status, sla_due_at: d.sla_due_at,
    finding_id: d.quote_line_id ? get<{ finding_id: string | null }>("SELECT finding_id FROM quote_lines WHERE id = ?", d.quote_line_id)?.finding_id ?? null : null,
    reply: d.status === "RESOLVED" ? d.resolution : null,
  }));

  const job = get<{ number: string; eta: string | null; total: number; technician: string | null }>("SELECT number, eta, total, technician FROM job_cards WHERE visit_id = ?", v.id) ?? null;

  const u = upgradeFor(v.id);
  const upgrade = u && u.netMonthly <= 1500
    ? { ev: `${u.ev.name}`, km: u.current.monthlyKm, save: u.fuel.savedPerMonth, exchange: u.exchange, emi: u.emi,
        interested: !!get("SELECT 1 FROM leads l JOIN customers c ON c.id = l.customer_id WHERE c.id = ? AND l.source = 'SERVICE_BRIDGE'", u.customerId) }
    : null;

  return {
    ...head,
    upgrade,
    quote: { id: q.id, version: q.version, status: q.status, valid_until: q.valid_until } as { id: string; version: number; status: string; valid_until: string } | null,
    findings,
    baseLines: lines.filter((l) => !l.finding_id && !l.accessory_id).map(pickLine),
    accessories,
    revision: rev ? { diff: parseJson<{ description: string; before: number; after: number }[]>(rev.diff, []), reason: rev.reason, from: rev.from_version, to: rev.to_version } : null,
    disputes, job,
  };
}
export type ApprovalView = NonNullable<ReturnType<typeof approvalView>>;

function pickLine(l: QuoteLine): CustomerLine {
  return {
    id: l.id, kind: l.kind, description: l.description, part_no: l.part_no, qty: l.qty, unit_price: l.unit_price, oem_list_price: l.oem_list_price,
    labour_hrs: l.labour_hrs, std_labour_hrs: l.std_labour_hrs, labour_rate: l.labour_rate, tax_amount: l.tax_amount, line_total: l.line_total,
    coverage: l.coverage, fairness_flag: l.fairness_flag, decision: l.decision,
  };
}

// Keys shipped to the client (values filled per language above).
const stringKeys: Record<string, true> = Object.fromEntries(
  [
    "approve.title", "approve.preparing", "approve.healthNow", "approve.healthAfter", "approve.tapHint", "approve.pkg.essential", "approve.pkg.recommended", "approve.pkg.all",
    "approve.group.must", "approve.group.soon", "approve.group.advisory", "approve.included", "approve.package", "approve.breakdown", "approve.part", "approve.labour", "approve.gst",
    "approve.listPrice", "approve.stdTime", "approve.fair", "approve.fairLabour", "approve.why", "approve.ifSkip", "approve.delay", "approve.free", "approve.warranty", "approve.noCharge",
    "approve.accessories", "approve.add", "approve.added", "approve.youPay", "approve.covered", "approve.approveBtn", "approve.approving", "approve.declinedWarn", "approve.ack",
    "approve.priceLock", "approve.done.title", "approve.done.jobcard", "approve.done.readyBy", "approve.done.total", "approve.done.tracker", "approve.revised", "approve.dispute",
    "approve.dispute.title", "approve.dispute.PRICE_HIGH", "approve.dispute.NOT_NEEDED", "approve.dispute.DIDNT_ASK", "approve.dispute.UNCLEAR", "approve.dispute.OTHER",
    "approve.dispute.comment", "approve.dispute.send", "approve.dispute.sla", "approve.dispute.status.OPEN", "approve.dispute.status.UNDER_REVIEW", "approve.dispute.status.RESOLVED",
    "approve.dispute.status.ESCALATED", "approve.dispute.yours", "approve.dispute.reply", "approve.dispute.escalate",
    "approve.ev.title", "approve.ev.body", "approve.ev.emi", "approve.ev.cta", "approve.ev.done", "approve.ev.note",
    "severity.CRITICAL", "severity.HIGH", "severity.MEDIUM", "severity.LOW", "common.disclaimer", "common.language",
  ].map((k) => [k, true])
);
