"use client";

import { useTransition } from "react";
import { ArrowLeftRight, Check, Factory, Loader2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { approveProposal, rejectProposal } from "@/app/(dms)/agents/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";

export type Proposal = {
  id: string; agent: "COORDINATOR" | "STOCK"; type: string; title: string; reason: string; priority: "HIGH" | "MEDIUM" | "LOW";
  created_at: string;
  payload: {
    assigneeName?: string; assigneeRole?: string; taskType?: string; brand?: string; kind?: string; total?: number;
    lines?: { model?: string; color?: string; name?: string; partNo?: string; qty: number; unitCost: number; reason?: string }[];
  };
};

const PRIORITY = {
  HIGH: { bar: "bg-red-500", badge: "bg-red-500/10 text-red-700 dark:text-red-400" },
  MEDIUM: { bar: "bg-amber-500", badge: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  LOW: { bar: "bg-slate-400", badge: "bg-muted text-muted-foreground" },
};
const TASK_LABEL: Record<string, string> = {
  LOUNGE_UPSELL: "Service → Sales", PDI: "Sales → Service", FITMENT: "Sales → Service", HSRP_FITMENT: "Sales → Service",
  PLAN_ARRIVAL: "OEM → Service", PREP_TEST_RIDE: "Sales → Service", ASSIGN_BAY: "Bay load", REBALANCE_BAY: "Bay load",
  ASSIGN_LEAD: "Lead routing", FOLLOW_UP: "Lead follow-up",
};

export function ProposalCard({ p }: { p: Proposal }) {
  const [pending, start] = useTransition();
  const pr = PRIORITY[p.priority];
  const isPo = p.type === "CREATE_PO";

  const act = (fn: (id: string) => Promise<void>, msg: string) =>
    start(async () => {
      try {
        await fn(p.id);
        toast.success(msg, { description: p.title });
      } catch (e) {
        toast.error("Could not update", { description: (e as Error).message });
      }
    });

  return (
    <div className={cn("relative overflow-hidden rounded-xl border bg-card pl-4 transition", pending && "opacity-60")}>
      <span className={cn("absolute inset-y-0 left-0 w-1", pr.bar)} aria-hidden />
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", pr.badge)}>{p.priority}</span>
            <Badge variant="outline" className="gap-1">
              {p.agent === "STOCK" ? <Factory className="size-3" /> : <ArrowLeftRight className="size-3" />}
              {p.agent === "STOCK" ? (p.payload.kind === "PARTS" ? "Parts reorder" : "OEM order") : TASK_LABEL[p.payload.taskType ?? ""] ?? "Coordinator"}
            </Badge>
            {p.payload.assigneeName && (
              <Badge variant="secondary" className="gap-1">
                <UserRound className="size-3" /> {p.payload.assigneeName}
              </Badge>
            )}
          </div>
          <p className="font-medium leading-snug">{p.title}</p>
          <p className="text-sm text-muted-foreground">{p.reason}</p>

          {isPo && p.payload.lines && (
            <div className="mt-2 overflow-hidden rounded-lg border">
              <table className="w-full text-sm">
                <tbody className="divide-y">
                  {p.payload.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5">{l.model ? `${l.model} · ${l.color}` : l.name}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{l.qty} × {inr(l.unitCost)}</td>
                      <td className="px-3 py-1.5 text-right font-medium tabular-nums">{inr(l.qty * l.unitCost)}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/50">
                    <td className="px-3 py-1.5 font-medium" colSpan={2}>Total (dealer cost)</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{inr(p.payload.total ?? 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2 sm:flex-col">
          <Button size="sm" disabled={pending} onClick={() => act(approveProposal, isPo ? "Order sent to OEM" : "Approved and assigned")}>
            {pending ? <Loader2 className="animate-spin" /> : <Check />} {isPo ? "Approve & send" : "Approve"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(rejectProposal, "Dismissed")}>
            <X /> Dismiss
          </Button>
        </div>
      </div>
    </div>
  );
}
