"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Play, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Step = { t: string; kind: "info" | "signal" | "ai" | "done" | "error"; text: string };

const KIND_STYLE: Record<Step["kind"], { icon: typeof Play; className: string }> = {
  info: { icon: Search, className: "text-slate-300" },
  signal: { icon: Search, className: "text-sky-300" },
  ai: { icon: Sparkles, className: "text-orange-300" },
  done: { icon: CheckCircle2, className: "text-emerald-300" },
  error: { icon: AlertTriangle, className: "text-amber-300" },
};

/** "Run now" + a terminal-style log that streams each agent step live. */
export function RunPanel({ agent, label, initialSteps }: { agent: "COORDINATOR" | "STOCK"; label: string; initialSteps: Step[] }) {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[]>(initialSteps);
  const [running, setRunning] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [steps]);

  async function start() {
    setRunning(true);
    setSteps([]);
    try {
      const res = await fetch("/api/agents/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent }) });
      if (!res.body) throw new Error("No response stream");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line);
          if (msg.type === "step") setSteps((s) => [...s, msg]);
          else if (msg.type === "result")
            toast.success(`${label}: ${msg.proposed} proposal${msg.proposed === 1 ? "" : "s"} ready`, { description: msg.aiUsed ? "Reviewed by Claude" : "Rule-based (AI review unavailable)" });
          else if (msg.type === "error") toast.error(`${label} failed`, { description: msg.message });
        }
      }
    } catch (e) {
      toast.error(`${label} failed`, { description: (e as Error).message });
    } finally {
      setRunning(false);
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      <Button onClick={start} disabled={running} className="w-full sm:w-auto">
        {running ? <Loader2 className="animate-spin" /> : <Play />}
        {running ? "Running…" : "Run now"}
      </Button>
      <div ref={logRef} className="h-56 overflow-y-auto rounded-lg bg-slate-950 p-3 font-mono text-[12px] leading-relaxed" aria-live="polite">
        {steps.length === 0 && !running && <p className="text-slate-500">No runs yet. Press “Run now”.</p>}
        {steps.map((s, i) => {
          const k = KIND_STYLE[s.kind];
          return (
            <p key={i} className={cn("flex gap-2", k.className)}>
              <span className="shrink-0 text-slate-500">{new Date(s.t).toLocaleTimeString("en-IN", { hour12: false })}</span>
              <k.icon className="mt-[3px] size-3 shrink-0" />
              <span className="whitespace-pre-wrap">{s.text}</span>
            </p>
          );
        })}
        {running && (
          <p className="flex items-center gap-2 text-slate-400">
            <Loader2 className="size-3 animate-spin" /> working…
          </p>
        )}
      </div>
    </div>
  );
}
