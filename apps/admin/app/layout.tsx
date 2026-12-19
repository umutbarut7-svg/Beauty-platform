import type { ReactNode } from "react";
import "./styles.css";
import { siteMetadata } from "./metadata";
import { publicApiBase } from "./discover/service/published-service";
import { BusinessMessagingProvider } from "./BusinessConversations";
import { WorkspaceNavigation } from "./WorkspaceNavigation";

export const metadata = siteMetadata;
export const dynamic = "force-dynamic";

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const publicApi = publicApiBase(
    process.env.ORZELL_PUBLIC_API_ORIGIN,
    process.env.ORZELL_PUBLIC_API_PATH_PREFIX ?? "",
  );
  const policyOrigin = publicApiBase(process.env.ORZELL_PUBLIC_WEB_ORIGIN);
  const publicPolicies = [
    {
      path: "/privacy",
      label: "Gizlilik bildirimi",
      text: process.env.ORZELL_PUBLIC_PRIVACY_TEXT,
    },
    {
      path: "/terms",
      label: "Kullanım koşulları",
      text: process.env.ORZELL_PUBLIC_TERMS_TEXT,
    },
    {
      path: "/data-deletion",
      label: "Hesap ve veri silme",
      text: process.env.ORZELL_PUBLIC_DATA_DELETION_TEXT,
    },
    {
      path: "/support",
      label: "Destek",
      text: process.env.ORZELL_PUBLIC_SUPPORT_TEXT,
    },
  ].filter(({ text }) => text?.trim());
  return (
    <html lang="tr">
      <body>
        <a href="#orzell-content" className="skip-content">
          İçeriğe geç
        </a>
        <WorkspaceNavigation
          webOrigin={publicApiBase(process.env.ORZELL_PUBLIC_WEB_ORIGIN)}
          adminOrigin={publicApiBase(process.env.ORZELL_PUBLIC_ADMIN_ORIGIN)}
          customerEnabled={
            !!publicApi && process.env.ORZELL_WEB_CUSTOMER_ENABLED === "true"
          }
          discoveryEnabled={
            !!publicApi && process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true"
          }
        />
        <div id="orzell-content" tabIndex={-1}>
          <BusinessMessagingProvider
            enabled={
              process.env.ORZELL_APPOINTMENT_MESSAGING_ENABLED === "true"
            }
          >
            {children}
          </BusinessMessagingProvider>
        </div>
        {policyOrigin && publicPolicies.length > 0 && (
          <footer className="public-policy-footer">
            <nav aria-label="Gizlilik ve destek">
              {publicPolicies.map(({ path, label }) => (
                <a key={path} href={policyOrigin + path}>
                  {label}
                </a>
              ))}
            </nav>
          </footer>
        )}
      </body>
    </html>
  );
}
