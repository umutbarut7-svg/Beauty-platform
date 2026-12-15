import { ActionButton } from "./ActionButton";
import { useState } from "react";
import {
  providerConnections as p,
  type MvpApiClient,
} from "@beauty-platform/types";
import { Linking, View } from "react-native";
import { AppText as Text } from "./ui";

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
    <ActionButton title={label} disabled={busy} onPress={handler} />
  );
  return (
    <View>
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
          <Text>TikTok hedefi · {draft.displayName}</Text>
          {action(
            "Pilot videoyu aç",
            () =>
              void run(async () => {
                await Linking.openURL(draft.videoUrl);
              }),
          )}
          {!attempted &&
            (!confirm ? (
              action("TikTok gelen kutusuna yükle", () => setConfirm(true))
            ) : (
              <>
                <Text>
                  Video seçili hesabın gelen kutusuna gönderilecek. Son yayın
                  TikTok’ta tamamlanır.
                </Text>
                {action(
                  "Yüklemeyi onayla",
                  () =>
                    void run(async () => {
                      const key = `mobile-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
        <Text>
          {receipt
            ? "TikTok gelen kutusu yüklemesini kabul etti."
            : "Yükleme sonucu doğrulanamadı. TikTok gelen kutusunu kontrol edin."}
        </Text>
      )}
    </View>
  );
}
