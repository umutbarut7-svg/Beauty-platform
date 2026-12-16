import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  areas,
  included,
  careDates,
  planError,
  type Area,
  type Plans,
  type Plan,
  type Selection,
} from "./care-plan";
import { AppText as Text, useOrzellPalette, todayIso } from "./ui";
import { StudioIcon } from "./StudioIcon";
const labels = { skin: "Cilt", hair: "Saç", both: "Birlikte" };
export function AreaPicker({
  value,
  change,
  busy,
}: {
  value: Selection;
  change: (next: Selection) => void;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ fontWeight: "700", fontSize: 21 }}
      >
        Danışmanlık alanın
      </Text>
      <View
        style={{
          flexDirection: "row",
          padding: 4,
          borderRadius: 17,
          backgroundColor: p.field,
        }}
      >
        {([...areas, "both"] as const).map((area) => (
          <Pressable
            key={area}
            accessibilityRole="button"
            accessibilityState={{ selected: area === value }}
            accessibilityLabel={labels[area]}
            disabled={busy}
            onPress={() => change(area)}
            style={{
              flex: 1,
              padding: 7,
              minHeight: 46,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 13,
              backgroundColor: value === area ? p.raised : p.field,
            }}
          >
            <Text
              style={{
                fontWeight: "600",
                color: value === area ? p.lavender : p.muted,
              }}
            >
              {labels[area]}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export function SkinOptions({
  open,
  busy,
}: {
  open: () => void;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  return (
    <View
      style={{
        gap: 8,
        padding: 15,
        borderRadius: 18,
        borderColor: p.border,
        borderWidth: 1,
        backgroundColor: p.surface,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ fontWeight: "700", fontSize: 18 }}
      >
        Cilt bakımın
      </Text>
      <Text style={{ color: p.muted, lineHeight: 20 }}>
        Cilt için görsel analiz henüz açık değil. Fotoğraf yüklemeden takvimini
        oluşturabilir veya katalogda hizmet arayabilirsin.
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={open}
        style={{
          minHeight: 46,
          justifyContent: "center",
          borderRadius: 13,
          padding: 10,
          backgroundColor: p.raised,
        }}
      >
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          Cilt bakımı hizmetlerini keşfet ›
        </Text>
      </Pressable>
    </View>
  );
}
function EditPlan({
  area,
  entry,
  save,
  close,
}: {
  area: Area;
  entry?: Plan;
  save: (next?: Plan) => void;
  close: () => void;
}) {
  const p = useOrzellPalette();
  const [draft, set] = useState<Plan>(
    entry ?? { goal: "", step: "", date: todayIso(), interval: 0 },
  );
  const [error, warn] = useState("");
  const [confirm, ask] = useState(false);
  const field = (key: "goal" | "step" | "date", label: string, max: number) => (
    <View>
      <Text style={{ fontSize: 13, color: p.muted, marginVertical: 5 }}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        value={draft[key]}
        maxLength={max}
        onChangeText={(v) => {
          set({ ...draft, [key]: v });
          warn("");
          ask(false);
        }}
        multiline={key === "step"}
        style={{
          borderWidth: 1,
          borderColor: p.border,
          borderRadius: 12,
          minHeight: 46,
          padding: 10,
          fontSize: 15,
          color: p.text,
          backgroundColor: p.field,
        }}
      />
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: p.lavender, fontWeight: "700" }}>
        {labels[area]} takibi
      </Text>
      {field("goal", "Bakım hedefim", 120)}
      {field("step", "Planladığım adım", 220)}
      {field("date", "Takip tarihi (YYYY-MM-DD)", 10)}
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {([0, 1, 7, 14, 28] as const).map((v, i) => (
          <Pressable
            key={v}
            accessibilityRole="button"
            accessibilityState={{ selected: draft.interval === v }}
            onPress={() => {
              set({ ...draft, interval: v });
              ask(false);
            }}
            style={{
              justifyContent: "center",
              minHeight: 44,
              borderRadius: 12,
              backgroundColor: draft.interval === v ? p.raised : p.surface,
              paddingHorizontal: 9,
            }}
          >
            <Text
              style={{
                fontSize: 13,
                color: draft.interval === v ? p.lavender : p.muted,
              }}
            >
              {
                [
                  "Bir kez",
                  "Günlük",
                  "Haftalık",
                  "2 haftada bir",
                  "4 haftada bir",
                ][i]
              }
            </Text>
          </Pressable>
        ))}
      </View>
      {!!error && <Text accessibilityRole="alert">{error}</Text>}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          const issue = planError(draft);
          if (issue) {
            warn(issue);
            return;
          }
          save({ ...draft, goal: draft.goal.trim(), step: draft.step.trim() });
        }}
        style={{
          backgroundColor: p.primary,
          padding: 13,
          minHeight: 46,
          borderRadius: 14,
        }}
      >
        <Text
          style={{ color: "white", fontWeight: "700", textAlign: "center" }}
        >
          Oturum takvimine ekle
        </Text>
      </Pressable>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Pressable
          accessibilityRole="button"
          onPress={close}
          style={{ padding: 12, minHeight: 44 }}
        >
          <Text>Vazgeç</Text>
        </Pressable>
        {entry && (
          <Pressable
            accessibilityRole="button"
            onPress={() => (confirm ? save() : ask(true))}
            style={{ padding: 12, minHeight: 44 }}
          >
            <Text>{confirm ? "Kaldırmayı onayla" : "Kaldır"}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
export function CarePlanner({
  choice,
  plans,
  update,
  busy,
  passport = false,
}: {
  choice: Selection;
  plans: Plans;
  update: (next: Plans) => void;
  busy: boolean;
  passport?: boolean;
}) {
  const p = useOrzellPalette();
  const [open, toggle] = useState(false);
  const [editing, edit] = useState<Area>();
  const dates = careDates(plans, choice);
  return (
    <View
      style={{
        padding: 12,
        borderWidth: 1,
        borderColor: p.border,
        backgroundColor: p.surface,
        borderRadius: 18,
        gap: 8,
      }}
    >
      <Pressable
        accessibilityLabel="Bakım takvimim"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        disabled={busy}
        onPress={() => toggle(!open)}
        style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}
      >
        <StudioIcon name="bookings" size={19} />
        <View style={{ flex: 1, marginHorizontal: 9 }}>
          <Text style={{ fontWeight: "700", fontSize: 16 }}>
            Bakım takvimim
          </Text>
          <Text style={{ fontSize: 13, color: p.muted }}>
            {dates.length
              ? labels[dates[0]!.area] +
                " · " +
                dates[0]!.date.split("-").reverse().join(".")
              : passport
                ? "Saç ve cilt takibi"
                : "Kendi adımlarını planla"}
          </Text>
        </View>
        <Text style={{ fontSize: 20, color: p.lavender }}>
          {open ? "−" : "+"}
        </Text>
      </Pressable>
      {open && (
        <>
          <Text style={{ fontSize: 13, color: p.muted, lineHeight: 19 }}>
            Yalnızca bu oturumda görünür. Uygulama kapanınca silinir. Fotoğraf,
            rapor ve özel notlar aktarılmaz. Randevu oluşturulmaz.
          </Text>
          {editing && included(choice, editing) ? (
            <EditPlan
              key={editing}
              area={editing}
              entry={plans[editing]}
              close={() => edit(undefined)}
              save={(next) => {
                update({ ...plans, [editing]: next });
                edit(undefined);
              }}
            />
          ) : (
            <>
              {areas
                .filter((area) => included(choice, area))
                .map((area) => (
                  <Pressable
                    key={area}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => edit(area)}
                    style={{
                      padding: 12,
                      minHeight: 46,
                      backgroundColor: p.raised,
                      borderRadius: 12,
                      marginVertical: 3,
                    }}
                  >
                    <Text style={{ fontWeight: "600", color: p.lavender }}>
                      {labels[area]}{" "}
                      {plans[area] ? "planını düzenle" : "planı ekle"} ›
                    </Text>
                    {!!plans[area] && <Text>{plans[area]!.goal}</Text>}
                  </Pressable>
                ))}
              {!!dates.length && (
                <Text style={{ fontSize: 13, color: p.muted, marginTop: 7 }}>
                  Takip tarihleri · Her alanda en fazla üç tarih
                </Text>
              )}
              {dates.map((d) => (
                <View
                  key={d.area + d.date}
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: p.border,
                    paddingVertical: 9,
                  }}
                >
                  <Text style={{ color: p.lavender, fontWeight: "600" }}>
                    {d.date.split("-").reverse().join(".")} · {labels[d.area]}
                  </Text>
                  <Text>{d.step}</Text>
                </View>
              ))}
            </>
          )}
        </>
      )}
    </View>
  );
}
