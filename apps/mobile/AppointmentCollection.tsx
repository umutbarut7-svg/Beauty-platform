import { useState, type ReactNode } from "react";
import { View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, formatMinorUnits } from "./ui";

const methods = { CASH: "Nakit", POS: "POS", BANK_TRANSFER: "Havale" } as const;
type Method = keyof typeof methods;
type Receipt = {
  id: string;
  businessId: string;
  appointmentId: string;
  amountMinor: string;
  currency: string;
  method: Method | null;
};

export function AppointmentCollection({
  api,
  businessId,
  appointmentId,
  button,
}: {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
}) {
  const [items, setItems] = useState<Receipt[] | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const path = `/businesses/${encodeURIComponent(businessId)}/financial/appointments/${encodeURIComponent(appointmentId)}/collection`;
  function setScoped(rows: Receipt[]) {
    if (
      rows.some(
        (row) =>
          row.businessId !== businessId || row.appointmentId !== appointmentId,
      )
    )
      throw new Error("Appointment collection scope mismatch");
    setItems(rows);
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontWeight: "600" }}>Randevu tahsilatı</Text>
      {button(
        "Tahsilat kaydını göster",
        async () => {
          setItems(null);
          setMethod(null);
          const value = await api.request<{ items: Receipt[] }>(path);
          setScoped(value.items);
        },
        true,
      )}
      {items?.map((row) => (
        <Text key={row.id}>
          {row.method ? methods[row.method] : "Tahsilat"} ·{" "}
          {formatMinorUnits(row.amountMinor, row.currency)}
        </Text>
      ))}
      {items?.length === 0 && (
        <>
          <Text>
            Randevu tutarının tamamı için alınmış bir ödemeyi kaydedin.
          </Text>
          <View style={{ gap: 8 }}>
            {(Object.keys(methods) as Method[]).map((value) => (
              <View key={value}>
                {button(
                  methods[value],
                  async () => setMethod(value),
                  method !== value,
                )}
              </View>
            ))}
          </View>
          {method &&
            button(`${methods[method]} tahsilatını kaydet`, async () => {
              const row = await api.request<Receipt>(path, "POST", { method });
              if (row.method !== method)
                throw new Error("Unexpected appointment collection method");
              setScoped([row]);
              setMethod(null);
            })}
        </>
      )}
    </View>
  );
}
