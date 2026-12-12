import { z } from "zod";
import { all, get, insert, newId, nowIso, run, setting } from "@/lib/db";
import { inr } from "@/lib/format";
import { MODEL, structured } from "@/lib/llm";
import { computeCoordinatorSignals, type Signal } from "./coordinator-signals";
import { computeStockSignals } from "./stock-signals";

/**
 * Agent runs = rules compute signals → Claude reviews like a manager → proposals land
 * in the approval inbox (agent_actions). Nothing changes in the business until a human
 * approves (see execute.ts). If Claude is unavailable, rule proposals are used as-is.
 */
export type AgentName = "COORDINATOR" | "STOCK";
export type Step = { t: string; kind: "info" | "signal" | "ai" | "done" | "error"; text: string };
export type RunResult = { runId: string; summary: string; proposed: number; aiUsed: boolean };

class RunLog {
  steps: Step[] = [];
  constructor(private runId: string, private onStep?: (s: Step) => void) {}
  push(kind: Step["kind"], text: string) {
    const s = { t: nowIso(), kind, text };
    this.steps.push(s);
    this.onStep?.(s);
    run("UPDATE agent_runs SET steps = ? WHERE id = ?", JSON.stringify(this.steps), this.runId);
  }
}

function startRun(agent: AgentName, trigger: string) {
  const id = newId();
  insert("agent_runs", { id, agent, trigger, status: "RUNNING", steps: "[]", started_at: nowIso() });
  return id;
}
function finishRun(id: string, status: "DONE" | "FAILED", summary: string) {
  run("UPDATE agent_runs SET status = ?, summary = ?, finished_at = ? WHERE id = ?", status, summary, nowIso(), id);
}

/** Signal keys already handled today, so re-runs only surface new work. */
function handledKeys(agent: AgentName) {
  return new Set(
    all<{ k: string }>(
      `SELECT json_extract(payload, '$.key') AS k FROM agent_actions
       WHERE agent = ? AND (status = 'PROPOSED' OR date(created_at) = date('now'))`,
      agent
    ).map((r) => r.k)
  );
}

// ---------------------------------------------------------------- coordinator

const CoordinatorReview = z.object({
  briefing: z.string().describe("2-3 sentences for the general manager: what matters most today and why"),
  actions: z.array(
    z.object({
      key: z.string().describe("signal key copied exactly from the input"),
      priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
      title: z.string().describe("imperative, names the person, max ~80 chars"),
      reason: z.string().describe("max 2 sentences, concrete numbers, why it helps the customer or the business"),
    })
  ),
  dropped: z.array(z.object({ key: z.string(), why: z.string() })),
});

const COORDINATOR_SYSTEM = `You are the floor coordinator of a busy multi-brand two-wheeler dealership in India (Bajaj, TVS, Yamaha, Ola Electric).
A rules engine has detected hand-offs between the sales and service teams and workload problems. Review them like an experienced general manager:
- Keep what is worth doing today; drop duplicates and low-value noise (list them in "dropped" with a short reason).
- Priority: HIGH = a customer is affected today (waiting in the lounge, delivery due, bike unassigned); MEDIUM = this week; LOW = housekeeping.
- Rewrite each title and reason to be crisp and specific. Keep names, numbers and languages exactly as given.
- Use only signal keys from the input. Never invent people, customers, vehicles or numbers.
Order "actions" from most to least important.`;

