import type { Metadata } from "next";
import { Chakra_Petch, Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Motorsport HUD display face for headings + readouts
const hud = Chakra_Petch({ variable: "--font-hud", subsets: ["latin"], weight: ["500", "600", "700"] });
// Marathi + Hindi glyphs (Geist has no Devanagari); used as the fallback in --font-sans
const devanagari = Noto_Sans_Devanagari({ variable: "--font-devanagari", subsets: ["devanagari"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "AiDMS", template: "%s · AiDMS" },
  description: "AI-first dealer management system for two-wheeler dealerships",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable} ${hud.variable} ${devanagari.variable} h-full antialiased`} style={{ colorScheme: "dark" }}>
      <body className="min-h-full bg-background text-foreground">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster richColors theme="dark" position="top-right" />
      </body>
    </html>
  );
}
