"use client";

import { useState } from "react";
import {
  providerConnections as p,
  type MvpApiClient,
} from "@beauty-platform/types";

export function TiktokInbox({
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
  const [draft, setDraft] =
    useState<Awaited<ReturnType<typeof p.readTiktokInboxDraft>>>();
  const [confirm, setConfirm] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [receipt, setReceipt] = useState("");
  const action = (label: string, handler: () => void) => (
    <button type="button" disabled={busy} onClick={handler}>
      {label}
    </button>
  );
  return (
    <section>
      {!draft &&
        action(
          "TikTok video taslağını getir",
          () =>
            void run(async () =>
              setDraft(await p.readTiktokInboxDraft(api, businessId)),
            ),
        )}
      {draft && (
        <>
          <p>TikTok hedefi · {draft.displayName}</p>
          <a href={draft.videoUrl} target="_blank" rel="noopener noreferrer">
            Pilot videoyu aç
          </a>
          {!attempted &&
            (!confirm ? (
              action("TikTok gelen kutusuna yükle", () => setConfirm(true))
            ) : (
              <>
                <p>
                  Video seçili hesabın gelen kutusuna gönderilecek. Son yayın
                  TikTok’ta tamamlanır.
                </p>
                {action(
                  "Yüklemeyi onayla",
                  () =>
                    void run(async () => {
                      const key = globalThis.crypto.randomUUID();
                      setAttempted(true);
                      setReceipt(
                        await p.uploadApprovedTiktokDraft(
                          api,
                          businessId,
                          draft.videoUrl,
                          key,
                        ),
                      );
                    }),
                )}
                {action("Vazgeç", () => setConfirm(false))}
              </>
            ))}
        </>
      )}
      {attempted && !busy && (
        <p>
          {receipt
            ? "TikTok gelen kutusu yüklemesini kabul etti."
            : "Yükleme sonucu doğrulanamadı. TikTok gelen kutusunu kontrol edin."}
        </p>
      )}
    </section>
  );
}
