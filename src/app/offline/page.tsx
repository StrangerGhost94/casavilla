import { SERVICE_CATEGORIES } from "@/db";
import { OfflineApp } from "@/components/OfflineApp";

/**
 * The app without a connection: a tenant's or landlord's own screens, drawn on the phone from their saved data.
 * The service worker keeps this page and sends people here when a page can't load offline. Nothing on it comes
 * from the server per person, so it's the same for everyone and safe to keep.
 */
export const dynamic = "force-static";
export const metadata = { title: "Offline", robots: { index: false } };

export default function OfflinePage() {
  return <OfflineApp categories={SERVICE_CATEGORIES} />;
}
