import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  businessAppointments as appointments,
  type MvpApiClient,
} from "@beauty-platform/types";
import {
  AppText as Text,
  bookingDateError,
  createThemedStyles,
  useOrzellPalette,
} from "./ui";

type Props = {
  api: MvpApiClient;
  item: appointments.RescheduleAppointment;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onChangeAttempt: (action: () => Promise<void>) => Promise<void>;
};

const inTimeZone = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));

export function AppointmentReschedule({
  api,
  item,
  timezone,
  busy,
  run,
  onChangeAttempt,
}: Props) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [slots, setSlots] = useState<appointments.RescheduleSlot[] | null>(
    null,
  );
  const [chosen, setChosen] = useState<appointments.RescheduleSlot | null>(
    null,
  );
  const [notice, setNotice] = useState("");

  function changeDay(value: string) {
    setDay(value);
    setSlots(null);
    setChosen(null);
    setNotice("");
  }

  async function loadSlots() {
    changeDay(day);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const businessDay = ["year", "month", "day"]
      .map((type) => today.find((part) => part.type === type)?.value)
      .join("-");
    const error = bookingDateError(day, businessDay);
    if (error) {
      setNotice(error);
      return;
    }
    setSlots(
      await appointments.readRescheduleSlots(
        api,
        item.businessId,
        item,
        day,
        timezone,
      ),
    );
  }

  const button = (label: string, action: () => void, selected?: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, selected }}
      disabled={busy}
      onPress={action}
      style={[styles.button, selected && styles.selected]}
    >
      <Text>{label}</Text>
    </Pressable>
  );

  if (!open) return button("Randevuyu yeniden planla", () => setOpen(true));

  return (
    <View style={styles.form}>
      <Text>Mevcut saat: {inTimeZone(item.startsAt, timezone)}</Text>
      <Text>Yeni saat işletmenin saat diliminde gösterilir ({timezone}).</Text>
      <TextInput
        accessibilityLabel="Yeni tarih (YYYY-MM-DD)"
        placeholder="YYYY-MM-DD"
        placeholderTextColor={palette.muted}
        value={day}
        onChangeText={changeDay}
        editable={!busy}
        maxLength={10}
        style={styles.input}
      />
      {button("Uygun saatleri göster", () => void run(loadSlots))}
      {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {slots?.length === 0 && <Text>Bu tarihte uygun saat bulunamadı.</Text>}
      {slots?.map((slot) => (
        <View key={slot.startsAt}>
          {button(
            inTimeZone(slot.startsAt, timezone),
            () => setChosen(slot),
            chosen?.startsAt === slot.startsAt,
          )}
        </View>
      ))}
      {chosen && (
        <>
          <Text>
            Müşterinin {inTimeZone(chosen.startsAt, timezone)} saatini kabul
            ettiğini doğrula.
          </Text>
          {button(
            "Müşteriyle anlaşılan saati kaydet",
            () =>
              void run(() =>
                onChangeAttempt(() =>
                  appointments.confirmReschedule(
                    api,
                    item.businessId,
                    item,
                    chosen,
                    true,
                  ),
                ),
              ),
          )}
        </>
      )}
      {button("Yeniden planlamadan vazgeç", () => {
        changeDay("");
        setOpen(false);
      })}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    form: { gap: 8 },
    input: {
      color: palette.text,
      padding: 10,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 8,
    },
    button: {
      padding: 10,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 8,
    },
    selected: {
      backgroundColor: palette.raised,
      borderColor: palette.lavender,
    },
  }),
);
