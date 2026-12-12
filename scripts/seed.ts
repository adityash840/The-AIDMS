/**
 * Seeds data/aidms.db with realistic demo data for a multi-brand two-wheeler
 * dealer group (Bajaj, TVS, Yamaha, Ola Electric).
 *
 *   npm run db:seed        (wipes and recreates the database)
 *
 * Dates are relative to "now" so aging / warranty / history always look fresh.
 * Demo characters: Rahul Deshmukh (6-yr-old Pulsar, paid service + EV bridge),
 * Priya Kulkarni (in-warranty Apache, fork seal claim), red Ola S1 X aging 68 days.
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { MODEL_CATALOG, modelCredit, modelUrl } from "../lib/model-catalog";

const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), "data", "aidms.db");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) if (fs.existsSync(f)) fs.rmSync(f);

const db = new DatabaseSync(DB_PATH);
db.exec(fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"));

// ---------- helpers ----------
let seed = 20261212;
const rand = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => Math.floor(rand() * (b - a + 1)) + a;
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const id = (p: string) => `${p}_${Math.floor(rand() * 36 ** 8).toString(36).padStart(8, "0")}`;
const NOW = Date.now();
const daysAgo = (d: number, h = 10) => new Date(NOW - d * 864e5 + (h - 10) * 36e5).toISOString();
// future times land on the hour (IST wall clock) so schedules read naturally
const daysAhead = (d: number, h = 11) => { const t = new Date(NOW + d * 864e5); t.setUTCHours(h - 5, 30, 0, 0); return t.toISOString(); };
const yearsAgo = (y: number) => daysAgo(Math.round(y * 365));
const vin = (prefix: string) => prefix + Array.from({ length: 9 }, () => "ABCDEFGHJKLMNPRSTUVWXYZ0123456789"[int(0, 32)]).join("");

function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row);
  const vals = keys.map((k) => {
    const v = row[k];
    if (v === undefined || v === null) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "object") return JSON.stringify(v);
    return v as string | number;
  });
  db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...vals);
}

db.exec("BEGIN");

// ---------- settings ----------
const settings: Record<string, string | number> = {
  dealer_name: "Rideline Motors",
  dealer_city: "Pune",
  dealer_state: "Maharashtra",   // drives offered languages (lib/i18n STATE_LANGS)
  labour_rate: 400,            // INR per hour
  gst_parts: 18,               // % (configurable; verify current GST rates)
  gst_labour: 18,
  inventory_interest_rate: 11, // % per year: dealer's inventory-funding (trade advance) interest
  daily_upkeep_pct: 0.005,     // % of price per day: storage, stock insurance, upkeep (with interest ≈ 2% of price per 2 unsold months, FADA's figure)
  quote_valid_hours: 48,
  dispute_sla_mins: 30,
  std_time_tolerance: 15,      // % over OEM standard time before flagging
  recent_repeat_days: 90,      // same part replaced within N days → flag
};
for (const [key, value] of Object.entries(settings)) insert("settings", { key, value: String(value) });

// ---------- 3D models (CC-BY, Sketchfab) ----------
for (const m of MODEL_CATALOG)
  insert("model3d", {
    id: m.id, brand: m.brand, model_name: m.model_name, vehicle_type: m.vehicle_type,
    glb_path: `/models/${m.id}.glb`, hotspots: {}, credit: modelCredit(m), licence_url: modelUrl(m),
  });

// ---------- staff ----------
const staffRows = [
  { id: "stf_sachin", name: "Sachin More", role: "SALES", languages: ["mr", "hi", "en"], skills: ["finance", "commuter"] },
  { id: "stf_farah", name: "Farah Shaikh", role: "SALES", languages: ["hi", "en"], skills: ["EV", "premium"] },
  { id: "stf_ketan", name: "Ketan Jagtap", role: "SALES", languages: ["mr", "hi"], skills: ["commuter", "scooter"] },
  { id: "stf_prakash", name: "Prakash Gokhale", role: "SERVICE_ADVISOR", languages: ["mr", "hi", "en"], skills: ["warranty"] },
  { id: "stf_nisha", name: "Nisha Rao", role: "SERVICE_ADVISOR", languages: ["en", "hi", "kn"], skills: ["EV"] },
  { id: "stf_sunil", name: "Sunil Pawar", role: "MECHANIC", languages: ["mr", "hi"], skills: ["ICE", "chain-drive"], bay: "Bay 1" },
  { id: "stf_mahesh", name: "Mahesh Kadam", role: "MECHANIC", languages: ["mr"], skills: ["ICE", "PDI", "suspension"], bay: "Bay 2" },
  { id: "stf_irfan", name: "Irfan Sayyed", role: "MECHANIC", languages: ["hi", "mr"], skills: ["EV", "PDI"], bay: "Bay 3" },
  { id: "stf_ganesh", name: "Ganesh Lokhande", role: "MECHANIC", languages: ["mr"], skills: ["ICE", "scooter-CVT"], bay: "Bay 4" },
  { id: "stf_anil", name: "Anil Deshpande", role: "MANAGER", languages: ["mr", "hi", "en"], skills: ["GM"] },
  { id: "stf_rekha", name: "Rekha Bhide", role: "ACCOUNTS", languages: ["mr", "en"], skills: ["insurance", "RTO", "HSRP"] },
];
for (const s of staffRows) insert("staff", { ...s, phone: `98${int(10000000, 99999999)}` });
const SALES = staffRows.filter((s) => s.role === "SALES").map((s) => s.id);
const MECHANICS = staffRows.filter((s) => s.role === "MECHANIC").map((s) => s.id);
const ADVISORS = staffRows.filter((s) => s.role === "SERVICE_ADVISOR").map((s) => s.id);

// ---------- labour ops (OEM standard times) ----------
const labour: [string, string, string, string, number][] = [
  ["GEN-SVC", "General service (inspection, adjustments, cleaning)", "GENERAL", "*", 1.5],
  ["OIL-CHG", "Engine oil & oil filter change", "ENGINE", "*", 0.3],
  ["BRK-FPAD", "Front brake pad replacement", "BRAKES", "*", 0.5],
  ["BRK-RSHOE", "Rear brake shoe replacement", "BRAKES", "*", 0.6],
  ["BRK-FLUID", "Brake fluid replacement & bleeding", "BRAKES", "*", 0.4],
  ["TYR-F", "Front tyre replacement", "TYRES", "*", 0.5],
  ["TYR-R", "Rear tyre replacement", "TYRES", "*", 0.7],
  ["CHN-ADJ", "Chain clean, lube & adjust", "DRIVETRAIN", "MOTORCYCLE", 0.3],
  ["CHN-KIT", "Chain & sprocket kit replacement", "DRIVETRAIN", "MOTORCYCLE", 1.2],
  ["CVT-BELT", "CVT belt & roller replacement", "DRIVETRAIN", "SCOOTER", 1.0],
  ["CLU-CBL", "Clutch cable replacement", "CONTROLS", "MOTORCYCLE", 0.4],
  ["ACC-CBL", "Accelerator cable replacement", "CONTROLS", "*", 0.4],
  ["AIR-FLT", "Air filter replacement", "ENGINE", "*", 0.2],
  ["SPK-PLG", "Spark plug replacement", "ENGINE", "*", 0.2],
  ["ENG-FLUSH", "Engine flush", "ENGINE", "*", 0.4],
  ["THR-CLN", "Throttle body / carburettor cleaning", "FUEL", "*", 0.6],
  ["BAT-12V", "12V battery replacement", "ELECTRICAL", "*", 0.3],
  ["SELF-MTR", "Starter motor replacement", "ELECTRICAL", "*", 0.8],
  ["HL-REP", "Headlamp bulb / assembly replacement", "LIGHTS", "*", 0.3],
  ["IND-REP", "Indicator replacement", "LIGHTS", "*", 0.2],
  ["FRK-SEAL", "Front fork oil seal replacement (both legs)", "SUSPENSION", "*", 1.5],
  ["RSH-REP", "Rear shock absorber replacement", "SUSPENSION", "*", 0.8],
  ["EV-DIAG", "EV battery & motor diagnostics", "EV_BATTERY", "EV_SCOOTER", 0.5],
  ["EV-FW", "Firmware update", "EV_MOTOR", "EV_SCOOTER", 0.3],
  ["EV-CTRL", "Motor controller replacement", "EV_MOTOR", "EV_SCOOTER", 1.5],
  ["EV-PORT", "Charging port replacement", "EV_BATTERY", "EV_SCOOTER", 0.6],
  ["WASH", "Wash & polish", "BODY", "*", 0.5],
];
for (const [code, name, system, vehicle_type, std_hrs] of labour) insert("labour_ops", { code, name, system, vehicle_type, std_hrs });

// ---------- parts catalogue ----------
// [part_no, name, system, brand, vehicle_type, labour_code, oem_list_price, price, aftermarket_price]
const parts: [string, string, string, string, string, string | null, number, number, number | null][] = [
  ["BJ-BP-F01", "Front brake pad set (Bajaj)", "BRAKES", "Bajaj", "*", "BRK-FPAD", 650, 650, 420],
  ["TV-BP-F01", "Front brake pad set (TVS)", "BRAKES", "TVS", "*", "BRK-FPAD", 610, 610, 400],
  ["YM-BP-F01", "Front brake pad set (Yamaha)", "BRAKES", "Yamaha", "*", "BRK-FPAD", 720, 720, 460],
  ["OL-BP-F01", "Front brake pad set (Ola)", "BRAKES", "Ola Electric", "EV_SCOOTER", "BRK-FPAD", 700, 700, null],
  ["GN-BS-R01", "Rear brake shoe set", "BRAKES", "*", "*", "BRK-RSHOE", 380, 380, 250],
  ["GN-BF-D4", "Brake fluid DOT 4 (250 ml)", "BRAKES", "*", "*", "BRK-FLUID", 220, 220, 160],
  ["GN-TY-F17", "Front tyre 90/90-17 tubeless", "TYRES", "*", "MOTORCYCLE", "TYR-F", 2150, 2150, 1600],
  ["GN-TY-R17", "Rear tyre 120/80-17 tubeless", "TYRES", "*", "MOTORCYCLE", "TYR-R", 2850, 2850, 2100],
  ["GN-TY-F12", "Front tyre 90/90-12 tubeless", "TYRES", "*", "SCOOTER", "TYR-F", 1650, 1650, 1250],
  ["GN-TY-R10", "Rear tyre 90/100-10 tubeless", "TYRES", "*", "SCOOTER", "TYR-R", 1750, 1750, 1300],
  ["GN-CK-428", "Chain & sprocket kit 428H", "DRIVETRAIN", "*", "MOTORCYCLE", "CHN-KIT", 1850, 1850, 1250],
  ["GN-CL-SPR", "Chain lube spray (consumable)", "DRIVETRAIN", "*", "MOTORCYCLE", "CHN-ADJ", 180, 180, null],
  ["GN-CVT-BLT", "CVT drive belt", "DRIVETRAIN", "*", "SCOOTER", "CVT-BELT", 1150, 1150, 750],
  ["GN-CVT-ROL", "CVT roller set", "DRIVETRAIN", "*", "SCOOTER", "CVT-BELT", 420, 420, 280],
  ["GN-EO-1030", "Engine oil 10W-30 (1 L)", "ENGINE", "*", "*", "OIL-CHG", 420, 420, 320],
  ["GN-OF-01", "Oil filter", "ENGINE", "*", "*", "OIL-CHG", 180, 180, 110],
  ["GN-AF-01", "Air filter element", "ENGINE", "*", "*", "AIR-FLT", 340, 340, 220],
  ["GN-SP-01", "Spark plug", "ENGINE", "*", "*", "SPK-PLG", 190, 190, 120],
  ["GN-EF-01", "Engine flush additive", "ENGINE", "*", "*", "ENG-FLUSH", 450, 450, null],
  ["GN-TB-CLN", "Throttle body cleaner", "FUEL", "*", "*", "THR-CLN", 250, 250, null],
  ["GN-CC-01", "Clutch cable", "CONTROLS", "*", "MOTORCYCLE", "CLU-CBL", 260, 320, 180], // priced ABOVE list → fairness flag
  ["GN-AC-01", "Accelerator cable", "CONTROLS", "*", "*", "ACC-CBL", 210, 210, 140],
  ["GN-BT-5AH", "12V battery 5 Ah (maintenance-free)", "ELECTRICAL", "*", "*", "BAT-12V", 1650, 1650, 1200],
  ["GN-SM-01", "Starter motor assembly", "ELECTRICAL", "*", "*", "SELF-MTR", 2650, 2650, 1800],
  ["GN-HL-BLB", "Headlamp bulb (H4)", "LIGHTS", "*", "*", "HL-REP", 220, 220, 150],
  ["GN-IN-01", "Indicator assembly", "LIGHTS", "*", "*", "IND-REP", 260, 260, 160],
  ["GN-FS-KIT", "Front fork oil seal kit (pair)", "SUSPENSION", "*", "*", "FRK-SEAL", 450, 450, 300],
  ["GN-FO-01", "Fork oil (consumable)", "SUSPENSION", "*", "*", "FRK-SEAL", 180, 180, null],
  ["GN-RS-01", "Rear shock absorber", "SUSPENSION", "*", "*", "RSH-REP", 1850, 1850, 1300],
  ["OL-MC-01", "Motor controller (Ola S1)", "EV_MOTOR", "Ola Electric", "EV_SCOOTER", "EV-CTRL", 18500, 18500, null],
  ["OL-CP-01", "Charging port assembly (Ola S1)", "EV_BATTERY", "Ola Electric", "EV_SCOOTER", "EV-PORT", 2200, 2200, null],
];
for (const [part_no, name, system, brand, vehicle_type, labour_code, oem_list_price, price, aftermarket_price] of parts)
  insert("parts", { id: id("prt"), part_no, name, system, brand, vehicle_type, labour_code, oem_list_price, price, aftermarket_price, stock: int(0, 25), reorder_level: oem_list_price > 5000 ? 1 : int(4, 8), tax_rate: settings.gst_parts });

// ---------- accessories ----------
const accessories: [string, string, number, string[], string[], number][] = [
  ["ISI full-face helmet", "GEAR", 2499, ["*"], ["safety", "new-rider"], 0],
  ["ISI half-face helmet", "GEAR", 1299, ["*"], ["safety", "commuter"], 0],
  ["Riding gloves", "GEAR", 899, ["*"], ["safety", "new-rider"], 0],
  ["Riding jacket (armoured)", "GEAR", 4999, ["MOTORCYCLE"], ["enthusiast", "safety"], 0],
  ["Rain suit", "GEAR", 1199, ["*"], ["monsoon", "delivery"], 0],
  ["Crash guard", "ADDON", 1650, ["MOTORCYCLE"], ["safety"], 30],
  ["Saree guard", "ADDON", 650, ["MOTORCYCLE"], ["family"], 15],
  ["Premium seat cover", "ADDON", 799, ["*"], ["comfort"], 10],
  ["Mobile holder + USB charger", "ADDON", 1299, ["*"], ["delivery", "commuter"], 30],
  ["Tank pad", "ADDON", 399, ["MOTORCYCLE"], ["enthusiast"], 5],
  ["Top box 30 L", "ADDON", 3299, ["*"], ["delivery", "commuter"], 20],
  ["Body cover", "ADDON", 599, ["*"], ["monsoon"], 0],
  ["Mud flaps", "ADDON", 349, ["*"], ["monsoon"], 10],
  ["Floor mat", "ADDON", 349, ["SCOOTER", "EV_SCOOTER"], ["comfort", "family"], 5],
  ["Under-seat organiser", "ADDON", 499, ["SCOOTER", "EV_SCOOTER"], ["commuter"], 5],
  ["Home fast charger", "ADDON", 9999, ["EV_SCOOTER"], ["ev"], 0],
  ["Extended warranty (+2 years)", "PLAN", 1999, ["*"], ["protection"], 0],
  ["Annual maintenance contract (3 services)", "PLAN", 2499, ["*"], ["protection", "commuter"], 0],
  ["Roadside assistance (1 year)", "PLAN", 699, ["*"], ["protection", "delivery"], 0],
  ["Insurance renewal (comprehensive)", "PLAN", 1850, ["*"], ["renewal"], 0],
  ["EV battery care plan", "PLAN", 1499, ["EV_SCOOTER"], ["ev", "protection"], 0],
];
for (const [name, category, price, compatible, tags, fit_mins] of accessories)
  insert("accessories", { id: id("acc"), name, category, price, compatible, tags, fit_mins, tax_rate: 18 });

// ---------- free service policies (illustrative; configurable per OEM) ----------
const policies: Record<string, [number, number][]> = {
  Bajaj: [[750, 60], [3000, 150], [6000, 240]],
  TVS: [[750, 60], [3000, 120], [6000, 210], [9000, 300]],
  Yamaha: [[1000, 30], [4000, 120], [7000, 210], [10000, 300]],
  "Ola Electric": [[1500, 90], [5000, 180]],
};
for (const [brand, list] of Object.entries(policies))
  list.forEach(([km_limit, days_limit], i) => insert("free_service_policies", { brand, service_no: i + 1, km_limit, days_limit, covers_labour: 1 }));

// ---------- stock vehicles ----------
const catalogue = [
  { brand: "Bajaj", model: "Pulsar 150", variant: "Single Disc", type: "MOTORCYCLE", fuel: "PETROL", cc: 149, price: 112000, colors: ["Black Red", "Black Blue", "Neon Silver"], m3d: "pulsar150", n: 6, vp: "MD2A" },
  { brand: "Bajaj", model: "Avenger Street 160", variant: "Standard", type: "MOTORCYCLE", fuel: "PETROL", cc: 160, price: 113000, colors: ["Ebony Black", "Spicy Red"], m3d: "avenger", n: 3, vp: "MD2B" },
  { brand: "TVS", model: "Apache RTR 180", variant: "Dual Disc", type: "MOTORCYCLE", fuel: "PETROL", cc: 177, price: 134000, colors: ["Pearl White", "Gloss Black", "Matte Blue"], m3d: "apache180", n: 5, vp: "MD6A" },
  { brand: "TVS", model: "Jupiter", variant: "SmartXonnect", type: "SCOOTER", fuel: "PETROL", cc: 113, price: 79000, colors: ["Titanium Grey", "Starlight Blue", "Pristine White"], m3d: "jupiter", n: 6, vp: "MD6J" },
  { brand: "Yamaha", model: "FZ-S FI", variant: "Ver 4.0", type: "MOTORCYCLE", fuel: "PETROL", cc: 149, price: 124000, colors: ["Racing Blue", "Metallic Black", "Matte Red"], m3d: "fz16", n: 4, vp: "ME1F" },
  { brand: "Yamaha", model: "YZF-R3", variant: "Standard", type: "MOTORCYCLE", fuel: "PETROL", cc: 321, price: 460000, colors: ["Icon Blue", "Yamaha Black"], m3d: "r3", n: 2, vp: "ME1R" },
  { brand: "Ola Electric", model: "S1 X", variant: "3 kWh", type: "EV_SCOOTER", fuel: "ELECTRIC", cc: null, price: 90000, colors: ["White", "Black", "Red"], m3d: "ola_s1", n: 5, vp: "P6OL" },
  { brand: "Ola Electric", model: "S1 Pro", variant: "4 kWh", type: "EV_SCOOTER", fuel: "ELECTRIC", cc: null, price: 135000, colors: ["White", "Black"], m3d: "ola_s1", n: 3, vp: "P6OP" },
];
const stockIds: Record<string, string> = {};
for (const c of catalogue) {
  for (let i = 0; i < c.n; i++) {
    const color = c.colors[i % c.colors.length];
    const sid = id("stk");
    const m3d = c.m3d === "ola_s1" ? `ola_s1_${color.toLowerCase()}` : c.m3d;
    let age = int(3, 75);
    if (c.model === "YZF-R3") age = int(88, 112);       // slow-moving premium bike
    if (c.model === "Avenger Street 160" && i === 0) age = 97;
    const status = rand() < 0.12 ? "RESERVED" : "IN_STOCK";
    insert("stock_vehicles", {
      id: sid, vin: vin(c.vp), brand: c.brand, model: c.model, variant: c.variant, vehicle_type: c.type, fuel_type: c.fuel,
      color, engine_cc: c.cc, price: c.price, cost: Math.round(c.price * 0.92), arrived_at: daysAgo(age), status, model3d_id: m3d,
    });
    stockIds[`${c.model}|${color}|${i}`] = sid;
  }
}
// The demo star: a red Ola S1 X sitting for 68 days
const redOlaId = id("stk");
insert("stock_vehicles", {
  id: redOlaId, vin: vin("P6OL"), brand: "Ola Electric", model: "S1 X", variant: "3 kWh", vehicle_type: "EV_SCOOTER", fuel_type: "ELECTRIC",
  color: "Red", engine_cc: null, price: 90000, cost: 82800, arrived_at: daysAgo(68), status: "IN_STOCK", model3d_id: "ola_s1_red",
});
// Sales history (last 120 days) → velocity for the stock agent + sales charts.
// Weights reflect a realistic mix: scooters & 150cc commuters move fastest, R3 barely moves.
const salesMix: [string, number, string[]][] = [
  ["Jupiter", 28, ["Titanium Grey", "Titanium Grey", "Starlight Blue", "Pristine White"]],
  ["Pulsar 150", 22, ["Black Red", "Black Red", "Black Blue", "Neon Silver"]],
  ["Apache RTR 180", 14, ["Matte Blue", "Matte Blue", "Gloss Black", "Pearl White"]],
  ["FZ-S FI", 11, ["Racing Blue", "Metallic Black", "Matte Red"]],
  ["S1 X", 13, ["Red", "Red", "White", "Black"]],
  ["S1 Pro", 5, ["White", "Black"]],
  ["Avenger Street 160", 5, ["Ebony Black", "Spicy Red"]],
  ["YZF-R3", 1, ["Icon Blue"]],
];
const totalW = salesMix.reduce((s, [, w]) => s + w, 0);
for (let i = 0; i < 96; i++) {
  let r = rand() * totalW;
  const [modelName, , colors] = salesMix.find(([, w]) => (r -= w) < 0) ?? salesMix[0];
  const c = catalogue.find((x) => x.model === modelName)!;
  const color = pick(colors);
  const soldDaysAgo = 1 + ((i * 37 + int(0, 5)) % 120); // spread evenly over 120 days
  insert("stock_vehicles", {
    id: id("stk"), vin: vin(c.vp), brand: c.brand, model: c.model, variant: c.variant, vehicle_type: c.type, fuel_type: c.fuel, color,
    engine_cc: c.cc, price: c.price, cost: Math.round(c.price * 0.92), arrived_at: daysAgo(soldDaysAgo + int(5, 40)), status: "SOLD",
    sold_at: daysAgo(soldDaysAgo), model3d_id: c.m3d === "ola_s1" ? `ola_s1_${color.toLowerCase()}` : c.m3d,
  });
}

// ---------- customers ----------
const first = ["Aarav", "Vivaan", "Aditya", "Sai", "Arjun", "Ishaan", "Rohan", "Kunal", "Siddharth", "Omkar", "Neha", "Sneha", "Pooja", "Ananya", "Kavya", "Riya", "Meera", "Tanvi", "Shruti", "Aditi", "Vikram", "Nikhil", "Pranav", "Harsh", "Yash", "Akash", "Swati", "Pallavi", "Manasi", "Gaurav", "Tejas", "Sahil", "Varun", "Amit", "Deepak", "Komal"];
const last = ["Patil", "Joshi", "Shinde", "Pawar", "Kale", "Jadhav", "Gaikwad", "Kulkarni", "Deshpande", "Chavan", "More", "Bhosale", "Sharma", "Verma", "Iyer", "Nair", "Reddy", "Mehta", "Shah", "Khan"];
const personas = ["student", "commuter", "delivery", "family", "enthusiast"] as const;
const areas = ["Kothrud", "Hinjewadi", "Wakad", "Baner", "Hadapsar", "Viman Nagar", "Pimpri", "Katraj", "Aundh", "Kharadi"];
type Cust = { id: string; name: string; persona: string };
const customers: Cust[] = [];
function addCustomer(name: string, persona: string, opts: Partial<{ phone: string; language: string; created: number }> = {}) {
  const c = { id: id("cus"), name, persona };
  insert("customers", {
    id: c.id, name, phone: opts.phone ?? `9${int(100000000, 999999999)}`,
    email: `${name.split(" ")[0].toLowerCase()}.${int(10, 99)}@example.com`, city: `${pick(areas)}, Pune`,
    // Pune mix: Marathi ~45%, Hindi ~30%, English ~25%
    language: opts.language ?? (() => { const x = rand(); return x < 0.45 ? "mr" : x < 0.75 ? "hi" : "en"; })(),
    persona, created_at: daysAgo(opts.created ?? int(5, 900)),
  });
  customers.push(c);
  return c;
}
const rahul = addCustomer("Rahul Deshmukh", "commuter", { phone: "9822012345", language: "mr", created: 2200 });
const priya = addCustomer("Priya Kulkarni", "commuter", { phone: "9890054321", language: "en", created: 300 });
// Booking customers (purchase-journey tracker demos)
const ananya = addCustomer("Ananya Joshi", "family", { phone: "9765011223", language: "mr", created: 12 });
const vikram = addCustomer("Vikram Patil", "enthusiast", { phone: "9823344556", language: "hi", created: 9 });
const meera = addCustomer("Meera Iyer", "commuter", { phone: "9881122334", language: "en", created: 25 });
const tejas = addCustomer("Tejas Kale", "student", { phone: "9970055667", language: "mr", created: 0 });
const bookingCustomers = new Set([ananya.id, vikram.id, meera.id, tejas.id]);
const used = new Set(["Rahul Deshmukh", "Priya Kulkarni", "Ananya Joshi", "Vikram Patil", "Meera Iyer", "Tejas Kale"]);
while (customers.length < 48) {
  const n = `${pick(first)} ${pick(last)}`;
  if (used.has(n)) continue;
  used.add(n);
  addCustomer(n, pick(personas));
}

// ---------- owned vehicles + service history ----------
type Owned = { id: string; customer: Cust; brand: string; model: string; type: string; fuel: string; km: number; purchaseDaysAgo: number };
const owned: Owned[] = [];
function addOwned(customer: Cust, o: { brand: string; model: string; type: string; fuel: string; year: number; km: number; monthly_km: number; kmpl?: number | null; battery_soh?: number | null; m3d: string; reg: string; purchaseDaysAgo: number; warrantyYears: number }) {
  const ov = { id: id("own"), customer, brand: o.brand, model: o.model, type: o.type, fuel: o.fuel, km: o.km, purchaseDaysAgo: o.purchaseDaysAgo };
  insert("owned_vehicles", {
    id: ov.id, customer_id: customer.id, reg_no: o.reg, vin: vin("MD2X"), brand: o.brand, model: o.model, vehicle_type: o.type, fuel_type: o.fuel,
    year: o.year, km: o.km, monthly_km: o.monthly_km, kmpl: o.kmpl ?? null, battery_soh: o.battery_soh ?? null,
    purchase_date: daysAgo(o.purchaseDaysAgo), warranty_until: daysAgo(o.purchaseDaysAgo - Math.round(o.warrantyYears * 365)), model3d_id: o.m3d,
  });
  owned.push(ov);
  return ov;
}
function history(ov: Owned, dAgo: number, km: number, description: string, part_no: string | null, labour_code: string | null, amount: number) {
  insert("service_history", { id: id("hst"), owned_vehicle_id: ov.id, date: daysAgo(dAgo), km, part_no, labour_code, description, amount });
}

const thisYear = new Date(NOW).getFullYear();
// Rahul: 6-year-old Pulsar 135 LS, heavy rider → EV bridge candidate
const rahulBike = addOwned(rahul, { brand: "Bajaj", model: "Pulsar 135 LS", type: "MOTORCYCLE", fuel: "PETROL", year: thisYear - 6, km: 48500, monthly_km: 1200, kmpl: 48, m3d: "pulsar135ls", reg: "MH12 RD 4521", purchaseDaysAgo: 6 * 365 + 40, warrantyYears: 2 });
history(rahulBike, 50, 46900, "Periodic paid service", null, "GEN-SVC", 600);
history(rahulBike, 50, 46900, "Air filter replaced", "GN-AF-01", "AIR-FLT", 420);
history(rahulBike, 50, 46900, "Engine oil & filter changed", "GN-EO-1030", "OIL-CHG", 830);
history(rahulBike, 120, 44100, "Chain clean, lube & adjust", "GN-CL-SPR", "CHN-ADJ", 300);
history(rahulBike, 400, 33000, "Rear tyre replaced", "GN-TY-R17", "TYR-R", 3300);
history(rahulBike, 700, 21500, "12V battery replaced", "GN-BT-5AH", "BAT-12V", 1950);

// Priya: 10-month-old Apache RTR 180, in warranty → fork seal claim
const priyaBike = addOwned(priya, { brand: "TVS", model: "Apache RTR 180", type: "MOTORCYCLE", fuel: "PETROL", year: thisYear - 1, km: 9800, monthly_km: 950, kmpl: 42, m3d: "apache180", reg: "MH14 PK 7788", purchaseDaysAgo: 300, warrantyYears: 5 });
history(priyaBike, 250, 760, "Free service #1", null, "GEN-SVC", 0);
history(priyaBike, 170, 3050, "Free service #2", null, "GEN-SVC", 0);
history(priyaBike, 80, 6100, "Free service #3", "GN-EO-1030", "GEN-SVC", 420);

const fleet = [
  { brand: "Bajaj", model: "Pulsar 150", type: "MOTORCYCLE", fuel: "PETROL", m3d: "pulsar150", kmpl: 47 },
  { brand: "Bajaj", model: "Avenger Street 160", type: "MOTORCYCLE", fuel: "PETROL", m3d: "avenger", kmpl: 45 },
  { brand: "TVS", model: "Apache RTR 180", type: "MOTORCYCLE", fuel: "PETROL", m3d: "apache180", kmpl: 42 },
  { brand: "TVS", model: "Jupiter", type: "SCOOTER", fuel: "PETROL", m3d: "jupiter", kmpl: 50 },
  { brand: "Yamaha", model: "FZ-S FI", type: "MOTORCYCLE", fuel: "PETROL", m3d: "fz16", kmpl: 45 },
  { brand: "Ola Electric", model: "S1 X", type: "EV_SCOOTER", fuel: "ELECTRIC", m3d: "ola_s1_white", kmpl: null },
];
const states = ["MH12", "MH14"];
for (const c of customers.slice(2, 38).filter((x) => !bookingCustomers.has(x.id))) {
  const f = pick(fleet);
  const ageDays = f.fuel === "ELECTRIC" ? int(60, 900) : int(60, 2900);
  const monthly = c.persona === "delivery" ? int(1800, 3000) : int(400, 1300);
  const km = Math.round((ageDays / 30) * monthly * (0.8 + rand() * 0.3));
  const ov = addOwned(c, {
    brand: f.brand, model: f.model, type: f.type, fuel: f.fuel, year: thisYear - Math.floor(ageDays / 365), km, monthly_km: monthly,
    kmpl: f.kmpl, battery_soh: f.fuel === "ELECTRIC" ? int(84, 99) : null, m3d: f.m3d,
    reg: `${pick(states)} ${"ABCDEFGHJKLMNPRSTUVWXYZ"[int(0, 22)]}${"ABCDEFGHJKLMNPRSTUVWXYZ"[int(0, 22)]} ${int(1000, 9999)}`,
    purchaseDaysAgo: ageDays, warrantyYears: f.fuel === "ELECTRIC" ? 3 : 5,
  });
  for (let k = 0, d = ageDays; k < int(1, 4); k++) {
    d = Math.max(10, d - int(90, 300));
    history(ov, d, Math.max(500, km - Math.round((d / 30) * monthly)), pick(["Periodic service", "Engine oil change", "Brake adjustment", "Chain lube & adjust", "Wash & polish"]), null, "GEN-SVC", int(0, 1500));
  }
}

// ---------- today's service visits (bay board) ----------
// Rahul waits in the lounge → coordinator agent should send a salesperson (EV bridge).
insert("service_visits", { id: "visit_rahul", owned_vehicle_id: rahulBike.id, type: "PAID", km: 48500, complaint: "Chain making noise, brakes feel weak, some oil near the front fork", status: "ARRIVED", approval_token: "rahul-demo", advisor_id: "stf_prakash", mechanic_id: "stf_sunil", created_at: daysAgo(0, 9) });
insert("service_visits", { id: "visit_priya", owned_vehicle_id: priyaBike.id, type: "REPAIR", km: 9800, complaint: "Oil leaking from front fork, bike dips hard when braking", status: "ARRIVED", approval_token: "priya-demo", advisor_id: "stf_nisha", mechanic_id: "stf_mahesh", created_at: daysAgo(0, 9) });
const boardStatuses = ["ARRIVED", "INSPECTING", "AWAITING_APPROVAL", "APPROVED", "IN_PROGRESS", "IN_PROGRESS", "READY", "READY", "DELIVERED"];
// Uneven mechanic load on purpose (Sunil overloaded, Ganesh free) + first visit unassigned
const loadPattern = ["stf_sunil", "stf_sunil", "stf_mahesh", "stf_sunil", "stf_irfan", "stf_sunil", "stf_mahesh", "stf_irfan"];
owned.slice(2, 2 + boardStatuses.length).forEach((ov, i) => {
  insert("service_visits", {
    id: id("vis"), owned_vehicle_id: ov.id, type: pick(["FREE", "PAID", "PAID", "REPAIR"]), km: ov.km,
    complaint: pick(["Periodic service", "Self-start not working", "Pickup is low", "Brake noise", "Headlight dim", "Vibration at high speed"]),
    status: boardStatuses[i], approval_token: id("tok"), advisor_id: pick(ADVISORS),
    mechanic_id: i === 0 ? null : loadPattern[(i - 1) % loadPattern.length], created_at: daysAgo(0, 8 + (i % 4)),
  });
});

// ---------- leads + interactions ----------
type LeadSeed = { cust: Cust; interest: object; budget: number; source: string; stage: string; lost_reason?: string; dAgo: number; notes: string; stock?: string; chats: string[] };
const leadSeeds: LeadSeed[] = [];
// Lost leads that perfectly match the aging red Ola S1 X (reverse matchmaking demo)
const redFans = customers.slice(38, 42);
const redNotes = [
  "Wanted an electric scooter in red for office commute; we only had white then. Said he'd wait.",
  "College student, budget around 95k, wants EV to save on petrol. Liked red colour, went to check other brands.",
  "Delivery rider doing ~2,500 km/month, asked for an EV with good range. Price was a concern, wanted EMI under 3k.",
  "Wants a scooter for daughter, prefers red, low running cost. Lost to a competitor offer.",
];
redFans.forEach((c, i) =>
  leadSeeds.push({
    cust: c, interest: { vehicleType: "EV_SCOOTER", fuel: "ELECTRIC", colors: ["Red"], usage: ["commute", "college", "delivery", "family"][i], monthlyKm: [900, 600, 2500, 500][i] },
    budget: [95000, 92000, 100000, 90000][i], source: pick(["WALK_IN", "PHONE", "WEBSITE"]), stage: "LOST",
    lost_reason: ["Colour not available", "Went to competitor", "EMI too high", "Lost to competitor offer"][i], dAgo: int(25, 85), notes: redNotes[i],
    chats: ["Asked for red S1 X; not in stock at the time.", "Followed up once, no response after that."],
  })
);
const otherInterests = [
  { vehicleType: "MOTORCYCLE", fuel: "PETROL", brands: ["Bajaj"], colors: ["Black Red"], usage: "commute", monthlyKm: 900, budget: 115000, model: "Pulsar 150" },
  { vehicleType: "MOTORCYCLE", fuel: "PETROL", brands: ["TVS"], colors: ["Matte Blue"], usage: "weekend rides", monthlyKm: 700, budget: 140000, model: "Apache RTR 180" },
  { vehicleType: "SCOOTER", fuel: "PETROL", brands: ["TVS"], colors: ["Starlight Blue"], usage: "family", monthlyKm: 500, budget: 82000, model: "Jupiter" },
  { vehicleType: "MOTORCYCLE", fuel: "PETROL", brands: ["Yamaha"], colors: ["Racing Blue"], usage: "college", monthlyKm: 600, budget: 125000, model: "FZ-S FI" },
  { vehicleType: "MOTORCYCLE", fuel: "PETROL", brands: ["Yamaha"], colors: ["Icon Blue"], usage: "enthusiast", monthlyKm: 800, budget: 470000, model: "YZF-R3" },
  { vehicleType: "EV_SCOOTER", fuel: "ELECTRIC", brands: ["Ola Electric"], colors: ["White"], usage: "commute", monthlyKm: 1000, budget: 135000, model: "S1 Pro" },
  { vehicleType: "MOTORCYCLE", fuel: "PETROL", brands: ["Bajaj"], colors: ["Ebony Black"], usage: "highway cruising", monthlyKm: 1100, budget: 115000, model: "Avenger Street 160" },
];
const stages = ["NEW", "NEW", "CONTACTED", "CONTACTED", "TEST_RIDE", "NEGOTIATION", "WON", "LOST"];
for (const c of customers.slice(12, 36)) {
  const it = pick(otherInterests);
  const stage = pick(stages);
  const { budget, model, ...interest } = it;
  leadSeeds.push({
    cust: c, interest: { ...interest, model }, budget: budget + int(-8, 8) * 1000, source: pick(["WALK_IN", "WALK_IN", "PHONE", "WEBSITE"]), stage,
    lost_reason: stage === "LOST" ? pick(["Price too high", "Went to competitor", "Postponed purchase", "Loan not approved"]) : undefined,
    dAgo: int(1, 60), notes: `Interested in ${model} (${it.colors[0]}), ${it.usage}, ~${it.monthlyKm} km/month.`,
    chats: stage === "NEW" ? ["Walk-in enquiry, took brochure."] : ["Walk-in enquiry, took brochure.", stage === "TEST_RIDE" || stage === "NEGOTIATION" ? "Test ride done, liked the bike; asked for best on-road price." : "Called, asked to follow up next week."],
  });
}
for (const l of leadSeeds) {
  const lid = id("led");
  // ~20% of open leads left unassigned → coordinator agent assigns by load + language
  const open = !["WON", "LOST"].includes(l.stage);
  const assigned = open && rand() < 0.2 ? null : pick(SALES);
  insert("leads", {
    id: lid, customer_id: l.cust.id, stock_vehicle_id: l.stock ?? null, assigned_to: assigned, interest: l.interest, budget: l.budget, source: l.source, stage: l.stage,
    lost_reason: l.lost_reason ?? null, notes: l.notes, created_at: daysAgo(l.dAgo),
    // open leads: mostly recent activity; closed leads: stale
    updated_at: daysAgo(open ? Math.min(l.dAgo, int(0, 9)) : Math.max(0, l.dAgo - int(0, 10))),
    temperature: !open ? null : ["TEST_RIDE", "NEGOTIATION"].includes(l.stage) ? "HOT" : l.stage === "CONTACTED" ? "WARM" : rand() < 0.5 ? "WARM" : "COLD",
  });
  l.chats.forEach((content, i) => insert("interactions", { id: id("int"), lead_id: lid, type: i === 0 ? "VISIT" : "CALL", content, created_at: daysAgo(Math.max(0, l.dAgo - i * 3)) }));
  if (l.stage === "TEST_RIDE")
    insert("appointments", { id: id("apt"), customer_id: l.cust.id, lead_id: lid, type: "TEST_RIDE", staff_id: assigned ?? pick(SALES), scheduled_at: daysAhead(int(0, 2), int(10, 17)), notes: "Test ride", status: "SCHEDULED" });
}

// Guaranteed test rides tomorrow (coordinator agent: prep/charge the demo bike)
{
  const open = db.prepare("SELECT id, customer_id, assigned_to FROM leads WHERE stage IN ('CONTACTED','NEGOTIATION','NEW') ORDER BY created_at DESC LIMIT 2").all() as { id: string; customer_id: string; assigned_to: string | null }[];
  const demoBikes = [stockOf_("S1 Pro", "Black"), stockOf_("FZ-S FI", "Racing Blue")];
  open.forEach((l, i) => {
    db.prepare("UPDATE leads SET stage = 'TEST_RIDE' WHERE id = ?").run(l.id);
    insert("appointments", { id: id("apt"), customer_id: l.customer_id, lead_id: l.id, type: "TEST_RIDE", staff_id: l.assigned_to ?? SALES[i], stock_vehicle_id: demoBikes[i], scheduled_at: daysAhead(1, 11 + i * 3), notes: "Test ride", status: "SCHEDULED" });
  });
}
function stockOf_(model: string, color: string) {
  return (db.prepare("SELECT id FROM stock_vehicles WHERE model = ? AND color = ? AND status = 'IN_STOCK' LIMIT 1").get(model, color) as { id: string } | undefined)?.id ?? null;
}

// ---------- OEM terms, purchase orders, festivals ----------
const oemTerms = [
  { brand: "Bajaj", lead_time_days: 10, moq: 5, floor_plan_limit: 2500000, monthly_target: 30, current_scheme: "₹1,500/unit extra incentive on Pulsar 150 above 20 units this month" },
  { brand: "TVS", lead_time_days: 12, moq: 5, floor_plan_limit: 2500000, monthly_target: 35, current_scheme: "Jupiter: 2% additional margin on orders placed before the 20th" },
  { brand: "Yamaha", lead_time_days: 15, moq: 3, floor_plan_limit: 2000000, monthly_target: 12, current_scheme: "No scheme; R3 stock clearance support ₹8,000/unit" },
  { brand: "Ola Electric", lead_time_days: 7, moq: 2, floor_plan_limit: 1500000, monthly_target: 15, current_scheme: "S1 X: free home charger on retail this month" },
];
for (const o of oemTerms) insert("oem_terms", o);

// Past PO (received) + TVS PO on the way, carrying Vikram's Matte Blue Apache
insert("purchase_orders", { id: "po_bajaj_1", number: "PO-BJ-2611-07", brand: "Bajaj", kind: "VEHICLE", status: "RECEIVED", total: 1030400, created_by: "user", created_at: daysAgo(32), eta: daysAgo(22), received_at: daysAgo(21) });
insert("po_lines", { id: id("pol"), po_id: "po_bajaj_1", item_type: "VEHICLE", model: "Pulsar 150", variant: "Single Disc", color: "Black Red", qty: 10, unit_cost: 103040, reason: "Monthly replenishment" });
insert("purchase_orders", { id: "po_tvs_1", number: "PO-TV-2612-02", brand: "TVS", kind: "VEHICLE", status: "DISPATCHED", total: 616400, created_by: "user", created_at: daysAgo(6), eta: daysAhead(3) });
insert("po_lines", { id: id("pol"), po_id: "po_tvs_1", item_type: "VEHICLE", model: "Apache RTR 180", variant: "Dual Disc", color: "Matte Blue", qty: 5, unit_cost: 123280, reason: "Matte Blue out of stock; customer booking waiting" });
const vikramBikeId = "stk_vikram_apache";
for (let i = 0; i < 5; i++)
  insert("stock_vehicles", {
    id: i === 0 ? vikramBikeId : id("stk"), vin: vin("MD6A"), brand: "TVS", model: "Apache RTR 180", variant: "Dual Disc", vehicle_type: "MOTORCYCLE", fuel_type: "PETROL",
    color: "Matte Blue", engine_cc: 177, price: 134000, cost: 123280, arrived_at: daysAhead(3), status: "IN_TRANSIT", po_id: "po_tvs_1", model3d_id: "apache180",
  });

// Lunar festival dates shift every year: keep these editable in Settings.
const festivals = [
  { name: "Makar Sankranti", date: "2027-01-14", states: ["*"], uplift_pct: 10 },
  { name: "Republic Day offers", date: "2027-01-26", states: ["*"], uplift_pct: 5 },
  { name: "Gudi Padwa", date: "2027-04-07", states: ["Maharashtra"], uplift_pct: 35 },
  { name: "Akshaya Tritiya", date: "2027-05-09", states: ["*"], uplift_pct: 15 },
];
for (const f of festivals) insert("festivals", f);

// ---------- bookings (purchase-journey tracker) ----------
const MILESTONES: [string, string][] = [
  ["BOOKED", "SALES"], ["FINANCE_APPROVED", "ACCOUNTS"], ["ORDERED_FROM_OEM", "OEM"], ["VEHICLE_ALLOCATED", "SALES"],
  ["PDI_DONE", "SERVICE"], ["ACCESSORIES_FITTED", "SERVICE"], ["INSURANCE_ISSUED", "ACCOUNTS"], ["PAYMENT_COMPLETE", "ACCOUNTS"],
  ["RTO_REGISTERED", "ACCOUNTS"], ["DELIVERED", "SALES"], ["HSRP_ORDERED", "ACCOUNTS"], ["HSRP_RECEIVED", "HSRP_VENDOR"], ["HSRP_FITTED", "SERVICE"],
];
type MState = { status: string; dAgo?: number; etaIn?: number; note?: string };
function addBooking(b: {
  token: string; customer: Cust; stockId: string | null; brand: string; model: string; variant: string; color: string; price: number;
  finance: "CASH" | "LOAN"; sales: string; created: number; expected: number; reg?: string; status?: string; m: Record<string, MState>;
}) {
  const bid = id("bkg");
  insert("bookings", {
    id: bid, customer_id: b.customer.id, stock_vehicle_id: b.stockId, brand: b.brand, model: b.model, variant: b.variant, color: b.color,
    booking_amount: 5000, on_road_price: Math.round(b.price * 1.14), finance_type: b.finance, salesperson_id: b.sales, token: b.token,
    reg_no: b.reg ?? null, status: b.status ?? "ACTIVE", expected_delivery: b.expected >= 0 ? daysAhead(b.expected) : daysAgo(-b.expected), created_at: daysAgo(b.created),
  });
  MILESTONES.forEach(([key, owner_role], seq) => {
    const s = b.m[key] ?? { status: "PENDING" };
    insert("booking_milestones", {
      id: id("mst"), booking_id: bid, seq, key, owner_role, status: s.status, note: s.note ?? null,
      done_at: s.status === "DONE" ? daysAgo(s.dAgo ?? 0) : null, eta: s.etaIn !== undefined ? daysAhead(s.etaIn) : null,
    });
  });
  return bid;
}
const stockOf = (model: string, color: string) =>
  (db.prepare("SELECT id FROM stock_vehicles WHERE model = ? AND color = ? AND status = 'IN_STOCK' LIMIT 1").get(model, color) as { id: string } | undefined)?.id ?? null;

// 1) Ananya: Jupiter, loan approved, allocated, PDI in progress → delivery in 2 days
const ananyaStock = stockOf("Jupiter", "Starlight Blue");
if (ananyaStock) db.prepare("UPDATE stock_vehicles SET status = 'RESERVED' WHERE id = ?").run(ananyaStock);
addBooking({
  token: "ananya-demo", customer: ananya, stockId: ananyaStock, brand: "TVS", model: "Jupiter", variant: "SmartXonnect", color: "Starlight Blue", price: 79000,
  finance: "LOAN", sales: "stf_ketan", created: 6, expected: 2,
  m: {
    BOOKED: { status: "DONE", dAgo: 6 }, FINANCE_APPROVED: { status: "DONE", dAgo: 3 }, ORDERED_FROM_OEM: { status: "SKIPPED", note: "In stock" },
    VEHICLE_ALLOCATED: { status: "DONE", dAgo: 3 }, PDI_DONE: { status: "IN_PROGRESS", etaIn: 1 }, ACCESSORIES_FITTED: { status: "PENDING", etaIn: 1, note: "Floor mat, saree guard" },
    INSURANCE_ISSUED: { status: "DONE", dAgo: 2 }, PAYMENT_COMPLETE: { status: "PENDING", etaIn: 1 }, RTO_REGISTERED: { status: "IN_PROGRESS", etaIn: 2 },
    DELIVERED: { status: "PENDING", etaIn: 2 }, HSRP_ORDERED: { status: "PENDING", etaIn: 3 }, HSRP_RECEIVED: { status: "PENDING", etaIn: 12 }, HSRP_FITTED: { status: "PENDING", etaIn: 14 },
  },
});
// 2) Vikram: Matte Blue Apache not in stock → ordered from OEM, truck arriving in 3 days
addBooking({
  token: "vikram-demo", customer: vikram, stockId: vikramBikeId, brand: "TVS", model: "Apache RTR 180", variant: "Dual Disc", color: "Matte Blue", price: 134000,
  finance: "CASH", sales: "stf_farah", created: 8, expected: 6,
  m: {
    BOOKED: { status: "DONE", dAgo: 8 }, FINANCE_APPROVED: { status: "SKIPPED", note: "Cash purchase" }, ORDERED_FROM_OEM: { status: "IN_PROGRESS", etaIn: 3, note: "PO-TV-2612-02 dispatched" },
    VEHICLE_ALLOCATED: { status: "PENDING", etaIn: 3 }, PDI_DONE: { status: "PENDING", etaIn: 4 }, ACCESSORIES_FITTED: { status: "PENDING", etaIn: 4, note: "Crash guard, tank pad" },
    INSURANCE_ISSUED: { status: "PENDING", etaIn: 5 }, PAYMENT_COMPLETE: { status: "DONE", dAgo: 8 }, RTO_REGISTERED: { status: "PENDING", etaIn: 6 },
    DELIVERED: { status: "PENDING", etaIn: 6 },
  },
});
// 3) Meera: Ola S1 Pro delivered 6 days ago; HSRP plate received, fitment pending → HSRP showcase
const meeraStock = stockOf("S1 Pro", "White");
if (meeraStock) db.prepare("UPDATE stock_vehicles SET status = 'SOLD', sold_at = ? WHERE id = ?").run(daysAgo(6), meeraStock);
addBooking({
  token: "meera-demo", customer: meera, stockId: meeraStock, brand: "Ola Electric", model: "S1 Pro", variant: "4 kWh", color: "White", price: 135000,
  finance: "LOAN", sales: "stf_farah", created: 20, expected: -6, reg: "MH12 XY 3091", status: "DELIVERED",
  m: {
    BOOKED: { status: "DONE", dAgo: 20 }, FINANCE_APPROVED: { status: "DONE", dAgo: 17 }, ORDERED_FROM_OEM: { status: "SKIPPED", note: "In stock" },
    VEHICLE_ALLOCATED: { status: "DONE", dAgo: 16 }, PDI_DONE: { status: "DONE", dAgo: 8 }, ACCESSORIES_FITTED: { status: "DONE", dAgo: 7 },
    INSURANCE_ISSUED: { status: "DONE", dAgo: 9 }, PAYMENT_COMPLETE: { status: "DONE", dAgo: 7 }, RTO_REGISTERED: { status: "DONE", dAgo: 7 },
    DELIVERED: { status: "DONE", dAgo: 6 }, HSRP_ORDERED: { status: "DONE", dAgo: 6 }, HSRP_RECEIVED: { status: "DONE", dAgo: 1, note: "Plate at service desk" },
    HSRP_FITTED: { status: "PENDING", etaIn: 1, note: "Book a 10-minute fitment slot" },
  },
});
// 4) Tejas: booked today, loan pending
addBooking({
  token: "tejas-demo", customer: tejas, stockId: null, brand: "Bajaj", model: "Pulsar 150", variant: "Single Disc", color: "Black Red", price: 112000,
  finance: "LOAN", sales: "stf_sachin", created: 0, expected: 7,
  m: { BOOKED: { status: "DONE", dAgo: 0 }, FINANCE_APPROVED: { status: "IN_PROGRESS", etaIn: 2 }, VEHICLE_ALLOCATED: { status: "PENDING", etaIn: 2 }, DELIVERED: { status: "PENDING", etaIn: 7 } },
});

// manufacture date: bikes reach the dealer ~12 days after they're built
// (done after the inserts so the seeded random sequence is unchanged)
db.exec("UPDATE stock_vehicles SET mfg_date = date(arrived_at, '-12 days') WHERE mfg_date IS NULL");
db.exec("COMMIT");

const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
console.log("Seeded", DB_PATH);
for (const t of ["staff", "model3d", "stock_vehicles", "customers", "owned_vehicles", "service_history", "labour_ops", "parts", "accessories", "service_visits", "leads", "interactions", "appointments", "bookings", "booking_milestones", "oem_terms", "purchase_orders", "festivals"])
  console.log(`  ${t.padEnd(18)} ${count(t)}`);
db.close();
