"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, MessageCircle, Pencil, RotateCcw, Smartphone, Wrench } from "lucide-react";
import { toast } from "sonner";
import { editQuoteAction, fixLineAction, reinspectAction, sendQuoteAction, setVisitStatus } from "@/app/(dms)/service/actions";
import { quoteMessage } from "@/lib/service/share";
import { Button } from "@/components/ui/button";

export function FixButton({ lineId, label }: { lineId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="xs" variant="outline" disabled={pending} onClick={() => start(async () => { await fixLineAction(lineId); toast.success("Line corrected"); })}>
      {pending ? <Loader2 className="animate-spin" /> : <Wrench />} {label}
    </Button>
  );
}

/**
 * Send the quote straight to the customer: WhatsApp, SMS, or copy the message with link.
 * A draft is locked as "sent" first; re-sending an already-sent quote just shares again.
 */
export function SendQuoteMenu({ visitId, blocked = 0, resend = false }: { visitId: string; blocked?: number; resend?: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  const send = (channel: "whatsapp" | "sms" | "copy") => {
    if (!resend && blocked && !confirm(`${blocked} line(s) still fail the fairness check. Send anyway?`)) return;
    // open the WhatsApp tab inside the click so pop-up blockers allow it
    const win = channel === "whatsapp" ? window.open("about:blank", "_blank") : null;
    start(async () => {
      const r = await sendQuoteAction(visitId);
      if (!r.ok) { win?.close(); toast.error(r.error); return; }
      const msg = quoteMessage({ language: r.language, firstName: r.firstName, model: r.model, link: `${window.location.origin}/approve/${r.token}`, revised: r.revised });
      if (channel === "whatsapp") {
        const url = `https://wa.me/91${r.phone}?text=${encodeURIComponent(msg)}`;
        if (win) win.location.href = url; else window.open(url, "_blank");
      } else if (channel === "sms") {
        window.location.href = `sms:+91${r.phone}?body=${encodeURIComponent(msg)}`;
      } else {
        await navigator.clipboard.writeText(msg).catch(() => {});
      }
      toast.success(channel === "copy" ? "Message + link copied" : resend ? "Opened to re-send" : "Quote sent", { description: resend ? undefined : "The customer can now review, question or approve on their phone." });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" disabled={pending} onClick={() => send("whatsapp")} className="bg-emerald-600 text-white hover:bg-emerald-700">
        {pending ? <Loader2 className="animate-spin" /> : <MessageCircle />} {resend ? "Re-send on WhatsApp" : "Send on WhatsApp"}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => send("sms")}><Smartphone /> SMS</Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => send("copy")}><Copy /> Copy link</Button>
    </div>
  );
}

/** Start editing: draft in place, manual quote without AI, or a new version of a sent quote. */
export function EditQuoteButton({ visitId, label = "Edit quote", variant = "outline" }: { visitId: string; label?: string; variant?: "outline" | "default" | "ghost" }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant={variant} disabled={pending} onClick={() => start(async () => { const r = await editQuoteAction(visitId); if (!r.ok) toast.error(r.error); })}>
      {pending ? <Loader2 className="animate-spin" /> : <Pencil />} {label}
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
