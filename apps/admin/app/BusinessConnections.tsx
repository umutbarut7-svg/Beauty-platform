"use client";

import { useState } from "react";
import { businessConnections, type MvpApiClient } from "@beauty-platform/types";

export function BusinessConnections({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [connections, setConnections] =
    useState<
      Awaited<ReturnType<typeof businessConnections.readBusinessConnections>>
    >();
  return (
    <section aria-label="ORZELL ONE bağlantıları">
      <h3>ORZELL ONE bağlantıları</h3>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setConnections(
              await businessConnections.readBusinessConnections(
                api,
                businessId,
              ),
            );
          })
        }
      >
        {connections ? "Bağlantı listesini yenile" : "Bağlantıları göster"}
      </button>
      {connections && (
        <>
          <h4>ORZELL iş akışları</h4>
          <ul>
            {connections.workflows.map((workflow) => (
              <li key={workflow.id}>
                <a href={`#one-${workflow.destination}`}>{workflow.label}</a> ·{" "}
                {workflow.description}
              </li>
            ))}
          </ul>
          <h4>Sağlayıcı onayı gerektiren bağlantılar</h4>
          <ul>
            {connections.external.map(({ id, label }) => (
              <li key={id}>{label}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
