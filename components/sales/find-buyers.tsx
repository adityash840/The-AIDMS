"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, MessageCircle, Sparkles, UserPlus, Users, Wrench } from "lucide-react";
import { toast } from "sonner";
import { claimMatchAction, findBuyersAction } from "@/app/(dms)/inventory/actions";
import { Button } from "@/components/ui/button";
import type { Match } from "@/lib/sales/matchmaking";

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export function FindBuyers({ stockId, bike, maxOffer }: { stockId: string; bike: string; maxOffer: number }) {
  const [result, setResult] = useState<{ summary: string; matches: Match[] } | null>(null);
  const [claimed, setClaimed] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      const r = await findBuyersAction(stockId);
      if (r.ok) setResult({ summary: r.summary, matches: r.matches });
      else toast.error("Could not find buyers", { description: r.error });
    });

  const claim = (m: Match) =>
    start(async () => {
      await claimMatchAction(stockId, m);
      setClaimed((c) => new Set(c).add(m.key));
      toast.success(`${m.name.split(" ")[0]} added to the pipeline`, { description: m.leadId ? "Lead revived and linked to this bike" : "New lead created and assigned" });
    });

  return (
    <div className="space-y-4">
      {!result && (
        <div className="rounded-xl border border-dashed p-6 text-center">
          <Users className="mx-auto size-8 text-primary" />
          <p className="mt-2 text-sm">Search every open, cold and lost lead, plus service customers who could switch, for people who&apos;d want <b>this exact bike</b>.</p>
          <p className="mt-1 text-xs text-muted-foreground">Offers are capped at {inr(maxOffer)}, about one more month of holding cost.</p>
          <Button className="mt-4" onClick={run} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} {pending ? "Matching…" : "Find buyers"}
          </Button>
        </div>
      )}
      {result && (
        <>
          <p className="rounded-lg bg-primary/5 p-3 text-sm"><Sparkles className="mr-1.5 inline size-4 text-primary" />{result.summary}</p>
          <ol className="stagger space-y-3">
            {result.matches.map((m, i) => (
              <li key={m.key} className="rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      <span className="mr-2 inline-grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground">{i + 1}</span>
                      {m.name}
                      <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal">{m.kind === "SERVICE" ? <><Wrench className="mr-1 inline size-3" />service customer</> : `lead · ${m.stage?.toLowerCase()}`}</span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{m.fit}</p>
                  </div>
                  {m.offer > 0 && <span className="rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">Offer up to {inr(m.offer)}</span>}
                </div>
                <p className="mt-3 rounded-lg bg-muted/60 p-3 text-sm">“{m.opener}”</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={`https://wa.me/91${m.phone}?text=${encodeURIComponent(m.opener)}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-[0.8rem] font-medium text-white hover:bg-emerald-700">
                    <MessageCircle className="size-3.5" /> WhatsApp
                  </a>
                  {claimed.has(m.key) ? (
                    <span className="inline-flex items-center gap-1 text-sm text-emerald-700"><CheckCircle2 className="size-4" /> In pipeline</span>
                  ) : (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => claim(m)}><UserPlus /> Add to pipeline</Button>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <Button variant="ghost" size="sm" onClick={run} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null} Search again</Button>
        </>
      )}
      <p className="text-xs text-muted-foreground">Matching for: {bike}</p>
    </div>
  );
}
