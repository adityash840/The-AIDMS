import Link from "next/link";
import { connection } from "next/server";
import { PageShell } from "@/components/layout/page-shell";
import { all } from "@/lib/db";
import { time } from "@/lib/format";
import { VISIT_STAGES } from "@/lib/service/ui";
import { cn } from "@/lib/utils";

export const metadata = { title: "Service bay" };

export default function ServicePage() {
  return (
    <PageShell title="Service bay" description="Today's bikes from arrival to delivery. Open a bike to inspect it, build a transparent quote and send it to the customer.">
      <Board />
    </PageShell>
  );
}

type Row = { id: string; status: string; type: string; complaint: string | null; created_at: string; health_score: number | null; reg_no: string; brand: string; model: string; customer: string; mechanic: string | null; bay: string | null };

async function Board() {
  await connection();
  const visits = all<Row>(
    `SELECT v.id, v.status, v.type, v.complaint, v.created_at, v.health_score, o.reg_no, o.brand, o.model, c.name AS customer, m.name AS mechanic, m.bay
     FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id JOIN customers c ON c.id = o.customer_id
     LEFT JOIN staff m ON m.id = v.mechanic_id
     WHERE date(v.created_at) = date('now') OR v.status NOT IN ('DELIVERED') ORDER BY v.created_at`
  );
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-8 md:px-8">
      <div className="grid min-w-[1100px] grid-cols-7 gap-3">
        {VISIT_STAGES.map((stage) => {
          const col = visits.filter((v) => v.status === stage.status);
          return (
            <div key={stage.status} className="rounded-xl bg-muted/50 p-2">
              <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {stage.label} <span className="rounded-full bg-background px-1.5 py-0.5 text-[11px]">{col.length}</span>
              </div>
              <div className="space-y-2">
                {col.map((v) => (
                  <Link key={v.id} href={`/service/${v.id}`} className="block rounded-lg border bg-card p-2.5 text-sm shadow-xs transition hover:border-primary/50 hover:shadow-sm">
                    <p className="font-mono text-xs text-muted-foreground">{v.reg_no}</p>
                    <p className="font-medium leading-tight">{v.brand} {v.model}</p>
                    <p className="truncate text-xs text-muted-foreground">{v.customer} · {time(v.created_at)}</p>
                    {v.complaint && <p className="mt-1 line-clamp-2 text-xs">{v.complaint}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
                      <span className="rounded bg-muted px-1.5 py-0.5">{v.type.toLowerCase()}</span>
                      {v.mechanic ? <span className="rounded bg-muted px-1.5 py-0.5">{v.mechanic.split(" ")[0]}{v.bay ? ` · ${v.bay}` : ""}</span> : <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-red-600">unassigned</span>}
                      {v.health_score != null && (
                        <span className={cn("rounded px-1.5 py-0.5 font-medium", v.health_score < 50 ? "bg-red-500/10 text-red-600" : v.health_score < 75 ? "bg-amber-500/10 text-amber-700" : "bg-emerald-500/10 text-emerald-700")}>
                          ♥ {v.health_score}
                        </span>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
