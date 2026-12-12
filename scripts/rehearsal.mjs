/**
 * Full click-through rehearsal of the demo script (PLAN.md), driving the local Chrome.
 *
 *   npm run db:seed && npm run build && npx next start -p 3123   (in another terminal)
 *   npm run rehearse                                             (BASE=http://localhost:3123)
 *
 * Uses real clicks, server actions and Claude calls. Saves numbered screenshots and a
 * report (timings, failures, console + server errors) to .rehearsal/.
 * Voice input is exercised through the text box (the microphone can't be automated).
 */
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE ?? "http://localhost:3123";
const OUT = path.join(process.cwd(), ".rehearsal");
const CHROME = process.env.CHROME ?? [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => fs.existsSync(p));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const db = new DatabaseSync(path.join(process.cwd(), "data", "aidms.db"), { readOnly: true });
const q1 = (sql, ...a) => db.prepare(sql).get(...a);

const report = { steps: [], consoleErrors: [], serverErrors: [], started: new Date().toISOString() };
let shot = 0;

const browser = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADED ? false : true });
const desk = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
for (const ctx of [desk, phone]) {
  ctx.on("page", watch);
}
const page = await desk.newPage();
const mobile = await phone.newPage();
watch(page); watch(mobile);

function watch(p) {
  if (p.__watched) return;
  p.__watched = true;
  p.on("console", (m) => { if (m.type() === "error") report.consoleErrors.push(`${p.url()} :: ${m.text().slice(0, 300)}`); });
  p.on("pageerror", (e) => report.consoleErrors.push(`${p.url()} :: PAGEERROR ${e.message.slice(0, 300)}`));
  p.on("response", (r) => { if (r.status() >= 500) report.serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  p.on("dialog", (d) => d.accept());
}

async function snap(p, name) {
  shot++;
  const f = path.join(OUT, `${String(shot).padStart(2, "0")}-${name}.png`);
  await p.screenshot({ path: f, fullPage: true });
  return path.basename(f);
}

async function step(name, fn, p = page) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  try {
    const note = await fn();
    const s = await snap(p, name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40));
    report.steps.push({ name, ok: true, ms: Date.now() - t0, note: note ?? "", shot: s });
    console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)}s)${note ? ` — ${note}` : ""}`);
  } catch (e) {
    let s = "";
    try { s = await snap(p, `FAIL-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 34)}`); } catch {}
    report.steps.push({ name, ok: false, ms: Date.now() - t0, error: String(e.message ?? e).split("\n")[0], shot: s });
    console.log(`FAILED — ${String(e.message ?? e).split("\n")[0]}`);
  }
}

const AI = 150_000; // generous timeout for Claude-backed steps
const toast = (p, text) => p.locator("[data-sonner-toast]", { hasText: text }).first().waitFor({ timeout: AI });

// ---------------------------------------------------------------- 1. dashboard
await step("Dashboard + AI briefing", async () => {
  await page.goto(BASE);
  await page.getByText("Needs your attention").waitFor();
  await page.locator("ol li a").first().waitFor({ timeout: AI }); // briefing bullets streamed in
  return (await page.locator("p.text-base.font-medium").first().textContent())?.slice(0, 120);
});

// ---------------------------------------------------------------- 2. inspection
await step("Service bay board", async () => {
  await page.goto(`${BASE}/service`);
  await page.getByText("MH12 RD 4521").waitFor();
});

await step("Rahul inspection + Analyse with AI", async () => {
  await page.getByText("MH12 RD 4521").click();
  await page.getByText("Analyse with AI").waitFor();
  const mark = async (label, status, note) => {
    const row = page.locator("div.rounded-lg.border.p-2\\.5", { hasText: label });
    await row.getByRole("button", { name: status, exact: true }).click();
    if (note) await row.locator("input").fill(note);
  };
  await mark("Front brake", "Critical", "pads 2mm");
  await mark("Chain & sprocket", "Attn", "slack, sprocket hooked");
  await mark("Front forks", "Attn", "LH seal leaking");
  await mark("Rear tyre", "Attn", "sidewall crack");
  await mark("Clutch & throttle cables", "Attn", "clutch cable frayed");
  await mark("Engine & oil", "Attn", "oil black");
  await page.locator("#mech-notes").fill("Front pad khatam, chain sprocket kit change, fork seal leak, rear tyre crack, clutch cable frayed. Engine oil kaala hai, engine flush bhi kar do.");
  await page.getByRole("button", { name: /Analyse with AI/ }).click();
  await page.getByText("Findings, ranked by criticality").waitFor({ timeout: AI });
  const n = await page.locator("text=/Fix now|Critical|Soon|Advisory/").count();
  return `${n} severity chips`;
});

await step("Fairness check fix + send to customer", async () => {
  const fix = page.getByRole("button", { name: /Use list price|Use std time|Remove/ });
  const fixes = await fix.count();
  for (let i = 0; i < fixes; i++) { await fix.first().click(); await page.waitForTimeout(800); }
  await page.getByRole("button", { name: /Send to customer/ }).click();
  await page.getByText("Customer link").waitFor({ timeout: 30_000 });
  return `${fixes} fairness fix(es) applied`;
});

// ---------------------------------------------------------------- 3. customer phone
await step("Customer page (Marathi, phone)", async () => {
  await mobile.goto(`${BASE}/approve/rahul-demo`);
  await mobile.locator("article").first().waitFor();
  return `${await mobile.locator("article").count()} findings shown`;
}, mobile);

await step("Customer: expand breakdown (English)", async () => {
  await mobile.goto(`${BASE}/approve/rahul-demo?lang=en`);
  await mobile.getByText("See price breakdown").first().click();
  await mobile.getByText(/Fair price|Fair: within/).first().waitFor();
}, mobile);

const tyre = q1("SELECT id FROM findings WHERE visit_id = 'visit_rahul' AND hotspot_key = 'rear_tyre'");
await step("Customer disputes rear tyre", async () => {
  if (!tyre) throw new Error("no rear tyre finding");
  const card = mobile.locator(`#f-${tyre.id}`);
  await card.getByText("Question this charge").click();
  await mobile.getByText("I don't think it's needed").click();
  await mobile.locator("textarea").fill("I replaced the rear tyre just last year, why again?");
  await mobile.getByRole("button", { name: /Send to service manager/ }).click();
  await card.getByText("Under review").waitFor({ timeout: 30_000 });
}, mobile);

