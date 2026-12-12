import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Quote disputes" };

export default function Page() {
  return (
    <PageShell title="Quote disputes" description="Customer complaints on quotes, triaged by AI.">
      <ComingSoon what="Dispute queue with AI verdicts and one-click resolutions" />
    </PageShell>
  );
}
