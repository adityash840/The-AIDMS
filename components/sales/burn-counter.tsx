"use client";

import { useEffect, useRef } from "react";

/**
 * Live "money burned" counter. All counters on a page share ONE timer and write their
 * text directly to the DOM (no React re-render per tick), so 30+ counters cost almost nothing.
 */
type Sub = { el: HTMLElement; burned: number; perDay: number; start: number };
const subs = new Set<Sub>();
let timer: ReturnType<typeof setInterval> | null = null;
const fmt = (v: number) => `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function tick() {
  const now = Date.now();
  for (const s of subs) s.el.textContent = fmt(s.burned + ((now - s.start) / 1000) * (s.perDay / 86400));
}

export function BurnCounter({ burned, perDay, className }: { burned: number; perDay: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const sub: Sub = { el: ref.current, burned, perDay, start: Date.now() };
    subs.add(sub);
    if (!timer) timer = setInterval(tick, 1000);
    return () => {
      subs.delete(sub);
      if (!subs.size && timer) { clearInterval(timer); timer = null; }
    };
  }, [burned, perDay]);
  return <span ref={ref} className={className} suppressHydrationWarning>{fmt(burned)}</span>;
}
