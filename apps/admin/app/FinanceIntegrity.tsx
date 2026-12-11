"use client";

import { useState } from "react";
import {
  financeIntegrity as audit,
  type MvpApiClient,
} from "@beauty-platform/types";

export function FinanceIntegrity({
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
  const [days, setDays] = useState<audit.Period>(30);
  const [result, setResult] = useState<audit.Report | null>(null);
  return (
    <section>
      <h3>İade ve personel ödemesi mutabakatı</h3>
      <p>İşletme içi kayıtlar karşılaştırılır.</p>
      <label>
        Dönem
        <select
          value={days}
          disabled={busy}
          onChange={(event) => {
            setDays(Number(event.target.value) as audit.Period);
            setResult(null);
          }}
        >
          {audit.periods.map((period) => (
            <option key={period} value={period}>
              Son {period} gün
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setResult(null);
          void run(async () =>
            setResult(await audit.readFinanceIntegrity(api, businessId, days)),
          );
        }}
      >
        Kayıtları karşılaştır
      </button>
      {result && (
        <>
          <h4>İade makbuzları</h4>
          <p>
            {audit.statusLabels[result.refunds.status]} ·{" "}
            {result.refunds.receiptCount} makbuz
          </p>
          <ul>
            {result.refunds.findings.map((row) => (
              <li key={row.label}>
                {row.label} · {row.count}
              </li>
            ))}
          </ul>
          <h4>Personel hakedişi ve ödeme kayıtları</h4>
          {!result.staff.currencies.length && <p>Henüz yeterli kayıt yok.</p>}
          {result.staff.currencies.map((row) => (
            <article key={row.currency}>
              <p>
                {row.currency} · {audit.statusLabels[row.status]} ·{" "}
                {row.earningCount} kayıt
              </p>
              <ul>
                {row.findings.map((item) => (
                  <li key={item.label}>
                    {item.label} · {item.count}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
