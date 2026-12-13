"use client";

import { useState } from "react";
import {
  metaAdsDraft as shell,
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function MetaAdsDraft({
  api,
  businessId,
  draftId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  draftId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [draft, setDraft] =
    useState<Awaited<ReturnType<typeof shell.readMetaAdsDraft>>>();
  const [connected, setConnected] = useState(false);
  const [removeGrant, setRemoveGrant] = useState(false);
  const [url, setUrl] = useState("");
  const [declared, setDeclared] = useState(false);
  const [approved, setApproved] = useState(false);
  async function refresh() {
    setRemoveGrant(false);
    setDeclared(false);
    setApproved(false);
    setUrl("");
    const next = await shell.readMetaAdsDraft(api, businessId, draftId);
    setDraft(next);
    setConnected(
      next.accountId !== null &&
        (await provider.readProviderConnection(
          api,
          businessId,
          "META_ADS_WRITE",
        )) === "CONNECTED",
    );
  }
  return (
    <details>
      <summary>Meta Ads kampanya taslağı</summary>
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>
        Pilot durumunu yenile
      </button>
      {connected &&
        (!removeGrant ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setRemoveGrant(true)}
          >
            ORZELL yetkisini kaldır
          </button>
        ) : (
          <>
            <p>
              ORZELL’deki yetki kaydı kaldırılır. Meta’daki kampanya etkilenmez.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await provider.disconnectProviderConnection(
                    api,
                    businessId,
                    "META_ADS_WRITE",
                  );
                  setRemoveGrant(false);
                  setConnected(false);
                })
              }
            >
              Yetkiyi kaldırmayı onayla
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRemoveGrant(false)}
            >
              Vazgeç
            </button>
          </>
        ))}
      {draft?.state?.status === "SENDING" && (
        <p role="status">
          Sonuç doğrulanamadı. Yeniden gönderim kapalı. Meta Ads Manager
          üzerinden kontrol edin.
        </p>
      )}
      {draft?.state?.status === "CREATED_PAUSED" && (
        <p role="status">
          Meta kampanyası duraklatılmış olarak oluşturuldu ·{" "}
          {draft.state.campaignId}
        </p>
      )}
      {draft?.accountId === null && !draft.state && (
        <p>Bu işletmede Meta Ads pilotu etkin değil.</p>
      )}
      {draft?.accountId && !draft.state && (
        <>
          <p>Pilot reklam hesabı · {draft.accountId}</p>
          {!connected ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setUrl(
                      await provider.authorizeProviderConnection(
                        api,
                        businessId,
                        "META_ADS_WRITE",
                      ),
                    );
                  })
                }
              >
                Meta Ads yazma iznini hazırla
              </button>
              {url && (
                <a href={url} target="_blank" rel="noreferrer noopener">
                  Meta’da yetkilendir
                </a>
              )}
            </>
          ) : (
            <>
              <p>
                Yalnızca duraklatılmış trafik kampanyası oluşturulur. Reklam
                grubu, reklam ve bütçe eklenmez.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={declared}
                  disabled={busy}
                  onChange={(event) => {
                    setDeclared(event.target.checked);
                    setApproved(false);
                  }}
                />
                Bu kampanyanın Meta özel reklam kategorisine girmediğini beyan
                ediyorum.
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={busy || !declared}
                  onChange={(event) => setApproved(event.target.checked)}
                />
                Taslak adının Meta Ads’e gönderilmesini ve duraklatılmış
                kampanya oluşturulmasını onaylıyorum.
              </label>
              <button
                type="button"
                disabled={busy || !declared || !approved}
                onClick={() =>
                  void run(async () => {
                    const accountId = draft.accountId;
                    if (!accountId) return;
                    setDeclared(false);
                    setApproved(false);
                    try {
                      const state = await shell.createMetaAdsShell(
                        api,
                        businessId,
                        draftId,
                        accountId,
                      );
                      setDraft({ accountId, state });
                    } catch (error) {
                      setDraft(undefined);
                      throw error;
                    }
                  })
                }
              >
                Duraklatılmış kampanya oluştur
              </button>
            </>
          )}
        </>
      )}
    </details>
  );
}
