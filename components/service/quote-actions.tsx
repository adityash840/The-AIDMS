"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw, Send, Wrench } from "lucide-react";
import { toast } from "sonner";
import { fixLineAction, reinspectAction, sendQuoteAction, setVisitStatus } from "@/app/(dms)/service/actions";
import { Button } from "@/components/ui/button";

export function FixButton({ lineId, label }: { lineId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="xs" variant="outline" disabled={pending} onClick={() => start(async () => { await fixLineAction(lineId); toast.success("Line corrected"); })}>
      {pending ? <Loader2 className="animate-spin" /> : <Wrench />} {label}
    </Button>
  );
}

export function SendQuoteButton({ visitId, blocked }: { visitId: string; blocked: number }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (blocked && !confirm(`${blocked} line(s) still fail the fairness check. Send anyway?`)) return;
          const token = await sendQuoteAction(visitId);
          toast.success("Sent to customer", { description: "They can now review, ask, dispute or approve on their phone." });
          if (token) router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Send />} Send to customer
    </Button>
  );
}

export function ReinspectButton({ visitId }: { visitId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" disabled={pending} onClick={() => start(() => reinspectAction(visitId))}>
      {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Re-inspect
    </Button>
  );
}

export function StatusButton({ visitId, to, label }: { visitId: string; to: "IN_PROGRESS" | "READY" | "DELIVERED"; label: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(() => setVisitStatus(visitId, to))}>
      {pending && <Loader2 className="animate-spin" />} {label}
    </Button>
  );
}
