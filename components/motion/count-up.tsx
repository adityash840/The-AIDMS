"use client";

import { useEffect, useRef } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";

/**
 * Counts a number up from 0 when it scrolls into view. Keeps any prefix/suffix in the
 * string ("₹2,529/day" → animates 2529). Respects reduced motion.
 */
export function CountUp({ value, className, duration = 1.1 }: { value: string | number; className?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const text = String(value);
  const m = text.match(/^(\D*?)([\d,]+(?:\.\d+)?)(.*)$/);

  useEffect(() => {
    if (!m || !inView || reduce || !ref.current) return;
    const [, pre, num, post] = m;
    const target = Number(num.replace(/,/g, ""));
    const decimals = num.includes(".") ? num.split(".")[1].length : 0;
    const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const el = ref.current;
    const controls = animate(0, target, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (n) => { el.textContent = `${pre}${fmt(n)}${post}`; },
    });
    return () => controls.stop();
  }, [inView, reduce, text]); // eslint-disable-line react-hooks/exhaustive-deps

  return <span ref={ref} className={className}>{text}</span>;
}
