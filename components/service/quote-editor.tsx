"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { addLineAction, deleteLineAction, removeItemAction, updateLineAction } from "@/app/(dms)/service/actions";
import { Button } from "@/components/ui/button";
import type { LinePatch } from "@/lib/service/quote-edit";
import type { QuoteLine } from "@/lib/service/quote";
import type { Severity } from "@/lib/service/systems";
import { FAIRNESS_UI, SEVERITY_UI } from "@/lib/service/ui";
import { cn } from "@/lib/utils";

type Finding = { id: string; title: string; severity: Severity };
type Part = { part_no: string; name: string; price: number };
type Labour = { code: string; name: string; std_hrs: number };

const inr = (n: number | null | undefined) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n ?? 0));
const field = "h-7 rounded-md border bg-background px-1.5 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring/40";

/** Service quote table. Editable for drafts (inline cells + add-item form), read-only otherwise. */
export function QuoteEditor({ quoteId, editable, lines, findings, parts, labour }: { quoteId: string; editable: boolean; lines: QuoteLine[]; findings: Finding[]; parts: Part[]; labour: Labour[] }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "Could not update");
      else if (ok) toast.success(ok);
    });

  const groups = [
    { key: "base", title: "Service package", sub: "always included", findingId: null as string | null, severity: null as Severity | null, lines: lines.filter((l) => !l.finding_id && !l.accessory_id) },
    ...findings.map((f) => ({ key: f.id, title: f.title, sub: "", findingId: f.id, severity: f.severity, lines: lines.filter((l) => l.finding_id === f.id) })),
    { key: "acc", title: "Accessories", sub: "added by the customer", findingId: null, severity: null, lines: lines.filter((l) => l.accessory_id) },
  ].filter((g) => g.lines.length || (g.findingId && editable));

  const commit = (l: QuoteLine, patch: LinePatch) => {
    const changed = Object.entries(patch).some(([k, v]) => v !== undefined && v !== ({ qty: l.qty, unitPrice: l.unit_price, labourHrs: l.labour_hrs, coverage: l.coverage, description: l.description } as Record<string, unknown>)[k]);
    if (changed) run(() => updateLineAction(l.id, patch));
  };
  const num = (e: React.FocusEvent<HTMLInputElement> | React.KeyboardEvent<HTMLInputElement>) => Number((e.target as HTMLInputElement).value);
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); };

  return (
    <div className={cn("space-y-3", pending && "opacity-70")}>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Item</th>
              <th className="px-2 py-2 text-right font-medium">Qty / hrs</th>
              <th className="px-2 py-2 text-right font-medium">Rate</th>
              <th className="px-2 py-2 text-right font-medium">GST</th>
              <th className="px-2 py-2 text-right font-medium">Total</th>
              <th className="px-2 py-2 text-left font-medium">Cover</th>
              <th className="px-2 py-2 text-left font-medium">Check</th>
              {editable && <th className="w-8" />}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key} className="divide-y border-t">
              <tr className="bg-muted/25">
                <td colSpan={editable ? 8 : 7} className="px-3 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-semibold">
                      {g.severity && <span className={cn("size-2 rounded-full", SEVERITY_UI[g.severity].dot)} />}
                      {g.title}
                      {g.sub && <span className="font-normal text-muted-foreground">· {g.sub}</span>}
                    </span>
                    {editable && g.findingId && (
                      <button type="button" disabled={pending} onClick={() => confirm(`Remove “${g.title}” from the quote?`) && run(() => removeItemAction(quoteId, g.findingId!), "Item removed")} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive">
                        <X className="size-3.5" /> Remove item
                      </button>
                    )}
                  </div>
                </td>
              </tr>
              {g.lines.length === 0 && (
                <tr><td colSpan={editable ? 8 : 7} className="px-3 py-2 text-xs text-muted-foreground">No charge (advisory). Add a part or labour below to charge for it.</td></tr>
              )}
              {g.lines.map((l) => {
                const fx = FAIRNESS_UI[l.fairness_flag ?? "OK"] ?? FAIRNESS_UI.OK;
                const k = `${l.id}-${l.qty}-${l.unit_price}-${l.labour_hrs}-${l.coverage}-${l.description}`;
                const ed = editable && !l.accessory_id;
                return (
                  <tr key={l.id} className={cn(l.decision === "DECLINED" && "text-muted-foreground line-through")}>
                    <td className="px-3 py-2">
                      {ed && l.kind === "CONSUMABLE" ? (
                        <input key={k} defaultValue={l.description} onBlur={(e) => commit(l, { description: e.target.value })} onKeyDown={onEnter} className={cn(field, "w-full text-left")} aria-label="Description" />
                      ) : (
                        <p>{l.description}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {l.kind === "PART" ? `${l.part_no} · list ${inr(l.oem_list_price)}` : l.kind === "LABOUR" ? `std ${l.std_labour_hrs} h` : l.kind === "CONSUMABLE" ? "custom item" : l.kind.toLowerCase()}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right">
                      {ed ? (
                        l.kind === "LABOUR"
                          ? <input key={k} type="number" step="0.1" min="0" defaultValue={l.labour_hrs ?? 0} onBlur={(e) => commit(l, { labourHrs: num(e) })} onKeyDown={onEnter} className={cn(field, "w-16")} aria-label="Hours" />
                          : <input key={k} type="number" step="1" min="0" defaultValue={l.qty} onBlur={(e) => commit(l, { qty: num(e) })} onKeyDown={onEnter} className={cn(field, "w-14")} aria-label="Quantity" />
                      ) : (
                        <span className="tabular-nums">{l.kind === "LABOUR" ? `${l.labour_hrs} h` : l.qty}</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {ed && l.kind !== "LABOUR" ? (
                        <input key={k} type="number" step="1" min="0" defaultValue={l.unit_price} onBlur={(e) => commit(l, { unitPrice: num(e) })} onKeyDown={onEnter} className={cn(field, "w-20")} aria-label="Unit price" />
                      ) : l.kind === "LABOUR" ? `${inr(l.labour_rate)}/h` : inr(l.unit_price)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{inr(l.tax_amount)}</td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{l.coverage !== "PAID" ? <span className="text-emerald-600">{inr(0)}</span> : inr(l.line_total)}</td>
                    <td className="px-2 py-2">
                      {ed ? (
                        <select key={k} defaultValue={l.coverage} onChange={(e) => commit(l, { coverage: e.target.value as LinePatch["coverage"] })} className="h-7 rounded-md border bg-background px-1 text-xs" aria-label="Coverage">
                          <option value="PAID">Paid</option><option value="FREE">Free</option><option value="WARRANTY">Warranty</option>
                        </select>
                      ) : (
                        <span className="text-xs">{l.coverage === "PAID" ? "Paid" : l.coverage === "FREE" ? "Free" : "Warranty"}</span>
                      )}
                    </td>
                    <td className="px-2 py-2"><span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", fx.className)}>{fx.label}</span></td>
                    {editable && (
                      <td className="px-1 py-2">
                        {ed && (
                          <button type="button" disabled={pending} onClick={() => run(() => deleteLineAction(l.id))} aria-label={`Remove ${l.description}`} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive">
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {editable && <AddLine quoteId={quoteId} findings={findings} parts={parts} labour={labour} />}
    </div>
  );
}

function AddLine({ quoteId, findings, parts, labour }: { quoteId: string; findings: Finding[]; parts: Part[]; labour: Labour[] }) {
  const [type, setType] = useState<"PART" | "LABOUR" | "CUSTOM">("PART");
  const [partNo, setPartNo] = useState(parts[0]?.part_no ?? "");
  const [qty, setQty] = useState(1);
  const [code, setCode] = useState(labour[0]?.code ?? "");
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState(0);
  const [target, setTarget] = useState(findings[0]?.id ?? "__new");
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<Severity>("MEDIUM");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const sel = "h-8 rounded-md border bg-background px-2 text-sm";

  const add = () =>
    start(async () => {
      const line = type === "PART" ? { source: "PART" as const, partNo, qty } : type === "LABOUR" ? { source: "LABOUR" as const, code } : { source: "CUSTOM" as const, description: desc, amount };
      const tgt = target === "__base" ? { base: true as const } : target === "__new" ? { newItem: { title, severity, note } } : { findingId: target };
      const r = await addLineAction(quoteId, line, tgt);
      if (r.ok) { toast.success("Added to quote"); setDesc(""); setAmount(0); setTitle(""); setNote(""); }
      else toast.error(r.error);
    });

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Add</span>
        {(["PART", "LABOUR", "CUSTOM"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setType(t)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", type === t ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary")}>
            {t === "PART" ? "Part" : t === "LABOUR" ? "Labour" : "Custom charge"}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {type === "PART" && (
          <>
            <select value={partNo} onChange={(e) => setPartNo(e.target.value)} className={cn(sel, "max-w-72")} aria-label="Part">
              {parts.map((p) => <option key={p.part_no} value={p.part_no}>{p.name} · {p.part_no} · {inr(p.price)}</option>)}
            </select>
            <input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} className={cn(sel, "w-16")} aria-label="Quantity" />
          </>
        )}
        {type === "LABOUR" && (
          <select value={code} onChange={(e) => setCode(e.target.value)} className={cn(sel, "max-w-72")} aria-label="Labour operation">
            {labour.map((l) => <option key={l.code} value={l.code}>{l.name} · {l.std_hrs} h</option>)}
          </select>
        )}
        {type === "CUSTOM" && (
          <>
            <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Wheel alignment" className={cn(sel, "w-56")} aria-label="Description" />
            <input type="number" min="0" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className={cn(sel, "w-24")} aria-label="Amount before GST" />
          </>
        )}
        <span className="text-xs text-muted-foreground">to</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className={cn(sel, "max-w-60")} aria-label="Add to">
          {findings.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
          <option value="__base">Service package (always included)</option>
          <option value="__new">New repair item…</option>
        </select>
      </div>
      {target === "__new" && (
        <div className="flex flex-wrap items-center gap-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Item name the customer sees, e.g. Wheel alignment" className={cn(sel, "w-72")} aria-label="Item name" />
          <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className={sel} aria-label="Urgency">
            <option value="CRITICAL">Critical</option><option value="HIGH">Fix now</option><option value="MEDIUM">Soon</option><option value="LOW">Advisory</option>
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's needed (optional, shown to customer)" className={cn(sel, "min-w-64 flex-1")} aria-label="Explanation" />
        </div>
      )}
      <Button size="sm" variant="outline" disabled={pending || (type === "CUSTOM" && !desc.trim())} onClick={add}>
        {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add to quote
      </Button>
    </div>
  );
}
