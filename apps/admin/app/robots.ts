import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  // Allow crawlers to see noindex on all other routes. No sitemap or indexing
  // before explicit operator launch approval; robots is not access control.
  return { rules: { userAgent: "*", allow: "/" } };
}
