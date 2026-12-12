"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export type CatPart = {
  part_no: string; name: string; system: string; brand: string; vehicle_type: string;
  oem_list_price: number; price: number; aftermarket_price: number | null; stock: number; reorder_level: number; tax_rate: number;
  labour_code: string | null; labour_name: string | null; std_hrs: number | null; onOrder: number;
};
export type CatLabour = { code: string; name: string; system: string; vehicle_type: string; std_hrs: number };
export type CatAccessory = { id: string; name: string; category: string; price: number; compatible: string[]; tags: string[]; fit_mins: number; tax_rate: number };

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n));
const TYPE: Record<string, string> = { "*": "All", MOTORCYCLE: "Motorcycle", SCOOTER: "Scooter", EV_SCOOTER: "EV scooter" };
const CATEGORY: Record<string, string> = { GEAR: "Riding gear", ADDON: "Add-on", PLAN: "Plan" };
const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replaceAll("_", " ");
const th = "px-3 py-2 font-medium";
const chip = (on: boolean) => cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary");

export function CatalogueTables({ parts, labour, accessories, labourRate, gstLabour }: { parts: CatPart[]; labour: CatLabour[]; accessories: CatAccessory[]; labourRate: number; gstLabour: number }) {
  const [q, setQ] = useState("");
  const [brand, setBrand] = useState("ALL");
  const [lowOnly, setLowOnly] = useState(false);
  const [cat, setCat] = useState("ALL");
  const match = (...s: (string | null | undefined)[]) => !q.trim() || s.some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()));

  const brands = useMemo(() => ["ALL", ...new Set(parts.map((p) => p.brand))], [parts]);
  const low = parts.filter((p) => p.stock <= p.reorder_level).length;
  const shownParts = parts.filter((p) => (brand === "ALL" || p.brand === brand) && (!lowOnly || p.stock <= p.reorder_level) && match(p.name, p.part_no, p.system, p.brand));
  const shownLabour = labour.filter((l) => match(l.name, l.code, l.system));
  const shownAcc = accessories.filter((a) => (cat === "ALL" || a.category === cat) && match(a.name, a.category, ...a.tags));

  return (
    <Tabs defaultValue="parts" className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="parts" className="px-3">Parts <span className="text-muted-foreground">{parts.length}</span></TabsTrigger>
          <TabsTrigger value="labour" className="px-3">Labour <span className="text-muted-foreground">{labour.length}</span></TabsTrigger>
          <TabsTrigger value="accessories" className="px-3">Accessories <span className="text-muted-foreground">{accessories.length}</span></TabsTrigger>
        </TabsList>
        <label className="flex h-8 w-full items-center gap-2 rounded-md border bg-background px-2.5 sm:w-72">
          <Search className="size-4 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, part no., system…" className="w-full bg-transparent text-sm outline-none" aria-label="Search catalogue" />
        </label>
      </div>

      {/* ---------------- parts */}
      <TabsContent value="parts" className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {brands.map((b) => (
            <button key={b} type="button" onClick={() => setBrand(b)} className={chip(brand === b)}>{b === "ALL" ? "All brands" : b === "*" ? "Universal" : b}</button>
          ))}
          <button type="button" onClick={() => setLowOnly((x) => !x)} className={cn(chip(lowOnly), "ml-auto")}>Low stock · {low}</button>
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className={th}>Part</th><th className={th}>System</th><th className={th}>Fits</th>
                <th className={cn(th, "text-right")}>OEM list</th><th className={cn(th, "text-right")}>Our price</th><th className={cn(th, "text-right")}>Aftermarket</th>
                <th className={cn(th, "text-right")}>Stock</th><th className={th}>Fitting labour</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shownParts.map((p) => {
                const isLow = p.stock <= p.reorder_level;
                return (
                  <tr key={p.part_no}>
                    <td className="px-3 py-2"><p>{p.name}</p><p className="font-mono text-xs text-muted-foreground">{p.part_no}</p></td>
                    <td className="px-3 py-2 text-muted-foreground">{title(p.system)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{p.brand === "*" ? "Any brand" : p.brand} · {TYPE[p.vehicle_type] ?? p.vehicle_type}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(p.oem_list_price)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {inr(p.price)}
                      {p.price > p.oem_list_price && <p className="text-xs text-red-600 dark:text-red-400">above list</p>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{p.aftermarket_price ? inr(p.aftermarket_price) : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <span className={cn("tabular-nums", isLow && "font-semibold text-red-600 dark:text-red-400")}>{p.stock}</span>
                      <span className="text-xs text-muted-foreground"> / min {p.reorder_level}</span>
                      {p.onOrder > 0 && <p className="text-xs text-sky-700 dark:text-sky-400">+{p.onOrder} on order</p>}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{p.labour_code ? `${p.labour_code} · ${p.std_hrs} h` : "—"}</td>
                  </tr>
                );
              })}
              {!shownParts.length && <Empty cols={8} />}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Prices exclude GST. Red stock = at or below the reorder level; the OEM stock agent reorders these.</p>
      </TabsContent>

      {/* ---------------- labour */}
      <TabsContent value="labour" className="space-y-3">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className={th}>Operation</th><th className={th}>System</th><th className={th}>Vehicle type</th>
                <th className={cn(th, "text-right")}>OEM std time</th><th className={cn(th, "text-right")}>Charge</th><th className={cn(th, "text-right")}>With GST</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shownLabour.map((l) => (
                <tr key={l.code}>
                  <td className="px-3 py-2"><p>{l.name}</p><p className="font-mono text-xs text-muted-foreground">{l.code}</p></td>
                  <td className="px-3 py-2 text-muted-foreground">{title(l.system)}</td>
                  <td className="px-3 py-2 text-muted-foreground">{TYPE[l.vehicle_type] ?? l.vehicle_type}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{l.std_hrs} h</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(l.std_hrs * labourRate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{inr(l.std_hrs * labourRate * (1 + gstLabour / 100))}</td>
                </tr>
              ))}
              {!shownLabour.length && <Empty cols={6} />}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Charged at the dealer&apos;s labour rate of {inr(labourRate)}/hour. Quotes that bill more than the standard time get flagged by the fairness check.</p>
      </TabsContent>

      {/* ---------------- accessories */}
      <TabsContent value="accessories" className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {["ALL", "GEAR", "ADDON", "PLAN"].map((c) => (
            <button key={c} type="button" onClick={() => setCat(c)} className={chip(cat === c)}>{c === "ALL" ? "All" : CATEGORY[c]}</button>
          ))}
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className={th}>Item</th><th className={th}>Category</th><th className={th}>Fits</th><th className={th}>Good for</th>
                <th className={cn(th, "text-right")}>Fit time</th><th className={cn(th, "text-right")}>Price</th><th className={cn(th, "text-right")}>With GST</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shownAcc.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2">{a.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{CATEGORY[a.category] ?? a.category}</td>
                  <td className="px-3 py-2 text-muted-foreground">{a.compatible.map((t) => TYPE[t] ?? t).join(", ")}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">{a.tags.map((t) => <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{t.replaceAll("-", " ")}</span>)}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{a.fit_mins ? `${a.fit_mins} min` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(a.price)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{inr(a.price * (1 + a.tax_rate / 100))}</td>
                </tr>
              ))}
              {!shownAcc.length && <Empty cols={7} />}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Claude picks from these for each customer&apos;s approval page, based on their bike and how they ride.</p>
      </TabsContent>
    </Tabs>
  );
}

function Empty({ cols }: { cols: number }) {
  return <tr><td colSpan={cols} className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches.</td></tr>;
}
