"use client";

import { useRef, useState } from "react";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";

type Expense = {
  id: string;
  category: string;
  amountMinor: string;
  memo: string;
  reversalOfId: string | null;
  reversed: boolean;
};
type Page = {
  businessId: string;
  day: string;
  records: Expense[];
  nextCursor: string | null;
};
const categories = {
  RENT: "Kira",
  UTILITIES: "Faturalar",
  SUPPLIES: "Sarf malzemeleri",
  SERVICES: "Dış hizmetler",
  OTHER: "Diğer",
};

export function OperatingExpenses({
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
  const [day, setDay] = useState("");
  const [category, setCategory] = useState("RENT");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [reason, setReason] = useState("");
  const [reverse, setReverse] = useState<Expense | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [notice, setNotice] = useState("");
  const pending = useRef(new Map<string, string>());
  const route =
    "/businesses/" +
    encodeURIComponent(businessId) +
    "/financial/operating-expenses";

  async function load(after?: string) {
    const query = new URLSearchParams({ day });
    if (after) query.set("after", after);
    const next = await api.request<Page>(route + "?" + query);
    if (next.businessId !== businessId || next.day !== day)
      throw new Error("Gider kayıtlarının işletmesi veya tarihi eşleşmiyor.");
    setPage((previous) =>
      after && previous?.day === day
        ? { ...next, records: [...previous.records, ...next.records] }
        : next,
    );
  }

  async function write(path: string, payload: Record<string, string>) {
    const intent = JSON.stringify([path, payload]);
    const requestId = pending.current.get(intent) ?? crypto.randomUUID();
    pending.current.set(intent, requestId);
    await api.request(path, "POST", { ...payload, requestId });
    pending.current.delete(intent);
  }

  return (
    <section aria-label="İşletme giderleri">
      <h3>İşletme giderleri</h3>
      <p>Gider kaydı kasa bakiyesini değiştirmez.</p>
      <label>
        İşletme günü
        <input
          type="date"
          value={day}
          disabled={busy}
          onChange={(event) => {
            setDay(event.target.value);
            setPage(null);
            setReverse(null);
            setReason("");
            setNotice("");
          }}
        />
      </label>
      <button
        type="button"
        disabled={!day || busy}
        onClick={() => void run(() => load())}
      >
        Giderleri görüntüle
      </button>
      {page?.day === day && (
        <>
          {!page.records.length && <p>Bu gün için gider kaydı yok.</p>}
          <ul>
            {page.records.map((row) => (
              <li key={row.id}>
                {categories[row.category as keyof typeof categories] ??
                  row.category}{" "}
                · {formatMinorUnits(row.amountMinor, "TRY")} · {row.memo}
                {row.reversalOfId ? (
                  " · Ters kayıt"
                ) : row.reversed ? (
                  " · Ters kaydı var"
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setReverse(row);
                      setReason("");
                    }}
                  >
                    Ters kayıt oluştur
                  </button>
                )}
              </li>
            ))}
          </ul>
          {page.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => load(page.nextCursor ?? undefined))}
            >
              Daha fazla gider
            </button>
          )}
        </>
      )}
      {reverse && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setNotice("");
            void run(async () => {
              await write(
                route + "/" + encodeURIComponent(reverse.id) + "/reverse",
                { memo: reason.trim() },
              );
              setReverse(null);
              setReason("");
              setNotice("Ters kayıt bugünün işletme tarihine işlendi.");
              await load();
            });
          }}
        >
          <p>
            {formatMinorUnits(reverse.amountMinor, "TRY")} gideri bugünün
            tarihiyle ters kaydedilecek.
          </p>
          <label>
            Ters kayıt nedeni
            <input
              value={reason}
              maxLength={300}
              required
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || !reason.trim()}>
            Ters kaydı onayla
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setReverse(null)}
          >
            Vazgeç
          </button>
        </form>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setNotice("");
          void run(async () => {
            const parts = /^(\d{1,12})(?:[,.](\d{1,2}))?$/.exec(amount.trim());
            if (
              !parts ||
              BigInt(parts[1] + (parts[2] ?? "").padEnd(2, "0")) === 0n
            )
              throw new Error("Geçerli bir TL tutarı girin.");
            const amountMinor = BigInt(
              parts[1] + (parts[2] ?? "").padEnd(2, "0"),
            ).toString();
            await write(route, {
              category,
              day,
              amountMinor,
              memo: memo.trim(),
            });
            setAmount("");
            setMemo("");
            setNotice("Gider kaydedildi.");
            await load();
          });
        }}
      >
        <label>
          Gider türü
          <select
            value={category}
            disabled={busy}
            onChange={(event) => setCategory(event.target.value)}
          >
            {Object.entries(categories).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tutar (TL)
          <input
            value={amount}
            inputMode="decimal"
            placeholder="0,00"
            required
            disabled={busy}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label>
          Gider açıklaması
          <input
            value={memo}
            maxLength={300}
            required
            disabled={busy}
            onChange={(event) => setMemo(event.target.value)}
          />
        </label>
        <button type="submit" disabled={busy || !day || !memo.trim()}>
          Gider kaydet
        </button>
      </form>
      {!!notice && <p role="status">{notice}</p>}
    </section>
  );
}
