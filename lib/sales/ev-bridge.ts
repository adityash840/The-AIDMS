import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, settingNum } from "@/lib/db";
import { aging } from "@/lib/aging";
import { evSavings, isEvCandidate } from "@/lib/ev";
import { inr } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";
import { structured } from "@/lib/llm";
import { currentQuote } from "@/lib/service/quote";

/**
 * Service → sales bridge: an old petrol bike with a big repair bill is the best moment
 * to talk about switching to electric. All money maths here; Claude only writes the pitch.
 * The suggested EV is the one that has been sitting on the lot the longest, so the
 * pitch also attacks aging stock.
 */
const LOAN_RATE = 10.5; // % p.a. (illustrative two-wheeler loan rate)
const LOAN_MONTHS = 36;
const ON_ROAD_FACTOR_EV = 1.06; // EVs: low road tax + insurance (illustrative)

export function emi(principal: number, ratePct = LOAN_RATE, months = LOAN_MONTHS) {
  if (principal <= 0) return 0;
  const r = ratePct / 12 / 100;
  return Math.round((principal * r * (1 + r) ** months) / ((1 + r) ** months - 1));
}

/** Rough exchange value: 15%/year depreciation, reduced further for high km. */
export function exchangeValue(newPrice: number, ageYears: number, km: number) {
  const v = newPrice * 0.85 ** ageYears * Math.max(0.55, 1 - km / 150000);
  return Math.round(v / 500) * 500;
}

export type Upgrade = NonNullable<ReturnType<typeof upgradeFor>>;

export function upgradeFor(visitId: string) {
  const v = get<{ id: string; owned_vehicle_id: string; customer_id: string; customer: string; language: string; brand: string; model: string; year: number; km: number; monthly_km: number | null; kmpl: number | null; fuel_type: string }>(
    `SELECT v.id, v.owned_vehicle_id, c.id AS customer_id, c.name AS customer, c.language, o.brand, o.model, o.year, o.km, o.monthly_km, o.kmpl, o.fuel_type
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id WHERE v.id = ?`, visitId
  );
  if (!v || !isEvCandidate(v)) return null;

  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };
  const evs = all<{ id: string; brand: string; model: string; variant: string; color: string; price: number; cost: number; arrived_at: string }>(
    "SELECT id, brand, model, variant, color, price, cost, arrived_at FROM stock_vehicles WHERE fuel_type = 'ELECTRIC' AND status = 'IN_STOCK'"
  ).map((s) => ({ ...s, ...aging(s, rates) }));
  if (!evs.length) return null;
  // the longest-sitting affordable EV (≤ ₹1.2L) first, else the cheapest
  const ev = [...evs].filter((e) => e.price <= 120000).sort((a, b) => b.days - a.days)[0] ?? [...evs].sort((a, b) => a.price - b.price)[0];

  const refPrice = get<{ price: number }>("SELECT price FROM stock_vehicles WHERE model = ? ORDER BY arrived_at DESC LIMIT 1", v.model)?.price ?? 100000;
  const age = new Date().getFullYear() - v.year;
  const exchange = exchangeValue(refPrice, age, v.km);
  const onRoad = Math.round(ev.price * ON_ROAD_FACTOR_EV);
  const loan = Math.max(0, onRoad - exchange);
  const monthlyEmi = emi(loan);
  const fuel = evSavings(v.monthly_km ?? 800, v.kmpl ?? 45, { petrolPrice: settingNum("petrol_price", 105), electricityTariff: settingNum("electricity_tariff", 8), evKwhPerKm: settingNum("ev_kwh_per_km", 0.03) });
  const repairBill = currentQuote(visitId)?.payable ?? 0;
  const strong = repairBill >= 4000 || age >= 6;

  return {
    visitId, customerId: v.customer_id, customer: v.customer, language: v.language,
    current: { brand: v.brand, model: v.model, age, km: v.km, monthlyKm: v.monthly_km ?? 800, kmpl: v.kmpl ?? 45 },
    ev: { id: ev.id, name: `${ev.brand} ${ev.model} ${ev.variant}`, model: ev.model, color: ev.color, price: ev.price, onRoad, daysInStock: ev.days, perDay: Math.round(ev.perDay) },
    exchange, loan, emi: monthlyEmi, months: LOAN_MONTHS, rate: LOAN_RATE,
    fuel, repairBill, netMonthly: monthlyEmi - fuel.savedPerMonth, strong,
  };
}

