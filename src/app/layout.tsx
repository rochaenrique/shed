import type { Metadata, Viewport } from "next";
// bundled with the app (no network fetch at build time)
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RegisterServiceWorker } from "@/components/register-sw";
import { TextKeys } from "@/components/text-keys";

export const metadata: Metadata = {
  title: "shed — time allocation planner",
  description: "Divide your available time across deadlines.",
  appleWebApp: { capable: true, title: "shed", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  // a plain file (TODO R4.5: installable on a phone), so the desktop app's static export has it too
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#15171c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="dark h-full antialiased"
    >
      <body className="min-h-full flex flex-col">
        <TooltipProvider>{children}</TooltipProvider>
        <RegisterServiceWorker />
        <TextKeys />
      </body>
    </html>
  );
}
