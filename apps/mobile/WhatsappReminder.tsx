import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { providerConnections, type MvpApiClient } from "@beauty-platform/types";
import { View } from "react-native";
import { AppText as Text } from "./ui";

export function WhatsappReminder({
  api,
  businessId,
  appointmentId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [status, setStatus] = useState<"ACCEPTED" | "HELD">();
  const [delivery, setDelivery] = useState<
    keyof typeof providerConnections.whatsappDeliveryLabels | null
  >();
  const [missingReceipt, setMissingReceipt] = useState(false);
  async function refreshDelivery() {
    const receipt = await providerConnections.readWhatsappReminderDelivery(
      api,
      businessId,
      appointmentId,
    );
    setMissingReceipt(receipt === null);
    if (!receipt) return;
    setStatus(receipt.status);
    setDelivery(receipt.delivery);
    setAttempted(true);
  }
  const action = (label: string, handler: () => void) => (
    <ActionButton title={label} disabled={busy} onPress={handler} />
  );
  return (
    <View>
      {!attempted &&
        (!confirm ? (
          action("WhatsApp hatırlatması", () => setConfirm(true))
        ) : (
          <>
            <Text>
              Onaylı şablon, müşterinin kayıtlı ve izinli WhatsApp numarasına
              gönderilecek.
            </Text>
            {action(
              "Göndermeyi onayla",
              () =>
                void run(async () => {
                  setAttempted(true);
                  setStatus(
                    await providerConnections.sendWhatsappBookingReminder(
                      api,
                      businessId,
                      appointmentId,
                    ),
                  );
                }),
            )}
            {action("Vazgeç", () => setConfirm(false))}
          </>
        ))}
      {!confirm || attempted
        ? action(
            "WhatsApp teslimat durumunu kontrol et",
            () => void run(refreshDelivery),
          )
        : null}
      {missingReceipt && !attempted && (
        <Text>Gönderim makbuzu bulunamadı.</Text>
      )}
      {attempted && !busy && (
        <Text>
          {delivery
            ? providerConnections.whatsappDeliveryLabels[delivery]
            : delivery === null
              ? "WhatsApp teslimat bildirimi henüz alınmadı."
              : status === "ACCEPTED"
                ? "WhatsApp gönderimi kabul etti."
                : status === "HELD"
                  ? "WhatsApp gönderimi incelemeye aldı."
                  : "Gönderim sonucu doğrulanamadı."}
        </Text>
      )}
    </View>
  );
}
