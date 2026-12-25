import type { MetadataRoute } from "next";
import { remember } from "@/lib/remember";
import { sitePages } from "@/lib/site-pages";

// Made when asked for, never while the app is being built: there is no database then, and every update used to put up a
// list with no homes in it. If the database is away, this fails and search engines simply come back.
export const dynamic = "force-dynamic";

export default function sitemap(): Promise<MetadataRoute.Sitemap> {
  return remember("seo:sitemap", 600, sitePages);
}
