import type { Metadata } from "next";
import { publicApiBase } from "../discover/service/published-service";
import { WaitlistAccount } from "./WaitlistAccount";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "ORZELL · Yayın bekleme listesi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function WaitlistPage() {
  const base = publicApiBase(
    process.env.ORZELL_PUBLIC_API_ORIGIN,
    process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
  );
  return (
    <main>
      <h1>ORZELL yayın bekleme listesi</h1>
      {process.env.ORZELL_WEB_WAITLIST_ENABLED === "true" && base ? (
        <WaitlistAccount apiBase={base} />
      ) : (
        <p>Bekleme listesi şu anda kullanılamıyor.</p>
      )}
    </main>
  );
}
