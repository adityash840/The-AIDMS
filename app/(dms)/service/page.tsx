import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Service bay" };

export default function Page() {
  return (
    <PageShell title="Service bay" description="Today's bikes from arrival to delivery.">
      <ComingSoon what="Bay board, inspection, quote, job cards" />
    </PageShell>
  );
}
