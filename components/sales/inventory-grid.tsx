"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Flame, Users } from "lucide-react";
import { BurnCounter } from "@/components/sales/burn-counter";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

export type InvRow = {
  id: string; brand: string; model: string; variant: string; color: string; vehicle_type: string; fuel_type: string; price: number; cost: number;
  status: string; days: number; perDay: number; burned: number; band: "fresh" | "watch" | "aging" | "critical"; matches: number;
  mfgYear: number; lastYear: boolean;
};

const BAND = {
  fresh: { label: "Fresh", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-500" },
  watch: { label: "Watch", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400", bar: "bg-amber-500" },
  aging: { label: "Aging", cls: "bg-orange-500/10 text-orange-700 dark:text-orange-400", bar: "bg-orange-500" },
  critical: { label: "Critical", cls: "bg-red-500/10 text-red-700 dark:text-red-400", bar: "bg-red-500" },
};
const SWATCH: Record<string, string> = {
  red: "#dc2626", black: "#111827", white: "#f9fafb", blue: "#2563eb", grey: "#6b7280", silver: "#cbd5e1",
};
const swatch = (c: string) => SWATCH[Object.keys(SWATCH).find((k) => c.toLowerCase().includes(k)) ?? "grey"];
const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n));

export function InventoryGrid({ rows }: { rows: InvRow[] }) {
  const [brand, setBrand] = useState("All");
  const [band, setBand] = useState<"all" | "60">("all");
  const [cut, setCut] = useState(3);
  const brands = ["All", ...Array.from(new Set(rows.map((r) => r.brand)))];

  const shown = useMemo(
    () => rows.filter((r) => (brand === "All" || r.brand === brand) && (band === "all" || r.days >= 60)).sort((a, b) => b.burned - a.burned),
    [rows, brand, band]
  );

  // What-if: cut price of 60+ day bikes by `cut`% → discount cost vs daily holding cost saved
  const old = rows.filter((r) => r.days >= 60 && r.status === "IN_STOCK");
  const discount = old.reduce((s, r) => s + (r.price * cut) / 100, 0);
  const perDay = old.reduce((s, r) => s + r.perDay, 0);
  const breakEven = perDay ? Math.ceil(discount / perDay) : 0;

  return (
    <div className="space-y-5">
      {old.length > 0 && (
        <div className="rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">What if I cut prices on the {old.length} bikes older than 60 days by <b>{cut}%</b>?</p>
            <span className="text-xs text-muted-foreground">They cost {inr(perDay)}/day to hold</span>
          </div>
          <Slider className="my-4" min={0} max={8} step={0.5} value={[cut]} onValueChange={(v) => setCut(Array.isArray(v) ? v[0] : v)} />
          <p className="text-sm">
            Discount cost <b>{inr(discount)}</b>. That equals <b>{breakEven} days</b> of holding cost.{" "}
            {breakEven <= 45
              ? <span className="text-emerald-700 dark:text-emerald-400">If it sells them within ~{breakEven} days sooner, the cut pays for itself.</span>
              : <span className="text-amber-700 dark:text-amber-400">Steep: try “Find buyers” on each bike before discounting.</span>}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {brands.map((b) => (
          <button key={b} onClick={() => setBrand(b)} className={cn("rounded-full border px-3 py-1 text-sm", brand === b ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary")}>{b}</button>
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
        <button onClick={() => setBand(band === "all" ? "60" : "all")} className={cn("rounded-full border px-3 py-1 text-sm", band === "60" ? "border-red-500 bg-red-500 text-white" : "hover:border-red-500")}>
          <Flame className="mr-1 inline size-3.5" /> 60+ days only
        </button>
      </div>

      <div className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((r) => {
          const b = BAND[r.band];
          return (
            <Link key={r.id} href={`/inventory/${r.id}`} className="lift group rounded-xl border bg-card p-4 hover:border-primary/40">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{r.brand}</p>
                  <p className="truncate font-semibold">{r.model}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="inline-block size-3 rounded-full ring-1 ring-foreground/20" style={{ background: swatch(r.color) }} /> {r.color} · {r.variant}
                  </p>
                </div>
                <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", b.cls)}>{b.label}</span>
              </div>
              <p className="display-num mt-3 text-xl">{inr(r.price)}</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full", b.bar)} style={{ width: `${Math.min(100, (r.days / 120) * 100)}%` }} />
              </div>
              <div className="mt-2 flex items-baseline justify-between text-xs">
                <span className="text-muted-foreground">{r.days} days · {inr(r.perDay)}/day</span>
                <BurnCounter burned={r.burned} perDay={r.perDay} className={cn("font-mono font-medium tabular-nums", r.days >= 60 ? "text-red-600" : "text-muted-foreground")} />
              </div>
              {r.status !== "IN_STOCK" && <p className="mt-2 text-xs font-medium text-amber-600">{r.status.replace("_", " ").toLowerCase()}</p>}
              {r.lastYear && r.status === "IN_STOCK" && <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">Made {r.mfgYear}: expect 3–5% off</p>}
              {r.days >= 45 && r.status === "IN_STOCK" && (
                <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary group-hover:underline"><Users className="size-3.5" /> Find buyers{r.matches ? ` · ${r.matches} likely` : ""}</p>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
