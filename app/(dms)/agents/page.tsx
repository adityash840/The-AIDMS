import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "AI agents" };

export default function Page() {
  return (
    <PageShell title="AI agents" description="Floor coordinator (sales ↔ service) and OEM stock agent. Agents propose; you approve.">
      <ComingSoon what="Agent control room: live run log + approval inbox (needs LLM key; rule layer ready: npm run agents:dry)" />
    </PageShell>
  );
}
