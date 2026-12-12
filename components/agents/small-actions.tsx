"use client";

import { useTransition } from "react";
import { Check, CheckCheck, Loader2, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { approveAllHigh, markTaskDone, receivePo } from "@/app/(dms)/agents/actions";
import { Button } from "@/components/ui/button";

export function ApproveAllHigh({ count }: { count: number }) {
  const [pending, start] = useTransition();
  if (!count) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => start(async () => { const n = await approveAllHigh(); toast.success(`Approved ${n} high-priority proposal${n === 1 ? "" : "s"}`); })}
    >
      {pending ? <Loader2 className="animate-spin" /> : <CheckCheck />} Approve all high ({count})
    </Button>
  );
}

export function TaskDoneButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="icon-xs" variant="ghost" aria-label="Mark done" disabled={pending} onClick={() => start(() => markTaskDone(id))}>
      {pending ? <Loader2 className="animate-spin" /> : <Check />}
    </Button>
  );
}

export function ReceivePoButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => start(async () => { await receivePo(id); toast.success("Truck received", { description: "Stock updated; waiting bookings moved forward on the customer tracker." }); })}
    >
      {pending ? <Loader2 className="animate-spin" /> : <PackageCheck />} Mark received
    </Button>
  );
}
