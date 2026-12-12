import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, run, settingNum } from "@/lib/db";
import { aging } from "@/lib/aging";
import { evSavings, isEvCandidate } from "@/lib/ev";
import { inr } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";
import { structured } from "@/lib/llm";

/**
 * Reverse matchmaking: the bike finds its buyer.
 * Code scores every lead (open, cold or lost) and every EV-switch candidate from the
 * service side against the bike; Claude ranks the shortlist, explains each fit and
 * writes a personal WhatsApp opener. Any offer is capped in code at roughly one more
 * month of holding cost for this bike.
 */
export type Candidate = {
  key: string; kind: "LEAD" | "SERVICE"; leadId: string | null; customerId: string; name: string; phone: string; language: string;
  score: number; signals: string[]; stage: string | null; lostReason: string | null;
};

type Stock = { id: string; brand: string; model: string; variant: string; color: string; vehicle_type: string; fuel_type: string; price: number; cost: number; arrived_at: string; status: string };

export function stockWithAging(id: string) {
  const s = get<Stock>("SELECT id, brand, model, variant, color, vehicle_type, fuel_type, price, cost, arrived_at, status FROM stock_vehicles WHERE id = ?", id);
  if (!s) return null;
  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };
  const a = aging(s, rates);
  // Max offer: one more month of holding cost, capped at 3% of price
  const maxOffer = Math.round(Math.min(s.price * 0.03, a.perDay * 30) / 100) * 100;
  return { ...s, ...a, maxOffer, interestPerDay: (s.cost * rates.floorPlanRate) / 100 / 365, deprPerDay: (s.price * rates.dailyDepreciation) / 100 };
}