// ---------------------------------------------------------------- 4. manager resolves
await step("Manager: AI triage on /disputes", async () => {
  const until = Date.now() + AI;
  for (;;) {
    await page.goto(`${BASE}/disputes`);
    if (await page.getByText("Claude's review").count()) break;
    if (Date.now() > until) throw new Error("triage did not appear");
    await page.waitForTimeout(4000);
  }
  return (await page.locator("span.rounded.px-1\\.5.py-0\\.5.text-\\[11px\\].font-semibold").first().textContent()) ?? "";
});

await step("Manager: resolve & reply", async () => {
  await page.getByRole("button", { name: /Resolve & reply/ }).click();
  await page.getByText("Reply sent:").waitFor({ timeout: 30_000 });
});

// ---------------------------------------------------------------- 5. approve with safety skip
const clutch = q1("SELECT id FROM findings WHERE visit_id = 'visit_rahul' AND hotspot_key = 'controls'");
await step("Customer: skip a safety item → ack → approve", async () => {
  await mobile.goto(`${BASE}/approve/rahul-demo?lang=en`);
  await mobile.getByText("Reply from the service manager").waitFor();
  if (clutch) await mobile.locator(`#f-${clutch.id} button[aria-pressed]`).click();
  const approve = mobile.getByRole("button", { name: /Approve \d+ repair/ });
  const disabledBeforeAck = await approve.isDisabled();
  await mobile.locator("label", { hasText: "I understand the risk" }).locator("input").check();
  await approve.click();
  await mobile.getByText(/Approved\. Work has started/).first().waitFor({ timeout: 30_000 });
  return `approve disabled before ack: ${disabledBeforeAck}`;
}, mobile);

await step("Customer: EV upgrade card", async () => {
  const cta = mobile.getByRole("button", { name: "I'm interested, call me" });
  if (await cta.count()) { await cta.click(); await mobile.getByText("Our team will call you").first().waitFor({ timeout: 20_000 }); return "interest registered"; }
  return "card already in thank-you state";
}, mobile);

