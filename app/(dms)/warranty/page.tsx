import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Warranty claims" };

export default function Page() {
  return (
    <PageShell title="Warranty claims" description="OEM claims in 3C format with rejection-risk checks.">
      <ComingSoon what="Warranty claim writer" />
    </PageShell>
  );
}
