import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "OEM orders" };

export default function Page() {
  return (
    <PageShell title="OEM orders" description="Purchase orders to Bajaj, TVS, Yamaha and Ola Electric, drafted by the stock agent.">
      <ComingSoon what="PO list, status tracking, receive → stock + booking allocation" />
    </PageShell>
  );
}
