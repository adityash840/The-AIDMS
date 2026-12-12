"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table2, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Units sold per week, stacked by brand. Palette = reference categorical slots 1-4
 * (validated: adjacent CVD ΔE ≥ 9.1, normal-vision ≥ 19.8). Aqua/yellow are < 3:1 on
 * the light surface, so a legend, per-bar tooltip and a table view provide relief.
 */
const BRANDS = ["Bajaj", "TVS", "Yamaha", "Ola Electric"] as const;
const VAR = ["--series-1", "--series-2", "--series-3", "--series-4"];

export function SalesChart({ data }: { data: Record<string, number | string>[] }) {
  const [table, setTable] = useState(false);
  return (
    <div className="viz-root">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-label="Legend">
          {BRANDS.map((b, i) => (
            <li key={b} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: `var(${VAR[i]})` }} />{b}</li>
          ))}
        </ul>
        <button onClick={() => setTable((t) => !t)} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
          {table ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />} {table ? "Chart" : "Table"}
        </button>
      </div>
      {table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left font-medium">Week ending</th>{BRANDS.map((b) => <th key={b} className="py-1 text-right font-medium">{b}</th>)}<th className="py-1 text-right font-medium">Total</th></tr></thead>
            <tbody className="divide-y">
              {data.map((r) => (
                <tr key={String(r.week)}><td className="py-1">{r.week}</td>{BRANDS.map((b) => <td key={b} className="py-1 text-right">{r[b]}</td>)}<td className="py-1 text-right font-medium">{BRANDS.reduce((s, b) => s + Number(r[b]), 0)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -24 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
              <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<Tip />} />
              {BRANDS.map((b, i) => (
                <Bar key={b} dataKey={b} stackId="u" fill={`var(${VAR[i]})`} stroke="var(--card)" strokeWidth={2} radius={i === BRANDS.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + Number(p.value), 0);
  return (
    <div className={cn("rounded-lg border bg-popover px-3 py-2 text-xs shadow-md")}>
      <p className="mb-1 font-medium">Week ending {label} · {total} units</p>
      {[...payload].reverse().map((p) => (
        <p key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: p.color }} />{p.name}</span>
          <span className="tabular-nums">{p.value}</span>
        </p>
      ))}
    </div>
  );
}