const Pitch = z.object({
  headline: z.string().describe("one line for the salesperson, max 90 chars"),
  talking_points: z.array(z.string()).describe("3 short, honest talking points using the numbers given"),
  whatsapp_en: z.string().describe("friendly 2-3 sentence WhatsApp message to the customer, no pressure"),
  whatsapp_local: z.string().describe("the same message in the customer's language"),
});

export async function upgradePitch(u: Upgrade) {
  const lang = isLang(u.language) ? LANGS[u.language].name : "English";
  return structured({
    system: `You write honest, low-pressure sales pitches for an Indian two-wheeler dealership. Use only the numbers provided (do not invent prices, schemes or range figures). Mention that figures are estimates.`,
    prompt: JSON.stringify({
      customer: u.customer.split(" ")[0], customer_language: lang,
      current_bike: `${u.current.brand} ${u.current.model}, ${u.current.age} years, ${u.current.km} km, ~${u.current.monthlyKm} km/month`,
      todays_repair_bill: inr(u.repairBill), suggested_ev: `${u.ev.name} (${u.ev.color})`, ev_on_road_estimate: inr(u.ev.onRoad),
      exchange_value_estimate: inr(u.exchange), loan: inr(u.loan), emi: `${inr(u.emi)}/month for ${u.months} months at ${u.rate}%`,
      fuel_now_per_month: inr(u.fuel.petrolPerMonth), charging_per_month: inr(u.fuel.evPerMonth), fuel_saved_per_month: inr(u.fuel.savedPerMonth),
      net_monthly_after_savings: inr(u.netMonthly),
    }, null, 1),
    schema: Pitch,
    effort: "low",
    maxTokens: 3000,
  });
}

/** Create (or reuse) a lead for the upgrade, assigned to an EV-trained salesperson who speaks the customer's language. */
export function createUpgradeLead(u: Upgrade, note: string) {
  const existing = get<{ id: string }>("SELECT id FROM leads WHERE customer_id = ? AND source = 'SERVICE_BRIDGE' AND stage NOT IN ('WON','LOST')", u.customerId);
  if (existing) return existing.id;
  const sales = all<{ id: string; languages: string; skills: string }>("SELECT id, languages, skills FROM staff WHERE role = 'SALES' AND active = 1");
  const score = (s: { languages: string; skills: string }) => (parseJson<string[]>(s.languages, []).includes(u.language) ? 2 : 0) + (parseJson<string[]>(s.skills, []).includes("EV") ? 1 : 0);
  const sp = [...sales].sort((a, b) => score(b) - score(a))[0];
  const id = newId();
  insert("leads", {
    id, customer_id: u.customerId, stock_vehicle_id: u.ev.id, assigned_to: sp?.id ?? null,
    interest: { vehicleType: "EV_SCOOTER", fuel: "ELECTRIC", model: u.ev.model, colors: [u.ev.color], usage: "commute", monthlyKm: u.current.monthlyKm },
    budget: u.ev.onRoad, source: "SERVICE_BRIDGE", stage: "NEW", score: 80, temperature: "HOT",
    notes: `Service-to-sales: ${u.current.model} (${u.current.age} yrs, ${u.current.km} km), repair bill ${inr(u.repairBill)}. EV saves ~${inr(u.fuel.savedPerMonth)}/month; exchange ~${inr(u.exchange)}; EMI ~${inr(u.emi)}.`,
    created_at: nowIso(), updated_at: nowIso(),
  });
  insert("interactions", { id: newId(), lead_id: id, type: "NOTE", content: note, created_at: nowIso() });
  return id;
}
