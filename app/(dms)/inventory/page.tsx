import type { ReactNode } from "react";
import { connection } from "next/server";
import { Bike, CalendarClock, Flame, IndianRupee, Timer } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { InventoryGrid, type InvRow } from "@/components/sales/inventory-grid";
import { BurnCounter } from "@/components/sales/burn-counter";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all } from "@/lib/db";
import { aging, discountRange, holdingRates, yearEnd, yearRisk } from "@/lib/aging";
import { inr, inrShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { candidatesFor } from "@/lib/sales/matchmaking";

export const metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <PageShell title="Inventory" description="Every bike on the lot with what it costs you each day it doesn't sell (inventory funding interest + storage, insurance and upkeep). Aging bikes can find their own buyers.">
      <Inventory />
    </PageShell>
  );
}

async function Inventory() {
  await connection();
  const rates = holdingRates();
  const rows = all<Omit<InvRow, "days" | "perDay" | "burned" | "band" | "matches" | "mfgYear" | "lastYear"> & { arrived_at: string; mfg_date: string | null }>(
    "SELECT id, brand, model, variant, color, vehicle_type, fuel_type, price, cost, status, arrived_at, mfg_date FROM stock_vehicles WHERE status IN ('IN_STOCK','RESERVED')"
  ).map((r) => {
    const a = aging(r, rates);
    const y = yearRisk(r);
    return { ...r, days: a.days, perDay: a.perDay, burned: a.burned, band: a.band, matches: a.days >= 45 ? candidatesFor(r.id).filter((c) => c.score >= 80).length : 0, mfgYear: y.mfgYear, lastYear: y.lastYear };
  });
  const risks = new Map(rows.map((r) => [r.id, yearRisk(r)]));
  const burnDay = rows.reduce((s, r) => s + r.perDay, 0);
  const burned = rows.reduce((s, r) => s + r.burned, 0);
  const value = rows.reduce((s, r) => s + r.cost, 0);
  const old = rows.filter((r) => r.days >= 60).length;
  // year change: unsold bikes on the lot (booked ones already have a buyer)
  const ye = yearEnd();
  const onLot = rows.filter((r) => r.status === "IN_STOCK");
  const lastYearStock = onLot.filter((r) => r.lastYear);
  const turning = ye.soon ? onLot.filter((r) => !r.lastYear) : [];
  const range = (list: typeof rows) => discountRange(list.map((r) => risks.get(r.id)!)).map(inrShort).join("–");

  const kpis = [
    { label: "Bikes on the lot", value: String(rows.length), sub: `${inrShort(value)} at dealer cost`, icon: Bike },
    { label: "Holding cost today", value: `${inr(burnDay)}/day`, sub: `≈ ${inrShort(burnDay * 30)} a month`, icon: Timer },
    { label: "Burned on current stock", live: true, sub: "since each bike arrived", icon: Flame },
    { label: "60+ days old", value: String(old), sub: "candidates for Find buyers", icon: IndianRupee },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardHeader>
              <CardDescription className="flex items-center justify-between">{k.label}<k.icon className="size-4" /></CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {k.live ? <BurnCounter burned={burned} perDay={burnDay} className="text-red-600 dark:text-red-400" /> : k.value}
              </CardTitle>
              <CardDescription className="text-xs">{k.sub}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      {lastYearStock.length > 0 && (
        <YearBanner tone="red" title={`${lastYearStock.length} unsold bike${lastYearStock.length > 1 ? "s" : ""} made in ${ye.year - 1} or earlier`}>
          Buyers see the year of manufacture on the RC, so last year&apos;s stock usually needs about 3–5% off: {range(lastYearStock)} across these bikes. Clear them before newer stock.
        </YearBanner>
      )}
      {turning.length > 0 && (
        <YearBanner tone="amber" title={`Year change in ${ye.daysLeft} day${ye.daysLeft === 1 ? "" : "s"}`}>
          On 1 January, the {turning.length} unsold bikes on the lot become last year&apos;s stock (made in {ye.year}). After that, buyers usually expect about 3–5% off: {range(turning)} across these bikes. Selling them before then avoids it.
        </YearBanner>
      )}
      <InventoryGrid rows={rows} />
    </div>
  );
}

function YearBanner({ tone, title, children }: { tone: "red" | "amber"; title: string; children: ReactNode }) {
  return (
    <div className={cn("flex gap-3 rounded-xl border p-4 text-sm", tone === "red" ? "border-red-500/30 bg-red-500/5" : "border-amber-500/30 bg-amber-500/5")}>
      <CalendarClock className={cn("mt-0.5 size-5 shrink-0", tone === "red" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400")} />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}
