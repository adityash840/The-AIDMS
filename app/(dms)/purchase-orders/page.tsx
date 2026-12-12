import { connection } from "next/server";
import { Bot, Truck } from "lucide-react";
import { ReceivePoButton } from "@/components/agents/small-actions";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { all } from "@/lib/db";
import { date, inr } from "@/lib/format";

export const metadata = { title: "OEM orders" };

export default function PurchaseOrdersPage() {
  return (
    <PageShell title="OEM orders" description="Purchase orders to Bajaj, TVS, Yamaha, Ola Electric and the parts distributor. Agent-drafted orders carry Claude's rationale.">
      <Orders />
    </PageShell>
  );
}

const STATUS: Record<string, string> = {
  SENT: "bg-sky-500/10 text-sky-700 dark:text-sky-400", CONFIRMED: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  DISPATCHED: "bg-amber-500/10 text-amber-700 dark:text-amber-400", RECEIVED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
};

async function Orders() {
  await connection();
  const pos = all<{ id: string; number: string; brand: string; kind: string; status: string; total: number; ai_rationale: string | null; created_by: string; created_at: string; eta: string | null; received_at: string | null }>(
    "SELECT * FROM purchase_orders ORDER BY CASE status WHEN 'RECEIVED' THEN 1 ELSE 0 END, created_at DESC"
  );
  const lines = all<{ po_id: string; model: string | null; color: string | null; part_no: string | null; qty: number; unit_cost: number }>("SELECT po_id, model, color, part_no, qty, unit_cost FROM po_lines");
  const parts = new Map(all<{ part_no: string; name: string }>("SELECT part_no, name FROM parts").map((p) => [p.part_no, p.name]));

  if (!pos.length) return <p className="text-sm text-muted-foreground">No purchase orders yet. Run the OEM stock agent from the AI agents page.</p>;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {pos.map((po) => {
        const mine = lines.filter((l) => l.po_id === po.id);
        const units = mine.reduce((n, l) => n + l.qty, 0);
        return (
          <Card key={po.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <CardTitle className="font-mono text-base">{po.number}</CardTitle>
                  <CardDescription>{po.brand} · {units} {po.kind === "PARTS" ? "items" : "bikes"} · {inr(po.total)}</CardDescription>
                </div>
                <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS[po.status] ?? "bg-muted"}`}>{po.status}</span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <ul className="divide-y rounded-lg border">
                {mine.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 px-3 py-1.5">
                    <span>{l.model ? `${l.model} · ${l.color}` : parts.get(l.part_no ?? "") ?? l.part_no}</span>
                    <span className="tabular-nums text-muted-foreground">{l.qty} × {inr(l.unit_cost)}</span>
                  </li>
                ))}
              </ul>
              {po.ai_rationale && (
                <p className="flex gap-2 rounded-lg bg-muted/60 p-3 text-muted-foreground">
                  <Bot className="mt-0.5 size-4 shrink-0" /> {po.ai_rationale}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Truck className="size-3.5" />
                  {po.status === "RECEIVED" ? `Received ${date(po.received_at!)}` : po.eta ? `ETA ${date(po.eta)}` : "—"}
                  {po.created_by.startsWith("agent:") && <Badge variant="secondary" className="ml-1">Agent-drafted</Badge>}
                </span>
                {po.status !== "RECEIVED" && <ReceivePoButton id={po.id} />}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
