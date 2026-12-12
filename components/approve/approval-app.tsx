"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BadgeCheck, CheckCircle2, ChevronDown, Flag, Loader2, Lock, Plus, ShieldCheck, Sparkles, Wrench, XCircle } from "lucide-react";
import { toast } from "sonner";
import { approveQuoteAction, createDisputeAction, escalateDisputeAction } from "@/app/approve/[token]/actions";
import dynamic from "next/dynamic";
import { BikeDiagram } from "@/components/approve/bike-diagram";
import { Gauge } from "@/components/motion/gauge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ApprovalView, CustomerFinding, CustomerLine } from "@/lib/service/customer-view";
import { SEVERITY_UI } from "@/lib/service/ui";
import { cn } from "@/lib/utils";

const BikeViewer = dynamic(() => import("@/components/three/bike-viewer").then((m) => m.BikeViewer), { ssr: false });

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n));
const WEIGHT = { CRITICAL: 18, HIGH: 10, MEDIUM: 5, LOW: 2 } as const;
const health = (sev: (keyof typeof WEIGHT)[]) => Math.max(15, 100 - sev.reduce((s, x) => s + WEIGHT[x], 0));
const REASONS = ["PRICE_HIGH", "NOT_NEEDED", "DIDNT_ASK", "UNCLEAR", "OTHER"] as const;