export function candidatesFor(stockId: string): Candidate[] {
  const s = stockWithAging(stockId);
  if (!s) return [];
  const out: Candidate[] = [];

  const leads = all<{ id: string; customer_id: string; name: string; phone: string; language: string; interest: string; budget: number | null; stage: string; lost_reason: string | null; updated_at: string }>(
    `SELECT l.id, l.customer_id, c.name, c.phone, c.language, l.interest, l.budget, l.stage, l.lost_reason, l.updated_at
     FROM leads l JOIN customers c ON c.id = l.customer_id WHERE l.stage != 'WON'`
  );
  for (const l of leads) {
    const it = parseJson<{ vehicleType?: string; fuel?: string; model?: string; brands?: string[]; colors?: string[]; usage?: string; monthlyKm?: number }>(l.interest, {});
    const sig: string[] = [];
    let score = 0;
    if (it.vehicleType === s.vehicle_type) { score += 30; sig.push(`wants a ${s.vehicle_type.toLowerCase().replace("_", " ")}`); }
    if (it.fuel === s.fuel_type) { score += 20; }
    if (it.model === s.model) { score += 25; sig.push(`asked for the ${s.model}`); }
    else if (it.brands?.includes(s.brand)) { score += 10; sig.push(`likes ${s.brand}`); }
    if (it.colors?.includes(s.color)) { score += 25; sig.push(`wanted ${s.color}`); }
    if (l.budget) {
      const gap = Math.abs(l.budget - s.price) / s.price;
      if (gap <= 0.15) { score += 20; sig.push(`budget ${inr(l.budget)} fits`); } else if (gap <= 0.3) score += 8; else score -= 15;
    }
    if (l.stage === "LOST" && /colou?r|stock|available/i.test(l.lost_reason ?? "")) { score += 15; sig.push(`lost only because "${l.lost_reason}"`); }
    else if (l.stage === "LOST") sig.push(`lost: ${l.lost_reason ?? "unknown"}`);
    if ((Date.now() - new Date(l.updated_at).getTime()) / 864e5 <= 90) score += 10;
    if (it.usage) sig.push(it.usage);
    if (score >= 45) out.push({ key: `lead:${l.id}`, kind: "LEAD", leadId: l.id, customerId: l.customer_id, name: l.name, phone: l.phone, language: l.language, score, signals: sig, stage: l.stage, lostReason: l.lost_reason });
  }

  // Service customers who are good EV-switch prospects (only for electric stock)
  if (s.fuel_type === "ELECTRIC") {
    const owners = all<{ customer_id: string; name: string; phone: string; language: string; model: string; year: number; km: number; monthly_km: number | null; kmpl: number | null; fuel_type: string; in_bay: number }>(
      `SELECT c.id AS customer_id, c.name, c.phone, c.language, o.model, o.year, o.km, o.monthly_km, o.kmpl, o.fuel_type,
              EXISTS (SELECT 1 FROM service_visits v WHERE v.owned_vehicle_id = o.id AND date(v.created_at) = date('now') AND v.status != 'DELIVERED') AS in_bay
       FROM owned_vehicles o JOIN customers c ON c.id = o.customer_id`
    );
    const rates = { petrolPrice: settingNum("petrol_price", 105), electricityTariff: settingNum("electricity_tariff", 8), evKwhPerKm: settingNum("ev_kwh_per_km", 0.03) };
    for (const o of owners) {
      if (!isEvCandidate(o) || out.some((c) => c.customerId === o.customer_id)) continue;
      const age = new Date().getFullYear() - o.year;
      const save = evSavings(o.monthly_km ?? 800, o.kmpl ?? 45, rates).savedPerMonth;
      const score = 40 + Math.min(25, Math.round(save / 120)) + (o.in_bay ? 20 : 0) + (age >= 6 ? 5 : 0);
      out.push({
        key: `svc:${o.customer_id}`, kind: "SERVICE", leadId: null, customerId: o.customer_id, name: o.name, phone: o.phone, language: o.language, score,
        signals: [`rides a ${age}-yr-old ${o.model} (${o.km.toLocaleString("en-IN")} km)`, `would save ~${inr(save)}/month on fuel`, ...(o.in_bay ? ["in the service bay today"] : [])],
        stage: null, lostReason: null,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8);
}

const Ranking = z.object({
  summary: z.string().describe("1-2 sentences: who to call first and why"),
  matches: z.array(z.object({
    key: z.string().describe("candidate key copied exactly"),
    fit: z.string().describe("one line: why this person fits this exact bike"),
    offer_inr: z.number().int().describe("discount/benefit to offer in INR, 0 if none needed"),
    opener_en: z.string().describe("personal WhatsApp opener, 2 sentences, friendly, mentions the bike"),
    opener_local: z.string().describe("same opener in the customer's language"),
  })),
});

export async function findBuyers(stockId: string) {
  const s = stockWithAging(stockId);
  if (!s) throw new Error("Bike not found");
  const cands = candidatesFor(stockId);
  if (!cands.length) return { summary: "No good matches in leads or service customers yet.", matches: [] as Match[] };
  const r = await structured({
    system: `You are a sharp but honest sales manager at an Indian two-wheeler dealership. Rank the candidates for this specific bike (best first, max 5), using only the signals given. Offers must not exceed the max offer. Openers must sound human, reference what the person actually wanted, and never pressure.`,
    prompt: JSON.stringify({
      bike: `${s.brand} ${s.model} ${s.variant} (${s.color}), ₹${s.price}, ${s.days} days in stock, costing ₹${Math.round(s.perDay)}/day to hold`,
      max_offer_inr: s.maxOffer,
      candidates: cands.map((c) => ({ key: c.key, name: c.name.split(" ")[0], language: isLang(c.language) ? LANGS[c.language].name : "English", type: c.kind === "LEAD" ? `lead (${c.stage})` : "service customer", signals: c.signals })),
    }, null, 1),
    schema: Ranking,
    effort: "low",
    maxTokens: 6000,
  });
  const byKey = new Map(cands.map((c) => [c.key, c]));
  const matches: Match[] = r.matches.filter((m) => byKey.has(m.key)).slice(0, 5).map((m) => {
    const c = byKey.get(m.key)!;
    return { ...c, fit: m.fit, offer: Math.max(0, Math.min(m.offer_inr, s.maxOffer)), opener: c.language === "en" ? m.opener_en : m.opener_local };
  });
  return { summary: r.summary, matches };
}
export type Match = Candidate & { fit: string; offer: number; opener: string };

/** Turn a match into pipeline work: revive/attach the lead or create a new one, log the outreach. */
export function claimMatch(stockId: string, m: Pick<Match, "kind" | "leadId" | "customerId" | "fit" | "offer" | "opener" | "language">) {
  const s = stockWithAging(stockId)!;
  let leadId = m.leadId;
  if (leadId) {
    run("UPDATE leads SET stage = 'CONTACTED', stock_vehicle_id = ?, lost_reason = NULL, temperature = 'HOT', updated_at = ? WHERE id = ?", stockId, nowIso(), leadId);
  } else {
    const sales = all<{ id: string; languages: string; skills: string }>("SELECT id, languages, skills FROM staff WHERE role = 'SALES' AND active = 1");
    const sp = [...sales].sort((a, b) => Number(parseJson<string[]>(b.languages, []).includes(m.language)) - Number(parseJson<string[]>(a.languages, []).includes(m.language)))[0];
    leadId = newId();
    insert("leads", {
      id: leadId, customer_id: m.customerId, stock_vehicle_id: stockId, assigned_to: sp?.id ?? null, source: "MATCHMAKING", stage: "CONTACTED", temperature: "HOT",
      interest: { vehicleType: s.vehicle_type, fuel: s.fuel_type, model: s.model, colors: [s.color] }, budget: s.price, notes: m.fit, created_at: nowIso(), updated_at: nowIso(),
    });
  }
  insert("interactions", { id: newId(), lead_id: leadId, type: "WHATSAPP", content: `${m.opener}${m.offer ? ` (offer up to ${inr(m.offer)})` : ""}`, created_at: nowIso() });
  return leadId;
}
