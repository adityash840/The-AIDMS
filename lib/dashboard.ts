import { z } from "zod";
import { all, get, setting } from "@/lib/db";
import { aging, discountRange, holdingRates, yearEnd, yearRisk } from "@/lib/aging";
import { inr, inrShort } from "@/lib/format";
import { structured } from "@/lib/llm";

/**
 * Everything the GM's dashboard shows, computed in code. The AI briefing only
 * summarises these facts; the "needs attention" list is pure rules (always works).
 */
export type Attention = { level: "critical" | "warning" | "info"; area: string; text: string; href: string };

export function dashboardData() {
  const rates = holdingRates();
  const stock = all<{ id: string; brand: string; model: string; color: string; price: number; cost: number; arrived_at: string; mfg_date: string | null; status: string }>(
    "SELECT id, brand, model, color, price, cost, arrived_at, mfg_date, status FROM stock_vehicles WHERE status IN ('IN_STOCK','RESERVED')"
  ).map((s) => ({ ...s, ...aging(s, rates), yr: yearRisk(s) }));
  const burnPerDay = stock.reduce((s, v) => s + v.perDay, 0);
  const burned = stock.reduce((s, v) => s + v.burned, 0);
  const aged = stock.filter((v) => v.days >= 60 && v.status === "IN_STOCK").sort((a, b) => b.burned - a.burned);
  // year change: unsold bikes on the lot become (or already are) last year's stock
  const ye = yearEnd();
  const lastYearStock = stock.filter((v) => v.status === "IN_STOCK" && v.yr.lastYear);
  const turning = ye.soon ? stock.filter((v) => v.status === "IN_STOCK" && !v.yr.lastYear) : [];
  const offText = (list: typeof stock) => discountRange(list.map((v) => v.yr)).map(inrShort).join("–");

  const visits = all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM service_visits WHERE date(created_at) = date('now') OR status NOT IN ('DELIVERED') GROUP BY status");
  const vc = (s: string) => visits.find((v) => v.status === s)?.n ?? 0;
  const unassignedBikes = get<{ n: number }>("SELECT COUNT(*) AS n FROM service_visits WHERE mechanic_id IS NULL AND status IN ('ARRIVED','INSPECTING')")?.n ?? 0;
  const waiting = all<{ id: string; reg_no: string; customer: string; mins: number }>(
    `SELECT v.id, o.reg_no, c.name AS customer, CAST((julianday('now') - julianday(q.created_at)) * 1440 AS INTEGER) AS mins
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id
     JOIN quotes q ON q.visit_id = v.id AND q.status = 'SENT' WHERE v.status = 'AWAITING_APPROVAL'`
  );

  const disputes = all<{ id: string; mins: number }>(
    "SELECT id, CAST((julianday(sla_due_at) - julianday('now')) * 1440 AS INTEGER) AS mins FROM disputes WHERE status IN ('OPEN','UNDER_REVIEW')"
  );
  const warrantyDrafts = get<{ n: number }>("SELECT COUNT(*) AS n FROM warranty_claims WHERE status = 'DRAFT'")?.n ?? 0;
  const proposals = all<{ agent: string; priority: string; n: number }>("SELECT agent, priority, COUNT(*) AS n FROM agent_actions WHERE status = 'PROPOSED' GROUP BY agent, priority");
  const proposalCount = proposals.reduce((s, p) => s + p.n, 0);
  const highProposals = proposals.filter((p) => p.priority === "HIGH").reduce((s, p) => s + p.n, 0);

  const leads = all<{ stage: string; temperature: string | null; assigned_to: string | null; updated_at: string; created_at: string }>(
    "SELECT stage, temperature, assigned_to, updated_at, created_at FROM leads WHERE stage NOT IN ('WON','LOST')"
  );
  const age = (iso: string) => (Date.now() - new Date(iso).getTime()) / 864e5;
  const hotIdle = leads.filter((l) => l.temperature === "HOT" && age(l.updated_at) > 2).length;
  const coldRisk = leads.filter((l) => age(l.updated_at) > 7).length;
  const unassignedLeads = leads.filter((l) => !l.assigned_to).length;
  const newToday = leads.filter((l) => age(l.created_at) < 1).length;
  const lostRevivable = get<{ n: number }>("SELECT COUNT(*) AS n FROM leads WHERE stage = 'LOST' AND (lost_reason LIKE '%olour%' OR lost_reason LIKE '%stock%')")?.n ?? 0;

  const today = all<{ kind: string; at: string; who: string; what: string; href: string }>(
    `SELECT 'Test ride' AS kind, a.scheduled_at AS at, c.name AS who, COALESCE(sv.model || ' · ' || sv.color, 'any bike') AS what, '/leads/' || a.lead_id AS href
     FROM appointments a JOIN customers c ON c.id = a.customer_id LEFT JOIN stock_vehicles sv ON sv.id = a.stock_vehicle_id
     WHERE a.status = 'SCHEDULED' AND julianday(a.scheduled_at) - julianday('now') BETWEEN -0.25 AND 1.5
     UNION ALL
     SELECT 'Delivery', b.expected_delivery, c.name, b.model || ' · ' || b.color, '/track/' || b.token
     FROM bookings b JOIN customers c ON c.id = b.customer_id
     WHERE b.status = 'ACTIVE' AND julianday(b.expected_delivery) - julianday('now') BETWEEN -1 AND 2.5
     ORDER BY at`
  );
  const hsrp = all<{ customer: string; token: string }>(
    `SELECT c.name AS customer, b.token FROM booking_milestones m JOIN bookings b ON b.id = m.booking_id JOIN customers c ON c.id = b.customer_id
     WHERE m.key = 'HSRP_FITTED' AND m.status != 'DONE' AND EXISTS (SELECT 1 FROM booking_milestones r WHERE r.booking_id = b.id AND r.key = 'HSRP_RECEIVED' AND r.status = 'DONE')`
  );

  // Units sold per week by brand (last 8 weeks)
  const sold = all<{ brand: string; sold_at: string; price: number }>("SELECT brand, sold_at, price FROM stock_vehicles WHERE status = 'SOLD' AND julianday('now') - julianday(sold_at) <= 56");
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = Date.now() - (7 - i) * 7 * 864e5;
    const start = end - 7 * 864e5;
    const row: Record<string, number | string> = { week: new Date(end).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) };
    for (const b of ["Bajaj", "TVS", "Yamaha", "Ola Electric"]) row[b] = sold.filter((s) => s.brand === b && new Date(s.sold_at).getTime() > start && new Date(s.sold_at).getTime() <= end).length;
    return row;
  });
  const sold30 = sold.filter((s) => age(s.sold_at) <= 30);
  const sold30Prev = sold.filter((s) => age(s.sold_at) > 30 && age(s.sold_at) <= 60);

  const state = setting("dealer_state") ?? "*";
  const festival = all<{ name: string; date: string; uplift_pct: number; states: string }>("SELECT name, date, uplift_pct, states FROM festivals ORDER BY date")
    .find((f) => new Date(f.date).getTime() > Date.now() && (f.states.includes("*") || f.states.includes(state)));

  // ---- needs attention (rules) ----
  const attention: Attention[] = [];
  const breached = disputes.filter((d) => d.mins < 0).length;
  if (disputes.length) attention.push({ level: breached ? "critical" : "warning", area: "Service", text: `${disputes.length} quote dispute${disputes.length > 1 ? "s" : ""} open${breached ? `, ${breached} past the 30-min SLA` : ""}`, href: "/disputes" });
  if (unassignedBikes) attention.push({ level: "critical", area: "Service", text: `${unassignedBikes} bike${unassignedBikes > 1 ? "s" : ""} in the bay with no mechanic`, href: "/service" });
  for (const w of waiting.filter((w) => w.mins > 60)) attention.push({ level: "warning", area: "Service", text: `${w.customer} hasn't approved the quote for ${w.reg_no} (${Math.round(w.mins / 60)} h)`, href: `/service/${w.id}` });
  if (highProposals) attention.push({ level: "warning", area: "Agents", text: `${highProposals} high-priority agent proposal${highProposals > 1 ? "s" : ""} waiting for approval`, href: "/agents" });
  if (aged.length) attention.push({ level: "warning", area: "Stock", text: `${aged.length} bikes over 60 days, burning ${inr(aged.reduce((s, v) => s + v.perDay, 0))}/day: worst is ${aged[0].model} (${aged[0].color}, ${aged[0].days} days)`, href: `/inventory/${aged[0].id}` });
  if (lastYearStock.length) attention.push({ level: "warning", area: "Stock", text: `${lastYearStock.length} unsold bike${lastYearStock.length > 1 ? "s" : ""} made in ${ye.year - 1} or earlier: expect ${offText(lastYearStock)} in discounts to clear them`, href: "/inventory" });
  if (turning.length) attention.push({ level: "warning", area: "Stock", text: `Year change in ${ye.daysLeft} day${ye.daysLeft === 1 ? "" : "s"}: ${turning.length} unsold bikes become last year's stock (likely ${offText(turning)} in discounts after 1 Jan)`, href: "/inventory" });
  if (hotIdle) attention.push({ level: "warning", area: "Sales", text: `${hotIdle} hot lead${hotIdle > 1 ? "s" : ""} not contacted for 2+ days`, href: "/leads" });
  if (unassignedLeads) attention.push({ level: "info", area: "Sales", text: `${unassignedLeads} lead${unassignedLeads > 1 ? "s" : ""} with no salesperson`, href: "/agents" });
  if (warrantyDrafts) attention.push({ level: "info", area: "OEM", text: `${warrantyDrafts} warranty claim${warrantyDrafts > 1 ? "s" : ""} not yet submitted`, href: "/warranty" });
  for (const h of hsrp) attention.push({ level: "info", area: "Delivery", text: `HSRP plate for ${h.customer} is in, book the 10-min fitment`, href: `/track/${h.token}` });
  const rank = { critical: 0, warning: 1, info: 2 };
  attention.sort((a, b) => rank[a.level] - rank[b.level]);

  return {
    dealer: setting("dealer_name") ?? "Dealer",
    stock: {
      units: stock.length, value: stock.reduce((s, v) => s + v.cost, 0), burnPerDay, burned, aged: aged.slice(0, 5),
      yearChange: { daysLeft: ye.daysLeft, turning: turning.length, lastYear: lastYearStock.length, discounts: offText([...turning, ...lastYearStock]) },
    },
    service: { arrived: vc("ARRIVED") + vc("INSPECTING"), awaiting: vc("AWAITING_APPROVAL"), working: vc("APPROVED") + vc("IN_PROGRESS"), ready: vc("READY"), unassignedBikes, stages: visits },
    disputes: disputes.length, warrantyDrafts, proposalCount, highProposals,
    leads: { open: leads.length, hot: leads.filter((l) => l.temperature === "HOT").length, newToday, coldRisk, unassigned: unassignedLeads, lostRevivable },
    sales: { weeks, units30: sold30.length, unitsPrev: sold30Prev.length, value30: sold30.reduce((s, v) => s + v.price, 0), target: get<{ t: number }>("SELECT SUM(monthly_target) AS t FROM oem_terms")?.t ?? 0 },
    bays: (get<{ n: number }>("SELECT COUNT(*) AS n FROM staff WHERE role = 'MECHANIC' AND active = 1")?.n ?? 4) * 3,
    today, hsrp, festival: festival ? { name: festival.name, date: festival.date, uplift: festival.uplift_pct, days: Math.ceil((new Date(festival.date).getTime() - Date.now()) / 864e5) } : null,
    attention,
  };
}
export type DashboardData = ReturnType<typeof dashboardData>;

