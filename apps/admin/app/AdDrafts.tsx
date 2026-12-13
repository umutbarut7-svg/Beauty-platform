"use client";

import { useRef, useState } from "react";
import {
  adDrafts,
  businessGrowth,
  type MvpApiClient,
} from "@beauty-platform/types";

import { GoogleAdsValidation } from "./GoogleAdsValidation";

import { MetaAdsDraft } from "./MetaAdsDraft";

const fields = [
  ["name", "Taslak adı", 100],
  ["copy", "Reklam metni", 500],
  ["budgetMinor", "Planlanan bütçe (para biriminin alt birimi)", 12],
] as const;

export function AdDrafts({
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
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof businessGrowth.readShareCandidates>>>();
  const [items, setItems] =
    useState<Awaited<ReturnType<typeof adDrafts.readAdDrafts>>>();
  const [form, setForm] = useState({
    channel: "META" as "META" | "GOOGLE_ADS",
    name: "",
    copy: "",
    serviceId: "",
    budgetMinor: "",
  });
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);
  async function load() {
    const [nextServices, nextItems] = await Promise.all([
      businessGrowth.readShareCandidates(api, businessId),
      adDrafts.readAdDrafts(api, businessId),
    ]);
    setServices(nextServices);
    setItems(nextItems);
  }
  async function save() {
    if (!services?.some(({ id }) => id === form.serviceId)) return;
    const fingerprint = JSON.stringify(form);
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, id: globalThis.crypto.randomUUID() };
    }
    const result = await adDrafts.saveAdDraft(api, businessId, {
      ...form,
      requestId: attempt.current.id,
    });
    setItems((previous) =>
      [result, ...(previous ?? []).filter(({ id }) => id !== result.id)].slice(
        0,
        50,
      ),
    );
    setForm({ ...form, name: "", copy: "", budgetMinor: "" });
    attempt.current = null;
  }
  const valid =
    !busy &&
    !!form.name.trim() &&
    !!form.copy.trim() &&
    !!form.serviceId &&
    /^[1-9][0-9]{0,11}$/.test(form.budgetMinor);
  return (
    <section aria-label="Reklam taslakları">
      <h4>Reklam taslakları</h4>
      <p>Taslak ORZELL’de kaydedilir. Pilot doğrulama ayrıca onay ister.</p>
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        Hizmet ve taslakları getir
      </button>
      {services && (
        <>
          <label>
            Kanal{" "}
            <select
              disabled={busy}
              value={form.channel}
              onChange={(e) =>
                setForm({
                  ...form,
                  channel: e.target.value === "META" ? "META" : "GOOGLE_ADS",
                })
              }
            >
              <option value="META">Meta</option>
              <option value="GOOGLE_ADS">Google Ads</option>
            </select>
          </label>
          <label>
            Yayındaki hizmet{" "}
            <select
              disabled={busy}
              value={form.serviceId}
              onChange={(e) => setForm({ ...form, serviceId: e.target.value })}
            >
              <option value="">Seç</option>
              {services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {fields.map(([key, label, maxLength]) => (
            <label key={key}>
              {label}{" "}
              <input
                disabled={busy}
                value={form[key]}
                maxLength={maxLength}
                inputMode={key === "budgetMinor" ? "numeric" : "text"}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
            </label>
          ))}
          <button
            type="button"
            disabled={!valid}
            onClick={() => void run(save)}
          >
            Taslağı kaydet
          </button>
        </>
      )}
      {items?.map((item) => (
        <article key={item.id}>
          <p>
            {item.name} · {item.channel === "META" ? "Meta" : "Google Ads"} ·{" "}
            {item.budgetMinor} alt birim {item.currency}
          </p>
          {item.channel === "META" && (
            <MetaAdsDraft
              api={api}
              businessId={businessId}
              draftId={item.id}
              busy={busy}
              run={run}
            />
          )}
          {item.channel === "GOOGLE_ADS" && item.currency === "TRY" && (
            <GoogleAdsValidation
              api={api}
              businessId={businessId}
              draftId={item.id}
              busy={busy}
              run={run}
            />
          )}
        </article>
      ))}
    </section>
  );
}
