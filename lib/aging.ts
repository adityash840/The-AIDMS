import { daysSince } from "./format";

/**
 * Aging-cost meter: what an unsold bike costs the dealer every day it sits.
 *   dailyCost = cost × floorPlanRate% / 365  +  price × dailyDepreciation%
 * All maths in code; the LLM only explains the result.
 */
export type AgingInput = { price: number; cost: number; arrived_at: string };
export type AgingRates = { floorPlanRate: number; dailyDepreciation: number };

export function dailyCost(v: Pick<AgingInput, "price" | "cost">, r: AgingRates) {
  return (v.cost * r.floorPlanRate) / 100 / 365 + (v.price * r.dailyDepreciation) / 100;
}

export function aging(v: AgingInput, r: AgingRates, now = Date.now()) {
  const days = daysSince(v.arrived_at, now);
  const perDay = dailyCost(v, r);
  return { days, perDay, burned: perDay * days, band: agingBand(days) };
}

export type AgingBand = "fresh" | "watch" | "aging" | "critical";
export function agingBand(days: number): AgingBand {
  if (days < 30) return "fresh";
  if (days < 60) return "watch";
  if (days < 90) return "aging";
  return "critical";
}

export const agingBandStyle: Record<AgingBand, { label: string; className: string }> = {
  fresh: { label: "Fresh", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-500/20" },
  watch: { label: "Watch", className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-500/20" },
  aging: { label: "Aging", className: "bg-orange-500/10 text-orange-700 dark:text-orange-400 ring-orange-500/20" },
  critical: { label: "Critical", className: "bg-red-500/10 text-red-700 dark:text-red-400 ring-red-500/20" },
};
