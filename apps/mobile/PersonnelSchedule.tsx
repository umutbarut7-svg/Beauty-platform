import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  businessSchedule as s,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

const weekdays: Record<s.Hour["dayOfWeek"], string> = {
  MONDAY: "Pazartesi",
  TUESDAY: "Salı",
  WEDNESDAY: "Çarşamba",
  THURSDAY: "Perşembe",
  FRIDAY: "Cuma",
  SATURDAY: "Cumartesi",
  SUNDAY: "Pazar",
};
const leaveTypes: Record<s.TimeOffDraft["type"], string> = {
  BREAK: "Mola",
  TIME_OFF: "İzin",
  BLOCKED: "Kapalı saat",
  OTHER: "Diğer",
};

type Props = {
  initial?: s.Schedule;
  canManage: boolean;
  api: MvpApiClient;
  businessId: string;
  staffId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

export function PersonnelSchedule({
  initial,
  canManage,
  api,
  businessId,
  staffId,
  busy,
  run,
}: Props) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [snapshot, setSnapshot] = useState<s.Schedule | null>(initial ?? null);
  const [day, setDay] = useState<s.Hour["dayOfWeek"]>("MONDAY");
  const [hours, setHours] = useState<s.Hour[] | null>(null);
  const [leave, setLeave] = useState<(s.TimeOffDraft & { id?: string }) | null>(
    null,
  );
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  function clearEditor() {
    setHours(null);
    setLeave(null);
    setRemoveId(null);
  }

  async function refresh() {
    clearEditor();
    setSnapshot(null);
    setNotice("");
    const business = await api.request<{ id: string; timezone: string }>(
      `/businesses/${encodeURIComponent(businessId)}`,
    );
    if (business.id !== businessId || typeof business.timezone !== "string")
      throw new Error("Business schedule scope mismatch");
    setSnapshot(
      await s.readSchedule(api, businessId, staffId, business.timezone),
    );
  }

  async function mutate(action: () => Promise<s.Schedule>) {
    clearEditor();
    setSnapshot(null);
    setNotice("Sonuç doğrulanana kadar personel planını yeniden yükleyin.");
    setSnapshot(await action());
    setNotice("Personel planı kaydedildi.");
  }

  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={action}
      style={styles.button}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
    maxLength: number,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.muted}
      value={value}
      editable={!busy}
      onChangeText={change}
      maxLength={maxLength}
      autoCapitalize="none"
      style={styles.input}
    />
  );

  function editDay(value: s.Hour["dayOfWeek"]) {
    clearEditor();
    setDay(value);
    setHours(
      snapshot?.hours
        .filter((entry) => entry.dayOfWeek === value)
        .map(({ startTime, endTime, isActive }) => ({
          dayOfWeek: value,
          startTime,
          endTime,
          isActive,
        })) ?? [],
    );
  }

  function changeHour(index: number, patch: Partial<s.Hour>) {
    setHours(
      (current) =>
        current?.map((entry, i) =>
          i === index ? { ...entry, ...patch } : entry,
        ) ?? null,
    );
  }

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Personel çalışma planı ve izinleri</Text>
      {button("Personel planını getir", () => void run(refresh))}
      {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {snapshot && (
        <>
          <Text>İşletme saat dilimi · {snapshot.timezone}</Text>
          <Text style={styles.heading}>Haftalık çalışma saatleri</Text>
          {snapshot.hours.map((entry) => (
            <Text key={entry.id}>
              {weekdays[entry.dayOfWeek]} · {entry.startTime}–{entry.endTime} ·{" "}
              {entry.isActive ? "Aktif" : "Pasif"}
              {entry.legacy ? " · Eski üyelik" : ""}
            </Text>
          ))}
          {!canManage ? (
            <Text>Yalnızca görüntüleme yetkisi.</Text>
          ) : snapshot.legacyHours ? (
            <Text>
              Eski üyelik saatleri taşınana kadar haftalık plan düzenlenemez.
            </Text>
          ) : (
            <View style={styles.row}>
              {s.days.map((value) => (
                <View key={value}>
                  {button(weekdays[value], () => editDay(value))}
                </View>
              ))}
            </View>
          )}
          {canManage && hours && (
            <View style={styles.section}>
              <Text style={styles.heading}>{weekdays[day]} aralıkları</Text>
              {hours.map((entry, index) => (
                <View key={index} style={styles.section}>
                  {field(
                    `Başlangıç ${index + 1} (HH:mm)`,
                    entry.startTime,
                    (startTime) => changeHour(index, { startTime }),
                    5,
                  )}
                  {field(
                    `Bitiş ${index + 1} (HH:mm)`,
                    entry.endTime,
                    (endTime) => changeHour(index, { endTime }),
                    5,
                  )}
                  {button(
                    entry.isActive
                      ? "Aralığı pasife al"
                      : "Aralığı etkinleştir",
                    () => changeHour(index, { isActive: !entry.isActive }),
                  )}
                  {button("Aralığı kaldır", () =>
                    setHours(hours.filter((_, i) => i !== index)),
                  )}
                </View>
              ))}
              {button(
                "Aralık ekle",
                () =>
                  setHours([
                    ...hours,
                    {
                      dayOfWeek: day,
                      startTime: "09:00",
                      endTime: "18:00",
                      isActive: true,
                    },
                  ]),
                snapshot.hours.filter((entry) => entry.dayOfWeek !== day)
                  .length +
                  hours.length >=
                  35,
              )}
              {button("Vazgeç", clearEditor)}
              {button(
                `${weekdays[day]} planını kaydet`,
                () =>
                  void run(async () => {
                    const otherDays = snapshot.hours
                      .filter((entry) => entry.dayOfWeek !== day)
                      .map(({ dayOfWeek, startTime, endTime, isActive }) => ({
                        dayOfWeek,
                        startTime,
                        endTime,
                        isActive,
                      }));
                    const next = s.validateHours([...otherDays, ...hours]);
                    await mutate(() =>
                      s.writeHours(api, businessId, snapshot, next),
                    );
                  }),
              )}
            </View>
          )}

          <Text style={styles.heading}>Mola ve izinler</Text>
          {!snapshot.timeOff.length && (
            <Text>Yaklaşan mola veya izin bulunamadı.</Text>
          )}
          {snapshot.timeOff.map((entry) => (
            <View key={entry.id} style={styles.section}>
              <Text>
                {leaveTypes[entry.type]} ·{" "}
                {s
                  .displayLocal(entry.startsAt, snapshot.timezone)
                  .replace("T", " ")}{" "}
                –{" "}
                {s
                  .displayLocal(entry.endsAt, snapshot.timezone)
                  .replace("T", " ")}
                {entry.reason ? " · " + entry.reason : ""}
              </Text>
              {canManage &&
                !entry.legacy &&
                Date.parse(entry.startsAt) > Date.now() && (
                  <>
                    {button("Molayı veya izni düzenle", () => {
                      clearEditor();
                      setLeave({
                        id: entry.id,
                        type: entry.type,
                        startsAt: s.displayLocal(
                          entry.startsAt,
                          snapshot.timezone,
                        ),
                        endsAt: s.displayLocal(entry.endsAt, snapshot.timezone),
                        reason: entry.reason ?? "",
                      });
                    })}
                    {removeId === entry.id ? (
                      <>
                        <Text>Bu aralık yeniden randevuya açılabilir.</Text>
                        {button(
                          "Kaldırmayı onayla",
                          () =>
                            void run(() =>
                              mutate(() =>
                                s.removeTimeOff(
                                  api,
                                  businessId,
                                  snapshot,
                                  entry.id,
                                ),
                              ),
                            ),
                        )}
                        {button("Vazgeç", clearEditor)}
                      </>
                    ) : (
                      button("Molayı veya izni kaldır", () => {
                        clearEditor();
                        setRemoveId(entry.id);
                      })
                    )}
                  </>
                )}
            </View>
          ))}
          {canManage &&
            button("Mola veya izin ekle", () => {
              clearEditor();
              setLeave({
                startsAt: "",
                endsAt: "",
                reason: "",
                type: "TIME_OFF",
              });
            })}
          {canManage && leave && (
            <View style={styles.section}>
              <View style={styles.row}>
                {s.offTypes.map((type) => (
                  <View key={type}>
                    {button(
                      leaveTypes[type] + (leave.type === type ? " ✓" : ""),
                      () => setLeave({ ...leave, type }),
                    )}
                  </View>
                ))}
              </View>
              {field(
                "Başlangıç (YYYY-AA-GG HH:mm)",
                leave.startsAt.replace("T", " "),
                (startsAt) => setLeave({ ...leave, startsAt }),
                16,
              )}
              {field(
                "Bitiş (YYYY-AA-GG HH:mm)",
                leave.endsAt.replace("T", " "),
                (endsAt) => setLeave({ ...leave, endsAt }),
                16,
              )}
              {field(
                "Açıklama",
                leave.reason,
                (reason) => setLeave({ ...leave, reason }),
                500,
              )}
              {button("Vazgeç", clearEditor)}
              {button(
                "Mola veya izni kaydet",
                () =>
                  void run(async () => {
                    const { id, ...draft } = leave;
                    draft.startsAt = draft.startsAt.replace(" ", "T");
                    draft.endsAt = draft.endsAt.replace(" ", "T");
                    const start = s.localTime(
                      draft.startsAt,
                      snapshot.timezone,
                    );
                    const end = s.localTime(draft.endsAt, snapshot.timezone);
                    if (
                      Date.parse(start) <= Date.now() ||
                      Date.parse(end) <= Date.parse(start)
                    )
                      throw new Error("Invalid leave dates");
                    await mutate(() =>
                      s.writeTimeOff(api, businessId, snapshot, draft, id),
                    );
                  }),
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    section: { gap: 10 },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    heading: { fontSize: 17, fontWeight: "600" },
    button: {
      minHeight: 48,
      justifyContent: "center",
      padding: 12,
      borderRadius: 12,
      backgroundColor: palette.primary,
    },
    buttonText: { color: "white", fontWeight: "600", textAlign: "center" },
    input: {
      minHeight: 48,
      padding: 12,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 8,
      color: palette.text,
      backgroundColor: palette.field,
    },
  }),
);

export function TeamSchedule({
  api,
  businessId,
  timezone,
  canManage,
  busy,
  run,
}: Omit<Props, "staffId" | "initial"> & { timezone: string }) {
  const [people, setPeople] = useState<Awaited<
    ReturnType<typeof s.listScheduleStaff>
  > | null>(null);
  const [plan, setPlan] = useState<s.Schedule | null>(null);
  const styles = useStyles();
  async function open(id: string) {
    setPlan(null);
    setPlan(await s.readSchedule(api, businessId, id, timezone));
  }
  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={styles.button}
        onPress={() =>
          void run(async () => {
            setPeople(null);
            setPlan(null);
            const list = await s.listScheduleStaff(api, businessId);
            setPeople(list);
            if (list.length === 1 && list[0]) await open(list[0].id);
          })
        }
      >
        <Text style={styles.buttonText}>Çalışma saatleri ve izinler</Text>
      </Pressable>
      {people?.length === 0 && <Text>Görüntülenebilen personel yok.</Text>}
      {people?.map((person) => (
        <Pressable
          accessibilityRole="button"
          key={person.id}
          disabled={busy}
          style={styles.button}
          accessibilityState={{ selected: plan?.staffId === person.id }}
          onPress={() => void run(() => open(person.id))}
        >
          <Text style={styles.buttonText}>
            {person.name}
            {plan?.staffId === person.id ? " ✓" : ""}
          </Text>
        </Pressable>
      ))}
      {plan && (
        <PersonnelSchedule
          key={plan.staffId + plan.revision}
          initial={plan}
          canManage={canManage}
          api={api}
          businessId={businessId}
          staffId={plan.staffId}
          busy={busy}
          run={run}
        />
      )}
    </View>
  );
}
