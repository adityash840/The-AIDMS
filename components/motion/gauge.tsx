"use client";

import { useEffect } from "react";
import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { CountUp } from "@/components/motion/count-up";
import { cn } from "@/lib/utils";

/**
 * Motorsport speedometer gauge: 240° sweep, tick marks, glowing arc and a
 * spring-loaded needle. `value` is drawn against `max`; colour comes from `zones`
 * (fraction thresholds) or a fixed `color`.
 */
export function Gauge({
  value, max = 100, label, display, size = 120, color, zones = "health", className,
}: {
  value: number; max?: number; label?: string; display?: string; size?: number; color?: string;
  /** "health": red→amber→green as value rises · "load": green→amber→red · "none": cyan */
  zones?: "health" | "load" | "none"; className?: string;
}) {
  const reduce = useReducedMotion();
  const f = Math.max(0, Math.min(1, value / max));
  const c =
    color ??
    (zones === "health" ? (f < 0.5 ? "#f43f5e" : f < 0.75 ? "#f59e0b" : "#34d399")
      : zones === "load" ? (f < 0.5 ? "#34d399" : f < 0.8 ? "#f59e0b" : "#f43f5e")
      : "oklch(0.86 0.15 195)");
  const START = 150, SWEEP = 240; // degrees, SVG coords (0° = +x, clockwise)
  const r = 40;
  const pt = (deg: number, rad = r) => [50 + rad * Math.cos((deg * Math.PI) / 180), 54 + rad * Math.sin((deg * Math.PI) / 180)];
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from); const [x2, y2] = pt(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const len = (Math.PI * 2 * r * SWEEP) / 360;
  const needleDeg = START + SWEEP * f;
  // spring-loaded needle: animate the angle, derive the tip position
  const angle = useSpring(reduce ? needleDeg : START, { stiffness: 55, damping: 8, mass: 0.9 });
  useEffect(() => { angle.set(needleDeg); }, [angle, needleDeg]);
  const tipX = useTransform(angle, (a) => 50 + 33 * Math.cos((a * Math.PI) / 180));
  const tipY = useTransform(angle, (a) => 54 + 33 * Math.sin((a * Math.PI) / 180));

  return (
    <div className={cn("flex flex-col items-center", className)} style={{ width: size }}>
      <div className="relative" style={{ width: size, height: size * 0.8 }}>
        <svg viewBox="0 0 100 86" className="size-full overflow-visible">
          <defs>
            <filter id="gauge-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          {/* ticks */}
          {Array.from({ length: 13 }).map((_, i) => {
            const d = START + (SWEEP * i) / 12;
            const [x1, y1] = pt(d, 46); const [x2, y2] = pt(d, i % 3 === 0 ? 41 : 43.5);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={i % 3 === 0 ? 1.4 : 0.8} className="text-muted-foreground/60" />;
          })}
          <path d={arc(START, START + SWEEP)} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" className="text-muted" />
          <motion.path
            d={arc(START, START + SWEEP)} fill="none" stroke={c} strokeWidth="5" strokeLinecap="round" filter="url(#gauge-glow)"
            strokeDasharray={len}
            initial={{ strokeDashoffset: reduce ? len * (1 - f) : len }}
            animate={{ strokeDashoffset: len * (1 - f), stroke: c }}
            transition={{ duration: reduce ? 0 : 1.4, ease: [0.16, 1, 0.3, 1] }}
          />
          {/* needle */}
          <motion.line x1={50} y1={54} x2={tipX} y2={tipY} stroke={c} strokeWidth={2.2} strokeLinecap="round" filter="url(#gauge-glow)" />
          <circle cx="50" cy="54" r="4.5" fill="var(--background)" stroke={c} strokeWidth="1.5" />
        </svg>
      </div>
      <span className="display-num -mt-2 text-xl leading-none" style={{ color: c }}>{display ? display : <CountUp value={value} />}</span>
      {label && <p className="hud-label mt-1 text-center leading-tight">{label}</p>}
    </div>
  );
}
