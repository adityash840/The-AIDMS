/**
 * Two-wheeler inspection checklist. `key` doubles as the hotspot id on the 2D/3D bike.
 * `types` limits an item to motorcycles, scooters or EVs.
 */
export type VehicleType = "MOTORCYCLE" | "SCOOTER" | "EV_SCOOTER";
export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export const SYSTEMS = [
  { key: "front_brake", system: "BRAKES", label: "Front brake", types: ["*"] },
  { key: "rear_brake", system: "BRAKES", label: "Rear brake", types: ["*"] },
  { key: "front_tyre", system: "TYRES", label: "Front tyre", types: ["*"] },
  { key: "rear_tyre", system: "TYRES", label: "Rear tyre", types: ["*"] },
  { key: "chain", system: "DRIVETRAIN", label: "Chain & sprocket", types: ["MOTORCYCLE"] },
  { key: "cvt", system: "DRIVETRAIN", label: "CVT belt & rollers", types: ["SCOOTER"] },
  { key: "engine", system: "ENGINE", label: "Engine & oil", types: ["MOTORCYCLE", "SCOOTER"] },
  { key: "air_filter", system: "ENGINE", label: "Air filter & spark plug", types: ["MOTORCYCLE", "SCOOTER"] },
  { key: "controls", system: "CONTROLS", label: "Clutch & throttle cables", types: ["*"] },
  { key: "battery", system: "ELECTRICAL", label: "12V battery & self-start", types: ["*"] },
  { key: "headlight", system: "LIGHTS", label: "Headlight", types: ["*"] },
  { key: "indicators", system: "LIGHTS", label: "Indicators & tail light", types: ["*"] },
  { key: "forks", system: "SUSPENSION", label: "Front forks", types: ["*"] },
  { key: "rear_shock", system: "SUSPENSION", label: "Rear shock absorber", types: ["*"] },
  { key: "ev_battery", system: "EV_BATTERY", label: "Battery pack & charging port", types: ["EV_SCOOTER"] },
  { key: "ev_motor", system: "EV_MOTOR", label: "Motor, controller & firmware", types: ["EV_SCOOTER"] },
] as const;

export type SystemKey = (typeof SYSTEMS)[number]["key"];
export const SYSTEM_KEYS = SYSTEMS.map((s) => s.key) as [SystemKey, ...SystemKey[]];

export const systemsFor = (type: string) => SYSTEMS.filter((s) => (s.types as readonly string[]).includes("*") || (s.types as readonly string[]).includes(type));
export const systemOf = (key: string) => SYSTEMS.find((s) => s.key === key);

/** Safety-critical systems can never be ranked below HIGH once flagged. */
export const SAFETY_SYSTEMS = new Set(["BRAKES", "TYRES", "LIGHTS", "CONTROLS"]);

/** Wear items are never warranty claims (pads, tyres, chains, belts, oil, filters, plugs, fluids). */
export const WEAR_PARTS = new Set([
  "BJ-BP-F01", "TV-BP-F01", "YM-BP-F01", "OL-BP-F01", "GN-BS-R01", "GN-BF-D4", "GN-TY-F17", "GN-TY-R17", "GN-TY-F12", "GN-TY-R10",
  "GN-CK-428", "GN-CL-SPR", "GN-CVT-BLT", "GN-CVT-ROL", "GN-EO-1030", "GN-OF-01", "GN-AF-01", "GN-SP-01", "GN-EF-01", "GN-TB-CLN", "GN-HL-BLB",
]);

export const SEVERITY_WEIGHT: Record<Severity, number> = { CRITICAL: 18, HIGH: 10, MEDIUM: 5, LOW: 2 };
export const SEVERITY_ORDER: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export function healthScore(severities: Severity[]) {
  return Math.max(15, 100 - severities.reduce((s, x) => s + SEVERITY_WEIGHT[x], 0));
}