await step("Dealer: job card + EV pitch", async () => {
  await page.goto(`${BASE}/service/visit_rahul`);
  await page.getByText(/JC-\d{4}-\d{4}/).first().waitFor();
  await page.getByRole("button", { name: /Write pitch/ }).click();
  await page.locator("ul.list-disc li").first().waitFor({ timeout: AI });
  return (await page.getByText(/JC-\d{4}-\d{4}/).first().textContent()) ?? "";
});

// ---------------------------------------------------------------- 6. inventory + find buyers
const red = q1("SELECT id FROM stock_vehicles WHERE model = 'S1 X' AND color = 'Red' AND status = 'IN_STOCK' ORDER BY arrived_at LIMIT 1");
await step("Inventory grid + what-if", async () => {
  await page.goto(`${BASE}/inventory`);
  await page.getByText(/What if I cut prices/).waitFor();
});
await step("Red S1 X → Find buyers", async () => {
  await page.goto(`${BASE}/inventory/${red.id}`);
  await page.getByRole("button", { name: /Find buyers/ }).click();
  await page.locator("ol li").first().waitFor({ timeout: AI });
  await page.getByRole("button", { name: /Add to pipeline/ }).first().click();
  await page.getByText("In pipeline").first().waitFor({ timeout: 20_000 });
  return `${await page.locator("ol > li").count()} matches; first: ${(await page.locator("ol > li p.font-medium").first().textContent())?.replace(/^\d/, "").slice(0, 40)}`;
});

// ---------------------------------------------------------------- 7. voice-to-CRM + leads
await step("Voice capture → lead", async () => {
  await page.goto(`${BASE}/leads`);
  await page.getByRole("button", { name: /Voice capture/ }).click();
  await page.locator("textarea").fill("Abhi Ramesh Jadhav aaye the, unko Jupiter chahiye blue colour mein, budget 80 hazaar, wife ke liye office commute roz 25 km, purana 2017 Activa exchange, kal subah 11 baje test ride, number 9876543210, Marathi bolte hain.");
  await page.getByRole("button", { name: /Create lead with AI/ }).click();
  await page.getByRole("button", { name: /Save to CRM/ }).waitFor({ timeout: AI });
  const name = await page.getByRole("dialog").locator("input").first().inputValue();
  await page.getByRole("button", { name: /Save to CRM/ }).click();
  await toast(page, "Saved to CRM");
  return `extracted name: ${name}`;
});

await step("Leads board: drag a NEW card to Contacted", async () => {
  await page.goto(`${BASE}/leads`);
  await page.getByText("Drag cards between columns").waitFor();
  await page.locator("div.min-h-64 div.touch-none").first().waitFor();
  const cols = page.locator("div.min-h-64");
  const target = cols.nth(1); // Contacted
  const before = await cols.nth(1).locator("div.touch-none").count();
  const src = await page.locator("div.min-h-64").nth(0).locator("div.touch-none").first();
  if (!(await src.count())) throw new Error("no card in New");
  const a = await src.boundingBox(); const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + 30, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2, b.y + 80, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = await cols.nth(1).locator("div.touch-none").count();
  if (after <= before) throw new Error(`Contacted count ${before} → ${after}`);
  return `Contacted ${before} → ${after}`;
});

await step("Lead page: AI coach", async () => {
  const lead = q1("SELECT l.id FROM leads l JOIN customers c ON c.id = l.customer_id WHERE c.name = 'Ramesh Jadhav' ORDER BY l.created_at DESC LIMIT 1");
  await page.goto(`${BASE}/leads/${lead.id}`);
  await page.getByRole("button", { name: /Score lead/ }).click();
  await page.getByText(/Send on WhatsApp/).waitFor({ timeout: AI });
  return (await page.locator("div.grid.size-14").first().textContent()) ?? "";
});

