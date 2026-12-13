"use client";

import { usePathname } from "next/navigation";
import { ThemePreference } from "./ThemePreference";
import styles from "./business-workspace.module.css";

export function WorkspaceNavigation({
  customerEnabled,
  discoveryEnabled,
}: {
  customerEnabled: boolean;
  discoveryEnabled: boolean;
}) {
  const path = usePathname();
  const discoveryActive =
    path === "/discover" ||
    path?.startsWith("/discover/") ||
    path === "/book/service";
  return (
    <nav className={styles.switcher} aria-label="ORZELL çalışma alanları">
      {discoveryEnabled && (
        <a href="/discover" aria-current={discoveryActive ? "page" : undefined}>
          Keşfet
        </a>
      )}
      {customerEnabled && (
        <a
          href="/customer"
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
        href="/"
        aria-current={path === "/" || path === "/login" ? "page" : undefined}
      >
        İşletme paneli
      </a>
      <ThemePreference />
    </nav>
  );
}
