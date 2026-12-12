"use client";

import { useTransition } from "react";
import { Camera, FileSignature, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { attachPhotoAction, draftClaimAction, submitClaimAction, writeClaimAction } from "@/app/(dms)/warranty/actions";
import { Button } from "@/components/ui/button";

export function WriteClaimButton({ id, hasDraft }: { id: string; hasDraft: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={hasDraft ? "outline" : "default"}
      disabled={pending}
      onClick={() => start(async () => {
        const r = await writeClaimAction(id);
        if (r.ok) toast.success("3C claim written", { description: `Rejection risk ${r.risk}% · ${r.issues} issue(s) flagged` });
        else toast.error("Could not write claim", { description: r.error });
      })}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} {pending ? "Writing…" : hasDraft ? "Rewrite" : "Write 3C claim"}
    </Button>
  );
}

export function AttachPhotoButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="xs" variant="outline" disabled={pending} onClick={() => start(async () => { await attachPhotoAction(id); toast.success("Photo marked as attached"); })}>
      {pending ? <Loader2 className="animate-spin" /> : <Camera />} Attach photo
    </Button>
  );
}

export function SubmitClaimButton({ id, risk }: { id: string; risk: number | null }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      disabled={pending || risk == null}
      onClick={() => start(async () => {
        if ((risk ?? 0) >= 50 && !confirm(`Rejection risk is ${risk}%. Submit anyway?`)) return;
        await submitClaimAction(id);
        toast.success("Claim submitted to OEM portal (demo)");
      })}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Send />} Submit to OEM
    </Button>
  );
}

export function DraftClaimButton({ findingId }: { findingId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="xs" variant="outline" disabled={pending} onClick={() => start(() => draftClaimAction(findingId))}>
      {pending ? <Loader2 className="animate-spin" /> : <FileSignature />} Warranty claim
    </Button>
  );
}
