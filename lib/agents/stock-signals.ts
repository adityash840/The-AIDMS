import { all, get, settingNum } from "@/lib/db";
import { aging } from "@/lib/aging";

/**
 * OEM stock agent: deterministic replenishment maths.
 *
 *   velocity/day   = 0.5·(sold30/30) + 0.3·(sold60/60) + 0.2·(sold90/90)
 *   need           = velocity × (leadTime + coverDays) × (1 + festivalUplift)
 *                    + 0.5 × unmetDemand (lost/open leads asking for this colour)
 *                    + unallocated bookings
 *   suggestedQty   = ceil(need) − onHand − inTransit           (≥ 0)
 * then per OEM: respect MOQ and the floor-plan credit limit.
 * The LLM reviews these drafts, adds qualitative judgement and writes the rationale.
 */
export type SkuSignal = {
  brand: string; model: string; variant: string; color: string;
  unitCost: number; onHand: number; reserved: number; inTransit: number;
  sold30: number; sold60: number; sold90: number; velocityPerDay: number;
  daysOfCover: number | null; unmetDemand: number; backlog: number;
  oldestAgeDays: number; upliftPct: number; suggestedQty: number;
  flags: string[]; reasons: string[];
};
export type PoDraft = {
  brand: string; leadTimeDays: number; moq: number; floorPlanLimit: number; floorPlanUsed: number;
  scheme: string | null; lines: { model: string; variant: string; color: string; qty: number; unitCost: number; reason: string }[];
  total: number; notes: string[];
};
export type PartReorder = { partNo: string; name: string; brand: string; stock: number; reorderLevel: number; qty: number; unitCost: number };

const COVER_DAYS = 21;