// ---------------------------------------------------------------- 8. agents
await step("Agents: run coordinator", async () => {
  await page.goto(`${BASE}/agents`);
  await page.getByRole("button", { name: /Run now/ }).first().click();
  await toast(page, "Floor coordinator:");
  await page.waitForTimeout(1500);
  const rahul = await page.locator("div.rounded-xl.border.bg-card", { hasText: "Rahul" }).count();
  return `${await page.getByRole("button", { name: /^Approve$/ }).count()} proposals · Rahul lounge upsell: ${rahul ? "yes" : "NO"}`;
});
await step("Agents: approve all high + team board", async () => {
  const btn = page.getByRole("button", { name: /Approve all high/ });
  if (await btn.count()) { await btn.click(); await toast(page, "Approved"); }
  await page.waitForTimeout(1500);
  return `${await page.getByText("🤖", { exact: false }).count()} agent-created tasks visible`;
});
await step("Agents: run stock agent", async () => {
  await page.goto(`${BASE}/agents`);
  await page.getByRole("button", { name: /Run now/ }).nth(1).click();
  await toast(page, "OEM stock agent:");
});
await step("OEM orders: receive TVS truck → Vikram tracker", async () => {
  await page.goto(`${BASE}/purchase-orders`);
  const card = page.locator("div[data-slot=card]", { hasText: "PO-TV-2612-02" });
  await card.getByRole("button", { name: /Mark received/ }).click();
  await toast(page, "Truck received");
  await mobile.goto(`${BASE}/track/vikram-demo?lang=hi`);
  await mobile.getByText("बाइक आवंटित").waitFor();
});

// ---------------------------------------------------------------- 9. warranty
await step("Priya: inspect fork seals", async () => {
  await page.goto(`${BASE}/service/visit_priya`);
  const row = page.locator("div.rounded-lg.border.p-2\\.5", { hasText: "Front forks" });
  await row.getByRole("button", { name: "Critical", exact: true }).click();
  await row.locator("input").fill("both fork seals leaking, oil on disc");
  await page.locator("#mech-notes").fill("Fork seal dono side leak, bike 10 months old, dips on braking.");
  await page.getByRole("button", { name: /Analyse with AI/ }).click();
  await page.getByText("Findings, ranked by criticality").waitFor({ timeout: AI });
  return (await page.getByText("Customer pays").locator("..").textContent())?.replace(/\s+/g, " ").slice(0, 80);
});
await step("Warranty: write 3C claim + attach photo + submit", async () => {
  await page.getByRole("button", { name: /Warranty claim/ }).first().click();
  await page.waitForURL(/\/warranty/);
  await page.getByRole("button", { name: /Write 3C claim/ }).first().click();
  await toast(page, "3C claim written");
  const before = await page.getByText(/Rejection risk \d+%/).first().textContent();
  const attach = page.getByRole("button", { name: /Attach photo/ });
  if (await attach.count()) { await attach.first().click(); await page.waitForTimeout(1500); }
  const after = await page.getByText(/Rejection risk \d+%/).first().textContent();
  await page.getByRole("button", { name: /Submit to OEM/ }).first().click();
  await page.getByText(/Submitted to OEM portal/).first().waitFor({ timeout: 20_000 });
  return `${before} → ${after}`;
});

// ---------------------------------------------------------------- 10. tracker + leftovers
await step("Tracker: Meera HSRP (Marathi, phone)", async () => {
  await mobile.goto(`${BASE}/track/meera-demo?lang=mr`);
  await mobile.getByText("HSRP नंबर प्लेट").first().waitFor();
}, mobile);
for (const [name, url] of [["Bookings", "/bookings"], ["Catalogue", "/catalogue"], ["3D models", "/models"], ["Settings", "/settings"], ["Dashboard after the run", "/"]]) {
  await step(`Page: ${name}`, async () => { await page.goto(`${BASE}${url}`); await page.locator("h1").first().waitFor(); });
}

await browser.close();
report.finished = new Date().toISOString();
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
const failed = report.steps.filter((s) => !s.ok);
console.log(`\n${report.steps.length - failed.length}/${report.steps.length} steps passed · ${report.consoleErrors.length} console errors · ${report.serverErrors.length} server errors`);
for (const f of failed) console.log(`  ✗ ${f.name}: ${f.error} [${f.shot}]`);
for (const e of [...new Set(report.consoleErrors)].slice(0, 15)) console.log(`  console: ${e}`);
for (const e of [...new Set(report.serverErrors)].slice(0, 15)) console.log(`  server: ${e}`);
console.log(`Screenshots + report: ${OUT}`);
