"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { analyseAction } from "@/app/(dms)/service/actions";
import { VoiceButton } from "@/components/voice-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Item = { key: string; label: string };
type Status = "OK" | "ATTENTION" | "CRITICAL";

const STATUS_STYLE: Record<Status, string> = {
  OK: "data-[on=true]:bg-emerald-600 data-[on=true]:text-white",
  ATTENTION: "data-[on=true]:bg-amber-500 data-[on=true]:text-white",
  CRITICAL: "data-[on=true]:bg-red-600 data-[on=true]:text-white",
};
const PROGRESS = [
  "Reading the mechanic's notes…",
  "Matching problems to the parts catalogue…",
  "Ranking by safety and urgency…",
  "Writing explanations in the customer's language…",
  "Building the transparent quote…",
];

export function InspectionForm({ visitId, items, complaint }: { visitId: string; items: Item[]; complaint: string | null }) {
  const [status, setStatus] = useState<Record<string, Status>>(() => Object.fromEntries(items.map((i) => [i.key, "OK" as Status])));
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [free, setFree] = useState("");
  const [interim, setInterim] = useState("");
  const [voiceLang, setVoiceLang] = useState("en-IN");
  const [pending, start] = useTransition();
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!pending) return;
    setPhase(0);
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, PROGRESS.length - 1)), 7000);
    return () => clearInterval(t);
  }, [pending]);

  const flagged = Object.values(status).filter((s) => s !== "OK").length;

  function submit() {
    if (!flagged && !free.trim()) {
      toast.error("Mark at least one item or add notes");
      return;
    }
    const checklist = items.map((i) => ({ key: i.key, status: status[i.key], note: notes[i.key] || undefined }));
    start(async () => {
      const r = await analyseAction(visitId, checklist, free);
      if (r.ok) toast.success(`${r.findings} findings ranked`, { description: `Health score ${r.healthScore}/100. Review the quote below.` });
      else toast.error("Analysis failed", { description: r.error });
    });
  }

  return (
    <div className="space-y-5">
      {complaint && (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm"><span className="font-medium">Customer says:</span> {complaint}</p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((i) => (
          <div key={i.key} className={cn("rounded-lg border p-2.5 transition", status[i.key] === "CRITICAL" && "border-red-500/50 bg-red-500/5", status[i.key] === "ATTENTION" && "border-amber-500/50 bg-amber-500/5")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{i.label}</span>
              <div className="flex overflow-hidden rounded-md border text-xs">
                {(["OK", "ATTENTION", "CRITICAL"] as Status[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    data-on={status[i.key] === s}
                    onClick={() => setStatus((x) => ({ ...x, [i.key]: s }))}
                    className={cn("px-2 py-1 font-medium text-muted-foreground transition hover:bg-muted", STATUS_STYLE[s])}
                  >
                    {s === "OK" ? "OK" : s === "ATTENTION" ? "Attn" : "Critical"}
                  </button>
                ))}
              </div>
            </div>
            {status[i.key] !== "OK" && (
              <input
                value={notes[i.key] ?? ""}
                onChange={(e) => setNotes((n) => ({ ...n, [i.key]: e.target.value }))}
                placeholder="What did you see? e.g. pads 2 mm"
                className="mt-2 w-full rounded-md border bg-background px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            )}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="mech-notes" className="text-sm font-medium">Mechanic notes (type or speak, any language)</label>
          <div className="flex items-center gap-2">
            <select value={voiceLang} onChange={(e) => setVoiceLang(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm" aria-label="Voice language">
              <option value="en-IN">English (India)</option>
              <option value="hi-IN">हिन्दी</option>
              <option value="mr-IN">मराठी</option>
            </select>
            <VoiceButton lang={voiceLang} onText={(t) => setFree((f) => (f ? `${f} ${t}` : t))} onInterim={setInterim} />
          </div>
        </div>
        <Textarea id="mech-notes" value={free} onChange={(e) => setFree(e.target.value)} rows={4} placeholder="e.g. Bhai front brake pad almost khatam, chain sprocket kit change karna padega…" />
        {interim && <p className="text-sm italic text-muted-foreground">…{interim}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={submit} disabled={pending} size="lg">
          {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {pending ? "Analysing…" : `Analyse with AI${flagged ? ` (${flagged} flagged)` : ""}`}
        </Button>
        {pending && <span className="text-sm text-muted-foreground">{PROGRESS[phase]}</span>}
      </div>
    </div>
  );
}
