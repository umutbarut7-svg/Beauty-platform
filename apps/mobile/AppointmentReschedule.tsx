import { useState, type ReactNode } from "react";
import { View } from "react-native";
import {
  ApiError,
  type MvpApiClient,
  type MvpBooking,
} from "@beauty-platform/types";
import { AppText as Text, formatPrice } from "./ui";

type Slot = { startsAt: string; endsAt: string };
type Options = {
  businessId: string;
  appointmentId: string;
  date: string;
  timezone: string;
  currentStartsAt: string;
  items: Slot[];
};

export function AppointmentReschedule({
  api,
  appointment,
  button,
  input,
  onUpdated,
  self = false,
}: {
  api: MvpApiClient;
  appointment: MvpBooking;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
  input: (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => ReactNode;
  self?: boolean;
  onUpdated: (appointment: MvpBooking) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [date, setDate] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [message, setMessage] = useState("");
  const path = `/businesses/${encodeURIComponent(appointment.businessId)}/appointments/${encodeURIComponent(appointment.id)}`;
  const formatter =
    options &&
    new Intl.DateTimeFormat("tr-TR", {
      timeZone: options.timezone,
      hour: "2-digit",
      minute: "2-digit",
    });
  async function loadOptions() {
    setMessage("");
    setOptions(null);
    setSlot(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setMessage("Yeni randevu gününü YYYY-AA-GG biçiminde girin.");
      return;
    }
    const result = await api.request<Options>(
      `${path}/${self ? "self-reschedule" : "reschedule-options"}?date=${encodeURIComponent(date)}`,
    );
    if (
      result.businessId !== appointment.businessId ||
      result.appointmentId !== appointment.id ||
      result.date !== date ||
      !Number.isFinite(Date.parse(result.currentStartsAt)) ||
      result.items.some(
        (item) =>
          !Number.isFinite(Date.parse(item.startsAt)) ||
          !Number.isFinite(Date.parse(item.endsAt)) ||
          Date.parse(item.endsAt) <= Date.parse(item.startsAt),
      )
    )
      throw new Error("Reschedule option scope mismatch");
    if (
      Date.parse(result.currentStartsAt) !== Date.parse(appointment.startsAt)
    ) {
      setMessage(
        "Randevu başka bir işlemde değişti. Randevu listesini yenileyin.",
      );
      return;
    }
    setOptions(result);
  }

  async function save() {
    if (!options || !slot || options.date !== date) return;
    try {
      const updated = await api.request<MvpBooking>(
        self ? `${path}/self-reschedule` : path,
        "PATCH",
        {
          startsAt: slot.startsAt,
          expectedStartsAt: options.currentStartsAt,
        },
      );
      if (
        updated.businessId !== appointment.businessId ||
        updated.id !== appointment.id ||
        Date.parse(updated.startsAt) !== Date.parse(slot.startsAt)
      )
        throw new Error("Rescheduled appointment scope mismatch");
      onUpdated(updated);
      setOptions(null);
      setSlot(null);
      setOpened(false);
      setMessage(
        `Randevu saati güncellendi · ${formatPrice(updated.price, updated.currency)}`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setSlot(null);
        setOptions(null);
        setMessage(
          "Randevu veya saat müsaitliği değişti. Güncel saatleri kontrol edin.",
        );
        return;
      }
      throw error;
    }
  }

  return (
    <View style={{ gap: 8 }}>
      {button(
        opened ? "Saat düzenlemeyi kapat" : "Randevu saatini değiştir",
        async () => {
          setOpened((value) => !value);
          setMessage("");
          setOptions(null);
          setSlot(null);
        },
        true,
      )}
      {opened && (
        <>
          {input("Yeni randevu günü (YYYY-AA-GG)", date, (value) => {
            setDate(value.slice(0, 10));
            setOptions(null);
            setSlot(null);
            setMessage("");
          })}
          {button("Yeni saatleri göster", loadOptions, true)}
          {options?.items.length === 0 && (
            <Text>Bu gün için uygun yeni saat bulunamadı.</Text>
          )}
          {options?.items.map((item) => (
            <View key={item.startsAt}>
              {button(
                `Yeni saat · ${formatter?.format(new Date(item.startsAt))}`,
                async () => setSlot(item),
                slot?.startsAt !== item.startsAt,
              )}
            </View>
          ))}
          {slot && (
            <>
              <Text>
                {self
                  ? "Randevudaki mevcut fiyat korunur."
                  : "Hizmet fiyatı güncel tarifeye göre yeniden hesaplanır."}
              </Text>
              {button("Yeni randevu saatini onayla", save)}
            </>
          )}
        </>
      )}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
    </View>
  );
}
