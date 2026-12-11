"use client";

import { useState } from "react";
import { aiCostOverview, type MvpApiClient } from "@beauty-platform/types";

export function AICostOverview({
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
  const [report, setReport] = useState<aiCostOverview.Overview | null>(null);
  return (
    <section>
      <h3>AI kullanım maliyeti</h3>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setReport(null);
          void run(async () =>
            setReport(await aiCostOverview.readAICostOverview(api, businessId)),
          );
        }}
      >
        Maliyetleri görüntüle
      </button>
      {report && (
        <>
          <p>
            {report.from} – {report.through} · {report.timezone}
          </p>
          <h4>Kayıtlı maliyet</h4>
          {report.costs.length ? (
            <ul>
              {report.costs.map((row) => (
                <li key={row.currency}>
                  {aiCostOverview.formatCost(row.costMicroMinor, row.currency)}{" "}
                  · {row.receiptCount} kayıt
                </li>
              ))}
            </ul>
          ) : (
            <p>Bu dönemde kayıtlı maliyet yok.</p>
          )}
          <h4>Açık işlemlerin tahmini tutarı</h4>
          {report.pending.length ? (
            <ul>
              {report.pending.map((row) => (
                <li key={row.currency + row.state}>
                  {aiCostOverview.states[row.state]} ·{" "}
                  {aiCostOverview.formatCost(
                    row.estimatedMicroMinor,
                    row.currency,
                  )}{" "}
                  · {row.callCount} işlem
                </li>
              ))}
            </ul>
          ) : (
            <p>Açık işlem yok.</p>
          )}
        </>
      )}
    </section>
  );
}