export async function runCoordinator(trigger = "MANUAL", onStep?: (s: Step) => void): Promise<RunResult> {
  const runId = startRun("COORDINATOR", trigger);
  const log = new RunLog(runId, onStep);
  try {
    log.push("info", "Reading today's service bay, bookings, leads, appointments and staff workload…");
    const all_ = computeCoordinatorSignals();
    const seen = handledKeys("COORDINATOR");
    const signals = all_.filter((s) => !seen.has(s.key));
    log.push("signal", `Rules found ${all_.length} hand-off signals${seen.size ? `; ${all_.length - signals.length} already handled today` : ""}.`);
    for (const s of signals.slice(0, 6)) log.push("signal", `• [${s.taskType}] ${s.title}`);
    if (signals.length > 6) log.push("signal", `• …and ${signals.length - 6} more`);
    if (!signals.length) {
      const summary = "Nothing new to coordinate. Every hand-off from earlier runs is already in the inbox or done.";
      log.push("done", summary);
      finishRun(runId, "DONE", summary);
      return { runId, summary, proposed: 0, aiUsed: false };
    }

    let reviewed: { signal: Signal; priority: Signal["priority"]; title: string; reason: string }[];
    let briefing: string;
    let aiUsed = false;
    try {
      log.push("ai", `Asking Claude (${MODEL}) to review and prioritise like a general manager…`);
      const input = signals.map((s) => ({ key: s.key, type: s.taskType, priority: s.priority, assignee: s.assigneeName, title: s.title, reason: s.reason }));
      const review = await structured({
        system: COORDINATOR_SYSTEM,
        prompt: `Dealership: ${setting("dealer_name")}, ${setting("dealer_city")}. Today: ${new Date().toDateString()}.\n\nSignals:\n${JSON.stringify(input, null, 1)}`,
        schema: CoordinatorReview,
        effort: "medium",
      });
      const byKey = new Map(signals.map((s) => [s.key, s]));
      reviewed = review.actions
        .filter((a) => byKey.has(a.key))
        .map((a) => ({ signal: byKey.get(a.key)!, priority: a.priority, title: a.title, reason: a.reason }));
      briefing = review.briefing;
      aiUsed = true;
      log.push("ai", `Claude kept ${reviewed.length} of ${signals.length}${review.dropped.length ? ` and dropped ${review.dropped.length}` : ""}.`);
      for (const d of review.dropped.slice(0, 3)) log.push("ai", `  ✕ ${byKey.get(d.key)?.title ?? d.key}: ${d.why}`);
    } catch (e) {
      log.push("error", `Claude review unavailable (${(e as Error).message}). Using rule-based proposals.`);
      reviewed = signals.map((s) => ({ signal: s, priority: s.priority, title: s.title, reason: s.reason }));
      briefing = `${signals.length} hand-offs found by rules (AI review unavailable).`;
    }

    for (const r of reviewed) {
      const s = r.signal;
      insert("agent_actions", {
        id: newId(), run_id: runId, agent: "COORDINATOR", type: s.type, title: r.title, reason: r.reason, priority: r.priority,
        payload: { key: s.key, taskType: s.taskType, assigneeId: s.assigneeId, assigneeName: s.assigneeName, related: s.related, dueAt: s.dueAt ?? null, ...(s.payload ?? {}) },
        status: "PROPOSED", created_at: nowIso(),
      });
    }
    log.push("done", `${reviewed.length} proposals sent to the approval inbox.`);
    finishRun(runId, "DONE", briefing);
    return { runId, summary: briefing, proposed: reviewed.length, aiUsed };
  } catch (e) {
    log.push("error", (e as Error).message);
    finishRun(runId, "FAILED", (e as Error).message);
    throw e;
  }
}

// ---------------------------------------------------------------- stock

const StockReview = z.object({
  summary: z.string().describe("2-3 sentences for the owner: what to order, what not to, and why"),
  orders: z.array(
    z.object({
      brand: z.string(),
      send: z.boolean().describe("false to hold this OEM's order entirely"),
      rationale: z.string().describe("max 3 sentences; mention schemes, festivals, credit, slow movers where relevant"),
      lines: z.array(z.object({ model: z.string(), color: z.string(), qty: z.number().int(), reason: z.string() })),
    })
  ),
  parts: z.object({ send: z.boolean(), rationale: z.string() }),
});

const STOCK_SYSTEM = `You are the purchasing manager of a multi-brand two-wheeler dealership in India.
A rules engine has drafted purchase orders per OEM from sales velocity, lead times, festival uplift, unmet customer demand, waiting bookings and each OEM's inventory-funding credit limit.
Review each draft like a careful owner spending their own credit line:
- You may reduce quantities or drop lines, but never increase a quantity above the draft and never add a model/colour that is not in the draft.
- Consider OEM schemes (e.g. incentives that need a minimum volume), MOQs, upcoming festivals, slow movers and aging stock.
- Write a short, specific rationale per OEM and an overall summary. Keep numbers exactly as given.`;

