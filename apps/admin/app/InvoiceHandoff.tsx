"use client";

import { useState } from "react";
import {
  formatMinorUnits,
  invoiceHandoffs,
  type MvpApiClient,
} from "@beauty-platform/types";

export function InvoiceHandoff({
  api,
  businessId,
  ticketId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  ticketId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const scope = { businessId, ticketId };
  const [data, setData] = useState<invoiceHandoffs.InvoiceHandoff | null>();
  const [reference, setReference] = useState("");
  const [issuedDay, setIssuedDay] = useState("");
  const [amountLira, setAmountLira] = useState("");

  function download(data: invoiceHandoffs.InvoiceHandoff) {
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", invoiceHandoffs.accountantCsv(data)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "orzell-fatura-hazirligi.csv";
    try {
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  return (
    <section aria-label="Fatura hazırlığı">
      <h4>Fatura hazırlığı</h4>
      <p>Muhasebeciniz e-Arşiv faturayı GİB Portalı’nda düzenler.</p>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => setData(await invoiceHandoffs.read(api, scope)))
        }
      >
        Fatura durumunu getir
      </button>
      {data === null && (
        <>
          <p>Adisyon için hazırlık kaydı bulunamadı.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setData(await invoiceHandoffs.prepare(api, scope)),
              )
            }
          >
            Fatura hazırlığını oluştur
          </button>
        </>
      )}
      {data && (
        <>
          <p>
            Hazırlanan adisyon toplamı{" "}
            {formatMinorUnits(data.totalMinor, data.currency)}
          </p>
          <p role="status">
            {invoiceHandoffs.reconciliationLabels[data.reconciliation]}
          </p>
          {data.saleChanged && (
            <p role="alert">
              Adisyon hazırlıktan sonra değişti. Muhasebeciniz tutarı ve
              satırları kontrol etmeli.
            </p>
          )}
          <button type="button" disabled={busy} onClick={() => download(data)}>
            Fatura hazırlığı CSV indir
          </button>
          {data.external ? (
            <p>
              {data.external.reference} · {data.external.issuedDay} ·{" "}
              {formatMinorUnits(data.external.amountMinor, data.currency)}
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const result = await invoiceHandoffs.recordIssued(
                    api,
                    scope,
                    {
                      reference,
                      issuedDay,
                      amountLira,
                    },
                  );
                  setData(result);
                });
              }}
            >
              <label>
                Portalda düzenlenen belge numarası
                <input
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  required
                  maxLength={128}
                  disabled={busy}
                />
              </label>
              <label>
                Düzenleme tarihi
                <input
                  type="date"
                  value={issuedDay}
                  onChange={(event) => setIssuedDay(event.target.value)}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Belge tutarı (TL)
                <input
                  inputMode="decimal"
                  value={amountLira}
                  onChange={(event) => setAmountLira(event.target.value)}
                  required
                  maxLength={18}
                  disabled={busy}
                />
              </label>
              <button disabled={busy}>Düzenlenen belgeyi kaydet</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
