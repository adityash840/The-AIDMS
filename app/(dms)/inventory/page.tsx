import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Inventory" };

export default function Page() {
  return (
    <PageShell title="Inventory" description="Every bike on the lot with its live aging cost.">
      <ComingSoon what="Inventory grid, aging-cost meter, Find buyers (reverse matchmaking)" />
    </PageShell>
  );
}
