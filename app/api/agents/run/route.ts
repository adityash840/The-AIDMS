import { runCoordinator, runStock, type AgentName, type Step } from "@/lib/agents/run";

/**
 * POST /api/agents/run  { agent: "COORDINATOR" | "STOCK" }
 * Streams the run log as NDJSON so the control room shows each step live.
 * Last line: {"type":"result", ...} or {"type":"error", ...}.
 */
export async function POST(request: Request) {
  const { agent } = (await request.json().catch(() => ({}))) as { agent?: AgentName };
  if (agent !== "COORDINATOR" && agent !== "STOCK") return Response.json({ error: "agent must be COORDINATOR or STOCK" }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      const onStep = (s: Step) => send({ type: "step", ...s });
      try {
        const result = agent === "COORDINATOR" ? await runCoordinator("MANUAL", onStep) : await runStock("MANUAL", onStep);
        send({ type: "result", ...result });
      } catch (e) {
        send({ type: "error", message: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
