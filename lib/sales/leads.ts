import { z } from "zod";
import { all, get, insert, newId, nowIso, parseJson, run, setting, settingNum, tx } from "@/lib/db";
import { aging } from "@/lib/aging";
import { inr } from "@/lib/format";
import { LANGS, isLang, type Lang } from "@/lib/i18n";
import { structured } from "@/lib/llm";

export const STAGES = ["NEW", "CONTACTED", "TEST_RIDE", "NEGOTIATION", "WON", "LOST"] as const;
export type Stage = (typeof STAGES)[number];

export type Interest = { vehicleType?: string; fuel?: string; brands?: string[]; model?: string; colors?: string[]; usage?: string; monthlyKm?: number; tradeIn?: { model?: string | null; year?: number | null; km?: number | null } | null };

// ---------------------------------------------------------------- pipeline basics

export function moveStage(leadId: string, stage: Stage, lostReason?: string) {
  const l = get<{ stage: string }>("SELECT stage FROM leads WHERE id = ?", leadId);
  if (!l || l.stage === stage) return;
  run("UPDATE leads SET stage = ?, lost_reason = ?, updated_at = ? WHERE id = ?", stage, stage === "LOST" ? lostReason ?? "Not specified" : null, nowIso(), leadId);
  logInteraction(leadId, "NOTE", `Stage: ${l.stage.replace("_", " ").toLowerCase()} → ${stage.replace("_", " ").toLowerCase()}${stage === "LOST" && lostReason ? ` (${lostReason})` : ""}`);
}

export function logInteraction(leadId: string, type: "CALL" | "WHATSAPP" | "VISIT" | "NOTE" | "VOICE", content: string) {
  insert("interactions", { id: newId(), lead_id: leadId, type, content: content.trim(), created_at: nowIso() });
  run("UPDATE leads SET updated_at = ? WHERE id = ?", nowIso(), leadId);
}

export function bookTestRide(leadId: string, whenIso: string, stockId: string | null) {
  const l = get<{ customer_id: string; assigned_to: string | null; stage: string }>("SELECT customer_id, assigned_to, stage FROM leads WHERE id = ?", leadId);
  if (!l) throw new Error("Lead not found");
  insert("appointments", { id: newId(), customer_id: l.customer_id, lead_id: leadId, type: "TEST_RIDE", staff_id: l.assigned_to, stock_vehicle_id: stockId, scheduled_at: whenIso, notes: "Test ride", status: "SCHEDULED" });
  if (["NEW", "CONTACTED"].includes(l.stage)) run("UPDATE leads SET stage = 'TEST_RIDE' WHERE id = ?", leadId);
  const bike = stockId ? get<{ model: string; color: string }>("SELECT model, color FROM stock_vehicles WHERE id = ?", stockId) : undefined;
  logInteraction(leadId, "NOTE", `Test ride booked for ${new Date(whenIso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${bike ? ` on ${bike.model} (${bike.color})` : ""}`);
}

/** In-stock bikes that fit an interest; oldest first so sales also clears aging stock. */
export function matchingStock(it: Interest, limit = 3) {
  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };
  const rows = all<{ id: string; brand: string; model: string; color: string; price: number; cost: number; arrived_at: string; vehicle_type: string; fuel_type: string }>(
    "SELECT id, brand, model, color, price, cost, arrived_at, vehicle_type, fuel_type FROM stock_vehicles WHERE status = 'IN_STOCK'"
  );
  return rows
    .filter((s) => (it.model ? s.model === it.model : (!it.vehicleType || s.vehicle_type === it.vehicleType) && (!it.fuel || s.fuel_type === it.fuel)))
    .map((s) => ({ ...s, days: aging(s, rates).days, colorMatch: (it.colors ?? []).some((c) => s.color.toLowerCase().includes(c.toLowerCase())) }))
    .sort((a, b) => Number(b.colorMatch) - Number(a.colorMatch) || b.days - a.days)
    .slice(0, limit);
}

// ---------------------------------------------------------------- AI lead scoring

const LeadReview = z.object({
  score: z.number().int().min(0).max(100),
  temperature: z.enum(["HOT", "WARM", "COLD"]),
  summary: z.string().describe("2 sentences: where this lead stands and what they care about"),
  next_action: z.string().describe("one concrete next step for the salesperson, with timing"),
  message_en: z.string().describe("short WhatsApp follow-up in English, personal, no pressure"),
  message_local: z.string().describe("same message in the customer's language"),
});

