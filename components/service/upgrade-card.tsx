"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MessageCircle, Sparkles, UserPlus, Zap } from "lucide-react";
import { toast } from "sonner";
import { createUpgradeLeadAction, upgradePitchAction } from "@/app/(dms)/service/actions";
import { Button } from "@/components/ui/button";
import type { Upgrade } from "@/lib/sales/ev-bridge";

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

/** Service → sales bridge card for the advisor: the numbers, a Claude-written pitch, one-click lead. */
export function UpgradeCard({ u, phone, hasLead }: { u: Upgrade; phone: string; hasLead: boolean }) {
  const [pitch, setPitch] = useState<{ headline: string; talking_points: string[]; whatsapp_local: string; whatsapp_en: string } | null>(null);
  const [lead, setLead] = useState(hasLead);
  const [pending, start] = useTransition();
  const msg = pitch ? (u.language === "en" ? pitch.whatsapp_en : pitch.whatsapp_local) : "";

  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Fuel now" value={`${inr(u.fuel.petrolPerMonth)}/mo`} />
        <Stat label={`Charging (${u.ev.model})`} value={`${inr(u.fuel.evPerMonth)}/mo`} />
        <Stat label="Exchange value" value={inr(u.exchange)} />
        <Stat label={`EMI (${u.months} mo @ ${u.rate}%)`} value={`${inr(u.emi)}/mo`} />
      </div>
      <p className="rounded-lg bg-emerald-500/10 p-3">
        Saves <b>{inr(u.fuel.savedPerMonth)}/month</b> on fuel against a <b>{inr(u.emi)}</b> EMI →{" "}
        <b className={u.netMonthly <= 0 ? "text-emerald-700 dark:text-emerald-400" : ""}>{u.netMonthly <= 0 ? `pays for itself (${inr(-u.netMonthly)}/mo to spare)` : `only ${inr(u.netMonthly)}/mo extra`}</b>
        {u.repairBill > 0 && <> instead of a {inr(u.repairBill)} repair bill today</>}.
      </p>
      <p className="text-xs text-muted-foreground">
        Suggested: <Link href={`/inventory/${u.ev.id}`} className="font-medium text-primary hover:underline">{u.ev.name} ({u.ev.color})</Link>, on the lot {u.ev.daysInStock} days, costing {inr(u.ev.perDay)}/day. Estimates only.
      </p>

      {pitch && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="font-medium">{pitch.headline}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{pitch.talking_points.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <p className="rounded-md bg-muted/60 p-2">“{msg}”</p>
          <a href={`https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-[0.8rem] font-medium text-white hover:bg-emerald-700">
            <MessageCircle className="size-3.5" /> WhatsApp
          </a>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!pitch && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const r = await upgradePitchAction(u.visitId); if (r.ok) setPitch(r.pitch); else toast.error(r.error); })}>
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} Write pitch
          </Button>
        )}
        {lead ? (
          <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-4" /> Hot lead created</span>
        ) : (
          <Button size="sm" disabled={pending} onClick={() => start(async () => { await createUpgradeLeadAction(u.visitId, pitch?.headline ?? ""); setLead(true); toast.success("Hot lead created", { description: "Assigned to an EV-trained salesperson who speaks the customer's language" }); })}>
            <UserPlus /> Create lead
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export const UpgradeIcon = Zap;
