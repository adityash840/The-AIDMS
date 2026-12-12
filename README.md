# AiDMS: an AI dealer management system for two-wheeler dealers

> Turns every service visit into trust, and every unsold bike into a sale.

Built solo in a 12-hour hackathon for a multi-brand two-wheeler dealer group (Bajaj, TVS, Yamaha, Ola Electric) in Pune. Demo project, not affiliated with any manufacturer.

## The problem

- **Service quotes feel like a black box.** Customers can't tell whether a repair is needed or fairly priced, so they argue, haggle or leave.
- **Unsold bikes quietly eat the margin.** Dealers pay for stock up front, mostly with borrowed money, and make about 3–5% per bike. FADA puts the holding cost at about 2% of the price for two unsold months.
- **Staff time goes to paperwork:** warranty claims, CRM notes, chasing approvals, in Marathi, Hindi and English.

## What it does

**Service: the main flow**
1. The mechanic marks each system and speaks or types notes (Hinglish is fine). Claude ranks the problems by criticality, picks parts from the catalogue and writes explanations for the customer.
2. Code prices the quote from OEM list prices and standard labour times, then runs a fairness check (above list price, above standard time, same part replaced recently) before anything reaches the customer. The advisor can edit any line.
3. One click sends it by WhatsApp, SMS or link. The customer's page opens in their language with a 3D model of their bike, a health score and every charge explained. They approve, decline, or question a charge.
4. A questioned charge goes to the service manager with Claude's evidence-based verdict and a drafted reply. Approval creates the job card.

**Sales and stock**
- **Inventory** shows what each unsold bike costs per day, and warns before 1 January when unsold stock becomes "last year's" (the RC shows the year of manufacture).
- **Find buyers:** instead of waiting for a buyer, the bike looks for one. Code shortlists leads and caps any discount; Claude ranks them and writes a personal opening message in their language.
- **Voice-to-CRM:** speak a walk-in's details and Claude fills the lead. An AI coach scores each lead and suggests the next step.
- **Delivery tracker** for customers, from booking to HSRP number-plate fitment.

**Agents (they propose, people approve)**
- **Floor coordinator:** spots what sales and service staff should do now (deliveries, plate fitments, unassigned bikes and leads).
- **OEM stock agent:** code drafts purchase orders from sales speed, lead times, festivals, credit limits and minimum order quantities. Claude reviews them like an owner spending their own money, and may only reduce quantities.

**Also:** a warranty claim writer (complaint, cause, correction) with a rule-based rejection-risk check, and a dashboard with an AI morning briefing.

## AI suggests, code decides

| Claude | Code or a person |
|---|---|
| Reads inspection notes, ranks problems, writes customer explanations | Prices from the catalogue; safety items never ranked below "Fix now" |
| Translates into Marathi/Hindi, picks accessories | Fairness check on every quote line |
| Judges a disputed charge against the evidence, drafts the reply | The service manager resolves it |
| Ranks likely buyers, writes the opening message | Shortlist and the discount cap |
| Reviews purchase orders, writes the reasoning | Ordering maths; cannot raise quantities; a person approves |
| Writes warranty claims, CRM records, the morning briefing | Rejection-risk rules, all numbers on the dashboard |

## Run it

Needs Node.js 22.13 or later (it uses Node's built-in SQLite; tested on Node 24).

```bash
git clone https://github.com/adityash840/The-AIDMS.git
cd The-AIDMS
npm ci
cp .env.example .env.local     # then add your ANTHROPIC_API_KEY
npm run db:seed                # demo data in data/aidms.db
npm run build && npm start     # http://localhost:3000
```

- `npm run dev` works too.
- Reset the demo data at any time with `npm run db:seed`. On Windows, stop the app first (the database file is locked while it runs).
- No API key? The app still runs: the dashboard asks for the key instead of showing the AI briefing, the agents run in rules-only mode, and AI buttons show an error.
- The model is set with `LLM_MODEL` (default `claude-haiku-5-5`, the fastest).

## Demo path

| Step | Page |
|---|---|
| Inspect Rahul's Pulsar, fix the flagged price, send the quote | `/service/visit_rahul` |
| Rahul's approval page (opens in Marathi) | `/approve/rahul-demo` |
| The questioned charge, with Claude's verdict | `/disputes` |
| Red Ola S1 X on the lot for 68 days, then Find buyers | `/inventory` |
| Run the agents | `/agents` |
| Write a warranty claim | `/warranty` |
| A customer's delivery tracker with HSRP | `/track/meera-demo` |

## Code map

| File | What it does |
|---|---|
| `lib/llm.ts` | The one Claude wrapper: structured output with Zod schemas, result cache, usage log |
| `lib/service/analyse.ts` | Inspection to ranked findings (fast core call), then translations and accessory picks in the background |
| `lib/service/quote.ts` | Quote engine and fairness check (no AI) |
| `lib/service/quote-edit.ts` | Advisor edits, quote versions and the "what changed" list |
| `lib/service/disputes.ts` | Dispute triage by Claude, resolution by the manager |
| `lib/service/warranty.ts` | Warranty claim writer and rejection-risk rules |
| `lib/sales/matchmaking.ts` | Find buyers: code shortlist and discount cap, Claude ranking and openers |
| `lib/sales/leads.ts` | Voice-to-CRM and the lead coach |
| `lib/agents/stock-signals.ts`, `lib/agents/run.ts` | Stock agent: ordering maths, then Claude's review with limits enforced in code |
| `lib/agents/coordinator-signals.ts` | Signals for the floor coordinator |
| `lib/aging.ts` | Holding cost per day and the year-change warning |
| `components/approve/approval-app.tsx` | The customer's approval page |
| `db/schema.sql`, `scripts/seed.ts` | Data model and demo data |

## Built with

Next.js 16, React 19, Tailwind CSS with shadcn/ui, Node's built-in SQLite, the Anthropic TypeScript SDK, Zod, three.js with React Three Fiber.

3D bike models are licensed CC BY 4.0 and credited on the customer page.
