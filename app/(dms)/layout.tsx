import { Suspense } from "react";
import { Mic } from "lucide-react";
import { ActiveSidebar, AppSidebar } from "@/components/layout/app-sidebar";
import { Button } from "@/components/ui/button";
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
      <SidebarInset>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 h-4" />
          <span className="text-sm text-muted-foreground">Multi-brand dealer group · Bajaj · TVS · Yamaha · Ola Electric</span>
          <div className="ml-auto flex items-center gap-2">
            {/* Voice-to-CRM entry point, wired up during the build */}
            <Button variant="outline" size="sm" disabled>
              <Mic /> Voice capture
            </Button>
          </div>
        </header>
        <main className="flex-1">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
