import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertOctagon, AlertTriangle, ArrowRight, Bike, Bot, CalendarDays, Flame, Info, Inbox, PartyPopper, Sparkles, Users, Wrench } from "lucide-react";
import { SalesChart } from "@/components/dashboard/sales-chart";
import { CountUp } from "@/components/motion/count-up";
import { Gauge } from "@/components/motion/gauge";
import { BurnCounter } from "@/components/sales/burn-counter";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { agingBandStyle } from "@/lib/aging";
import { dashboardData, morningBriefing, type Attention } from "@/lib/dashboard";
import { inr, inrShort } from "@/lib/format";
import { llmConfigured } from "@/lib/llm";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

async function Dashboard() {
  await connection();
  const d = dashboardData();
  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const salesDelta = d.sales.unitsPrev ? Math.round(((d.sales.units30 - d.sales.unitsPrev) / d.sales.unitsPrev) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="animate-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hud-label flex items-center gap-2"><span className="live-dot inline-block size-1.5 rounded-full bg-cyan shadow-[0_0_8px_var(--cyan)]" /> Live · {today} · {d.dealer}</p>
          <h1 className="mt-1 text-4xl md:text-5xl">{greet} <span className="inline-block origin-[70%_70%] animate-[wave_2.2s_ease-in-out_1]">👋</span></h1>
        </div>
        {d.festival && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-sm text-amber-800 dark:text-amber-300">
            <PartyPopper className="size-4" /> {d.festival.name} in {d.festival.days} days · expect +{d.festival.uplift}% demand
          </span>
        )}
      </div>

      {/* Briefing + attention */}
      <div className="stagger grid gap-4 lg:grid-cols-5">
        <Card className="ai-glow bg-gradient-to-br from-ember/[0.07] via-background to-background ring-0 lg:col-span-3">
          <CardHeader>
            <span className="scan" aria-hidden />
            <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-cyan" /> {hour < 12 ? "Morning" : "Today's"} briefing</CardTitle>
            <CardDescription>Written by Claude from today&apos;s numbers across sales, service and stock.</CardDescription>
          </CardHeader>
          <CardContent>
            {llmConfigured() ? (
              <Suspense fallback={<BriefingSkeleton />}>
                <Briefing />
              </Suspense>
            ) : (
              <p className="text-sm text-muted-foreground">Add ANTHROPIC_API_KEY to enable the AI briefing.</p>
            )}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Inbox className="size-4" /> Needs your attention</CardTitle>
            <CardDescription>{d.attention.length ? `${d.attention.length} item${d.attention.length > 1 ? "s" : ""}, most urgent first` : "All clear"}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {d.attention.slice(0, 7).map((a, i) => <AttentionRow key={i} a={a} />)}
            {d.attention.length === 0 && <p className="text-sm text-muted-foreground">Nothing urgent. Run the agents to look for opportunities.</p>}
          </CardContent>
        </Card>
      </div>

      {/* KPIs */}
      <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi href="/inventory" icon={Flame} label="Holding cost of current stock" tone="text-red-600 dark:text-red-400"
          gauge={<Gauge value={d.stock.burnPerDay} max={4000} zones="load" display={`₹${Math.round(d.stock.burnPerDay / 100) / 10}k`} size={84} label="per day" />}
          value={<BurnCounter burned={d.stock.burned} perDay={d.stock.burnPerDay} />}
          sub={`Since each bike arrived · now ${inr(d.stock.burnPerDay)}/day across ${d.stock.units} bikes`} />
        <Kpi href="/service" icon={Wrench} label="Service bay"
          gauge={<Gauge value={d.service.arrived + d.service.awaiting + d.service.working + d.service.ready} max={d.bays} zones="load" size={84} label={`of ${d.bays} slots`} />} value={<CountUp value={d.service.arrived + d.service.awaiting + d.service.working + d.service.ready} />}
          sub={`${d.service.awaiting} awaiting customer · ${d.service.working} in work · ${d.service.ready} ready`} />
        <Kpi href="/leads" icon={Users} label="Open leads"
          gauge={<Gauge value={d.leads.open - d.leads.coldRisk} max={Math.max(1, d.leads.open)} zones="health" display={`${Math.round(((d.leads.open - d.leads.coldRisk) / Math.max(1, d.leads.open)) * 100)}%`} size={84} label="active" />} value={<CountUp value={d.leads.open} />}
          sub={`${d.leads.hot} hot · ${d.leads.newToday} new today · ${d.leads.coldRisk} going cold`} />
        <Kpi href="/bookings" icon={Bike} label="Sold, last 30 days"
          gauge={<Gauge value={d.sales.units30} max={Math.max(1, d.sales.target)} zones="health" display={`${Math.round((d.sales.units30 / Math.max(1, d.sales.target)) * 100)}%`} size={84} label="of OEM target" />} value={<CountUp value={d.sales.units30} />}
          sub={<>{inrShort(d.sales.value30)} ·{" "}<span className={salesDelta >= 0 ? "text-emerald-600" : "text-red-600"}>{salesDelta >= 0 ? "▲" : "▼"} {Math.abs(salesDelta)}% vs previous 30</span></>} />
      </div>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Units sold per week</CardTitle>
            <CardDescription>Last 8 weeks, by brand</CardDescription>
          </CardHeader>
          <CardContent><SalesChart data={d.sales.weeks} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4" /> Today &amp; tomorrow</CardTitle>
            <CardDescription>Test rides and deliveries</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {d.today.length === 0 && <p className="text-sm text-muted-foreground">Nothing scheduled.</p>}
            {d.today.map((t, i) => (
              <Link key={i} href={t.href} className="-mx-2 flex items-start gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
                <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">
                  {new Date(t.at).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                </span>
                <span className="min-w-0">
                  <Badge variant={t.kind === "Delivery" ? "default" : "secondary"} className="mr-1.5">{t.kind}</Badge>
                  {t.who}
                  <span className="block truncate text-xs text-muted-foreground">{t.what}</span>
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Costliest bikes on the lot</CardTitle>
            <CardDescription>Floor-plan interest + depreciation since arrival. Open one to find buyers.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {d.stock.aged.length === 0 && <p className="text-sm text-muted-foreground">No bike older than 60 days.</p>}
            {d.stock.aged.map((v) => {
              const band = agingBandStyle[v.band];
              return (
                <Link key={v.id} href={`/inventory/${v.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted/60">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{v.brand} {v.model} <span className="text-muted-foreground">· {v.color}</span></p>
                    <p className="text-xs text-muted-foreground">{v.days} days · {inr(v.perDay)}/day</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium ring-1", band.className)}>{band.label}</span>
                    <BurnCounter burned={v.burned} perDay={v.perDay} className="w-24 text-right font-mono text-sm font-semibold tabular-nums text-red-600 dark:text-red-400" />
                  </div>
                </Link>
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Bot className="size-4" /> Desk</CardTitle>
            <CardDescription>Work waiting on a decision</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <DeskRow href="/agents" label="Agent proposals" n={d.proposalCount} hint={d.highProposals ? `${d.highProposals} high` : undefined} />
            <DeskRow href="/disputes" label="Quote disputes" n={d.disputes} />
            <DeskRow href="/warranty" label="Warranty claims to submit" n={d.warrantyDrafts} />
            <DeskRow href="/service" label="Quotes awaiting customer" n={d.service.awaiting} />
            <DeskRow href="/inventory" label="Lost leads worth reviving" n={d.leads.lostRevivable} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function Briefing() {
  const d = dashboardData();
  try {
    const b = await morningBriefing(d);
    return (
      <div className="space-y-3">
        <p className="font-heading text-xl leading-snug tracking-tight">{b.headline}</p>
        <ol className="stagger space-y-2">
          {b.bullets.map((x, i) => (
            <li key={i}>
              <Link href={x.href} className="group flex items-start gap-3 rounded-lg p-2 -mx-2 hover:bg-background/80">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ember text-[11px] font-semibold text-white">{i + 1}</span>
                <span className="text-sm">{x.text}</span>
                <ArrowRight className="ml-auto mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    );
  } catch {
    return (
      <ul className="space-y-1 text-sm">
        {d.attention.slice(0, 4).map((a, i) => <li key={i}>• {a.text}</li>)}
        <li className="pt-1 text-xs text-muted-foreground">AI briefing unavailable; showing rule-based priorities.</li>
      </ul>
    );
  }
}

const LEVEL = {
  critical: { icon: AlertOctagon, cls: "text-red-600" },
  warning: { icon: AlertTriangle, cls: "text-amber-600" },
  info: { icon: Info, cls: "text-sky-600" },
};

function AttentionRow({ a }: { a: Attention }) {
  const L = LEVEL[a.level];
  return (
    <Link href={a.href} className="-mx-2 flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
      <L.icon className={cn("mt-0.5 size-4 shrink-0", L.cls)} aria-label={a.level} />
      <span className="min-w-0 flex-1">{a.text}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground">{a.area}</span>
    </Link>
  );
}

function Kpi({ href, icon: Icon, label, value, sub, tone, gauge }: { href: string; icon: typeof Flame; label: string; value: React.ReactNode; sub: React.ReactNode; tone?: string; gauge?: React.ReactNode }) {
  return (
    <Link href={href} className="group">
      <Card className="lift h-full">
        <CardHeader className="space-y-1">
          <CardDescription className="hud-label flex items-center gap-1.5"><Icon className="size-3.5 text-cyan" />{label}</CardDescription>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className={cn("display-num min-w-0 text-2xl", tone)}>{value}</CardTitle>
            {gauge && <div className="-my-2 -mr-2 shrink-0">{gauge}</div>}
          </div>
          <CardDescription className="text-xs">{sub}</CardDescription>
        </CardHeader>
      </Card>
    </Link>
  );
}

function DeskRow({ href, label, n, hint }: { href: string; label: string; n: number; hint?: string }) {
  return (
    <Link href={href} className="-mx-2 flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-muted/60">
      <span>{label}{hint && <span className="ml-1.5 text-xs text-red-600">{hint}</span>}</span>
      <Badge variant={n ? "default" : "secondary"}>{n}</Badge>
    </Link>
  );
}

function BriefingSkeleton() {
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm"><Sparkles className="size-4 animate-pulse text-primary" /> <span className="text-shimmer">Claude is reading today&apos;s numbers…</span></p>
      <Skeleton className="h-5 w-4/5" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-3/4" />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-10 w-64" />
      <div className="grid gap-4 lg:grid-cols-5"><Skeleton className="h-56 rounded-xl lg:col-span-3" /><Skeleton className="h-56 rounded-xl lg:col-span-2" /></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
