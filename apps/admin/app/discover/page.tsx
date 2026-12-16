import type { Metadata } from "next";
import { launchGrowth } from "@beauty-platform/types";
import { publicApiBase } from "./service/published-service";
import { ServiceMatchPanel } from "./ServiceMatchPanel";
import "./discovery.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "ORZELL · İşletme, hizmet ve uzman keşfi",
  robots: {
    index: launchGrowth.seoAllowed(
      process.env.ORZELL_PUBLIC_SEO_ENABLED,
      process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true" &&
        !!publicApiBase(
          process.env.ORZELL_PUBLIC_API_ORIGIN,
          process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
        ),
    ),
    follow: launchGrowth.seoAllowed(
      process.env.ORZELL_PUBLIC_SEO_ENABLED,
      process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true" &&
        !!publicApiBase(
          process.env.ORZELL_PUBLIC_API_ORIGIN,
          process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
        ),
    ),
  },
};
export default function DiscoverPage() {
  const apiBase = publicApiBase(
    process.env.ORZELL_PUBLIC_API_ORIGIN,
    process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
  );
  return (
    <main className="public-discovery">
      <div className="brand" role="img" aria-label="ORZELL">
        <span className="brand-emblem" aria-hidden="true" />
        <span className="brand-letters" aria-hidden="true">
          RZELL
        </span>
      </div>
      <h1>Keşfet</h1>
      <p>Hizmetleri, işletmeleri ve uzmanları keşfet.</p>
      {process.env.ORZELL_WEB_WAITLIST_ENABLED === "true" && (
        <p>
          <a href="/waitlist">Yayın bekleme listesi</a>
        </p>
      )}
      {process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true" && apiBase ? (
        <ServiceMatchPanel
          apiBase={apiBase}
          customerEnabled={process.env.ORZELL_WEB_CUSTOMER_ENABLED === "true"}
          bookingSetting={process.env.ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED}
        />
      ) : (
        <p>Web keşif şu anda kullanılamıyor.</p>
      )}
    </main>
  );
}
