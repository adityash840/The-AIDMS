import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Settings" };

export default function Page() {
  return (
    <PageShell title="Settings" description="Rates used by the quote, aging and EV calculators.">
      <ComingSoon what="Settings form" />
    </PageShell>
  );
}
