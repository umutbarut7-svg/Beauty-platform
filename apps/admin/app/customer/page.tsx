import type { Metadata } from "next";
import { publicApiBase } from "../discover/service/published-service";
import { CustomerPanel } from "./CustomerPanel";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "ORZELL · Hesabım",
  robots: { index: false, follow: false },
};
export default function CustomerPage() {
  const base = publicApiBase(
    process.env.ORZELL_PUBLIC_API_ORIGIN,
    process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
  );
  return (
    <main>
      <div className="brand" role="img" aria-label="ORZELL">
        <span className="brand-emblem" aria-hidden="true" />
        <span className="brand-letters" aria-hidden="true">
          RZELL
        </span>
      </div>
      <h1>Hesabım</h1>
      {process.env.ORZELL_WEB_CUSTOMER_ENABLED === "true" && base ? (
        <CustomerPanel
          apiBase={base}
          bookingSetting={process.env.ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED}
        />
      ) : (
        <p>Web müşteri paneli şu anda kullanılamıyor.</p>
      )}
    </main>
  );
}
