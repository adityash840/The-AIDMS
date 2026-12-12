import { all, parseJson, settingNum } from "@/lib/db";
import { evSavings, isEvCandidate } from "@/lib/ev";
import { inr } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";

/**
 * Floor coordinator agent: finds sales ↔ service hand-offs and workload problems.
 * Each signal becomes a PROPOSED action (human approves → code executes).
 * The LLM layer re-ranks these, merges duplicates and writes the final wording.
 */
export type ActionType = "ASSIGN_TASK" | "ASSIGN_MECHANIC" | "REASSIGN_LEAD";
export type Signal = {
  key: string;               // stable id so re-runs don't duplicate proposals
  type: ActionType;
  taskType: string;          // LOUNGE_UPSELL | PDI | FITMENT | HSRP_FITMENT | FOLLOW_UP | PREP_TEST_RIDE | ...
  priority: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  reason: string;
  assigneeId: string;
  assigneeName: string;
  related: { type: "lead" | "booking" | "visit" | "customer" | "appointment"; id: string };
  dueAt?: string;
  payload?: Record<string, unknown>;
};

type Staff = { id: string; name: string; role: string; languages: string; skills: string; bay: string | null };

export function computeCoordinatorSignals(now = Date.now()): Signal[] {
  const staff = all<Staff>("SELECT id, name, role, languages, skills, bay FROM staff WHERE active = 1");
  const langsOf = (s: Staff) => parseJson<string[]>(s.languages, ["en"]);
  const skillsOf = (s: Staff) => parseJson<string[]>(s.skills, []);
  const byRole = (r: string) => staff.filter((s) => s.role === r);

  // live workload
  const mechLoad = new Map(all<{ mechanic_id: string; n: number }>(
    "SELECT mechanic_id, COUNT(*) AS n FROM service_visits WHERE mechanic_id IS NOT NULL AND status NOT IN ('READY','DELIVERED') GROUP BY mechanic_id"
  ).map((r) => [r.mechanic_id, r.n]));
  const salesLoad = new Map(all<{ assigned_to: string; n: number }>(
    "SELECT assigned_to, COUNT(*) AS n FROM leads WHERE assigned_to IS NOT NULL AND stage NOT IN ('WON','LOST') GROUP BY assigned_to"
  ).map((r) => [r.assigned_to, r.n]));
  const taskLoad = new Map(all<{ assignee_id: string; n: number }>(
    "SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE status = 'OPEN' GROUP BY assignee_id"
  ).map((r) => [r.assignee_id, r.n]));
  const load = (s: Staff) => (mechLoad.get(s.id) ?? 0) + (salesLoad.get(s.id) ?? 0) + (taskLoad.get(s.id) ?? 0);

  /** Best person: language match first, then skill match, then lowest load. */
  function bestOf(pool: Staff[], opts: { lang?: string; skill?: string } = {}) {
    return [...pool].sort((a, b) => {
      const score = (s: Staff) =>
        (opts.lang && langsOf(s).includes(opts.lang) ? -100 : 0) + (opts.skill && skillsOf(s).includes(opts.skill) ? -50 : 0) + load(s);
      return score(a) - score(b);
    })[0];
  }
  const langName = (l: string) => (isLang(l) ? LANGS[l].name : l);

  const signals: Signal[] = [];
  const evRates = { petrolPrice: settingNum("petrol_price", 105), electricityTariff: settingNum("electricity_tariff", 8), evKwhPerKm: settingNum("ev_kwh_per_km", 0.03) };

  // 1) Customer at the dealership today (bike anywhere from arrival to ready-for-pickup)
  //    + EV-switch candidate → send a salesperson now
  const lounge = all<{ visit_id: string; status: string; customer_id: string; name: string; language: string; model: string; brand: string; year: number; km: number; monthly_km: number | null; kmpl: number | null; fuel_type: string }>(
    `SELECT v.id AS visit_id, v.status, c.id AS customer_id, c.name, c.language, o.model, o.brand, o.year, o.km, o.monthly_km, o.kmpl, o.fuel_type
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id
     WHERE date(v.created_at) = date('now') AND v.status IN ('ARRIVED','INSPECTING','AWAITING_APPROVAL','APPROVED','IN_PROGRESS','READY')`
  );
  for (const v of lounge) {
    if (!isEvCandidate(v)) continue;
    const sp = bestOf(byRole("SALES"), { lang: v.language, skill: "EV" });
    if (!sp) continue;
    const ev = evSavings(v.monthly_km ?? 800, v.kmpl ?? 45, evRates);
    const age = new Date(now).getFullYear() - v.year;
    signals.push({
      key: `lounge:${v.visit_id}`, type: "ASSIGN_TASK", taskType: "LOUNGE_UPSELL", priority: "HIGH",
      title: `Meet ${v.name} in the service lounge (EV upgrade)`,
      reason: `${v.name}'s ${age}-year-old ${v.brand} ${v.model} (${v.km.toLocaleString("en-IN")} km) is in the bay right now. At ~${v.monthly_km ?? 800} km/month they'd save about ${inr(ev.savedPerMonth)}/month on an EV. ${sp.name} speaks ${langName(v.language)}${skillsOf(sp).includes("EV") ? " and is EV-trained" : ""}.`,
      assigneeId: sp.id, assigneeName: sp.name, related: { type: "visit", id: v.visit_id }, payload: { customerId: v.customer_id, ev },
    });
  }

  // 2) Unassigned bikes in the bay → least-loaded mechanic with the right skill
  const unassigned = all<{ id: string; fuel_type: string; reg_no: string; model: string }>(
    `SELECT v.id, o.fuel_type, o.reg_no, o.model FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id
     WHERE v.mechanic_id IS NULL AND v.status IN ('ARRIVED','INSPECTING')`
  );
  for (const v of unassigned) {
    const m = bestOf(byRole("MECHANIC"), { skill: v.fuel_type === "ELECTRIC" ? "EV" : "ICE" });
    if (!m) continue;
    signals.push({
      key: `mech:${v.id}`, type: "ASSIGN_MECHANIC", taskType: "ASSIGN_BAY", priority: "HIGH",
      title: `Assign ${v.model} (${v.reg_no}) to ${m.name}${m.bay ? ` · ${m.bay}` : ""}`,
      reason: `No mechanic assigned yet. ${m.name} has the lightest load (${mechLoad.get(m.id) ?? 0} active jobs)${v.fuel_type === "ELECTRIC" ? " and is EV-certified" : ""}.`,
      assigneeId: m.id, assigneeName: m.name, related: { type: "visit", id: v.id }, payload: { visitId: v.id, mechanicId: m.id },
    });
  }
  // Overloaded mechanic → flag for the manager
  const mechs = byRole("MECHANIC");
  const maxM = mechs.reduce((a, b) => ((mechLoad.get(b.id) ?? 0) > (mechLoad.get(a.id) ?? 0) ? b : a), mechs[0]);
  const minM = mechs.reduce((a, b) => ((mechLoad.get(b.id) ?? 0) < (mechLoad.get(a.id) ?? 0) ? b : a), mechs[0]);
  const manager = byRole("MANAGER")[0];
  if (maxM && minM && manager && (mechLoad.get(maxM.id) ?? 0) - (mechLoad.get(minM.id) ?? 0) >= 3) {
    signals.push({
      key: `balance:${maxM.id}`, type: "ASSIGN_TASK", taskType: "REBALANCE_BAY", priority: "MEDIUM",
      title: `Rebalance the bay: move a job from ${maxM.name} to ${minM.name}`,
      reason: `${maxM.name} has ${mechLoad.get(maxM.id)} active jobs while ${minM.name} has ${mechLoad.get(minM.id) ?? 0}. Moving one cuts expected wait time for customers.`,
      assigneeId: manager.id, assigneeName: manager.name, related: { type: "visit", id: maxM.id },
    });
  }

  // 3) Purchase journey hand-offs (sales → service): PDI, fitment, HSRP, inbound stock
  const ms = all<{ booking_id: string; key: string; status: string; eta: string | null; note: string | null; customer: string; language: string; model: string; color: string; salesperson_id: string | null; po_eta: string | null }>(
    `SELECT m.booking_id, m.key, m.status, m.eta, m.note, c.name AS customer, c.language, b.model, b.color, b.salesperson_id,
            (SELECT p.eta FROM stock_vehicles s JOIN purchase_orders p ON p.id = s.po_id WHERE s.id = b.stock_vehicle_id) AS po_eta
     FROM booking_milestones m JOIN bookings b ON b.id = m.booking_id JOIN customers c ON c.id = b.customer_id
     WHERE m.status IN ('PENDING','IN_PROGRESS')`
  );
  const daysTo = (iso: string | null) => (iso ? (new Date(iso).getTime() - now) / 864e5 : Infinity);
  for (const m of ms) {
    if (m.key === "PDI_DONE" && daysTo(m.eta) <= 2) {
      const mech = bestOf(byRole("MECHANIC"), { skill: "PDI" });
      signals.push({
        key: `pdi:${m.booking_id}`, type: "ASSIGN_TASK", taskType: "PDI", priority: "HIGH",
        title: `PDI for ${m.customer}'s ${m.model} (${m.color})`,
        reason: `Delivery is due within 2 days and the pre-delivery inspection isn't done. ${mech.name} is PDI-trained and has capacity.`,
        assigneeId: mech.id, assigneeName: mech.name, related: { type: "booking", id: m.booking_id }, dueAt: m.eta ?? undefined,
      });
    }
    if (m.key === "ACCESSORIES_FITTED" && daysTo(m.eta) <= 2) {
      const mech = bestOf(byRole("MECHANIC"));
      signals.push({
        key: `fit:${m.booking_id}`, type: "ASSIGN_TASK", taskType: "FITMENT", priority: "MEDIUM",
        title: `Fit accessories on ${m.customer}'s ${m.model}${m.note ? `: ${m.note}` : ""}`,
        reason: `Accessories must be fitted before delivery; doing it in the same bay slot as the PDI saves a second handling.`,
        assigneeId: mech.id, assigneeName: mech.name, related: { type: "booking", id: m.booking_id }, dueAt: m.eta ?? undefined,
      });
    }
    if (m.key === "HSRP_FITTED" && m.status === "PENDING") {
      const received = ms.find((x) => x.booking_id === m.booking_id && x.key === "HSRP_RECEIVED");
      if (received) continue; // plate not received yet
      const adv = bestOf(byRole("SERVICE_ADVISOR"), { lang: m.language });
      signals.push({
        key: `hsrp:${m.booking_id}`, type: "ASSIGN_TASK", taskType: "HSRP_FITMENT", priority: "MEDIUM",
        title: `Call ${m.customer} to book a 10-min HSRP fitment`,
        reason: `The HSRP plate has arrived at the dealership. ${adv.name} speaks ${langName(m.language)}; offer a slot that coincides with any upcoming visit.`,
        assigneeId: adv.id, assigneeName: adv.name, related: { type: "booking", id: m.booking_id },
      });
    }
    if (m.key === "ORDERED_FROM_OEM" && m.status === "IN_PROGRESS" && daysTo(m.po_eta) <= 3) {
      const mech = bestOf(byRole("MECHANIC"), { skill: "PDI" });
      signals.push({
        key: `inbound:${m.booking_id}`, type: "ASSIGN_TASK", taskType: "PLAN_ARRIVAL", priority: "MEDIUM",
        title: `Reserve a PDI slot for ${m.customer}'s ${m.model} arriving from the OEM`,
        reason: `The OEM truck is due in ${Math.max(0, Math.ceil(daysTo(m.po_eta)))} day(s). Pre-booking the PDI lets sales promise a firm delivery date.`,
        assigneeId: mech.id, assigneeName: mech.name, related: { type: "booking", id: m.booking_id }, dueAt: m.po_eta ?? undefined,
      });
    }
  }

  // 4) Leads: unassigned → best salesperson by language; stale → follow-up
  const leads = all<{ id: string; name: string; language: string; interest: string; assigned_to: string | null; updated_at: string; stage: string }>(
    `SELECT l.id, c.name, c.language, l.interest, l.assigned_to, l.updated_at, l.stage FROM leads l JOIN customers c ON c.id = l.customer_id
     WHERE l.stage NOT IN ('WON','LOST')`
  );
  const stale = new Map<string, { name: string; model: string; days: number; leadId: string }[]>();
  for (const l of leads) {
    const it = parseJson<{ fuel?: string; vehicleType?: string; model?: string }>(l.interest, {});
    if (!l.assigned_to) {
      const skill = it.fuel === "ELECTRIC" ? "EV" : it.vehicleType === "SCOOTER" ? "scooter" : (it.model ?? "").includes("R3") ? "premium" : "commuter";
      const sp = bestOf(byRole("SALES"), { lang: l.language, skill });
      signals.push({
        key: `lead:${l.id}`, type: "REASSIGN_LEAD", taskType: "ASSIGN_LEAD", priority: "MEDIUM",
        title: `Assign ${l.name}'s enquiry (${it.model ?? "two-wheeler"}) to ${sp.name}`,
        reason: `Unassigned lead. ${sp.name} speaks ${langName(l.language)}, matches the "${skill}" interest and has ${salesLoad.get(sp.id) ?? 0} open leads.`,
        assigneeId: sp.id, assigneeName: sp.name, related: { type: "lead", id: l.id }, payload: { leadId: l.id, staffId: sp.id },
      });
    } else if ((now - new Date(l.updated_at).getTime()) / 864e5 > 5) {
      const days = Math.floor((now - new Date(l.updated_at).getTime()) / 864e5);
      const list = stale.get(l.assigned_to) ?? [];
      list.push({ name: l.name, model: it.model ?? "enquiry", days, leadId: l.id });
      stale.set(l.assigned_to, list);
    }
  }
  // One call list per salesperson instead of a flood of single follow-ups
  for (const [spId, list] of stale) {
    const sp = staff.find((s) => s.id === spId);
    if (!sp) continue;
    list.sort((a, b) => b.days - a.days);
    const day = new Date(now).toISOString().slice(0, 10);
    signals.push({
      key: `calls:${spId}:${day}`, type: "ASSIGN_TASK", taskType: "FOLLOW_UP", priority: list[0].days > 14 ? "MEDIUM" : "LOW",
      title: `${sp.name}: call ${list.length} cooling lead${list.length > 1 ? "s" : ""} today`,
      reason: `${list.map((x) => `${x.name} (${x.model}, ${x.days}d)`).join(", ")}. Leads go cold after ~7 days without contact.`,
      assigneeId: sp.id, assigneeName: sp.name, related: { type: "lead", id: list[0].leadId }, payload: { leadIds: list.map((x) => x.leadId) },
    });
  }

  // 5) Tomorrow's test rides → service preps the demo bike
  const rides = all<{ id: string; scheduled_at: string; name: string; model: string | null; color: string | null; fuel_type: string | null }>(
    `SELECT a.id, a.scheduled_at, c.name, s.model, s.color, s.fuel_type FROM appointments a
     JOIN customers c ON c.id = a.customer_id LEFT JOIN stock_vehicles s ON s.id = a.stock_vehicle_id
     WHERE a.type = 'TEST_RIDE' AND a.status = 'SCHEDULED' AND julianday(a.scheduled_at) - julianday('now') BETWEEN 0 AND 2`
  );
  for (const r of rides) {
    if (!r.model) continue;
    const mech = bestOf(byRole("MECHANIC"), { skill: r.fuel_type === "ELECTRIC" ? "EV" : "ICE" });
    signals.push({
      key: `ride:${r.id}`, type: "ASSIGN_TASK", taskType: "PREP_TEST_RIDE", priority: "MEDIUM",
      title: `Prep ${r.model} (${r.color}) for ${r.name}'s test ride`,
      reason: r.fuel_type === "ELECTRIC"
        ? "Charge to 100%, check tyre pressure and wipe down; a half-charged EV kills the test ride."
        : "Fuel, tyre pressure, chain slack and a quick wash before the ride.",
      assigneeId: mech.id, assigneeName: mech.name, related: { type: "appointment", id: r.id }, dueAt: r.scheduled_at,
    });
  }

  // Customer-facing, time-critical hand-offs first within each priority
  const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const typeRank = ["LOUNGE_UPSELL", "PDI", "ASSIGN_BAY", "PLAN_ARRIVAL", "FITMENT", "HSRP_FITMENT", "PREP_TEST_RIDE", "ASSIGN_LEAD", "REBALANCE_BAY", "FOLLOW_UP"];
  return signals.sort((a, b) => rank[a.priority] - rank[b.priority] || typeRank.indexOf(a.taskType) - typeRank.indexOf(b.taskType));
}
