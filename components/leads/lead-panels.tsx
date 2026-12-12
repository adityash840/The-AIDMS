"use client";

import { useState, useTransition } from "react";
import { CalendarPlus, Loader2, MessageCircle, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { bookTestRideAction, logNoteAction, scoreLeadAction } from "@/app/(dms)/leads/actions";
import { VoiceButton } from "@/components/voice-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function AiLeadPanel({ leadId, phone, initial }: { leadId: string; phone: string; initial: { score: number | null; temperature: string | null; summary: string | null; next: string | null } }) {
  const [r, setR] = useState<{ score: number; temperature: string; summary: string; next_action: string; message: string } | null>(null);
  const [pending, start] = useTransition();
  const score = r?.score ?? initial.score;
  const temp = r?.temperature ?? initial.temperature;
  return (
    <div className="space-y-3 text-sm">
      {score != null ? (
        <div className="flex items-center gap-3">
          <div className={cn("grid size-14 place-items-center rounded-full text-xl font-semibold tabular-nums ring-4", score >= 70 ? "text-red-600 ring-red-500/30" : score >= 40 ? "text-amber-600 ring-amber-500/30" : "text-sky-600 ring-sky-500/30")}>{score}</div>
          <div>
            <p className="font-medium">{temp === "HOT" ? "🔥 Hot" : temp === "WARM" ? "Warm" : "Cold"} lead</p>
            <p className="text-muted-foreground">{r?.summary ?? initial.summary}</p>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground">Claude reads the whole history and tells you how likely this person is to buy and what to do next.</p>
      )}
      {(r?.next_action ?? initial.next) && <p className="rounded-lg bg-primary/5 p-3"><b>Next:</b> {r?.next_action ?? initial.next}</p>}
      {r?.message && (
        <div className="space-y-2 rounded-lg border p-3">
          <p>“{r.message}”</p>
          <a href={`https://wa.me/91${phone}?text=${encodeURIComponent(r.message)}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-[0.8rem] font-medium text-white hover:bg-emerald-700">
            <MessageCircle className="size-3.5" /> Send on WhatsApp
          </a>
        </div>
      )}
      <Button size="sm" variant={score != null ? "outline" : "default"} disabled={pending} onClick={() => start(async () => { const x = await scoreLeadAction(leadId); if (x.ok) setR(x); else toast.error(x.error); })}>
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} {pending ? "Thinking…" : score != null ? "Re-score + draft follow-up" : "Score lead + draft follow-up"}
      </Button>
    </div>
  );
}

export function NoteForm({ leadId }: { leadId: string }) {
  const [text, setText] = useState("");
  const [type, setType] = useState<"CALL" | "VISIT" | "NOTE" | "WHATSAPP">("CALL");
  const [lang, setLang] = useState("en-IN");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {(["CALL", "VISIT", "WHATSAPP", "NOTE"] as const).map((t) => (
          <button key={t} onClick={() => setType(t)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", type === t ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary")}>{t.toLowerCase()}</button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          <select value={lang} onChange={(e) => setLang(e.target.value)} className="h-7 rounded-md border bg-background px-1 text-xs" aria-label="Voice language">
            <option value="en-IN">EN</option><option value="hi-IN">हि</option><option value="mr-IN">म</option>
          </select>
          <VoiceButton lang={lang} onText={(t) => setText((s) => (s ? `${s} ${t}` : t))} className="h-7 px-2 text-xs" />
        </span>
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="What happened? e.g. Called, wants to bring his wife on Sunday" />
      <Button size="sm" disabled={pending || !text.trim()} onClick={() => start(async () => { await logNoteAction(leadId, type, text); setText(""); toast.success("Logged"); })}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />} Log
      </Button>
    </div>
  );
}

export function TestRideForm({ leadId, bikes }: { leadId: string; bikes: { id: string; label: string }[] }) {
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 864e5);
    d.setHours(11, 0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  });
  const [bike, setBike] = useState(bikes[0]?.id ?? "");
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-8 rounded-md border bg-background px-2" aria-label="When" />
      <select value={bike} onChange={(e) => setBike(e.target.value)} className="h-8 max-w-56 rounded-md border bg-background px-2" aria-label="Bike">
        <option value="">Any bike</option>
        {bikes.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
      </select>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { await bookTestRideAction(leadId, when, bike || null); toast.success("Test ride booked", { description: "The floor coordinator will ask a mechanic to prep the bike" }); })}>
        {pending ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Book test ride
      </Button>
    </div>
  );
}
