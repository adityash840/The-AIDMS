import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, CalendarClock, MessageCircle, Mic, NotebookPen, Phone, Store } from "lucide-react";
import { GridSkeleton } from "@/components/layout/page-shell";
import { AiLeadPanel, NoteForm, TestRideForm } from "@/components/leads/lead-panels";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all, get, parseJson } from "@/lib/db";
import { inr, relDays } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";
import { matchingStock, type Interest } from "@/lib/sales/leads";

export const metadata = { title: "Lead" };

export default function LeadPage({ params }: PageProps<"/leads/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
      <Link href="/leads" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Leads</Link>
      <Suspense fallback={<GridSkeleton cards={2} />}>
        <Lead params={params} />
      </Suspense>
    </div>
  );
}

const ICON = { CALL: Phone, WHATSAPP: MessageCircle, VISIT: Store, NOTE: NotebookPen, VOICE: Mic } as const;

async function Lead({ params }: { params: PageProps<"/leads/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  const l = get<{ id: string; stage: string; source: string; budget: number | null; interest: string; notes: string | null; lost_reason: string | null; score: number | null; temperature: string | null; ai_summary: string | null; next_action: string | null; created_at: string; name: string; phone: string; language: string; city: string | null; sp: string | null; stock_id: string | null; stock: string | null }>(
    `SELECT l.id, l.stage, l.source, l.budget, l.interest, l.notes, l.lost_reason, l.score, l.temperature, l.ai_summary, l.next_action, l.created_at,
            c.name, c.phone, c.language, c.city, s.name AS sp, sv.id AS stock_id, sv.brand || ' ' || sv.model || ' · ' || sv.color AS stock
     FROM leads l JOIN customers c ON c.id = l.customer_id LEFT JOIN staff s ON s.id = l.assigned_to LEFT JOIN stock_vehicles sv ON sv.id = l.stock_vehicle_id WHERE l.id = ?`, id
  );
  if (!l) notFound();
  const it = parseJson<Interest>(l.interest, {});
  const timeline = all<{ type: keyof typeof ICON; content: string; created_at: string }>("SELECT type, content, created_at FROM interactions WHERE lead_id = ? ORDER BY created_at DESC", id);
  const rides = all<{ scheduled_at: string; status: string; bike: string | null }>(
    "SELECT a.scheduled_at, a.status, sv.model || ' · ' || sv.color AS bike FROM appointments a LEFT JOIN stock_vehicles sv ON sv.id = a.stock_vehicle_id WHERE a.lead_id = ? ORDER BY a.scheduled_at", id
  );
  const bikes = matchingStock(it, 5).map((s) => ({ id: s.id, label: `${s.model} · ${s.color} (${s.days}d)` }));
  if (l.stock_id && l.stock && !bikes.some((b) => b.id === l.stock_id)) bikes.unshift({ id: l.stock_id, label: l.stock });

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{l.name}</h1>
            <Badge>{l.stage.replace("_", " ").toLowerCase()}</Badge>
            <Badge variant="outline">{l.source.replace("_", " ").toLowerCase()}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {l.phone} · {isLang(l.language) ? LANGS[l.language].native : l.language}{l.city ? ` · ${l.city}` : ""} · with {l.sp ?? "nobody yet"} · since {relDays(l.created_at)}
          </p>
        </div>

        <Card>
          <CardHeader><CardTitle>What they want</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
            <Info label="Bike">{l.stock ?? ([it.brands?.[0], it.model].filter(Boolean).join(" ") || it.vehicleType?.toLowerCase().replace("_", " ") || "—")}</Info>
            <Info label="Colour">{it.colors?.join(", ") || "Any"}</Info>
            <Info label="Budget">{l.budget ? inr(l.budget) : "—"}</Info>
            <Info label="Usage">{it.usage ?? "—"}{it.monthlyKm ? ` · ~${it.monthlyKm} km/mo` : ""}</Info>
            <Info label="Exchange">{it.tradeIn ? [it.tradeIn.model, it.tradeIn.year, it.tradeIn.km ? `${it.tradeIn.km} km` : null].filter(Boolean).join(" · ") : "—"}</Info>
            <Info label="Status">{l.stage === "LOST" ? `Lost: ${l.lost_reason}` : l.stage.replace("_", " ").toLowerCase()}</Info>
            {l.notes && <p className="text-muted-foreground sm:col-span-3">{l.notes}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Timeline</CardTitle><CardDescription>Calls, visits, voice notes and stage changes.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <NoteForm leadId={l.id} />
            <ol className="space-y-3 border-l pl-4">
              {timeline.map((t, i) => {
                const Icon = ICON[t.type] ?? NotebookPen;
                return (
                  <li key={i} className="relative text-sm">
                    <span className="absolute -left-[25px] top-0.5 grid size-4 place-items-center rounded-full bg-background ring-1 ring-border"><Icon className="size-2.5" /></span>
                    <p className="text-xs text-muted-foreground">{t.type.toLowerCase()} · {relDays(t.created_at)}</p>
                    <p className={t.type === "VOICE" ? "italic" : ""}>{t.type === "VOICE" ? `“${t.content}”` : t.content}</p>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>AI coach</CardTitle></CardHeader>
          <CardContent><AiLeadPanel leadId={l.id} phone={l.phone} initial={{ score: l.score, temperature: l.temperature, summary: l.ai_summary, next: l.next_action }} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><CalendarClock className="size-4" /> Test rides</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {rides.map((r, i) => (
              <p key={i} className="flex justify-between gap-2">
                <span>{new Date(r.scheduled_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}<span className="block text-xs text-muted-foreground">{r.bike ?? "any bike"}</span></span>
                <Badge variant="outline">{r.status.toLowerCase()}</Badge>
              </p>
            ))}
            {!["WON", "LOST"].includes(l.stage) && <TestRideForm leadId={l.id} bikes={bikes} />}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p>{children}</p>
    </div>
  );
}
