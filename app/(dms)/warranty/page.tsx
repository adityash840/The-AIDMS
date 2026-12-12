import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { AttachPhotoButton, SubmitClaimButton, WriteClaimButton } from "@/components/service/claim-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, parseJson } from "@/lib/db";
import { date, inr } from "@/lib/format";
import type { ClaimIssue } from "@/lib/service/warranty";
import { cn } from "@/lib/utils";

export const metadata = { title: "Warranty claims" };

export default function WarrantyPage() {
  return (
    <PageShell title="Warranty claims" description="Claims to the OEM in 3C format (Complaint → Cause → Correction), checked for the things OEM auditors reject before you submit.">
      <Claims />
    </PageShell>
  );
}

type Row = {
  id: string; status: string; complaint: string | null; cause: string | null; correction: string | null; risk_score: number | null; issues: string; created_at: string;
  finding_id: string; title: string; photo_url: string | null; part_nos: string; visit_id: string; km: number; brand: string; model: string; vin: string; reg_no: string;
  customer: string; purchase_date: string; warranty_until: string;
};

async function Claims() {
  await connection();
  const rows = all<Row>(
    `SELECT w.*, f.title, f.photo_url, f.part_nos, v.km, o.brand, o.model, o.vin, o.reg_no, o.purchase_date, o.warranty_until, c.name AS customer
     FROM warranty_claims w JOIN findings f ON f.id = w.finding_id JOIN service_visits v ON v.id = w.visit_id
     JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id ORDER BY w.status = 'SUBMITTED', w.created_at DESC`
  );
  const value = (pns: string, visitId: string) =>
    all<{ line_total: number }>(
      `SELECT l.line_total FROM quote_lines l JOIN quotes q ON q.id = l.quote_id JOIN findings f ON f.id = l.finding_id
       WHERE q.visit_id = ? AND q.status != 'SUPERSEDED' AND f.part_nos = ?`, visitId, pns
    ).reduce((s, l) => s + l.line_total, 0);

  if (!rows.length)
    return (
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        No claims yet. Warranty items found during inspection (e.g. Priya&apos;s Apache fork seals) appear here when approved, or use “Warranty claim” on the visit page.
      </div>
    );

  return (
    <div className="space-y-4">
      {rows.map((c) => {
        const issues = parseJson<ClaimIssue[]>(c.issues, []);
        const risk = c.risk_score;
        const riskTone = risk == null ? "bg-muted text-muted-foreground" : risk >= 50 ? "bg-red-500/10 text-red-700 dark:text-red-400" : risk >= 25 ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
        return (
          <Card key={c.id} id={c.id} className="scroll-mt-20">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> {c.title}</CardTitle>
                  <CardDescription>
                    {c.brand} {c.model} · VIN <span className="font-mono">{c.vin}</span> · {c.km.toLocaleString("en-IN")} km · sold {date(c.purchase_date)} · warranty to {date(c.warranty_until)} · {c.customer}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("rounded-md px-2 py-1 text-xs font-semibold", riskTone)}>{risk == null ? "Not written" : `Rejection risk ${risk}%`}</span>
                  <Badge variant={c.status === "SUBMITTED" ? "secondary" : "outline"}>{c.status.toLowerCase()}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-5">
              <div className="space-y-3 lg:col-span-3">
                {c.complaint ? (
                  <dl className="space-y-2 text-sm">
                    {([["Complaint", c.complaint], ["Cause", c.cause], ["Correction", c.correction]] as const).map(([k, v]) => (
                      <div key={k} className="rounded-lg border p-3">
                        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{k}</dt>
                        <dd className="mt-1">{v}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Claude writes the 3C narrative from the inspection notes, parts and labour.</p>
                )}
                <p className="text-xs text-muted-foreground">Claim value (parts + labour, paid by OEM): <b className="text-foreground">{inr(value(c.part_nos, c.visit_id))}</b> · <Link href={`/service/${c.visit_id}`} className="text-primary hover:underline">open visit</Link></p>
              </div>
              <div className="space-y-3 lg:col-span-2">
                <div className="rounded-lg bg-muted/50 p-3">
                  <p className="mb-2 text-sm font-medium">Pre-submission audit</p>
                  {issues.length === 0 && c.complaint && <p className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCircle2 className="size-4" /> No issues found</p>}
                  {issues.length === 0 && !c.complaint && <p className="text-sm text-muted-foreground">Runs when the claim is written.</p>}
                  <ul className="space-y-1.5 text-sm">
                    {issues.map((i, k) => (
                      <li key={k} className="flex gap-2">
                        <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", i.severity === "HIGH" ? "text-red-600" : i.severity === "MEDIUM" ? "text-amber-600" : "text-muted-foreground")} />
                        <span>{i.text} <span className="text-xs text-muted-foreground">({i.source === "rule" ? "rule" : "AI review"})</span></span>
                      </li>
                    ))}
                  </ul>
                  {!c.photo_url && c.status === "DRAFT" && <div className="mt-2"><AttachPhotoButton id={c.id} /></div>}
                </div>
                {c.status === "DRAFT" ? (
                  <div className="flex flex-wrap gap-2">
                    <WriteClaimButton id={c.id} hasDraft={!!c.complaint} />
                    {c.complaint && <SubmitClaimButton id={c.id} risk={risk} />}
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCircle2 className="size-4" /> Submitted to OEM portal (demo)</p>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
