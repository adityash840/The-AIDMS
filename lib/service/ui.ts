import type { Severity } from "./systems";

/** Shared colours/labels for severity, used by dealer + customer views. */
export const SEVERITY_UI: Record<Severity, { label: string; dot: string; chip: string; ring: string; hex: string }> = {
  CRITICAL: { label: "Critical", dot: "bg-red-600", chip: "bg-red-600/10 text-red-700 dark:text-red-400", ring: "ring-red-500/40", hex: "#dc2626" },
  HIGH: { label: "Fix now", dot: "bg-orange-500", chip: "bg-orange-500/10 text-orange-700 dark:text-orange-400", ring: "ring-orange-500/40", hex: "#f97316" },
  MEDIUM: { label: "Soon", dot: "bg-amber-400", chip: "bg-amber-400/15 text-amber-700 dark:text-amber-400", ring: "ring-amber-400/40", hex: "#fbbf24" },
  LOW: { label: "Advisory", dot: "bg-sky-500", chip: "bg-sky-500/10 text-sky-700 dark:text-sky-400", ring: "ring-sky-500/40", hex: "#0ea5e9" },
};

export const FAIRNESS_UI: Record<string, { label: string; className: string }> = {
  OK: { label: "Fair", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  ABOVE_LIST: { label: "Above OEM list", className: "bg-red-500/10 text-red-700 dark:text-red-400" },
  ABOVE_STD_TIME: { label: "Above std time", className: "bg-red-500/10 text-red-700 dark:text-red-400" },
  RECENTLY_DONE: { label: "Recently done", className: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
};

export const VISIT_STAGES = [
  { status: "ARRIVED", label: "Arrived" },
  { status: "INSPECTING", label: "Inspecting" },
  { status: "AWAITING_APPROVAL", label: "Awaiting customer" },
  { status: "APPROVED", label: "Approved" },
  { status: "IN_PROGRESS", label: "In progress" },
  { status: "READY", label: "Ready" },
  { status: "DELIVERED", label: "Delivered" },
] as const;
