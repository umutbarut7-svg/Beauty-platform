"use client";

import { useState } from "react";
import {
  googleAdsValidation as controls,
  type MvpApiClient,
} from "@beauty-platform/types";

export function GoogleAdsValidation({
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
  const [enabled, setEnabled] = useState<boolean>();
  const [form, setForm] = useState(controls.emptyForm);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  const [fingerprint, setFingerprint] = useState<string>();
  const [createConfirmed, setCreateConfirmed] = useState(false);
  const [campaignStatus, setCampaignStatus] = useState<string>();

  function createPaused() {
    if (!createConfirmed || !fingerprint) return;
    void run(async () => {
      setCreateConfirmed(false);
      setFingerprint(undefined);
      setDone(false);
      setCampaignStatus(undefined);
      setCampaignStatus(
        await controls.createPaused(
          api,
          businessId,
          draftId,
          form,
          fingerprint,
        ),
      );
    });
  }

  function checkCampaign() {
    void run(async () => {
      setCampaignStatus(await controls.pausedStatus(api, businessId, draftId));
    });
  }

  function update(next: controls.Form) {
    setForm(next);
    setFingerprint(undefined);
    setCreateConfirmed(false);
    setConfirmed(false);
    setDone(false);
  }
  return (
    <details>
      <summary>Google Ads taslağını doğrula</summary>
      {enabled === undefined && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setEnabled(await controls.isEnabled(api, businessId));
            })
          }
        >
          Pilot doğrulama durumunu kontrol et
        </button>
      )}
      {enabled === false && (
        <p>Bu işletmede Google Ads doğrulaması etkin değil.</p>
      )}
      {enabled && (
        <>
          <p>
            Arama kampanyası, duraklatılmış ve manuel tıklama başı teklif.
            Hedef, taslaktaki hizmetin ORZELL rezervasyon bağlantısıdır.
          </p>
          {controls.fields.map(([key, label, maxLength]) => (
            <label key={key}>
              {label}
              <input
                value={form[key]}
                maxLength={maxLength}
                disabled={busy}
                onChange={(event) =>
                  update({ ...form, [key]: event.target.value })
                }
              />
            </label>
          ))}
          <label>
            AB siyasi reklam beyanı
            <select
              value={form.declaration}
              disabled={busy}
              onChange={(event) => {
                const declaration = event.target.value;
                if (
                  declaration === "" ||
                  declaration === "YES" ||
                  declaration === "NO"
                )
                  update({ ...form, declaration });
              }}
            >
              <option value="">Beyan seçin</option>
              <option value="YES">AB siyasi reklamı içerir</option>
              <option value="NO">AB siyasi reklamı içermez</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy || !controls.complete(form)}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Bu alanları yalnızca doğrulama için Google Ads’e göndermeyi
            onaylıyorum.
          </label>
          <button
            type="button"
            disabled={busy || !confirmed || !controls.complete(form)}
            onClick={() =>
              void run(async () => {
                setConfirmed(false);
                setDone(false);
                setFingerprint(undefined);
                setCreateConfirmed(false);
                setFingerprint(
                  await controls.validateDraft(api, businessId, draftId, form),
                );
                setDone(true);
              })
            }
          >
            Google Ads’te doğrula
          </button>
          {done && (
            <p role="status">
              Google Ads doğrulaması geçti. Kampanya oluşturma, yayın veya
              harcama işlemi yapılmadı.
            </p>
          )}
          {fingerprint && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={createConfirmed}
                  disabled={busy}
                  onChange={(event) => setCreateConfirmed(event.target.checked)}
                />
                Bu Google Ads hesabında duraklatılmış kampanya oluşturmayı
                onaylıyorum.
              </label>
              <button
                type="button"
                disabled={busy || !createConfirmed}
                onClick={createPaused}
              >
                Google Ads’te duraklatılmış kampanya oluştur
              </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={checkCampaign}>
            Google Ads kampanya durumunu kontrol et
          </button>
          {campaignStatus && <p role="status">{campaignStatus}</p>}
        </>
      )}
    </details>
  );
}