export async function runStock(trigger = "MANUAL", onStep?: (s: Step) => void): Promise<RunResult> {
  const runId = startRun("STOCK", trigger);
  const log = new RunLog(runId, onStep);
  try {
    log.push("info", "Reading 120-day sales, stock on hand, in-transit orders, leads, bookings, OEM terms and festivals…");
    const { drafts, skus, parts } = computeStockSignals();
    const pendingBrands = new Set(
      all<{ b: string }>("SELECT json_extract(payload, '$.brand') AS b FROM agent_actions WHERE agent = 'STOCK' AND status = 'PROPOSED'").map((r) => r.b)
    );
    const live = drafts.filter((d) => d.lines.length && !pendingBrands.has(d.brand));
    const flagged = skus.filter((s) => s.flags.length);
    log.push("signal", `Analysed ${skus.length} model/colour SKUs; ${flagged.length} flagged (stock-outs, slow movers, order-on-booking).`);
    for (const d of drafts) log.push("signal", `• ${d.brand}: ${d.lines.reduce((n, l) => n + l.qty, 0)} units drafted (${inr(d.total)}), credit used ${inr(d.floorPlanUsed)} of ${inr(d.floorPlanLimit)}`);
    if (parts.length) log.push("signal", `• Parts: ${parts.length} items at or below reorder level`);
    if (pendingBrands.size) log.push("info", `Skipping ${[...pendingBrands].join(", ")}: an order is already awaiting approval.`);

    type Line = { model: string; variant: string; color: string; qty: number; unitCost: number; reason: string };
    let orders: { brand: string; rationale: string; lines: Line[] }[] = live.map((d) => ({ brand: d.brand, rationale: d.notes.join(" "), lines: d.lines }));
    let partsOk = parts.length > 0 && !pendingBrands.has("PARTS");
    let partsRationale = `${parts.length} parts at or below reorder level.`;
    let summary = `Rule-based drafts for ${orders.length} OEM(s).`;
    let aiUsed = false;

    if (live.length || partsOk) {
      try {
        log.push("ai", `Asking Claude (${MODEL}) to review the drafts like a careful owner…`);
        const input = {
          drafts: live.map((d) => ({ brand: d.brand, leadTimeDays: d.leadTimeDays, moq: d.moq, scheme: d.scheme, creditLimit: { used: d.floorPlanUsed, limit: d.floorPlanLimit }, notes: d.notes, lines: d.lines.map((l) => ({ model: l.model, color: l.color, qty: l.qty, unitCost: l.unitCost, why: l.reason })) })),
          flaggedSkus: flagged.map((s) => ({ brand: s.brand, model: s.model, color: s.color, flags: s.flags, onHand: s.onHand, inTransit: s.inTransit, oldestAgeDays: s.oldestAgeDays })),
          parts: partsOk ? parts.map((p) => ({ name: p.name, stock: p.stock, reorderLevel: p.reorderLevel, qty: p.qty })) : [],
        };
        const review = await structured({ system: STOCK_SYSTEM, prompt: `Today: ${new Date().toDateString()}\n\n${JSON.stringify(input, null, 1)}`, schema: StockReview, effort: "medium" });
        aiUsed = true;
        // Enforce the guard-rails in code: never above the draft, never new SKUs.
        orders = review.orders.filter((o) => o.send).flatMap((o) => {
          const d = live.find((x) => x.brand === o.brand);
          if (!d) return [];
          const lines = o.lines.flatMap((l) => {
            const base = d.lines.find((x) => x.model === l.model && x.color === l.color);
            const qty = base ? Math.min(Math.max(0, l.qty), base.qty) : 0;
            return base && qty > 0 ? [{ ...base, qty, reason: l.reason }] : [];
          });
          return lines.length ? [{ brand: o.brand, rationale: o.rationale, lines }] : [];
        });
        partsOk = partsOk && review.parts.send;
        partsRationale = review.parts.rationale;
        summary = review.summary;
        const held = review.orders.filter((o) => !o.send).map((o) => o.brand);
        log.push("ai", `Claude approved ${orders.length} OEM order(s)${held.length ? `, held ${held.join(", ")}` : ""}.`);
      } catch (e) {
        log.push("error", `Claude review unavailable (${(e as Error).message}). Using rule-based drafts.`);
      }
    }

    let proposed = 0;
    for (const o of orders) {
      const total = o.lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
      const units = o.lines.reduce((n, l) => n + l.qty, 0);
      insert("agent_actions", {
        id: newId(), run_id: runId, agent: "STOCK", type: "CREATE_PO", priority: units >= 5 ? "HIGH" : "MEDIUM",
        title: `Order ${units} unit${units > 1 ? "s" : ""} from ${o.brand} (${inr(total)})`, reason: o.rationale,
        payload: { key: `po:${o.brand}:${new Date().toISOString().slice(0, 10)}`, brand: o.brand, kind: "VEHICLE", lines: o.lines, total },
        status: "PROPOSED", created_at: nowIso(),
      });
      proposed++;
    }
    if (partsOk) {
      const total = parts.reduce((s, p) => s + p.qty * p.unitCost, 0);
      insert("agent_actions", {
        id: newId(), run_id: runId, agent: "STOCK", type: "CREATE_PO", priority: "MEDIUM",
        title: `Reorder ${parts.length} service parts (${inr(total)})`, reason: partsRationale,
        payload: { key: `po:PARTS:${new Date().toISOString().slice(0, 10)}`, brand: "PARTS", kind: "PARTS", lines: parts.map((p) => ({ partNo: p.partNo, name: p.name, qty: p.qty, unitCost: p.unitCost, reason: `stock ${p.stock} ≤ reorder level ${p.reorderLevel}` })), total },
        status: "PROPOSED", created_at: nowIso(),
      });
      proposed++;
    }
    if (!proposed) summary = live.length || parts.length ? summary : "No orders needed: stock covers demand through the OEM lead times.";
    log.push("done", `${proposed} purchase order${proposed === 1 ? "" : "s"} sent to the approval inbox.`);
    finishRun(runId, "DONE", summary);
    return { runId, summary, proposed, aiUsed };
  } catch (e) {
    log.push("error", (e as Error).message);
    finishRun(runId, "FAILED", (e as Error).message);
    throw e;
  }
}

export const lastRun = (agent: AgentName) =>
  get<{ id: string; status: string; summary: string | null; started_at: string; finished_at: string | null }>(
    "SELECT id, status, summary, started_at, finished_at FROM agent_runs WHERE agent = ? ORDER BY started_at DESC LIMIT 1",
    agent
  );
