"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import {
  Bike, Bot, Box, ClipboardCheck, Factory, Gauge, MessageSquareWarning, PackageCheck, Settings, ShieldCheck, Smartphone, Users, Wrench,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from "@/components/ui/sidebar";

const NAV = [
  {
    label: "Overview",
    items: [
      { href: "/", label: "Dashboard", icon: Gauge },
      { href: "/agents", label: "AI agents", icon: Bot },
    ],
  },
  {
    label: "Sales",
    items: [
      { href: "/inventory", label: "Inventory", icon: Bike },
      { href: "/leads", label: "Leads", icon: Users },
      { href: "/bookings", label: "Bookings", icon: PackageCheck },
      { href: "/purchase-orders", label: "OEM orders", icon: Factory },
    ],
  },
  {
    label: "Service",
    items: [
      { href: "/service", label: "Service bay", icon: Wrench },
      { href: "/disputes", label: "Quote disputes", icon: MessageSquareWarning },
      { href: "/warranty", label: "Warranty claims", icon: ShieldCheck },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/catalogue", label: "Parts & accessories", icon: Box },
      { href: "/models", label: "3D models", icon: ClipboardCheck },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

/** Highlights the current page. Reads the URL, so render it inside <Suspense>. */
export function ActiveSidebar({ dealerName }: { dealerName: string }) {
  return <AppSidebar dealerName={dealerName} pathname={usePathname()} />;
}

/** Pure sidebar; `pathname` null = no active item (used as the Suspense fallback). */
export function AppSidebar({ dealerName, pathname }: { dealerName: string; pathname: string | null }) {
  const isActive = (href: string) => (pathname === null ? false : href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/" />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg border border-cyan/40 bg-cyan/10 text-cyan shadow-[0_0_16px_-4px_var(--cyan)]">
                <Bike className="size-4" />
              </div>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate font-heading text-base font-bold uppercase tracking-[0.12em]">AiDMS</span>
                <span className="truncate text-xs text-muted-foreground">{dealerName}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton isActive={isActive(item.href)} tooltip={item.label} render={<Link href={item.href} />} className="relative">
                      {isActive(item.href) && (
                        <motion.span layoutId="nav-active" className="absolute inset-y-1.5 -left-2 w-[3px] rounded-full bg-cyan shadow-[0_0_12px_2px_var(--cyan)]" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
                      )}
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Customer view (demo)" render={<Link href="/approve/rahul-demo" target="_blank" />}>
              <Smartphone />
              <span>Customer view (demo)</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