export async function scoreLead(leadId: string) {
  const l = get<{ id: string; stage: string; source: string; budget: number | null; interest: string; notes: string | null; lost_reason: string | null; created_at: string; updated_at: string; name: string; language: string; persona: string | null; sp: string | null }>(
    `SELECT l.id, l.stage, l.source, l.budget, l.interest, l.notes, l.lost_reason, l.created_at, l.updated_at, c.name, c.language, c.persona, s.name AS sp
     FROM leads l JOIN customers c ON c.id = l.customer_id LEFT JOIN staff s ON s.id = l.assigned_to WHERE l.id = ?`, leadId
  );
  if (!l) throw new Error("Lead not found");
  const it = parseJson<Interest>(l.interest, {});
  const history = all<{ type: string; content: string; created_at: string }>("SELECT type, content, created_at FROM interactions WHERE lead_id = ? ORDER BY created_at", leadId);
  const stock = matchingStock(it);
  const rides = all<{ scheduled_at: string; status: string }>("SELECT scheduled_at, status FROM appointments WHERE lead_id = ?", leadId);
  const days = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  const r = await structured({
    system: `You are a seasoned two-wheeler sales manager in India coaching a salesperson. Score the lead's likelihood to buy within 30 days (0-100) from the facts only, and suggest the single best next action. Be specific and honest; do not invent offers or prices.`,
    prompt: JSON.stringify({
      today: new Date().toDateString(), customer: l.name.split(" ")[0], persona: l.persona, language: isLang(l.language) ? LANGS[l.language].name : "English",
      stage: l.stage, source: l.source, lost_reason: l.lost_reason, budget: l.budget ? inr(l.budget) : null, interest: it, notes: l.notes,
      days_since_created: days(l.created_at), days_since_last_activity: days(l.updated_at), salesperson: l.sp,
      timeline: history.map((h) => `${h.created_at.slice(0, 10)} ${h.type}: ${h.content}`), test_rides: rides,
      matching_stock_now: stock.map((s) => `${s.model} ${s.color} ${inr(s.price)} (${s.days} days on lot)`),
    }, null, 1),
    schema: LeadReview,
    effort: "low",
    maxTokens: 3000,
  });
  run("UPDATE leads SET score = ?, temperature = ?, ai_summary = ?, next_action = ? WHERE id = ?", r.score, r.temperature, r.summary, r.next_action, leadId);
  return { ...r, message: l.language === "en" ? r.message_en : r.message_local };
}

// ---------------------------------------------------------------- voice-to-CRM

export const VoiceLead = z.object({
  customer_name: z.string().nullable().describe("full name if said"),
  phone: z.string().nullable().describe("10-digit Indian mobile, digits only, if said"),
  language: z.enum(["en", "hi", "mr"]).describe("customer's likely preferred language (from what was said, else the language of the note)"),
  vehicle_type: z.enum(["MOTORCYCLE", "SCOOTER", "EV_SCOOTER"]).nullable(),
  fuel: z.enum(["PETROL", "ELECTRIC"]).nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable().describe("exact model name from the catalogue list, or null"),
  colors: z.array(z.string()).describe("preferred colours, catalogue spelling where possible"),
  budget_inr: z.number().int().nullable(),
  usage: z.string().nullable().describe("e.g. office commute, college, delivery, family"),
  monthly_km: z.number().int().nullable(),
  trade_in: z.object({ model: z.string().nullable(), year: z.number().int().nullable(), km: z.number().int().nullable() }).nullable(),
  next_step: z.enum(["TEST_RIDE", "CALL_BACK", "SHOWROOM_VISIT", "NONE"]),
  next_step_at: z.string().nullable().describe("local date-time 'YYYY-MM-DDTHH:mm' resolved from phrases like 'Saturday 11 baje' relative to today"),
  temperature: z.enum(["HOT", "WARM", "COLD"]),
  notes: z.string().describe("clean 1-2 sentence summary for the CRM, in English"),
});
export type VoiceLeadT = z.infer<typeof VoiceLead>;

