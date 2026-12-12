"use client";

import { useState, useTransition } from "react";
import { Loader2, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { resolveDisputeAction, retriageAction } from "@/app/(dms)/disputes/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const ACTIONS = [
  { id: "REMOVE_ITEM", label: "Remove item" },
  { id: "PRICE_TO_LIST", label: "Price → OEM list" },
  { id: "LABOUR_TO_STD", label: "Labour → std time" },
  { id: "GOODWILL_DISCOUNT", label: "20% goodwill" },
  { id: "EXPLAIN", label: "Keep & explain" },
] as const;

export function DisputeResolver({ id, suggested, draft, triaged }: { id: string; suggested: string | null; draft: string | null; triaged: boolean }) {
  const [action, setAction] = useState<string>(suggested ?? "EXPLAIN");
  const [reply, setReply] = useState(draft ?? "");
  const [pending, start] = useTransition();

  if (!triaged)
    return (
      <Button size="sm" variant="outline" disabled={pending} onClick={() => start(() => retriageAction(id))}>
        {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} {pending ? "Claude is reviewing…" : "Run AI triage"}
      </Button>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            onClick={() => setAction(a.id)}
            className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", action === a.id ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary", suggested === a.id && action !== a.id && "border-primary/50")}
          >
            {a.label}{suggested === a.id ? " ✨" : ""}
          </button>
        ))}
      </div>
      <Textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} aria-label="Reply to customer" />
      <Button
        size="sm"
        disabled={pending || !reply.trim()}
        onClick={() => start(async () => { await resolveDisputeAction(id, action as never, reply); toast.success(action === "EXPLAIN" ? "Reply sent" : "Quote revised and reply sent", { description: "The customer sees the update on their phone." }); })}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Send />} Resolve & reply
      </Button>
    </div>
  );
}
