import { useState } from "react";
import { providerConnections, type MvpApiClient } from "@beauty-platform/types";
import { Button, View } from "react-native";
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
  const action = (label: string, handler: () => void) => (
    <Button title={label} disabled={busy} onPress={handler} />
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
      {attempted && !busy && (
        <Text>
          {status === "ACCEPTED"
            ? "WhatsApp gönderimi kabul etti."
            : status === "HELD"
              ? "WhatsApp gönderimi incelemeye aldı."
              : "Gönderim sonucu doğrulanamadı."}
        </Text>
      )}
    </View>
  );
}