export async function extractVoiceLead(transcript: string) {
  const catalogue = all<{ brand: string; model: string; vehicle_type: string; fuel_type: string; colors: string }>(
    "SELECT brand, model, vehicle_type, fuel_type, GROUP_CONCAT(DISTINCT color) AS colors FROM stock_vehicles GROUP BY brand, model"
  );
  const now = new Date();
  const lead = await structured({
    system: `You turn a salesperson's spoken note (English, Hindi, Marathi or a mix, possibly with speech-recognition errors) into a clean CRM record for an Indian two-wheeler dealership.
Only fill what was actually said; use null when unknown. Map bikes to the exact catalogue model names.
Hindi/Marathi filler and time words are never part of a name: abhi (just now), kal (tomorrow/yesterday), aaj (today), bhai, ji, sir, madam, saheb, ek, wo, ye. "Abhi Ramesh Jadhav aaye the" means the customer is "Ramesh Jadhav". Resolve relative dates ("kal", "Saturday", "next week") against today's date and time in India.`,
    prompt: JSON.stringify({
      now_ist: now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
      catalogue: catalogue.map((c) => ({ brand: c.brand, model: c.model, type: c.vehicle_type, fuel: c.fuel_type, colors: c.colors.split(",") })),
      transcript,
    }, null, 1),
    schema: VoiceLead,
    effort: "low",
    maxTokens: 3000,
    cache: false,
  });
  return { lead, ...lookups(lead) };
}

/** Existing-customer match + bikes to suggest for the test ride (all code). */
export function lookups(v: VoiceLeadT) {
  const digits = (v.phone ?? "").replace(/\D/g, "").slice(-10);
  const existing =
    (digits.length === 10 ? get<{ id: string; name: string; phone: string }>("SELECT id, name, phone FROM customers WHERE phone = ?", digits) : undefined) ??
    (v.customer_name ? get<{ id: string; name: string; phone: string }>("SELECT id, name, phone FROM customers WHERE lower(name) = lower(?)", v.customer_name.trim()) : undefined) ??
    null;
  const stock = matchingStock({ vehicleType: v.vehicle_type ?? undefined, fuel: v.fuel ?? undefined, model: v.model ?? undefined, colors: v.colors });
  return { existing, stock: stock.map((s) => ({ id: s.id, label: `${s.brand} ${s.model} · ${s.color}`, price: s.price, days: s.days })) };
}

/** Save the reviewed voice capture: customer (new or existing) → lead → optional test ride → interaction with the transcript. */
export function saveVoiceLead(input: { lead: VoiceLeadT; transcript: string; staffId: string; existingCustomerId: string | null; stockId: string | null }) {
  const { lead: v } = input;
  return tx(() => {
    let customerId = input.existingCustomerId;
    if (!customerId) {
      customerId = newId();
      insert("customers", {
        id: customerId, name: v.customer_name?.trim() || "Walk-in customer", phone: (v.phone ?? "").replace(/\D/g, "").slice(-10) || "0000000000",
        city: setting("dealer_city") ?? null, language: v.language as Lang, persona: null, created_at: nowIso(),
      });
    }
    const leadId = newId();
    const interest: Interest = {
      vehicleType: v.vehicle_type ?? undefined, fuel: v.fuel ?? undefined, brands: v.brand ? [v.brand] : undefined, model: v.model ?? undefined,
      colors: v.colors, usage: v.usage ?? undefined, monthlyKm: v.monthly_km ?? undefined, tradeIn: v.trade_in,
    };
    insert("leads", {
      id: leadId, customer_id: customerId, stock_vehicle_id: input.stockId, assigned_to: input.staffId, interest, budget: v.budget_inr, source: "VOICE",
      stage: v.next_step === "TEST_RIDE" ? "TEST_RIDE" : "NEW", temperature: v.temperature, notes: v.notes, created_at: nowIso(), updated_at: nowIso(),
    });
    insert("interactions", { id: newId(), lead_id: leadId, type: "VOICE", content: input.transcript, created_at: nowIso() });
    if (v.next_step === "TEST_RIDE" && v.next_step_at) {
      // next_step_at is IST wall-clock time
      const when = new Date(`${v.next_step_at.slice(0, 16)}:00+05:30`);
      if (!Number.isNaN(when.getTime())) bookTestRide(leadId, when.toISOString(), input.stockId);
    } else if (v.next_step !== "NONE") {
      insert("tasks", {
        id: newId(), assignee_id: input.staffId, title: `${v.next_step === "CALL_BACK" ? "Call back" : "Showroom visit"}: ${v.customer_name ?? "new lead"}`, detail: v.notes,
        type: "FOLLOW_UP", related_type: "lead", related_id: leadId, priority: v.temperature === "HOT" ? "HIGH" : "MEDIUM", status: "OPEN",
        due_at: v.next_step_at ? new Date(`${v.next_step_at.slice(0, 16)}:00+05:30`).toISOString() : null, created_by: "user", created_at: nowIso(),
      });
    }
    return leadId;
  });
}
