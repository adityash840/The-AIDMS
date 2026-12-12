import Link from "next/link";
import { connection } from "next/server";
import { Clock, ExternalLink, Sparkles } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { DisputeResolver } from "@/components/service/dispute-resolver";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, parseJson } from "@/lib/db";
import { inr, relDays } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Quote disputes" };

export default function DisputesPage() {
  return (
    <PageShell title="Quote disputes" description="Customers can question any line on their quote. Claude checks it against OEM list prices, standard times and service history, then suggests a fair resolution.">
      <Disputes />
    </PageShell>
  );
}

const REASON: Record<string, string> = { PRICE_HIGH: "Price too high", NOT_NEEDED: "Not needed", DIDNT_ASK: "Didn't ask for it", UNCLEAR: "Unclear", OTHER: "Other" };
const VERDICT: Record<string, string> = {
  VALID: "bg-red-500/10 text-red-700 dark:text-red-400", PARTIAL: "bg-amber-500/10 text-amber-700 dark:text-amber-400", NOT_VALID: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
};

type Row = {
  id: string; reason: string; comment: string | null; status: string; ai_verdict: string | null; ai_evidence: string | null; suggested_action: string | null; draft_reply: string | null;
  resolution: string | null; sla_due_at: string; created_at: string; line_desc: string; finding_title: string; line_total: number; customer: string; model: string; reg_no: string;
  approval_token: string; visit_id: string; advisor: string | null;
};

async function Disputes() {
  await connection();
  const rows = all<Row>(
    `SELECT d.*, l.description AS line_desc, l.line_total, f.title AS finding_title, c.name AS customer, o.model, o.reg_no, v.approval_token, v.id AS visit_id, a.name AS advisor
     FROM disputes d JOIN quote_lines l ON l.id = d.quote_line_id JOIN findings f ON f.id = l.finding_id
     JOIN quotes q ON q.id = d.quote_id JOIN service_visits v ON v.id = q.visit_id JOIN owned_vehicles o ON o.id = v.owned_vehicle_id
     JOIN customers c ON c.id = o.customer_id LEFT JOIN staff a ON a.id = v.advisor_id
     ORDER BY d.status IN ('RESOLVED','ESCALATED'), d.created_at DESC`
  );
  const advisorStats = all<{ advisor: string; quotes: number; disputes: number; valid: number }>(
    `SELECT a.name AS advisor, COUNT(DISTINCT q.id) AS quotes, COUNT(DISTINCT d.id) AS disputes, COUNT(DISTINCT CASE WHEN d.ai_verdict = 'VALID' THEN d.id END) AS valid
     FROM quotes q JOIN service_visits v ON v.id = q.visit_id JOIN staff a ON a.id = v.advisor_id LEFT JOIN disputes d ON d.quote_id = q.id
     WHERE q.status != 'DRAFT' GROUP BY a.name`
  );

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {rows.length === 0 && <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No disputes yet. Customers can raise one from any line on their quote.</div>}
        {rows.map((d) => {
          const ev = parseJson<{ evidence?: string[]; manager_note?: string; reply_en?: string }>(d.ai_evidence, {});
          const overdue = !["RESOLVED", "ESCALATED"].includes(d.status) && new Date(d.sla_due_at).getTime() < Date.now();
          const minsLeft = Math.round((new Date(d.sla_due_at).getTime() - Date.now()) / 6e4);
          return (
            <Card key={d.id} className={cn(d.status === "RESOLVED" && "opacity-75")}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{d.finding_title}</CardTitle>
                    <CardDescription>{d.customer} · {d.model} <span className="font-mono">{d.reg_no}</span> · advisor {d.advisor ?? "—"} · {relDays(d.created_at)}</CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {d.ai_verdict && <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", VERDICT[d.ai_verdict])}>{d.ai_verdict === "NOT_VALID" ? "Charge is fair" : d.ai_verdict === "VALID" ? "Customer is right" : "Partly right"}</span>}
                    <Badge variant={d.status === "RESOLVED" ? "secondary" : "default"}>{d.status.replace("_", " ").toLowerCase()}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="rounded-lg bg-muted/60 p-3">
                  <p><span className="font-medium">{REASON[d.reason]}</span> · on “{d.line_desc}” ({inr(d.line_total)})</p>
                  {d.comment && <p className="mt-1 text-muted-foreground">“{d.comment}”</p>}
                </div>
                {!["RESOLVED", "ESCALATED"].includes(d.status) && (
                  <p className={cn("flex items-center gap-1.5 text-xs", overdue ? "text-red-600" : "text-muted-foreground")}>
                    <Clock className="size-3.5" /> {overdue ? `SLA breached by ${-minsLeft} min` : `${minsLeft} min left to respond`}
                  </p>
                )}
                {(ev.evidence?.length || ev.manager_note) && (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                    <p className="mb-1 flex items-center gap-1.5 font-medium"><Sparkles className="size-4 text-primary" /> Claude&apos;s review</p>
                    {ev.manager_note && <p>{ev.manager_note}</p>}
                    {ev.evidence && ev.evidence.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{ev.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
                    )}
                    {ev.reply_en && d.draft_reply !== ev.reply_en && <p className="mt-2 text-xs text-muted-foreground">Reply (English): {ev.reply_en}</p>}
                  </div>
                )}
                {d.status === "RESOLVED" ? (
                  <p className="rounded-lg bg-emerald-500/10 p-3"><span className="font-medium">Reply sent:</span> {d.resolution}</p>
                ) : d.status === "ESCALATED" ? (
                  <p className="rounded-lg bg-red-500/10 p-3 text-red-700">Customer escalated this to the manufacturer.</p>
                ) : (
                  <DisputeResolver id={d.id} suggested={d.suggested_action} draft={d.draft_reply} triaged={!!d.ai_verdict} />
                )}
                <div className="flex gap-4 text-xs">
                  <Link href={`/service/${d.visit_id}`} className="text-primary hover:underline">Open visit</Link>
                  <Link href={`/approve/${d.approval_token}`} target="_blank" className="inline-flex items-center gap-1 text-primary hover:underline">Customer view <ExternalLink className="size-3" /></Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Quote trust by advisor</CardTitle>
          <CardDescription>Disputes the AI found valid point to over-quoting.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {advisorStats.length === 0 && <p className="text-muted-foreground">No quotes sent yet.</p>}
          {advisorStats.map((a) => {
            const trust = a.quotes ? Math.round(100 - (a.valid / a.quotes) * 100) : 100;
            return (
              <div key={a.advisor} className="flex items-center justify-between gap-2">
                <span>{a.advisor}<span className="block text-xs text-muted-foreground">{a.quotes} quotes · {a.disputes} disputes · {a.valid} upheld</span></span>
                <span className={cn("font-semibold tabular-nums", trust >= 90 ? "text-emerald-600" : trust >= 70 ? "text-amber-600" : "text-red-600")}>{trust}%</span>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
