"use client";

import { useState } from "react";
import { accountingExport, type MvpApiClient } from "@beauty-platform/types";

export function AccountingExport({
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
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [notice, setNotice] = useState("");

  return (
    <section aria-label="Muhasebe dışa aktarımı">
      <h3>Muhasebe dışa aktarımı</h3>
      <p>
        Geçmiş işletme günlerinin finans, kasa, gider ve personel hakedişlerini
        CSV olarak indirin.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setNotice("");
          void run(async () => {
            const result = await accountingExport.readAccountingExport(api, {
              businessId,
              from,
              through,
            });
            if (!result.rowCount) {
              setNotice("Bu aralıkta aktarılacak kayıt yok.");
              return;
            }
            const url = URL.createObjectURL(
              new Blob(["\uFEFF", result.csv], {
                type: "text/csv;charset=utf-8",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `orzell-muhasebe-${from}-${through}.csv`;
            try {
              document.body.append(link);
              link.click();
            } finally {
              link.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            setNotice(`${result.rowCount} kayıt içeren CSV hazırlandı.`);
          });
        }}
      >
        <label>
          Başlangıç{" "}
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            required
            disabled={busy}
          />
        </label>
        <label>
          Bitiş{" "}
          <input
            type="date"
            value={through}
            onChange={(e) => setThrough(e.target.value)}
            min={from || undefined}
            required
            disabled={busy}
          />
        </label>
        <button disabled={busy}>Muhasebe CSV indir</button>
      </form>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
