"use client";

import { motion, useReducedMotion } from "motion/react";
import { CountUp } from "@/components/motion/count-up";
import { cn } from "@/lib/utils";

/** Animated health-score ring (0–100); colour follows the score band. */
export function ScoreRing({ value, label, size = 96, className }: { value: number; label: string; size?: number; className?: string }) {
  const reduce = useReducedMotion();
  const r = 42;
  const c = 2 * Math.PI * r;
  const color = value < 50 ? "#dc2626" : value < 75 ? "#d97706" : "#059669";
  return (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="size-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="8" className="text-muted" />
          <motion.circle
            cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: reduce ? c * (1 - value / 100) : c }}
            animate={{ strokeDashoffset: c * (1 - value / 100), stroke: color }}
            transition={{ duration: reduce ? 0 : 1.2, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <span className="display-num text-2xl" style={{ color }}>
            <CountUp key={value} value={value} />
          </span>
        </div>
      </div>
      <p className="text-center text-[11px] leading-tight text-muted-foreground">{label}</p>
    </div>
  );
}
