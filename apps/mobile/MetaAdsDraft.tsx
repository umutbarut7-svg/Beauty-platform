import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { Linking, View } from "react-native";
import {
  metaAdsDraft as shell,
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";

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
  const [declared, setDeclared] = useState(false);
  const [confirm, setConfirm] = useState(false);
  async function refresh() {
    setRemoveGrant(false);
    setDeclared(false);
    setConfirm(false);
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
    <View style={{ gap: 8 }}>
      <ActionButton
        title="Meta Ads pilot durumunu yenile"
        disabled={busy}
        onPress={() => void run(refresh)}
      />
      {connected &&
        (!removeGrant ? (
          <ActionButton
            title="ORZELL yetkisini kaldır"
            disabled={busy}
            onPress={() => setRemoveGrant(true)}
          />
        ) : (
          <>
            <Text>
              ORZELL’deki yetki kaydı kaldırılır. Meta’daki kampanya etkilenmez.
            </Text>
            <ActionButton
              title="Yetkiyi kaldırmayı onayla"
              disabled={busy}
              onPress={() =>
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
            />
            <ActionButton
              title="Vazgeç"
              disabled={busy}
              onPress={() => setRemoveGrant(false)}
            />
          </>
        ))}
      {draft?.state?.status === "SENDING" && (
        <Text accessibilityRole="alert">
          Sonuç doğrulanamadı. Yeniden gönderim kapalı. Meta Ads Manager
          üzerinden kontrol edin.
        </Text>
      )}
      {draft?.state?.status === "CREATED_PAUSED" && (
        <Text accessibilityRole="alert">
          Meta kampanyası duraklatılmış olarak oluşturuldu ·{" "}
          {draft.state.campaignId}
        </Text>
      )}
      {draft?.accountId === null && !draft.state && (
        <Text>Bu işletmede Meta Ads pilotu etkin değil.</Text>
      )}
      {draft?.accountId && !draft.state && (
        <>
          <Text>Pilot reklam hesabı · {draft.accountId}</Text>
          {!connected ? (
            <ActionButton
              title="Meta Ads yazma iznini aç"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await Linking.openURL(
                    await provider.authorizeProviderConnection(
                      api,
                      businessId,
                      "META_ADS_WRITE",
                    ),
                  );
                })
              }
            />
          ) : (
            <>
              <Text>
                Yalnızca duraklatılmış trafik kampanyası oluşturulur. Reklam
                grubu, reklam ve bütçe eklenmez.
              </Text>
              {!confirm && (
                <ActionButton
                  title={
                    declared
                      ? "Özel kategori beyanı onaylandı ✓"
                      : "Özel reklam kategorisine girmediğini beyan et"
                  }
                  disabled={busy}
                  onPress={() => setDeclared(!declared)}
                />
              )}
              {declared && !confirm && (
                <ActionButton
                  title="Duraklatılmış kampanyayı incele"
                  disabled={busy}
                  onPress={() => setConfirm(true)}
                />
              )}
              {confirm && (
                <>
                  <Text>
                    Taslak adı Meta Ads’e gönderilecek ve duraklatılmış kampanya
                    oluşturulacak.
                  </Text>
                  <ActionButton
                    title="Onayla ve oluştur"
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        const accountId = draft.accountId;
                        if (!accountId) return;
                        setDeclared(false);
                        setConfirm(false);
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
                  />
                  <ActionButton
                    title="Vazgeç"
                    disabled={busy}
                    onPress={() => setConfirm(false)}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
    </View>
  );
}
