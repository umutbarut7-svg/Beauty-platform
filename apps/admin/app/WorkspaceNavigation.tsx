"use client";

import { usePathname } from "next/navigation";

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
    <nav className="workspace-navigation" aria-label="ORZELL çalışma alanları">
      {discoveryEnabled && (
        <a href="/discover" aria-current={discoveryActive ? "page" : undefined}>
          Keşfet
        </a>
      )}
      {customerEnabled && (
        <a
          href="/customer"
          aria-current={path === "/customer" ? "page" : undefined}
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
    </nav>
  );
}
