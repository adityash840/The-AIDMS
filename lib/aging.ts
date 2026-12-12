import { settingNum } from "@/lib/db";
import { daysSince } from "./format";

/**
 * Aging-cost meter: what an unsold bike costs the dealer every day it sits.
 *   dailyCost = cost × interestRate% / 365  +  price × upkeepPct%
 * - interestRate: the dealer's inventory-funding (trade advance) interest, ~11% a year.
 * - upkeepPct: storage, stock insurance and upkeep. 0.005%/day is set so that, with the
 *   interest, two unsold months cost ~2% of the price, the figure FADA quotes.
 * Unsold bikes don't depreciate day by day (they are still "new" until registered);
 * discounts after a year change, model launch or rule change are one-off events.
 * All maths in code; the LLM only explains the result.
 */
export type AgingInput = { price: number; cost: number; arrived_at: string };
export type AgingRates = { interestRate: number; upkeepPct: number };

/** Holding-cost rates from settings, read in one place so every screen agrees. */
export function holdingRates(): AgingRates {
  return { interestRate: settingNum("inventory_interest_rate", 11), upkeepPct: settingNum("daily_upkeep_pct", 0.005) };
}

export const interestPerDay = (v: Pick<AgingInput, "cost">, r: AgingRates) => (v.cost * r.interestRate) / 100 / 365;
export const upkeepPerDay = (v: Pick<AgingInput, "price">, r: AgingRates) => (v.price * r.upkeepPct) / 100;

export function dailyCost(v: Pick<AgingInput, "price" | "cost">, r: AgingRates) {
  return interestPerDay(v, r) + upkeepPerDay(v, r);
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

// ---------------------------------------------------------------- year change
/**
 * "Made last year" risk. The RC shows the month and year of manufacture, so after
 * 1 January unsold bikes built the year before usually need a clearance discount
 * (year-end two-wheeler discounts are reported at about Rs 3,000-10,000; we estimate
 * 3-5% of the price). The countdown starts 45 days before the year ends. India time.
 */
export const LAST_YEAR_DISCOUNT = { low: 0.03, high: 0.05 } as const;
const WARN_DAYS_BEFORE_YEAR_END = 45;

/** Current year and days left until 1 January, in India time. */
export function yearEnd(now = Date.now()) {
  const [y, m, d] = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-").map(Number);
  const daysLeft = Math.round((Date.UTC(y + 1, 0, 1) - Date.UTC(y, m - 1, d)) / 864e5);
  return { year: y, daysLeft, soon: daysLeft <= WARN_DAYS_BEFORE_YEAR_END };
}

export type YearRisk = { mfgDate: string; mfgYear: number; lastYear: boolean; turnsOldInDays: number | null; discount: [number, number] };

export function yearRisk(v: { mfg_date: string | null; arrived_at: string; price: number }, now = Date.now()): YearRisk {
  const ye = yearEnd(now);
  const mfgDate = v.mfg_date ?? v.arrived_at.slice(0, 10);
  const mfgYear = Number(mfgDate.slice(0, 4));
  const lastYear = mfgYear < ye.year;
  const r100 = (n: number) => Math.round(n / 100) * 100;
  return {
    mfgDate, mfgYear, lastYear,
    turnsOldInDays: !lastYear && ye.soon ? ye.daysLeft : null,
    discount: [r100(v.price * LAST_YEAR_DISCOUNT.low), r100(v.price * LAST_YEAR_DISCOUNT.high)],
  };
}

/** Total likely clearance discount for a set of bikes, as [low, high]. */
export const discountRange = (risks: YearRisk[]): [number, number] =>
  risks.reduce<[number, number]>((t, r) => [t[0] + r.discount[0], t[1] + r.discount[1]], [0, 0]);