export function computeStockSignals(now = Date.now()) {
  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };
  const state = get<{ value: string }>("SELECT value FROM settings WHERE key = 'dealer_state'")?.value ?? "*";
  const terms = all<{ brand: string; lead_time_days: number; moq: number; floor_plan_limit: number; current_scheme: string | null }>("SELECT * FROM oem_terms");
  const termOf = (b: string) => terms.find((t) => t.brand === b);

  const vehicles = all<{ brand: string; model: string; variant: string; color: string; cost: number; price: number; status: string; arrived_at: string; sold_at: string | null }>(
    "SELECT brand, model, variant, color, cost, price, status, arrived_at, sold_at FROM stock_vehicles"
  );
  const leads = all<{ interest: string; stage: string; lost_reason: string | null; updated_at: string }>(
    "SELECT interest, stage, lost_reason, updated_at FROM leads WHERE stage != 'WON'"
  );
  const backlogRows = all<{ model: string; color: string; n: number }>(
    "SELECT model, color, COUNT(*) AS n FROM bookings WHERE status = 'ACTIVE' AND stock_vehicle_id IS NULL GROUP BY model, color"
  );
  const festivals = all<{ name: string; date: string; states: string; uplift_pct: number }>("SELECT * FROM festivals");

  const skus = new Map<string, SkuSignal>();
  const key = (m: string, c: string) => `${m}|${c}`;
  for (const v of vehicles) {
    const k = key(v.model, v.color);
    let s = skus.get(k);
    if (!s) {
      s = { brand: v.brand, model: v.model, variant: v.variant, color: v.color, unitCost: v.cost, onHand: 0, reserved: 0, inTransit: 0, sold30: 0, sold60: 0, sold90: 0, velocityPerDay: 0, daysOfCover: null, unmetDemand: 0, backlog: 0, oldestAgeDays: 0, upliftPct: 0, suggestedQty: 0, flags: [], reasons: [] };
      skus.set(k, s);
    }
    if (v.status === "IN_STOCK") {
      s.onHand++;
      s.oldestAgeDays = Math.max(s.oldestAgeDays, aging(v, rates, now).days);
    } else if (v.status === "RESERVED") s.reserved++;
    else if (v.status === "IN_TRANSIT") s.inTransit++;
    else if (v.status === "SOLD" && v.sold_at) {
      const d = (now - new Date(v.sold_at).getTime()) / 864e5;
      if (d <= 30) s.sold30++;
      if (d <= 60) s.sold60++;
      if (d <= 90) s.sold90++;
    }
  }

  // Unmet demand: leads asking for a model/colour (lost for colour/stock reasons count double)
  for (const l of leads) {
    const it = safeJson<{ model?: string; colors?: string[]; vehicleType?: string; fuel?: string }>(l.interest);
    const ageDays = (now - new Date(l.updated_at).getTime()) / 864e5;
    if (ageDays > 90) continue;
    for (const s of skus.values()) {
      const modelMatch = it.model ? it.model === s.model : it.fuel === "ELECTRIC" && s.brand === "Ola Electric" && s.model === "S1 X";
      if (!modelMatch || !(it.colors ?? []).includes(s.color)) continue;
      const weight = l.stage === "LOST" ? (/colou?r|stock|available/i.test(l.lost_reason ?? "") ? 2 : 1) : 1;
      s.unmetDemand += weight;
    }
  }
  for (const b of backlogRows) {
    const s = skus.get(key(b.model, b.color));
    if (s) s.backlog += b.n;
  }

  for (const s of skus.values()) {
    const t = termOf(s.brand);
    const lead = t?.lead_time_days ?? 10;
    const windowEnd = now + (lead + COVER_DAYS) * 864e5;
    const fest = festivals.filter((f) => {
      const ts = new Date(f.date).getTime();
      const st = safeJson<string[]>(f.states, ["*"]);
      return ts >= now && ts <= windowEnd && (st.includes("*") || st.includes(state));
    });
    s.upliftPct = fest.reduce((m, f) => Math.max(m, f.uplift_pct), 0);
    s.velocityPerDay = 0.5 * (s.sold30 / 30) + 0.3 * (s.sold60 / 60) + 0.2 * (s.sold90 / 90);
    s.daysOfCover = s.velocityPerDay > 0 ? Math.round(s.onHand / s.velocityPerDay) : null;
    // If a unit of this SKU is already aging, the unmet-demand leads are matchmaking
    // targets for that unit, not a reason to buy more.
    const agingUnit = s.oldestAgeDays >= 60;
    const need = s.velocityPerDay * (lead + COVER_DAYS) * (1 + s.upliftPct / 100) + (agingUnit ? 0 : 0.5 * s.unmetDemand) + s.backlog;
    s.suggestedQty = Math.max(0, Math.ceil(need) - s.onHand - s.inTransit);
    if (agingUnit && s.unmetDemand) {
      s.flags.push("MATCHMAKE_FIRST");
      s.reasons.push(`A unit has been on the lot ${s.oldestAgeDays} days: run "Find buyers" on it for the ${s.unmetDemand} matching leads before ordering more`);
    }

    if (s.sold90 > 0) s.reasons.push(`Sold ${s.sold30} in 30d / ${s.sold90} in 90d (${s.velocityPerDay.toFixed(2)}/day)`);
    if (s.daysOfCover !== null) s.reasons.push(`${s.onHand} on hand ≈ ${s.daysOfCover} days of cover`);
    if (s.inTransit) s.reasons.push(`${s.inTransit} already in transit`);
    if (s.unmetDemand) s.reasons.push(`${s.unmetDemand} unmet customer requests for this colour`);
    if (s.backlog) s.reasons.push(`${s.backlog} booking(s) waiting for allocation`);
    if (s.upliftPct) s.reasons.push(`+${s.upliftPct}% festival demand (${fest.map((f) => f.name).join(", ")})`);
    if (s.onHand === 0 && s.velocityPerDay > 0) s.flags.push("STOCKOUT");
    if (s.daysOfCover !== null && s.daysOfCover < lead) s.flags.push("BELOW_LEAD_TIME");
    if (s.oldestAgeDays >= 90 || (s.daysOfCover ?? 0) > 120 || (s.onHand > 0 && s.sold90 === 0)) {
      s.flags.push("SLOW_MOVER");
      s.suggestedQty = 0;
      s.reasons.push(`Do not reorder: oldest unit ${s.oldestAgeDays} days on the lot`);
    } else if (s.velocityPerDay < 0.03 && s.backlog === 0 && s.suggestedQty > 0) {
      // < ~1 sale/month: enquiries alone don't justify tying up floor-plan credit
      s.flags.push("ORDER_ON_BOOKING");
      s.suggestedQty = 0;
      s.reasons.push("Low velocity: order only against a confirmed booking");
    }
  }

  // Build PO drafts per OEM within MOQ + floor-plan credit
  const drafts: PoDraft[] = [];
  for (const t of terms) {
    const brandSkus = [...skus.values()].filter((s) => s.brand === t.brand);
    const floorPlanUsed = vehicles
      .filter((v) => v.brand === t.brand && ["IN_STOCK", "RESERVED", "IN_TRANSIT"].includes(v.status))
      .reduce((sum, v) => sum + v.cost, 0);
    let headroom = t.floor_plan_limit - floorPlanUsed;
    const notes: string[] = [];
    const lines: PoDraft["lines"] = [];
    // Priority: backlog & stock-outs first, then velocity
    const ranked = brandSkus
      .filter((s) => s.suggestedQty > 0)
      .sort((a, b) => b.backlog - a.backlog || Number(b.flags.includes("STOCKOUT")) - Number(a.flags.includes("STOCKOUT")) || b.velocityPerDay - a.velocityPerDay);
    for (const s of ranked) {
      const affordable = Math.max(0, Math.floor(headroom / s.unitCost));
      const qty = Math.min(s.suggestedQty, affordable);
      if (qty < s.suggestedQty) notes.push(`${s.model} ${s.color}: trimmed ${s.suggestedQty}→${qty} by floor-plan credit`);
      if (qty <= 0) continue;
      headroom -= qty * s.unitCost;
      lines.push({ model: s.model, variant: s.variant, color: s.color, qty, unitCost: s.unitCost, reason: s.reasons.join("; ") });
    }
    const units = lines.reduce((n, l) => n + l.qty, 0);
    if (units > 0 && units < t.moq) notes.push(`Below OEM MOQ of ${t.moq} units (${units}); consider topping up the fastest mover`);
    const slow = brandSkus.filter((s) => s.flags.includes("SLOW_MOVER")).map((s) => `${s.model} ${s.color}`);
    if (slow.length) notes.push(`Slow movers, push sales instead of reordering: ${slow.join(", ")}`);
    drafts.push({
      brand: t.brand, leadTimeDays: t.lead_time_days, moq: t.moq, floorPlanLimit: t.floor_plan_limit, floorPlanUsed,
      scheme: t.current_scheme, lines, total: lines.reduce((s, l) => s + l.qty * l.unitCost, 0), notes,
    });
  }

  const parts: PartReorder[] = all<{ part_no: string; name: string; brand: string; stock: number; reorder_level: number; oem_list_price: number }>(
    "SELECT part_no, name, brand, stock, reorder_level, oem_list_price FROM parts WHERE stock <= reorder_level ORDER BY stock"
  ).map((p) => ({ partNo: p.part_no, name: p.name, brand: p.brand === "*" ? "Parts distributor" : p.brand, stock: p.stock, reorderLevel: p.reorder_level, qty: p.reorder_level * 2 - p.stock, unitCost: Math.round(p.oem_list_price * 0.8) }));

  return { skus: [...skus.values()], drafts, parts };
}

function safeJson<T>(s: string, fallback = {} as T): T {
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
