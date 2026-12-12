/**
 * Times the inspection analysis shapes side by side on Rahul's visit (billed: live Claude calls).
 *   npx tsx --env-file=.env.local scripts/time-analysis.ts [runs=3]
 * Variants alternate in rotating order within each round so service-speed drift hits all equally.
 */
import fs from "node:fs";
import { all, run } from "../lib/db";
import { usageLog } from "../lib/llm";
import { analyseInspection, enrichInspection, type ChecklistEntry } from "../lib/service/analyse";

const RUNS = Number(process.argv[2] ?? 3);
const checklist: ChecklistEntry[] = [
  { key: "front_brake", status: "CRITICAL", note: "pads 2mm" }, { key: "chain", status: "ATTENTION", note: "slack, sprocket hooked" },
  { key: "forks", status: "ATTENTION", note: "LH seal leaking" }, { key: "rear_tyre", status: "ATTENTION", note: "sidewall crack" },
  { key: "controls", status: "ATTENTION", note: "clutch cable frayed" }, { key: "engine", status: "ATTENTION", note: "oil black" },
];
const notes = "Front pad khatam, chain sprocket kit change, fork seal leak, rear tyre crack, clutch cable frayed. Engine oil kaala hai, engine flush bhi kar do.";

const VARIANTS = [
  { name: "single·medium (today)", mode: "single" as const, effort: "medium" as const },
  { name: "split·medium", mode: "split" as const, effort: "medium" as const },
  { name: "split·low", mode: "split" as const, effort: "low" as const },
];
type Row = { variant: string; round: number; ms: number; input: number; output: number; findings: string[]; enrichMs?: number; enrichOut?: number };
const rows: Row[] = [];

function reset() {
  run("DELETE FROM quote_lines WHERE quote_id IN (SELECT id FROM quotes WHERE visit_id = 'visit_rahul')");
  run("DELETE FROM quotes WHERE visit_id = 'visit_rahul'");
  run("DELETE FROM findings WHERE visit_id = 'visit_rahul'");
  run("DELETE FROM ai_cache");
  run("UPDATE service_visits SET status = 'ARRIVED', health_score = NULL WHERE id = 'visit_rahul'");
}

async function main() {
for (let r = 0; r < RUNS; r++) {
  const order = VARIANTS.map((_, i) => VARIANTS[(i + r) % VARIANTS.length]);
  for (const v of order) {
    reset();
    const before = usageLog.length;
    const t0 = Date.now();
    await analyseInspection("visit_rahul", checklist, notes, { mode: v.mode, effort: v.effort, cache: false });
    const ms = Date.now() - t0;
    const u = usageLog.slice(before);
    const row: Row = {
      variant: v.name, round: r + 1, ms, input: u.reduce((s, x) => s + x.input + x.cacheRead, 0), output: u.reduce((s, x) => s + x.output, 0),
      findings: all<{ severity: string; title: string; part_nos: string }>("SELECT severity, title, part_nos FROM findings WHERE visit_id = 'visit_rahul' ORDER BY rank_score DESC")
        .map((f) => `[${f.severity}] ${f.title} ${f.part_nos}`),
    };
    if (v.name === "split·medium") {
      const b2 = usageLog.length; const t1 = Date.now();
      await enrichInspection("visit_rahul");
      row.enrichMs = Date.now() - t1;
      row.enrichOut = usageLog.slice(b2).reduce((s, x) => s + x.output, 0);
    }
    rows.push(row);
    console.log(`round ${r + 1} ${v.name.padEnd(22)} ${(ms / 1000).toFixed(1)}s  in ${row.input}  out ${row.output}${row.enrichMs ? `  | enrich ${(row.enrichMs / 1000).toFixed(1)}s out ${row.enrichOut}` : ""}`);
  }
}
reset();

const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
console.log("\nMedian per variant:");
for (const v of VARIANTS) {
  const rs = rows.filter((x) => x.variant === v.name);
  const e = rs.filter((x) => x.enrichMs);
  console.log(`  ${v.name.padEnd(22)} ${(med(rs.map((x) => x.ms)) / 1000).toFixed(1)}s  (range ${(Math.min(...rs.map((x) => x.ms)) / 1000).toFixed(1)}–${(Math.max(...rs.map((x) => x.ms)) / 1000).toFixed(1)}s)  output ${med(rs.map((x) => x.output))} tok${e.length ? `  · background translation ${(med(e.map((x) => x.enrichMs!)) / 1000).toFixed(1)}s, ${med(e.map((x) => x.enrichOut!))} tok` : ""}`);
}
fs.mkdirSync(".rehearsal", { recursive: true });
fs.writeFileSync(".rehearsal/analysis-timing.json", JSON.stringify(rows, null, 2));
console.log("\nFindings per variant (round 1):");
for (const v of VARIANTS) console.log(`  ${v.name}\n    ${rows.find((x) => x.variant === v.name && x.round === 1)?.findings.join("\n    ")}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
