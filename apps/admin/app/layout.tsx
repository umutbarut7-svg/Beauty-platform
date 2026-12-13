import type { ReactNode } from "react";
import "./styles.css";
import { siteMetadata } from "./metadata";
import { publicApiBase } from "./discover/service/published-service";
import { WorkspaceNavigation } from "./WorkspaceNavigation";

export const metadata = siteMetadata;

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
          customerEnabled={
            !!publicApi && process.env.ORZELL_WEB_CUSTOMER_ENABLED === "true"
          }
          discoveryEnabled={
            !!publicApi && process.env.ORZELL_WEB_DISCOVERY_ENABLED === "true"
          }
        />
        <div id="orzell-content" tabIndex={-1}>
          {children}
        </div>
      </body>
    </html>
  );
}
