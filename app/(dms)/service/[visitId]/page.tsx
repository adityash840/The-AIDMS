import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, ExternalLink, ShieldCheck, Sparkles } from "lucide-react";
import { GridSkeleton } from "@/components/layout/page-shell";
import { DraftClaimButton } from "@/components/service/claim-actions";
import { InspectionForm } from "@/components/service/inspection-form";
import { EditQuoteButton, FixButton, ReinspectButton, SendQuoteMenu, StatusButton } from "@/components/service/quote-actions";
import { QuoteEditor } from "@/components/service/quote-editor";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, get, setting } from "@/lib/db";
import { date, inr, relDays } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";
import { currentQuote, type QuoteLine } from "@/lib/service/quote";
import { systemsFor, type Severity } from "@/lib/service/systems";
import { SEVERITY_UI, VISIT_STAGES } from "@/lib/service/ui";
import { cn } from "@/lib/utils";

export const metadata = { title: "Service visit" };

export default function VisitPage({ params }: PageProps<"/service/[visitId]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
      <Link href="/service" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Service bay
      </Link>
      <Suspense fallback={<GridSkeleton cards={3} />}>
        <Visit params={params} />
      </Suspense>
    </div>
  );
}

type V = {
  id: string; status: string; type: string; km: number; complaint: string | null; health_score: number | null; approval_token: string; created_at: string;
  owned_vehicle_id: string; reg_no: string; brand: string; model: string; vehicle_type: string; year: number; warranty_until: string;
  customer: string; phone: string; language: string; advisor: string | null; mechanic: string | null; bay: string | null;
};
type F = { id: string; hotspot_key: string; title: string; mechanic_note: string; severity: Severity; coverage: string; customer_explanation: string };