// ---------------------------------------------------------------- AI briefing

const LINKS = ["/agents", "/inventory", "/leads", "/service", "/disputes", "/warranty", "/bookings", "/purchase-orders"] as const;
const Briefing = z.object({
  headline: z.string().describe("one sentence: the single most important thing today"),
  bullets: z.array(z.object({ text: z.string().describe("max ~20 words, concrete numbers"), href: z.enum(LINKS) })).describe("3-4 priorities, most important first"),
});

export async function morningBriefing(d: DashboardData) {
  const facts = {
    date: new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }),
    stock: {
      bikes: d.stock.units, holding_cost_per_day: Math.round(d.stock.burnPerDay), over_60_days: d.stock.aged.map((a) => `${a.model} ${a.color} ${a.days}d`),
      year_change: d.stock.yearChange.turning || d.stock.yearChange.lastYear
        ? { days_to_1_jan: d.stock.yearChange.daysLeft, unsold_bikes_turning_last_year_stock: d.stock.yearChange.turning, unsold_bikes_already_last_year_stock: d.stock.yearChange.lastYear, likely_clearance_discounts: d.stock.yearChange.discounts }
        : null,
    },
    service_today: { waiting_inspection: d.service.arrived, awaiting_customer_approval: d.service.awaiting, in_work: d.service.working, ready: d.service.ready, bikes_without_mechanic: d.service.unassignedBikes },
    open_disputes: d.disputes, warranty_claims_unsubmitted: d.warrantyDrafts, agent_proposals_waiting: d.proposalCount,
    leads: d.leads, sales_last_30_days: d.sales.units30, sales_previous_30_days: d.sales.unitsPrev,
    today_and_tomorrow: d.today.map((t) => `${t.kind}: ${t.who} (${t.what})`), hsrp_fitments_due: d.hsrp.length,
    upcoming_festival: d.festival ? `${d.festival.name} in ${d.festival.days} days (+${d.festival.uplift}% demand)` : null,
  };
  return structured({
    system: `You are the chief of staff for the general manager of a multi-brand two-wheeler dealership in India. Write today's morning briefing from the facts only: what matters most, in priority order, with numbers. Be crisp, no fluff, no invented facts. Write money with the ₹ symbol and Indian digit grouping (₹2,529, ₹1.3 lakh). Link each priority to the most relevant page.`,
    prompt: JSON.stringify(facts, null, 1),
    schema: Briefing,
    effort: "low",
    maxTokens: 2000,
  });
}
