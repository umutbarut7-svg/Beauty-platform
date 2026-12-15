import type { Metadata } from "next";
import { publicApiBase } from "../discover/service/published-service";
import { CustomerPanel } from "./CustomerPanel";
import "./customer.css";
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
    <main className="customer-workspace">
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
          referralOrigin={
            process.env.ORZELL_REFERRAL_SHARE_ENABLED === "true"
              ? publicApiBase(process.env.ORZELL_PUBLIC_WEB_ORIGIN)
              : null
          }
          discoveryEnabled={process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true"}
          bookingSetting={process.env.ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED}
          appointmentMessagingEnabled={
            process.env.ORZELL_APPOINTMENT_MESSAGING_ENABLED === "true"
          }
        />
      ) : (
        <p>Web müşteri paneli şu anda kullanılamıyor.</p>
      )}
    </main>
  );
}
