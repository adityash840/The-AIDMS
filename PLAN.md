# AiDMS: AI Dealer Management System for two-wheelers

Solo, 12-hour hackathon build. Multi-brand dealer group (Bajaj · TVS · Yamaha · Ola Electric), Pune.

**Pitch:** *"AiDMS turns every service visit into trust, and every unsold bike into a sale."*

## Features (priority order: never cut 1–3)

| # | Feature | Pillar |
|---|---|---|
| 1 | **Smart inspection → customer approval → auto job card.** The mechanic taps the 3D bike or speaks; the AI ranks findings by criticality; the customer gets a link with ranked repairs, coverage badges (free/paid/warranty) and accessory picks; approval creates the job card | Service (hero) |
| 2 | **Transparent quote.** Per line: part no., OEM list price, labour hours × rate vs OEM standard time, tax, coverage deductions, genuine/aftermarket toggle, fair-price badge, "no surprise" price lock, versioned quotes with diff, PDF | Service |
| 3 | **Dispute a bad quote.** The customer flags a line (price high / not needed / didn't ask / unclear); the AI triages it against evidence (list price, std time, service history, mechanic notes) and the manager resolves it in one click (revise → v2 with diff). SLA timer, OEM escalation, advisor trust score. Pre-send fairness check catches bad quotes early | Service |
| 4 | **3D bike** (react-three-fiber) with pulsing severity hotspots, linked to quote lines; 2D SVG fallback | UI |
| 5 | Warranty claim writer (3C: Complaint → Cause → Correction) + rejection-risk check | OEM |
| 6 | Service-to-sales bridge: old bike + big bill → **petrol-to-EV savings calculator** → lead | Bridge |
| 7 | Aging-cost meter: ₹/day per bike (floor-plan interest + depreciation), lot burn, what-if slider | Sales |
| 8 | Reverse matchmaking: aging bike → matching lost/cold leads + drafted WhatsApp | Sales |
| 9 | Voice-to-CRM (Web Speech API, Hinglish) for salespeople and mechanics | Sales |

**Golden rule:** code does the maths, prices and rules. The LLM only understands, suggests and writes.

**Cut order if behind:** what-if slider → visit Q&A chat → 3D fly-to/X-ray → advisor trust score → matchmaking messages → AI accessory picks.

## Demo story: Rahul's 6-year-old Pulsar (`visit_rahul`, token `rahul-demo`)
1. Mechanic taps the 3D Pulsar and speaks: chain slack, worn sprocket, front pads low, fork seal leak, rear tyre cracked.
2. Fairness check flags excess labour; the advisor fixes it and sends.
3. Rahul's phone: 3D bike with red hotspots, health 54, Hindi toggle, transparent lines.
4. He disputes "Engine flush ₹450"; the AI rules it valid (no evidence) → v2 with diff. *(An air filter was replaced 50 days ago, so the fairness check flags it as recently done if quoted.)*
5. Approve → hotspots turn green → job card.
6. EV bridge: 1,200 km/month → ~₹2,500/month saved → lead.
7. Red Ola S1 X, 68 days in stock → *Find buyers* → Rahul + 4 lost "wanted red EV" leads.
8. Voice CRM: "Rahul test-riding the red Ola on Sunday."
9. OEM: Priya's in-warranty Apache fork seal (`visit_priya`) → 3C claim.

## Timeline
| Time | Build |
|---|---|
| 0:00–0:45 | ✅ (prepped) scaffold, schema, seed, shell |
| 0:45–1:30 | Inventory + aging meter |
| 1:30–4:00 | Inspection → `analyseInspection` → quote engine → approval page → job card |
| 4:00–5:30 | 3D viewer (2D fallback first) + hotspots ↔ quote lines |
| 5:30–6:30 | Disputes + AI triage + v2 diff + fairness check |
| 6:30–7:00 | Warranty claim writer |
| 7:00–7:30 | Service-to-sales EV bridge |
| 7:30–8:30 | Voice-to-CRM |
| 8:30–9:15 | Reverse matchmaking |
| 9:15–10:15 | Polish, accessory picks |
| 10:15–11:00 | Freeze, fallbacks, demo data |
| 11:00–12:00 | Backup video, rehearse |

## Pre-hackathon prep checklist
- [ ] Download GLBs from Sketchfab (free login) into `public/models/<id>.glb`: `pulsar135ls`, `pulsar150`, `apache180`, `jupiter`, `ola_s1_red` (+ `fz16`, `r3`, `avenger`, `ola_s1_white`, `ola_s1_black` optional). Links are in the `model3d` table / `scripts/seed.ts`.
- [ ] Compress: `npx @gltf-transform/cli optimize in.glb public/models/<id>.glb --compress draco --texture-compress webp`
- [ ] LLM key: exact model name, tool calling, JSON output, vision, rate limits → `.env.local`
- [ ] Stock photos of worn parts (brake pad, chain/sprocket, cracked tyre, fork seal leak) → `public/photos/`
- [ ] 5-slide pitch skeleton

## Tech notes (read before coding)
- **Next.js 16.5 with `cacheComponents`.** DB reads are synchronous (`node:sqlite`), so every Server Component that reads the DB must `await connection()` and sit inside `<Suspense>`. `PageShell` (`components/layout/page-shell.tsx`) provides the boundary and skeleton. Docs: `node_modules/next/dist/docs/`.
- **DB:** built-in `node:sqlite` (no Prisma or native build). `lib/db.ts` → `all/get/run/insert/tx/parseJson/settingNum`. Schema: `db/schema.sql`. Reset: `npm run db:seed`.
- **UI:** shadcn `base-nova` style = **Base UI**, not Radix. Use the `render={<Link href=… />}` prop instead of `asChild`.
- **3D:** `three` + `@react-three/fiber` v9 + `drei` v10 (React 19). Hotspots: `model3d.hotspots` JSON, placed with the click-to-place tool on `/models`.
- **AI:** Vercel AI SDK v7 (`ai`). Provider package TBD. Cache results in the `ai_cache` table; keep canned fallbacks for the demo prompts.
- **Credits:** every 3D model is CC-BY; show `model3d.credit` on a credits page/footer. Footer disclaimer: *"Demo project, not affiliated with any OEM."*
