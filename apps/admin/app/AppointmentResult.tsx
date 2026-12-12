"use client";

import { useState } from "react";
import {
  parsePassportPage,
  type MvpApiClient,
  type MvpResult,
} from "@beauty-platform/types";

export type ResultCommand = { summary: string; idempotencyKey: string };

type Props = {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  pending: Map<string, ResultCommand>;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

export function AppointmentResult({
  api,
  businessId,
  appointmentId,
  pending,
  busy,
  run,
}: Props) {
  const path = `/mvp/v1/businesses/${encodeURIComponent(businessId)}/appointments/${encodeURIComponent(appointmentId)}/result`;
  const [result, setResult] = useState<MvpResult | null>();
  const [summary, setSummary] = useState("");
  const [confirm, setConfirm] = useState(false);
  const retry = pending.get(path);

  function accept(input: unknown) {
    const value = parsePassportPage({ items: [input], nextCursor: null })
      .items[0]!;
    if (
      value.appointmentId !== appointmentId ||
      value.businessId !== businessId
    )
      throw new Error("Hizmet sonucu randevuyla eşleşmiyor.");
    setResult(value);
    pending.delete(path);
    setSummary("");
    setConfirm(false);
  }

  async function load() {
    const response = await api.request<{ result: unknown }>(path);
    if (response.result === null) {
      setResult(null);
      setConfirm(false);
    } else {
      accept(response.result);
    }
  }

  async function save(command: ResultCommand) {
    pending.set(path, command);
    setConfirm(false);
    accept(await api.request<unknown>(path, "POST", command));
  }

  return (
    <section aria-label="Hizmet sonucu">
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        Hizmet sonucunu getir
      </button>
      {result && (
        <p>
          <strong>Kaydedilen hizmet sonucu</strong> · {result.summary}
        </p>
      )}
      {retry && !result && (
        <>
          <p role="status">Önceki kayıt doğrulanmayı bekliyor.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => save(retry))}
          >
            Aynı kaydı yeniden doğrula
          </button>
        </>
      )}
      {result === null && !retry && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !summary.trim()) return;
            if (!confirm) {
              setConfirm(true);
              return;
            }
            void run(() =>
              save({
                summary: summary.trim(),
                idempotencyKey: crypto.randomUUID(),
              }),
            );
          }}
        >
          <label>
            Yapılan işlemin sonucu
            <textarea
              required
              maxLength={2000}
              disabled={busy || confirm}
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
            />
          </label>
          {confirm && <p>Sonuç kaydı kaydedildikten sonra değiştirilemez.</p>}
          <button disabled={busy || !summary.trim()}>
            {confirm ? "Hizmet sonucunu kaydet" : "Sonucu onayla"}
          </button>
          {confirm && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Düzenlemeye dön
            </button>
          )}
        </form>
      )}
    </section>
  );
}
