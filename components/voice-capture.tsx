"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bike, CalendarClock, Loader2, Mic, Save, Sparkles, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { extractVoiceAction, salesStaffAction, saveVoiceAction } from "@/app/(dms)/leads/actions";
import { VoiceButton } from "@/components/voice-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import type { VoiceLeadT } from "@/lib/sales/leads";

type Extract = { lead: VoiceLeadT; existing: { id: string; name: string; phone: string } | null; stock: { id: string; label: string; price: number; days: number }[] };
const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
const STEP: Record<string, string> = { TEST_RIDE: "Test ride", CALL_BACK: "Call back", SHOWROOM_VISIT: "Showroom visit", NONE: "No next step" };

/** Header "Voice capture": speak about a customer → structured lead → review → save (customer, lead, test ride, task). */
export function VoiceCapture() {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [x, setX] = useState<Extract | null>(null);
  const [lead, setLead] = useState<VoiceLeadT | null>(null);
  const [useExisting, setUseExisting] = useState(true);
  const [stockId, setStockId] = useState<string | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [staffId, setStaffId] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (open && !staff.length) salesStaffAction().then((s) => { setStaff(s); setStaffId((cur) => cur || s.find((p) => p.name.startsWith("Sachin"))?.id || s[0]?.id || ""); });
  }, [open, staff.length]);

  const reset = () => { setText(""); setX(null); setLead(null); setStockId(null); setInterim(""); };

  const extract = () =>
    start(async () => {
      const r = await extractVoiceAction(text);
      if (!r.ok) { toast.error(r.error); return; }
      setX(r); setLead(r.lead); setStockId(r.stock[0]?.id ?? null); setUseExisting(!!r.existing);
    });

  const save = () =>
    start(async () => {
      if (!lead) return;
      const id = await saveVoiceAction({ lead, transcript: text, staffId, existingCustomerId: useExisting ? x?.existing?.id ?? null : null, stockId });
      toast.success("Saved to CRM", { description: `${lead.customer_name ?? "Customer"}: lead${lead.next_step === "TEST_RIDE" && lead.next_step_at ? " + test ride" : ""} created`, action: { label: "Open", onClick: () => router.push(`/leads/${id}`) } });
      reset(); setOpen(false);
    });

  const set = <K extends keyof VoiceLeadT>(k: K, v: VoiceLeadT[K]) => setLead((l) => (l ? { ...l, [k]: v } : l));

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Mic /> Voice capture
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2"><Mic className="size-4" /> Voice-to-CRM</SheetTitle>
            <p className="text-sm text-muted-foreground">Just talk about the customer, in any language. No typing forms.</p>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-6">
            {!lead && (
              <>
                <div className="flex items-center gap-2">
                  <select value={lang} onChange={(e) => setLang(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm" aria-label="Speech language">
                    <option value="en-IN">English (India)</option>
                    <option value="hi-IN">हिन्दी</option>
                    <option value="mr-IN">मराठी</option>
                  </select>
                  <VoiceButton lang={lang} onText={(t) => setText((s) => (s ? `${s} ${t}` : t))} onInterim={setInterim} />
                </div>
                <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="e.g. Ramesh Jadhav came in, wants a blue Jupiter for his wife's office commute, budget around 80k, exchanging a 2017 Activa, test ride Saturday 11 am, number 98765 43210" />
                {interim && <p className="text-sm italic text-muted-foreground">…{interim}</p>}
                <Button onClick={extract} disabled={pending || !text.trim()} className="w-full">
                  {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} {pending ? "Understanding…" : "Create lead with AI"}
                </Button>
              </>
            )}

            {lead && x && (
              <div className="space-y-4">
                <div className="rounded-lg bg-muted/60 p-3 text-sm italic text-muted-foreground">“{text}”</div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <Field label="Name"><input value={lead.customer_name ?? ""} onChange={(e) => set("customer_name", e.target.value)} className="w-full rounded-md border bg-background px-2 py-1" /></Field>
                  <Field label="Phone"><input value={lead.phone ?? ""} onChange={(e) => set("phone", e.target.value)} className="w-full rounded-md border bg-background px-2 py-1" /></Field>
                  <Field label="Wants">{[lead.brand, lead.model].filter(Boolean).join(" ") || lead.vehicle_type?.toLowerCase().replace("_", " ") || "—"}{lead.colors.length ? ` · ${lead.colors.join(", ")}` : ""}</Field>
                  <Field label="Budget"><input type="number" value={lead.budget_inr ?? ""} onChange={(e) => set("budget_inr", e.target.value ? Number(e.target.value) : null)} className="w-full rounded-md border bg-background px-2 py-1" /></Field>
                  <Field label="Usage">{lead.usage ?? "—"}{lead.monthly_km ? ` · ~${lead.monthly_km} km/mo` : ""}</Field>
                  <Field label="Exchange">{lead.trade_in ? [lead.trade_in.model, lead.trade_in.year, lead.trade_in.km ? `${lead.trade_in.km} km` : null].filter(Boolean).join(" · ") : "—"}</Field>
                  <Field label="Language">{lead.language === "mr" ? "मराठी" : lead.language === "hi" ? "हिन्दी" : "English"}</Field>
                  <Field label="Temperature"><span className={lead.temperature === "HOT" ? "font-semibold text-red-600" : lead.temperature === "WARM" ? "text-amber-600" : "text-sky-600"}>{lead.temperature}</span></Field>
                </div>
                <div className="rounded-lg border p-3 text-sm">
                  <p className="mb-2 flex items-center gap-1.5 font-medium"><CalendarClock className="size-4" /> {STEP[lead.next_step]}</p>
                  {lead.next_step !== "NONE" && (
                    <input type="datetime-local" value={lead.next_step_at ?? ""} onChange={(e) => set("next_step_at", e.target.value)} className="rounded-md border bg-background px-2 py-1" />
                  )}
                </div>
                {x.stock.length > 0 && (
                  <div className="space-y-1.5 text-sm">
                    <p className="flex items-center gap-1.5 font-medium"><Bike className="size-4" /> Bike to show</p>
                    {x.stock.map((s) => (
                      <label key={s.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 has-checked:border-primary has-checked:bg-primary/5">
                        <span className="flex items-center gap-2"><input type="radio" name="bike" checked={stockId === s.id} onChange={() => setStockId(s.id)} /> {s.label}</span>
                        <span className="text-xs text-muted-foreground">{inr(s.price)} · {s.days}d on lot</span>
                      </label>
                    ))}
                  </div>
                )}
                {x.existing && (
                  <label className="flex items-center gap-2 rounded-md bg-sky-500/10 px-3 py-2 text-sm">
                    <input type="checkbox" checked={useExisting} onChange={(e) => setUseExisting(e.target.checked)} />
                    <UserCheck className="size-4" /> Existing customer: {x.existing.name} ({x.existing.phone})
                  </label>
                )}
                <Field label="Assign to">
                  <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1">
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
                <p className="text-xs text-muted-foreground">{lead.notes}</p>
                <div className="flex gap-2">
                  <Button onClick={save} disabled={pending || !staffId} className="flex-1">{pending ? <Loader2 className="animate-spin" /> : <Save />} Save to CRM</Button>
                  <Button variant="ghost" onClick={reset} disabled={pending}>Start over</Button>
                </div>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div>{children}</div>
    </div>
  );
}
