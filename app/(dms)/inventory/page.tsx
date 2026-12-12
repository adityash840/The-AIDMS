import { connection } from "next/server";
import { Bike, Flame, IndianRupee, Timer } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { InventoryGrid, type InvRow } from "@/components/sales/inventory-grid";
import { BurnCounter } from "@/components/sales/burn-counter";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, settingNum } from "@/lib/db";
import { aging } from "@/lib/aging";
import { inr, inrShort } from "@/lib/format";
import { candidatesFor } from "@/lib/sales/matchmaking";

export const metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <PageShell title="Inventory" description="Every bike on the lot with what it costs you each day it doesn't sell (floor-plan interest + depreciation). Aging bikes can find their own buyers.">
      <Inventory />
    </PageShell>
  );
}

async function Inventory() {
  await connection();
  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };
  const rows: InvRow[] = all<Omit<InvRow, "days" | "perDay" | "burned" | "band" | "matches"> & { arrived_at: string }>(
    "SELECT id, brand, model, variant, color, vehicle_type, fuel_type, price, cost, status, arrived_at FROM stock_vehicles WHERE status IN ('IN_STOCK','RESERVED')"
  ).map((r) => {
    const a = aging(r, rates);
    return { ...r, days: a.days, perDay: a.perDay, burned: a.burned, band: a.band, matches: a.days >= 45 ? candidatesFor(r.id).filter((c) => c.score >= 80).length : 0 };
  });
  const burnDay = rows.reduce((s, r) => s + r.perDay, 0);
  const burned = rows.reduce((s, r) => s + r.burned, 0);
  const value = rows.reduce((s, r) => s + r.cost, 0);
  const old = rows.filter((r) => r.days >= 60).length;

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
      <InventoryGrid rows={rows} />
    </div>
  );
}
