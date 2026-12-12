"use client";

import dynamic from "next/dynamic";
import { SYSTEMS } from "@/lib/service/systems";

const BikeViewer = dynamic(() => import("@/components/three/bike-viewer").then((m) => m.BikeViewer), { ssr: false });

/** Every downloaded model with ALL hotspots, used to check orientation and hotspot placement. */
export function ModelGallery({ models }: { models: { id: string; name: string; glb: string; flip: boolean; type: string; credit: string; url: string }[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {models.map((m) => (
        <div key={m.id} className="rounded-xl border bg-card p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="font-medium">{m.name}</p>
            <code className="text-xs text-muted-foreground">{m.id}{m.flip ? " · flipped" : ""}</code>
          </div>
          <BikeViewer
            autoRotate={false}
            model={{ glb: m.glb, flip: m.flip, type: m.type }}
            hotspots={SYSTEMS.filter((s) => (s.types as readonly string[]).includes("*") || (s.types as readonly string[]).includes(m.type)).map((s, i) => ({
              key: s.key, findingId: `${m.id}-${s.key}`, label: s.label, fixed: false,
              color: s.key === "headlight" ? "#2563eb" : s.key.startsWith("front") ? "#16a34a" : s.key.startsWith("rear") ? "#dc2626" : ["#f97316", "#a855f7", "#0ea5e9"][i % 3],
            }))}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Blue = headlight, green = front wheel, red = rear wheel. <a href={m.url} target="_blank" rel="noreferrer" className="underline">{m.credit}</a>
          </p>
        </div>
      ))}
    </div>
  );
}
