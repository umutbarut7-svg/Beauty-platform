"use client";

import { usePathname } from "next/navigation";
import { ThemePreference } from "./ThemePreference";
import styles from "./business-workspace.module.css";

export function WorkspaceNavigation({
  customerEnabled,
  discoveryEnabled,
  webOrigin,
  adminOrigin,
}: {
  customerEnabled: boolean;
  discoveryEnabled: boolean;
  webOrigin?: string | null;
  adminOrigin?: string | null;
}) {
  const path = usePathname();
  const discoveryActive =
    path === "/discover" ||
    path?.startsWith("/discover/") ||
    path === "/book/service";
  return (
    <nav className={styles.switcher} aria-label="ORZELL çalışma alanları">
      {discoveryEnabled && (
        <a
          href={`${webOrigin ?? ""}/discover`}
          aria-current={discoveryActive ? "page" : undefined}
        >
          Keşfet
        </a>
      )}
      {customerEnabled && (
        <a
          href={`${webOrigin ?? ""}/customer`}
          aria-current={
            path === "/customer" || path?.startsWith("/customer/")
              ? "page"
              : undefined
          }
        >
          Hesabım
        </a>
      )}
      <a
        href={`${adminOrigin ?? ""}/`}
        aria-current={path === "/" || path === "/login" ? "page" : undefined}
      >
        İşletme paneli
      </a>
      <ThemePreference />
    </nav>
  );
}
