import type { Metadata } from "next";
import { launchGrowth as g } from "@beauty-platform/types";
import { publicApiBase } from "../../discover/service/published-service";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "ORZELL · Referans",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function ReferralPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const base = publicApiBase(
    process.env.ORZELL_PUBLIC_API_ORIGIN,
    process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
  );
  let item: ReturnType<typeof g.parsePreview> | null = null;
  if (
    process.env.ORZELL_REFERRAL_SHARE_ENABLED === "true" &&
    base &&
    /^[A-Z0-9]{6,32}$/.test(code)
  )
    try {
      const r = await fetch(base + "/growth/launch/referrals/" + code, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) item = g.parsePreview(await r.json(), code);
    } catch {
      // An unavailable or invalid preview must not expose referral details.
      item = null;
    }
  return (
    <main>
      <h1>ORZELL referans bağlantısı</h1>
      {item ? (
        <>
          <p>{item.businessName} için geçerli referans bağlantısı.</p>
          <p>Bu önizleme kayıt, ödül veya dönüşüm oluşturmaz.</p>
          {process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true" && (
            <p>
              <a href="/discover">Hizmetleri keşfet</a>
            </p>
          )}
          {process.env.ORZELL_WEB_WAITLIST_ENABLED === "true" && (
            <p>
              <a href="/waitlist">Yayın bekleme listesi</a>
            </p>
          )}
        </>
      ) : (
        <p>Referans bağlantısı şu anda kullanılamıyor.</p>
      )}
    </main>
  );
}
