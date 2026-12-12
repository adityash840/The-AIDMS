import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Parts & accessories" };

export default function Page() {
  return (
    <PageShell title="Parts & accessories" description="OEM list prices, standard labour times and the accessory catalogue.">
      <ComingSoon what="Catalogue tables" />
    </PageShell>
  );
}
