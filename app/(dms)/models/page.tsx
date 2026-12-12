import { ComingSoon, PageShell } from "@/components/layout/page-shell";

export const metadata = { title: "3D models" };

export default function Page() {
  return (
    <PageShell title="3D models" description="Bike models and their damage hotspots.">
      <ComingSoon what="3D viewer + click-to-place hotspot tool" />
    </PageShell>
  );
}
