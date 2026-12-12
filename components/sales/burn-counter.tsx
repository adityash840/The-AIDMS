"use client";

import { useEffect, useState } from "react";

/** Live "money burned" counter: ticks up every second at perDay/86400 per second. */
export function BurnCounter({ burned, perDay, className }: { burned: number; perDay: number; className?: string }) {
  const [extra, setExtra] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setExtra(((Date.now() - start) / 1000) * (perDay / 86400)), 1000);
    return () => clearInterval(id);
  }, [perDay]);
  const v = burned + extra;
  return (
    <span className={className} suppressHydrationWarning>
      ₹{v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
}