async function Visit({ params }: { params: PageProps<"/service/[visitId]">["params"] }) {
  const { visitId } = await params;
  await connection();
  const v = get<V>(
    `SELECT v.id, v.status, v.type, v.km, v.complaint, v.health_score, v.approval_token, v.created_at, v.owned_vehicle_id,
            o.reg_no, o.brand, o.model, o.vehicle_type, o.year, o.warranty_until, c.name AS customer, c.phone, c.language,
            a.name AS advisor, m.name AS mechanic, m.bay
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id
     LEFT JOIN staff a ON a.id = v.advisor_id LEFT JOIN staff m ON m.id = v.mechanic_id WHERE v.id = ?`,
    visitId
  );
  if (!v) notFound();

  const findings = all<F>("SELECT id, hotspot_key, title, mechanic_note, severity, coverage, customer_explanation FROM findings WHERE visit_id = ? AND removed = 0 ORDER BY rank_score DESC", visitId);
  const quote = currentQuote(visitId);
  const lines = quote ? all<QuoteLine>("SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY finding_id IS NOT NULL, rowid", quote.id) : [];
  const job = get<{ number: string; technician: string | null; eta: string | null; total: number; status: string }>("SELECT number, technician, eta, total, status FROM job_cards WHERE visit_id = ?", visitId);
  const history = all<{ date: string; km: number; description: string; amount: number }>("SELECT date, km, description, amount FROM service_history WHERE owned_vehicle_id = ? ORDER BY date DESC LIMIT 5", v.owned_vehicle_id);
  const underWarranty = new Date(v.warranty_until).getTime() > Date.now();
  const stageIdx = VISIT_STAGES.findIndex((s) => s.status === v.status);
  const flaggedLines = lines.filter((l) => l.fairness_flag && !["OK"].includes(l.fairness_flag));
  const approveUrl = `/approve/${v.approval_token}`;
  const dealer = setting("dealer_name") ?? "Dealer";
  const editable = quote?.status === "DRAFT";
  // catalogue for the add-line form: only what fits this bike
  const parts = editable ? all<{ part_no: string; name: string; price: number }>("SELECT part_no, name, price FROM parts WHERE (brand = '*' OR brand = ?) AND (vehicle_type = '*' OR vehicle_type = ?) ORDER BY system, name", v.brand, v.vehicle_type) : [];
  const labour = editable ? all<{ code: string; name: string; std_hrs: number }>("SELECT code, name, std_hrs FROM labour_ops WHERE vehicle_type = '*' OR vehicle_type = ? ORDER BY system, name", v.vehicle_type) : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-sm text-muted-foreground">{v.reg_no}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{v.brand} {v.model} <span className="text-muted-foreground">· {v.year}</span></h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {v.customer} · {isLang(v.language) ? LANGS[v.language].native : v.language} · {v.km.toLocaleString("en-IN")} km · {v.type.toLowerCase()} visit
            {underWarranty && <Badge variant="secondary" className="ml-2 gap-1"><ShieldCheck className="size-3" /> Warranty till {date(v.warranty_until)}</Badge>}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">Advisor: {v.advisor ?? "—"} · Mechanic: {v.mechanic ? `${v.mechanic}${v.bay ? ` (${v.bay})` : ""}` : "unassigned"}</p>
        </div>
        {v.health_score != null && (
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Health score</p>
            <p className={cn("text-3xl font-semibold tabular-nums", v.health_score < 50 ? "text-red-600" : v.health_score < 75 ? "text-amber-600" : "text-emerald-600")}>{v.health_score}<span className="text-base text-muted-foreground">/100</span></p>
          </div>
        )}
      </div>

      {/* Stage strip */}
      <ol className="flex flex-wrap gap-1 text-xs">
        {VISIT_STAGES.map((s, i) => (
          <li key={s.status} className={cn("rounded-full px-2.5 py-1", i < stageIdx ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : i === stageIdx ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{s.label}</li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Inspection */}
          {!quote && ["ARRIVED", "INSPECTING"].includes(v.status) && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle>Inspection</CardTitle>
                  <EditQuoteButton visitId={v.id} label="Skip AI · write quote manually" variant="ghost" />
                </div>
                <CardDescription>Mark each system, add notes or just speak. Claude ranks the problems, picks catalogue parts and writes customer explanations in {isLang(v.language) ? LANGS[v.language].name : "their language"}.</CardDescription>
              </CardHeader>
              <CardContent>
                <InspectionForm visitId={v.id} items={systemsFor(v.vehicle_type).map((s) => ({ key: s.key, label: s.label }))} complaint={v.complaint} />
              </CardContent>
            </Card>
          )}

          {/* Findings */}
          {findings.length > 0 && (
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Findings, ranked by criticality</CardTitle>
                    <CardDescription>Safety items (brakes, tyres, lights, controls) are never ranked below “Fix now”.</CardDescription>
                  </div>
                  {quote?.status === "DRAFT" && quote.version === 1 && <ReinspectButton visitId={v.id} />}
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {findings.map((f) => (
                  <div key={f.id} className="flex gap-3 rounded-lg border p-3">
                    <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", SEVERITY_UI[f.severity].dot)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{f.title}</p>
                        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", SEVERITY_UI[f.severity].chip)}>{SEVERITY_UI[f.severity].label}</span>
                        {f.coverage === "WARRANTY" && <><Badge variant="secondary">Warranty</Badge><DraftClaimButton findingId={f.id} /></>}
                      </div>
                      <p className="text-sm text-muted-foreground">{f.mechanic_note}</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Quote */}
          {quote && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle>Quote v{quote.version} <Badge variant="outline" className="ml-1">{quote.status.toLowerCase()}</Badge></CardTitle>
                    <CardDescription>
                      {editable
                        ? quote.version > 1
                          ? `Editing a revision. The customer sees it (with what changed) once you send it again.`
                          : "Edit quantities, prices, hours or cover inline; add parts, labour or a custom charge below. The fairness check re-runs on every change."
                        : quote.status === "SENT"
                          ? "Sent to the customer. Need a change? Edit it and re-send: they get the revised quote with what changed."
                          : quote.status === "DECLINED"
                          ? "The customer declined all repairs. If they change their mind, revise the quote and send it again."
                          : "OEM list prices, OEM standard labour times, GST from settings."}
                    </CardDescription>
                  </div>
                  {editable && <SendQuoteMenu visitId={v.id} blocked={flaggedLines.length} />}
                  {quote.status === "SENT" && <EditQuoteButton visitId={v.id} />}
                  {quote.status === "DECLINED" && <EditQuoteButton visitId={v.id} label="Revise quote" />}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {flaggedLines.length > 0 && quote.status === "DRAFT" && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm">
                    <p className="font-medium text-red-700 dark:text-red-400">Fairness check: {flaggedLines.length} line{flaggedLines.length > 1 ? "s" : ""} need attention before sending</p>
                    <ul className="mt-2 space-y-1.5">
                      {flaggedLines.map((l) => (
                        <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>{l.description}: <span className="text-muted-foreground">{l.fairness_note}</span></span>
                          <FixButton lineId={l.id} label={l.fairness_flag === "RECENTLY_DONE" ? "Remove" : l.fairness_flag === "ABOVE_LIST" ? "Use list price" : "Use std time"} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <QuoteEditor
                  quoteId={quote.id}
                  editable={editable}
                  lines={lines}
                  findings={findings.map((f) => ({ id: f.id, title: f.title, severity: f.severity }))}
                  parts={parts}
                  labour={labour}
                />
                <div className="flex flex-wrap justify-end gap-6 text-sm">
                  <span>Value <b className="tabular-nums">{inr(quote.gross)}</b></span>
                  <span className="text-emerald-600">Covered <b className="tabular-nums">−{inr(quote.covered)}</b></span>
                  <span>Customer pays <b className="text-base tabular-nums">{inr(quote.payable)}</b></span>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Side column */}
        <div className="space-y-6">
          {(quote && quote.status !== "DRAFT") && (
            <Card>
              <CardHeader>
                <CardTitle>Customer link</CardTitle>
                <CardDescription>{v.status === "AWAITING_APPROVAL" ? "Waiting for the customer to review." : quote.status === "DECLINED" ? "Customer declined all repairs. No job card; the bike is ready for pickup." : "Customer has responded."}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Link href={approveUrl} target="_blank" className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                  Open customer view <ExternalLink className="size-3.5" />
                </Link>
                {quote.status === "SENT" && <SendQuoteMenu visitId={v.id} resend />}
                {quote.status === "DECLINED" && v.status === "READY" && <StatusButton visitId={v.id} to="DELIVERED" label="Hand over bike" />}
                <p className="text-xs text-muted-foreground">Message is pre-written in {isLang(v.language) ? LANGS[v.language].name : "the customer's language"} from {dealer}.</p>
              </CardContent>
            </Card>
          )}

          {job && (
            <Card className="border-emerald-500/40">
              <CardHeader>
                <CardTitle className="font-mono">{job.number}</CardTitle>
                <CardDescription>Job card · {job.status.toLowerCase()}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>Technician: {job.technician ?? "—"}</p>
                <p>Ready by: {job.eta ? new Date(job.eta).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }) : "—"}</p>
                <p>Approved total: <b>{inr(job.total)}</b></p>
                <ul className="mt-2 space-y-1 border-t pt-2">
                  {lines.filter((l) => l.decision === "APPROVED").map((l) => (
                    <li key={l.id} className="flex justify-between gap-2"><span>{l.description}</span><span className="tabular-nums text-muted-foreground">{l.coverage !== "PAID" ? l.coverage.toLowerCase() : inr(l.line_total)}</span></li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2 pt-2">
                  {v.status === "APPROVED" && <StatusButton visitId={v.id} to="IN_PROGRESS" label="Start work" />}
                  {v.status === "IN_PROGRESS" && <StatusButton visitId={v.id} to="READY" label="Mark ready" />}
                  {v.status === "READY" && <StatusButton visitId={v.id} to="DELIVERED" label="Deliver" />}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Service history</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {history.length === 0 && <p className="text-muted-foreground">No previous visits.</p>}
              {history.map((h, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <span>{h.description}<span className="block text-xs text-muted-foreground">{relDays(h.date)} · {h.km.toLocaleString("en-IN")} km</span></span>
                  <span className="tabular-nums text-muted-foreground">{h.amount ? inr(h.amount) : "free"}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
