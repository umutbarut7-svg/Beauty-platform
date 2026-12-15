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
      </body>
    </html>
  );
}
