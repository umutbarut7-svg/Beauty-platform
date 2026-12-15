import { ActionButton } from "./ActionButton";
import { TextInput, View } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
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
  const palette = useOrzellPalette();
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
      attempt.current = {
        fingerprint,
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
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
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Reklam taslakları</Text>
      <Text>
        Taslak ORZELL’de kaydedilir. Pilot doğrulama ayrıca onay ister.
      </Text>
      <ActionButton
        title="Hizmet ve taslakları getir"
        disabled={busy}
        onPress={() => void run(load)}
      />
      {services && (
        <>
          {(["META", "GOOGLE_ADS"] as const).map((channel) => (
            <ActionButton
              key={channel}
              title={
                (channel === "META" ? "Meta" : "Google Ads") +
                (form.channel === channel ? " ✓" : "")
              }
              disabled={busy}
              onPress={() => setForm({ ...form, channel })}
            />
          ))}
          {services.map((item) => (
            <ActionButton
              key={item.id}
              title={item.name + (form.serviceId === item.id ? " ✓" : "")}
              disabled={busy}
              onPress={() => setForm({ ...form, serviceId: item.id })}
            />
          ))}
          {fields.map(([key, label, maxLength]) => (
            <TextInput
              key={key}
              accessibilityLabel={label}
              placeholder={label}
              placeholderTextColor={palette.muted}
              value={form[key]}
              editable={!busy}
              maxLength={maxLength}
              keyboardType={key === "budgetMinor" ? "number-pad" : "default"}
              style={{ color: palette.text, backgroundColor: palette.field }}
              onChangeText={(value) => setForm({ ...form, [key]: value })}
            />
          ))}
          <ActionButton
            title="Taslağı kaydet"
            disabled={!valid}
            onPress={() => void run(save)}
          />
        </>
      )}
      {items?.map((item) => (
        <View key={item.id}>
          <Text>
            {item.name} · {item.channel === "META" ? "Meta" : "Google Ads"} ·{" "}
            {item.budgetMinor} alt birim {item.currency}
          </Text>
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
        </View>
      ))}
    </View>
  );
}
