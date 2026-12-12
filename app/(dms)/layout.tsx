import { Suspense } from "react";
import { ActiveSidebar, AppSidebar } from "@/components/layout/app-sidebar";
import { VoiceCapture } from "@/components/voice-capture";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

// Static on purpose (no DB read here) so the shell prerenders instantly.
const DEALER_NAME = "Rideline Motors · Pune";

export default function DmsLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <Suspense fallback={<AppSidebar dealerName={DEALER_NAME} pathname={null} />}>
        <ActiveSidebar dealerName={DEALER_NAME} />
      </Suspense>
      <SidebarInset className="app-canvas min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-foreground/[0.06] bg-background/70 px-4 backdrop-blur-xl backdrop-saturate-150">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 h-4" />
          <span className="hidden min-w-0 truncate text-sm text-muted-foreground md:block">Multi-brand dealer group · Bajaj · TVS · Yamaha · Ola Electric</span>
          <div className="ml-auto flex items-center gap-2">
            <VoiceCapture />
          </div>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
