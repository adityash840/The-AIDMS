"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 2D side-view bike with severity hotspots (fallback for the 3D model).
 * Coordinates are in a 400×240 viewBox; hotspots are HTML overlays positioned in %.
 */
export type Hotspot = { key: string; findingId: string; color: string; fixed: boolean; label: string };

const POS: Record<"MOTORCYCLE" | "SCOOTER", Record<string, [number, number]>> = {
  MOTORCYCLE: {
    front_brake: [318, 168], rear_brake: [95, 168], front_tyre: [352, 200], rear_tyre: [52, 200], chain: [150, 176], engine: [205, 150],
    air_filter: [178, 122], controls: [283, 62], battery: [148, 122], headlight: [334, 98], indicators: [72, 104], forks: [304, 128], rear_shock: [128, 142],
    ev_battery: [205, 150], ev_motor: [95, 175], cvt: [150, 176],
  },
  SCOOTER: {
    front_brake: [307, 180], rear_brake: [102, 180], front_tyre: [336, 206], rear_tyre: [70, 206], cvt: [150, 178], engine: [135, 160],
    air_filter: [170, 150], controls: [268, 50], battery: [160, 128], headlight: [302, 80], indicators: [58, 118], forks: [296, 148], rear_shock: [116, 150],
    ev_battery: [205, 182], ev_motor: [102, 180], chain: [150, 178],
  },
};

export function BikeDiagram({ type, hotspots, onSelect }: { type: string; hotspots: Hotspot[]; onSelect?: (findingId: string) => void }) {
  const kind = type === "MOTORCYCLE" ? "MOTORCYCLE" : "SCOOTER";
  const pos = POS[kind];
  return (
    <div className="relative mx-auto aspect-[400/240] w-full max-w-md select-none">
      <svg viewBox="0 0 400 240" className="absolute inset-0 size-full text-foreground/70" aria-hidden>
        {kind === "MOTORCYCLE" ? <Motorcycle /> : <Scooter electric={type === "EV_SCOOTER"} />}
      </svg>
      {hotspots.map((h) => {
        const p = pos[h.key];
        if (!p) return null;
        return (
          <button
            key={h.findingId}
            type="button"
            title={h.label}
            aria-label={h.label}
            onClick={() => onSelect?.(h.findingId)}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${(p[0] / 400) * 100}%`, top: `${(p[1] / 240) * 100}%` }}
          >
            {!h.fixed && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: h.color }} />}
            <span
              className={cn("relative grid size-5 place-items-center rounded-full border-2 border-white shadow-md transition-transform hover:scale-125 dark:border-slate-900", h.fixed && "bg-emerald-500")}
              style={h.fixed ? undefined : { background: h.color }}
            >
              {h.fixed && <Check className="size-3 text-white" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Wheel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="currentColor" strokeWidth={9} opacity={0.85} />
      <circle cx={cx} cy={cy} r={r - 9} fill="none" stroke="currentColor" strokeWidth={1.5} opacity={0.35} />
      <circle cx={cx} cy={cy} r={r * 0.32} fill="none" stroke="currentColor" strokeWidth={3} opacity={0.5} />
      <circle cx={cx} cy={cy} r={4} fill="currentColor" />
    </g>
  );
}

function Motorcycle() {
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <Wheel cx={95} cy={175} r={44} />
      <Wheel cx={310} cy={175} r={44} />
      {/* swingarm + chain */}
      <path d="M95 175 L205 160" stroke="currentColor" strokeWidth={6} opacity={0.6} />
      {/* rear shock */}
      <path d="M118 158 L150 112" stroke="currentColor" strokeWidth={5} opacity={0.7} />
      {/* engine */}
      <rect x={172} y={128} width={64} height={46} rx={10} fill="currentColor" opacity={0.25} stroke="currentColor" strokeWidth={2.5} />
      {/* frame */}
      <path d="M150 112 L245 100 L290 74 M245 100 L232 150 M150 112 L190 160" stroke="currentColor" strokeWidth={5} fill="none" opacity={0.75} />
      {/* tank */}
      <path d="M190 102 Q205 72 255 78 Q270 82 268 98 L245 104 Z" fill="currentColor" opacity={0.35} stroke="currentColor" strokeWidth={2.5} />
      {/* seat + tail */}
      <path d="M118 104 Q150 92 190 100 L188 108 Q150 106 112 112 Z" fill="currentColor" opacity={0.55} />
      <path d="M70 100 L118 104 L112 112 L74 110 Z" fill="currentColor" opacity={0.35} />
      {/* forks + handlebar + headlight */}
      <path d="M290 74 L310 175" stroke="currentColor" strokeWidth={6} opacity={0.8} />
      <path d="M270 58 L296 66" stroke="currentColor" strokeWidth={5} />
      <path d="M318 88 Q338 98 324 112 L312 104 Z" fill="currentColor" opacity={0.6} />
      {/* exhaust */}
      <path d="M200 174 Q190 190 130 186" stroke="currentColor" strokeWidth={7} fill="none" opacity={0.45} />
      {/* mudguards */}
      <path d="M272 146 Q310 118 346 146" stroke="currentColor" strokeWidth={4} fill="none" opacity={0.5} />
    </g>
  );
}

function Scooter({ electric }: { electric: boolean }) {
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <Wheel cx={102} cy={185} r={34} />
      <Wheel cx={305} cy={185} r={34} />
      {/* rear body + seat */}
      <path d="M52 140 Q60 112 120 108 L210 108 Q222 112 220 128 L204 160 L120 168 Q70 168 52 140 Z" fill="currentColor" opacity={0.3} stroke="currentColor" strokeWidth={2.5} />
      <path d="M95 104 Q150 90 212 100 L210 110 Q150 104 100 112 Z" fill="currentColor" opacity={0.6} />
      {/* floorboard */}
      <path d="M204 160 L262 160 L270 172 L196 176 Z" fill="currentColor" opacity={electric ? 0.5 : 0.25} stroke="currentColor" strokeWidth={2} />
      {/* front apron + stem */}
      <path d="M262 160 Q250 100 280 62 L298 66 Q306 120 296 160 Z" fill="currentColor" opacity={0.35} stroke="currentColor" strokeWidth={2.5} />
      <path d="M286 66 L305 185" stroke="currentColor" strokeWidth={5} opacity={0.7} />
      <path d="M254 46 L290 54" stroke="currentColor" strokeWidth={5} />
      <path d="M294 74 Q312 80 300 94 L290 88 Z" fill="currentColor" opacity={0.6} />
      {/* engine/CVT case or hub motor */}
      {!electric && <path d="M110 170 Q150 150 190 168 L176 186 L112 190 Z" fill="currentColor" opacity={0.3} stroke="currentColor" strokeWidth={2} />}
      <path d="M270 160 Q305 136 338 160" stroke="currentColor" strokeWidth={4} fill="none" opacity={0.5} />
    </g>
  );
}
