"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Bike, Flame, Mic, Search, Users, Zap } from "lucide-react";
import { toast } from "sonner";
import { moveStageAction } from "@/app/(dms)/leads/actions";
import { cn } from "@/lib/utils";

export type BoardLead = {
  id: string; name: string; language: string; stage: string; source: string; temperature: string | null; score: number | null; budget: number | null;
  model: string | null; color: string | null; assigned: string | null; assignedId: string | null; daysIdle: number; nextRide: string | null; lostReason: string | null;
};

const STAGES = [
  { id: "NEW", label: "New" }, { id: "CONTACTED", label: "Contacted" }, { id: "TEST_RIDE", label: "Test ride" },
  { id: "NEGOTIATION", label: "Negotiation" }, { id: "WON", label: "Won" }, { id: "LOST", label: "Lost" },
] as const;
const SOURCE: Record<string, { label: string; icon: typeof Mic; cls: string }> = {
  VOICE: { label: "Voice", icon: Mic, cls: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  SERVICE_BRIDGE: { label: "Service → sales", icon: Zap, cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  MATCHMAKING: { label: "Find buyers", icon: Bike, cls: "bg-sky-500/10 text-sky-700 dark:text-sky-400" },
  WALK_IN: { label: "Walk-in", icon: Users, cls: "bg-muted text-muted-foreground" },
  PHONE: { label: "Phone", icon: Users, cls: "bg-muted text-muted-foreground" },
  WEBSITE: { label: "Website", icon: Users, cls: "bg-muted text-muted-foreground" },
};
const inrShort = (n: number) => (n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : `₹${Math.round(n / 1000)}k`);

export function LeadsBoard({ leads, staff }: { leads: BoardLead[]; staff: { id: string; name: string }[] }) {
  const [items, setItems] = useState(leads);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("all");
  const [, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const shown = useMemo(
    () => items.filter((l) => (who === "all" || (who === "none" ? !l.assignedId : l.assignedId === who)) && (!q || `${l.name} ${l.model ?? ""}`.toLowerCase().includes(q.toLowerCase()))),
    [items, q, who]
  );

  function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const to = e.over?.id ? String(e.over.id) : null;
    const lead = items.find((l) => l.id === id);
    if (!to || !lead || lead.stage === to) return;
    let reason: string | undefined;
    if (to === "LOST") {
      reason = window.prompt("Why was this lead lost?", "Price too high") ?? undefined;
      if (reason === undefined) return;
    }
    setItems((xs) => xs.map((l) => (l.id === id ? { ...l, stage: to, daysIdle: 0, lostReason: reason ?? null } : l)));
    start(async () => {
      await moveStageAction(id, to as never, reason);
      toast.success(`${lead.name.split(" ")[0]} → ${STAGES.find((s) => s.id === to)?.label}`);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or bike" className="h-8 rounded-md border bg-background pl-8 pr-2 text-sm" />
        </div>
        <select value={who} onChange={(e) => setWho(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm" aria-label="Salesperson">
          <option value="all">Everyone</option>
          <option value="none">Unassigned</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">Drag cards between columns. Use “Voice capture” at the top to add a lead by speaking.</span>
      </div>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-8 md:px-8">
          <div className="grid min-w-[1150px] grid-cols-6 gap-3">
            {STAGES.map((s) => (
              <Column key={s.id} id={s.id} label={s.label} leads={shown.filter((l) => l.stage === s.id)} />
            ))}
          </div>
        </div>
      </DndContext>
    </div>
  );
}

function Column({ id, label, leads }: { id: string; label: string; leads: BoardLead[] }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const value = leads.reduce((s, l) => s + (l.budget ?? 0), 0);
  return (
    <div ref={setNodeRef} className={cn("min-h-64 rounded-xl bg-muted/50 p-2 transition", isOver && "bg-primary/10 ring-2 ring-primary/40")}>
      <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <span>{label} <span className="ml-1 rounded-full bg-background px-1.5 py-0.5 text-[11px]">{leads.length}</span></span>
        {value > 0 && <span className="font-normal normal-case">{inrShort(value)}</span>}
      </div>
      <div className="space-y-2">{leads.map((l) => <Card key={l.id} l={l} />)}</div>
    </div>
  );
}

function Card({ l }: { l: BoardLead }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: l.id });
  const src = SOURCE[l.source] ?? SOURCE.WALK_IN;
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cn("touch-none rounded-lg border bg-card p-2.5 text-sm shadow-xs", isDragging && "z-50 rotate-1 shadow-lg ring-2 ring-primary/40")}
    >
      <Link href={`/leads/${l.id}`} className="block" draggable={false}>
        <div className="flex items-start justify-between gap-1">
          <p className="font-medium leading-tight hover:underline">{l.name}</p>
          {l.temperature === "HOT" && <Flame className="size-4 shrink-0 text-red-500" aria-label="Hot" />}
        </div>
        <p className="truncate text-xs text-muted-foreground">{l.model ?? "Two-wheeler"}{l.color ? ` · ${l.color}` : ""}{l.budget ? ` · ${inrShort(l.budget)}` : ""}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
          <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5", src.cls)}><src.icon className="size-3" /> {src.label}</span>
          {l.score != null && <span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">AI {l.score}</span>}
          {l.nextRide && <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-700 dark:text-amber-400">ride {l.nextRide}</span>}
        </div>
        <p className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{l.assigned ? l.assigned.split(" ")[0] : <span className="text-red-600">unassigned</span>}</span>
          <span className={cn(l.daysIdle > 7 && !["WON", "LOST"].includes(l.stage) && "font-medium text-amber-600")}>{l.daysIdle === 0 ? "today" : `${l.daysIdle}d idle`}</span>
        </p>
        {l.stage === "LOST" && l.lostReason && <p className="mt-1 truncate text-[11px] text-muted-foreground">✕ {l.lostReason}</p>}
      </Link>
    </div>
  );
}