export function ApprovalApp({ view }: { view: ApprovalView }) {
  const s = (k: string, vars?: Record<string, string | number>) => {
    let x = view.strings[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) x = x.replaceAll(`{${a}}`, String(b));
    return x;
  };
  const router = useRouter();
  const locked = view.quote?.status !== "SENT";
  const [selected, setSelected] = useState<Set<string>>(() => {
    if (locked) return new Set(view.findings.filter((f) => f.lines.some((l) => l.decision === "APPROVED")).map((f) => f.id));
    return new Set(view.findings.filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH").map((f) => f.id));
  });
  const [accs, setAccs] = useState<Set<string>>(() => new Set(view.accessories.filter((a) => a.added).map((a) => a.id)));
  const [ack, setAck] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [disputeFor, setDisputeFor] = useState<CustomerFinding | null>(null);
  const [pending, start] = useTransition();

  const totals = useMemo(() => {
    let pay = 0, covered = 0;
    for (const l of view.baseLines) (l.coverage === "PAID" ? (pay += l.line_total) : (covered += l.line_total));
    for (const f of view.findings) if (selected.has(f.id)) { pay += f.paid; covered += f.covered; }
    for (const a of view.accessories) if (accs.has(a.id)) pay += a.price * (1 + a.tax_rate / 100);
    return { pay, covered };
  }, [selected, accs, view]);

  const now = view.visit.health_score ?? health(view.findings.map((f) => f.severity));
  const after = health(view.findings.filter((f) => !selected.has(f.id)).map((f) => f.severity));
  const declinedSafety = view.findings.filter((f) => f.safety && !selected.has(f.id));
  const disputeOf = (id: string) => view.disputes.find((d) => d.finding_id === id);

  const toggle = (id: string) => !locked && setSelected((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const preset = (p: "essential" | "recommended" | "all" | "none") =>
    !locked && setSelected(new Set(p === "none" ? [] : view.findings.filter((f) => p === "all" || f.severity === "CRITICAL" || f.severity === "HIGH" || (p === "recommended" && f.severity === "MEDIUM")).map((f) => f.id)));
  const scrollTo = (id: string) => {
    setOpen((o) => new Set(o).add(id));
    document.getElementById(`f-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  // nothing ticked → the main button declines the repairs instead of approving
  const declining = selected.size === 0 && accs.size === 0;
  const needAck = declinedSafety.length > 0 && !ack;

  function submit() {
    if (needAck) { setNudge(true); toast.warning(s("approve.ackFirst")); return; }
    start(async () => {
      const r = await approveQuoteAction(view.token, [...selected], [...accs], ack);
      if (r.ok) { toast.success(r.declined ? s("approve.declined.title") : s("approve.done.title")); router.refresh(); }
      else toast.error(r.error);
    });
  }

  const groups = [
    { key: "must", label: s("approve.group.must"), items: view.findings.filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH") },
    { key: "soon", label: s("approve.group.soon"), items: view.findings.filter((f) => f.severity === "MEDIUM") },
    { key: "advisory", label: s("approve.group.advisory"), items: view.findings.filter((f) => f.severity === "LOW") },
  ].filter((g) => g.items.length);

  return (
    <main lang={view.lang} className="hud-canvas min-h-dvh pb-44">
      {/* Hero */}
      <div className="hero-gradient px-4 pb-16 pt-5 text-foreground">
        <div className="mx-auto flex max-w-md items-center justify-between">
          <span className="text-sm font-medium opacity-90">{view.dealer}</span>
          <nav aria-label={s("common.language")} className="flex gap-1 rounded-full bg-white/15 p-1">
            {view.offered.map((l) => (
              <Link key={l.code} href={`?lang=${l.code}`} replace className={cn("rounded-full px-2.5 py-1 text-xs font-medium transition", l.code === view.lang ? "bg-cyan text-primary-foreground shadow-[0_0_14px_-2px_var(--cyan)]" : "text-foreground/80 hover:bg-white/10")}>{l.label}</Link>
            ))}
          </nav>
        </div>
        <div className="mx-auto mt-5 max-w-md">
          <p className="text-sm opacity-80">{s("approve.title")} · {view.visit.customer.split(" ")[0]}</p>
          <h1 className="mt-1 text-3xl">{view.visit.brand} {view.visit.model}</h1>
          <p className="font-mono text-xs opacity-80">{view.visit.reg_no}</p>
        </div>
      </div>

      <div className="stagger mx-auto -mt-10 max-w-md space-y-4 px-4">
        {/* Job card (after approval) */}
        {view.job && (
          <section className="rounded-2xl bg-emerald-600 p-5 text-white shadow-sm">
            <p className="flex items-center gap-2 text-lg font-semibold"><CheckCircle2 className="size-5" /> {s("approve.done.title")}</p>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <div><dt className="opacity-80">{s("approve.done.jobcard")}</dt><dd className="font-mono font-medium">{view.job.number}</dd></div>
              <div><dt className="opacity-80">{s("approve.done.readyBy")}</dt><dd className="font-medium">{view.job.eta ? new Date(view.job.eta).toLocaleString(`${view.lang}-IN`, { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }) : "—"}</dd></div>
              <div><dt className="opacity-80">{s("approve.done.total")}</dt><dd className="font-medium">{inr(view.job.total)}</dd></div>
            </dl>
            <p className="mt-3 text-sm opacity-90">{s("approve.done.tracker")}</p>
          </section>
        )}

        {/* All repairs declined */}
        {view.quote?.status === "DECLINED" && (
          <section className="rounded-2xl bg-background p-5 shadow-sm ring-1 ring-foreground/10">
            <p className="flex items-center gap-2 text-lg font-semibold"><XCircle className="size-5 text-muted-foreground" /> {s("approve.declined.title")}</p>
            <p className="mt-2 text-sm text-muted-foreground">{s("approve.declined.body")}</p>
          </section>
        )}

        {/* Bike + health */}
        <section className="rounded-2xl bg-background p-4 shadow-sm ring-1 ring-foreground/5">
          {view.visit.model3d ? (
            <BikeViewer
              model={view.visit.model3d}
              hotspots={view.findings.map((f) => ({ key: f.hotspot_key, findingId: f.id, color: SEVERITY_UI[f.severity].hex, fixed: selected.has(f.id), label: f.title }))}
              onSelect={scrollTo}
            />
          ) : (
            <BikeDiagram
              type={view.visit.vehicle_type}
              hotspots={view.findings.map((f) => ({ key: f.hotspot_key, findingId: f.id, color: SEVERITY_UI[f.severity].hex, fixed: selected.has(f.id), label: f.title }))}
              onSelect={scrollTo}
            />
          )}
          <p className="mt-1 text-center text-xs text-muted-foreground">{s("approve.tapHint")}</p>
          {view.visit.model3d && <p className="text-center text-[10px] text-muted-foreground/70"><a href={view.visit.model3d.url} target="_blank" rel="noreferrer">3D: {view.visit.model3d.credit}</a></p>}
          <div className="mt-3 flex items-center justify-center gap-8">
            <Gauge label={s("approve.healthNow")} value={now} size={120} />
            <span className="text-2xl text-cyan" aria-hidden>→</span>
            <Gauge label={s("approve.healthAfter")} value={after} size={120} />
          </div>
        </section>

        {/* Revision banner */}
        {view.revision && view.revision.diff.length > 0 && (
          <section className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300"><BadgeCheck className="size-4" /> {s("approve.revised")} (v{view.revision.from} → v{view.revision.to})</p>
            <ul className="mt-2 space-y-1">
              {view.revision.diff.map((d, i) => (
                <li key={i} className="flex justify-between gap-2"><span>{d.description}</span><span className="tabular-nums"><s className="text-muted-foreground">{inr(d.before)}</s> → <b>{inr(d.after)}</b></span></li>
              ))}
            </ul>
          </section>
        )}

        {/* Presets */}
        {!locked && view.findings.length > 0 && (
          <div className="flex gap-2">
            {(["essential", "recommended", "all", "none"] as const).map((p) => (
              <button key={p} onClick={() => preset(p)} className="flex-1 rounded-full border bg-background px-3 py-2 text-xs font-medium shadow-xs hover:border-primary hover:text-primary">{s(`approve.pkg.${p}`)}</button>
            ))}
          </div>
        )}

        {/* Findings */}
        {groups.map((g) => (
          <section key={g.key} className="stagger space-y-2">
            <h2 className="px-1 text-sm font-semibold text-muted-foreground">{g.label}</h2>
            {g.items.map((f) => {
              const on = selected.has(f.id);
              const disp = disputeOf(f.id);
              const isOpen = open.has(f.id);
              const ui = SEVERITY_UI[f.severity];
              return (
                <article key={f.id} id={`f-${f.id}`} className={cn("scroll-mt-24 overflow-hidden rounded-2xl bg-background shadow-sm ring-1 transition", on ? "ring-primary/40" : "ring-foreground/5")}>
                  <div className="flex gap-3 p-4">
                    <button
                      onClick={() => toggle(f.id)}
                      disabled={locked}
                      aria-pressed={on}
                      aria-label={f.title}
                      className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border-2 transition", on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}
                    >
                      {on && <CheckCircle2 className="size-4" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium leading-snug">{f.title}</p>
                        <p className="shrink-0 text-right font-semibold tabular-nums">
                          {f.coverage === "WARRANTY" ? <span className="text-sm text-emerald-600">{s("approve.warranty")}</span> : f.paid ? inr(f.paid) : <span className="text-sm text-muted-foreground">{s("approve.noCharge")}</span>}
                        </p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", ui.chip)}>{s(`severity.${f.severity}`)}</span>
                        {f.safety && <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px]"><ShieldCheck className="size-3" /> safety</span>}
                        {disp && <span className="rounded bg-ember/10 px-1.5 py-0.5 text-[11px] font-medium text-orange-800 dark:text-orange-300">{s(`approve.dispute.status.${disp.status}`)}</span>}
                      </div>
                      <p className="mt-2 text-sm">{f.explanation}</p>
                      <div className="mt-2 grid gap-1.5 text-sm">
                        {f.risk && <p className="rounded-lg bg-red-500/5 px-2.5 py-1.5"><span className="font-medium text-red-700 dark:text-red-400">{s("approve.ifSkip")}: </span>{f.risk}</p>}
                        {f.delay && <p className="rounded-lg bg-amber-500/5 px-2.5 py-1.5"><span className="font-medium text-amber-700 dark:text-amber-400">{s("approve.delay")}: </span>{f.delay}</p>}
                      </div>
                      {disp?.reply && (
                        <p className="mt-2 rounded-lg border-l-2 border-ember bg-ember/5 px-2.5 py-1.5 text-sm"><span className="font-medium">{s("approve.dispute.reply")}: </span>{disp.reply}</p>
                      )}
                      <div className="mt-3 flex items-center justify-between">
                        <button onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                          {s("approve.breakdown")} <ChevronDown className={cn("size-4 transition", isOpen && "rotate-180")} />
                        </button>
                        {!locked && !disp && f.lines.length > 0 && (
                          <button onClick={() => setDisputeFor(f)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Flag className="size-3.5" /> {s("approve.dispute")}</button>
                        )}
                        {disp && disp.status !== "ESCALATED" && disp.status === "RESOLVED" && (
                          <button onClick={() => start(() => escalateDisputeAction(disp.id))} className="text-xs text-muted-foreground underline">{s("approve.dispute.escalate")}</button>
                        )}
                      </div>
                    </div>
                  </div>
                  {isOpen && <Breakdown lines={f.lines} s={s} />}
                </article>
              );
            })}
          </section>
        ))}

        {/* Base package */}
        {view.baseLines.length > 0 && (
          <section className="rounded-2xl bg-background p-4 shadow-sm ring-1 ring-foreground/5">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Wrench className="size-4" /> {s("approve.package")}</h2>
            <Breakdown lines={view.baseLines} s={s} flat />
          </section>
        )}

        {/* Accessories */}
        {view.accessories.length > 0 && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-1.5 px-1 text-sm font-semibold text-muted-foreground"><Sparkles className="size-4" /> {s("approve.accessories")}</h2>
            <div className="grid gap-2">
              {view.accessories.map((a) => {
                const on = accs.has(a.id);
                return (
                  <div key={a.id} className="flex items-center gap-3 rounded-2xl bg-background p-3 shadow-sm ring-1 ring-foreground/5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{a.name}</p>
                      <p className="text-xs text-muted-foreground">{a.reason}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums">{inr(a.price * (1 + a.tax_rate / 100))}</p>
                      <button
                        disabled={locked}
                        onClick={() => setAccs((x) => { const n = new Set(x); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })}
                        className={cn("mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", on ? "bg-emerald-600 text-white" : "border hover:border-primary hover:text-primary")}
                      >
                        {on ? <CheckCircle2 className="size-3.5" /> : <Plus className="size-3.5" />} {on ? s("approve.added") : s("approve.add")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {view.quote && !locked && (
          <p className="flex gap-2 px-1 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3.5 shrink-0" /> {s("approve.priceLock", { date: new Date(view.quote.valid_until).toLocaleString(`${view.lang}-IN`, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) })}</p>
        )}
        <p className="pt-2 text-center text-xs text-muted-foreground">{s("common.disclaimer")}</p>
      </div>

      {/* Sticky total + approve */}
      {view.quote && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur">
          <div className="mx-auto max-w-md space-y-2 px-4 py-3">
            {!locked && declinedSafety.length > 0 && (
              <label className={cn("flex items-start gap-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-800 dark:text-red-300", nudge && !ack && "ring-2 ring-red-500")}>
                <input type="checkbox" checked={ack} onChange={(e) => { setAck(e.target.checked); setNudge(false); }} className="mt-0.5 size-4" />
                <span><AlertTriangle className="mr-1 inline size-3.5" />{s("approve.declinedWarn", { n: declinedSafety.length })} {s("approve.ack")}</span>
              </label>
            )}
            {!locked && declining && (
              <p className="text-xs text-muted-foreground">{view.baseLines.length ? s("approve.declineNote.service") : s("approve.declineNote.none")}</p>
            )}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">{s("approve.youPay")}</p>
                <p className="text-xl font-semibold tabular-nums">{inr(totals.pay)}</p>
                {totals.covered > 0 && <p className="text-xs text-emerald-600">{s("approve.covered")} {inr(totals.covered)}</p>}
              </div>
              {!locked ? (
                <button
                  onClick={submit}
                  disabled={pending}
                  className={cn(
                    "inline-flex h-12 items-center gap-2 rounded-xl px-5 font-semibold shadow-md transition disabled:opacity-50",
                    declining && !view.baseLines.length ? "border border-red-500/50 bg-background text-red-600 dark:text-red-400" : "bg-primary text-primary-foreground",
                    needAck && "opacity-70"
                  )}
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : declining && !view.baseLines.length ? <XCircle className="size-5" /> : <CheckCircle2 className="size-5" />}
                  {pending
                    ? declining ? s("approve.declining") : s("approve.approving")
                    : declining ? s("approve.declineBtn") : selected.size ? s("approve.approveBtn", { n: selected.size }) : s("approve.confirmBtn")}
                </button>
              ) : view.quote.status === "DECLINED" ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground"><XCircle className="size-4" /> {s("approve.declined.title")}</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/10 px-4 py-2 text-sm font-semibold text-emerald-700"><CheckCircle2 className="size-4" /> {view.job?.number}</span>
              )}
            </div>
          </div>
        </div>
      )}

      <DisputeSheet finding={disputeFor} onClose={() => setDisputeFor(null)} token={view.token} s={s} slaMins={view.slaMins} />
    </main>
  );
}

function Breakdown({ lines, s, flat }: { lines: CustomerLine[]; s: (k: string) => string; flat?: boolean }) {
  return (
    <div className={cn("space-y-1.5 text-sm", !flat && "border-t bg-muted/30 px-4 py-3")}>
      {lines.map((l) => {
        const base = l.line_total - l.tax_amount;
        const fairPart = l.kind === "PART" && l.oem_list_price != null && l.unit_price <= l.oem_list_price;
        const fairLab = l.kind === "LABOUR" && l.std_labour_hrs != null && (l.labour_hrs ?? 0) <= l.std_labour_hrs;
        return (
          <div key={l.id} className="rounded-lg bg-background p-2.5 ring-1 ring-foreground/5">
            <div className="flex justify-between gap-2">
              <span className="min-w-0"><span className="text-xs text-muted-foreground">{l.kind === "LABOUR" ? s("approve.labour") : s("approve.part")} · </span>{l.description}</span>
              <span className="shrink-0 font-medium tabular-nums">{l.coverage === "PAID" ? inr(l.line_total) : <span className="text-emerald-600">{l.coverage === "FREE" ? s("approve.free") : s("approve.warranty")}</span>}</span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {l.kind === "LABOUR"
                ? `${l.labour_hrs} h × ${inr(l.labour_rate ?? 0)} = ${inr(base)} · ${s("approve.stdTime")} ${l.std_labour_hrs} h`
                : `${l.part_no ?? ""} · ${inr(l.unit_price)}${l.oem_list_price ? ` · ${s("approve.listPrice")} ${inr(l.oem_list_price)}` : ""}`}
              {` · ${s("approve.gst")} ${inr(l.tax_amount)}`}
            </p>
            {(fairPart || fairLab) && (
              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"><BadgeCheck className="size-3.5" /> {fairPart ? s("approve.fair") : s("approve.fairLabour")}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DisputeSheet({ finding, onClose, token, s, slaMins }: { finding: CustomerFinding | null; onClose: () => void; token: string; s: (k: string, v?: Record<string, string | number>) => string; slaMins: number }) {
  const [reason, setReason] = useState<(typeof REASONS)[number]>("PRICE_HIGH");
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Sheet open={!!finding} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="mx-auto max-w-md rounded-t-2xl">
        <SheetHeader>
          <SheetTitle>{s("approve.dispute.title")}</SheetTitle>
          <p className="text-sm text-muted-foreground">{finding?.title}</p>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-6">
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button key={r} onClick={() => setReason(r)} className={cn("rounded-full border px-3 py-1.5 text-sm", reason === r ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary")}>{s(`approve.dispute.${r}`)}</button>
            ))}
          </div>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder={s("approve.dispute.comment")} className="w-full rounded-lg border bg-background p-2 text-sm outline-none focus:ring-2 focus:ring-ring/40" />
          <p className="text-xs text-muted-foreground">{s("approve.dispute.sla", { mins: slaMins })}</p>
          <button
            disabled={pending || !finding}
            onClick={() =>
              start(async () => {
                const r = await createDisputeAction(token, finding!.id, reason, comment);
                if (r.ok) { toast.success(s("approve.dispute.status.OPEN")); setComment(""); onClose(); router.refresh(); }
                else toast.error(r.error);
              })
            }
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-50"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Flag className="size-4" />} {s("approve.dispute.send")}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
