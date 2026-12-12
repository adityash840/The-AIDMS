/**
 * Prints what the two agents would propose right now (rule layer only, no LLM).
 *   npm run agents:dry
 */
import { computeCoordinatorSignals } from "../lib/agents/coordinator-signals";
import { computeStockSignals } from "../lib/agents/stock-signals";

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

console.log("\n=== Floor coordinator (sales ↔ service) ===");
for (const s of computeCoordinatorSignals()) {
  console.log(`[${s.priority}] ${s.taskType.padEnd(15)} → ${s.assigneeName.padEnd(16)} ${s.title}`);
  console.log(`         ${s.reason}`);
}

const { drafts, skus, parts } = computeStockSignals();
console.log("\n=== OEM stock agent ===");
for (const d of drafts) {
  console.log(`\n${d.brand}: lead time ${d.leadTimeDays}d · floor plan ${inr(d.floorPlanUsed)} / ${inr(d.floorPlanLimit)} · PO total ${inr(d.total)}`);
  if (d.scheme) console.log(`  scheme: ${d.scheme}`);
  for (const l of d.lines) console.log(`  + ${l.qty} × ${l.model} ${l.color}  (${l.reason})`);
  for (const n of d.notes) console.log(`  ! ${n}`);
}
const flagged = skus.filter((s) => s.flags.length);
console.log(`\nFlags: ${flagged.map((s) => `${s.model} ${s.color} [${s.flags.join(",")}]`).join(" | ")}`);
console.log(`\nParts to reorder (${parts.length}): ${parts.map((p) => `${p.name} ×${p.qty}`).join(", ")}`);
