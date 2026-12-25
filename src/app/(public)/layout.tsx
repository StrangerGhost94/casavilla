import { themeColor } from "@/lib/theme";
import type { Viewport } from "next";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicFooter } from "@/components/SiteFooter";
import { InstallPrompt } from "@/components/InstallApp";
import { PublicChrome } from "@/components/PublicChrome";
import { PullToRefresh } from "@/components/Loaders";

// The phone's status-bar tint matches the marketplace header exactly (a lighter green band read as "fog").
export const viewport: Viewport = { themeColor: themeColor("#09251b") };

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <PublicChrome header={<PublicHeader />} footer={<PublicFooter />} extras={<><InstallPrompt /><PullToRefresh /></>}>
      {children}
    </PublicChrome>
  );
}
