import Link from "next/link";
import { connection } from "next/server";
import { Bike, Flame, Users, Wrench } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, settingNum } from "@/lib/db";
import { aging, agingBandStyle } from "@/lib/aging";
import { inr, inrShort, titleCase } from "@/lib/format";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <PageShell title="Good morning 👋" description="Here's what needs your attention across the showroom and service bay today.">
      <Dashboard />
    </PageShell>
  );
}

type Stock = { id: string; brand: string; model: string; color: string; price: number; cost: number; arrived_at: string; status: string };

async function Dashboard() {
  await connection();
  const rates = { floorPlanRate: settingNum("floor_plan_rate", 11), dailyDepreciation: settingNum("daily_depreciation", 0.03) };

  const stock = all<Stock>("SELECT id, brand, model, color, price, cost, arrived_at, status FROM stock_vehicles WHERE status != 'SOLD'")
    .map((v) => ({ ...v, ...aging(v, rates) }));
  const stockValue = stock.reduce((s, v) => s + v.price, 0);
  const burnPerDay = stock.reduce((s, v) => s + v.perDay, 0);
  const burnedSoFar = stock.reduce((s, v) => s + v.burned, 0);
  const costliest = [...stock].sort((a, b) => b.burned - a.burned).slice(0, 5);

  const visits = all<{ status: string; n: number }>(
    "SELECT status, COUNT(*) AS n FROM service_visits WHERE date(created_at) = date('now') GROUP BY status"
  );
  const visitsToday = visits.reduce((s, v) => s + v.n, 0);
  const awaiting = visits.find((v) => v.status === "AWAITING_APPROVAL")?.n ?? 0;

  const leads = all<{ stage: string; n: number }>("SELECT stage, COUNT(*) AS n FROM leads GROUP BY stage");
  const openLeads = leads.filter((l) => !["WON", "LOST"].includes(l.stage)).reduce((s, l) => s + l.n, 0);
  const lostLeads = leads.find((l) => l.stage === "LOST")?.n ?? 0;

  const kpis = [
    { label: "Bikes in stock", value: String(stock.length), sub: `${inrShort(stockValue)} inventory value`, icon: Bike },
    { label: "Lot burn", value: `${inr(burnPerDay)}/day`, sub: `${inrShort(burnedSoFar)} burned on current stock`, icon: Flame, tone: "text-red-600 dark:text-red-400" },
    { label: "Service bay today", value: String(visitsToday), sub: `${awaiting} awaiting customer approval`, icon: Wrench },
    { label: "Open leads", value: String(openLeads), sub: `${lostLeads} lost leads to revive`, icon: Users },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardHeader>
              <CardDescription className="flex items-center justify-between">
                {k.label}
                <k.icon className="size-4 text-muted-foreground" />
              </CardDescription>
              <CardTitle className={`text-2xl tabular-nums ${k.tone ?? ""}`}>{k.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{k.sub}</CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Costliest bikes sitting on the lot</CardTitle>
            <CardDescription>Floor-plan interest + depreciation, accumulated since arrival</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {costliest.map((v) => {
              const band = agingBandStyle[v.band];
              return (
                <Link key={v.id} href={`/inventory/${v.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted/60">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{v.brand} {v.model} <span className="text-muted-foreground">· {v.color}</span></p>
                    <p className="text-xs text-muted-foreground">{v.days} days in stock · {inr(v.perDay)}/day</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${band.className}`}>{band.label}</span>
                    <span className="w-20 text-right font-semibold tabular-nums text-red-600 dark:text-red-400">{inr(v.burned)}</span>
                  </div>
                </Link>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Service bay</CardTitle>
            <CardDescription>Today&apos;s visits by stage</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {visits.map((v) => (
              <div key={v.status} className="flex items-center justify-between text-sm">
                <span>{titleCase(v.status)}</span>
                <Badge variant="secondary">{v.n}</Badge>
              </div>
            ))}
            <Link href="/service" className="block pt-2 text-sm font-medium text-primary hover:underline">Open service bay →</Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
