import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "Leads" };

export default function Page() {
  return (
    <PageShell title="Leads" description="Pipeline from enquiry to delivery.">
      <ComingSoon what="Lead pipeline, voice-to-CRM, AI scoring" />
    </PageShell>
  );
}
