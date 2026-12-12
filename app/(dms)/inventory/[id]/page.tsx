import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { GridSkeleton } from "@/components/layout/page-shell";
import { BurnCounter } from "@/components/sales/burn-counter";
import { FindBuyers } from "@/components/sales/find-buyers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all } from "@/lib/db";
import { agingBandStyle, yearRisk } from "@/lib/aging";
import { date, inr } from "@/lib/format";
import { stockWithAging } from "@/lib/sales/matchmaking";
import { cn } from "@/lib/utils";

export const metadata = { title: "Bike" };

export default function BikePage({ params }: PageProps<"/inventory/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Inventory</Link>
      <Suspense fallback={<GridSkeleton cards={2} />}>
        <Bike params={params} />
      </Suspense>
    </div>
  );
}

async function Bike({ params }: { params: PageProps<"/inventory/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  const s = stockWithAging(id);
  if (!s) notFound();
  const band = agingBandStyle[s.band];
  const sold90 = all<{ n: number }>("SELECT COUNT(*) AS n FROM stock_vehicles WHERE model = ? AND status = 'SOLD' AND julianday('now') - julianday(sold_at) <= 90", s.model)[0]?.n ?? 0;
  const soldColor = all<{ n: number }>("SELECT COUNT(*) AS n FROM stock_vehicles WHERE model = ? AND color = ? AND status = 'SOLD' AND julianday('now') - julianday(sold_at) <= 90", s.model, s.color)[0]?.n ?? 0;
  const margin = s.price - s.cost;
  const yr = yearRisk(s);
  const made = new Date(yr.mfgDate).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <p className="text-sm text-muted-foreground">{s.brand}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{s.model} <span className="text-muted-foreground">· {s.variant}</span></h1>
          <p className="text-sm text-muted-foreground">{s.color} · arrived {date(s.arrived_at)} · {s.status.toLowerCase().replace("_", " ")}</p>
        </div>
        <Card className={cn(s.days >= 60 && "border-red-500/40")}>
          <CardHeader>
            <CardDescription className="flex items-center justify-between">Cost of this bike sitting unsold <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1", band.className)}>{band.label}</span></CardDescription>
            <CardTitle className="text-4xl tabular-nums"><BurnCounter burned={s.burned} perDay={s.perDay} className={s.days >= 60 ? "text-red-600 dark:text-red-400" : ""} /></CardTitle>
            <CardDescription>{s.days} days on the lot · <b>{inr(s.perDay)}</b> every day it waits</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Inventory funding interest</span><span className="tabular-nums">{inr(s.interestPerDay)}/day</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Storage, insurance &amp; upkeep</span><span className="tabular-nums">{inr(s.upkeepPerDay)}/day</span></div>
            <div className="flex justify-between border-t pt-2"><span className="text-muted-foreground">Dealer margin left</span><span className="font-medium tabular-nums">{inr(margin - s.burned)} <span className="text-xs text-muted-foreground">of {inr(margin)}</span></span></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-red-500" style={{ width: `${Math.min(100, (s.burned / margin) * 100)}%` }} /></div>
            <p className="text-xs text-muted-foreground">{Math.round((s.burned / margin) * 100)}% of the margin on this bike is already gone.</p>
            <div className="flex justify-between border-t pt-2"><span className="text-muted-foreground">Made</span><span>{made}</span></div>
            {s.status === "IN_STOCK" && yr.lastYear && (
              <p className="rounded-lg bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-400">Last year&apos;s stock: buyers see {yr.mfgYear} on the RC, so expect to give about {inr(yr.discount[0])}–{inr(yr.discount[1])} off.</p>
            )}
            {s.status === "IN_STOCK" && yr.turnsOldInDays != null && (
              <p className="rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-400">Becomes last year&apos;s stock on 1 January ({yr.turnsOldInDays} day{yr.turnsOldInDays === 1 ? "" : "s"}). After that, buyers usually expect about {inr(yr.discount[0])}–{inr(yr.discount[1])} off.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Demand</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>{s.model}: <b>{sold90}</b> sold in the last 90 days</p>
            <p>{s.color}: <b>{soldColor}</b> of those</p>
            <p className="text-muted-foreground">Price {inr(s.price)} · dealer cost {inr(s.cost)}</p>
          </CardContent>
        </Card>
      </div>
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Find buyers</CardTitle>
          <CardDescription>Instead of waiting for a buyer to walk in, the bike looks for one.</CardDescription>
        </CardHeader>
        <CardContent>
          {s.status === "IN_STOCK" ? <FindBuyers stockId={s.id} bike={`${s.brand} ${s.model} (${s.color})`} maxOffer={s.maxOffer} /> : <p className="text-sm text-muted-foreground">This bike is {s.status.toLowerCase().replace("_", " ")}.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
