"use client";

import { useState } from "react";
import { providerConnections, type MvpApiClient } from "@beauty-platform/types";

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
    <button type="button" disabled={busy} onClick={handler}>
      {label}
    </button>
  );
  return (
    <div>
      {!attempted &&
        (!confirm ? (
          action("WhatsApp hatırlatması", () => setConfirm(true))
        ) : (
          <>
            <p>
              Onaylı şablon, müşterinin kayıtlı ve izinli WhatsApp numarasına
              gönderilecek.
            </p>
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
        <p>
          {status === "ACCEPTED"
            ? "WhatsApp gönderimi kabul etti."
            : status === "HELD"
              ? "WhatsApp gönderimi incelemeye aldı."
              : "Gönderim sonucu doğrulanamadı."}
        </p>
      )}
    </div>
  );
}
