import { PlanDiscovery, type BrowsePlan } from "./PlanDiscovery";
import {
  privateCare,
  activeWindow,
  scheduleVisualExpiry,
  verifyVisualCareSuggestion,
  type VisualCareSuggestion,
  type MvpApiClient,
} from "@beauty-platform/types";
import {
  useImperativeHandle,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Image, Pressable, TextInput, View } from "react-native";
import {
  areas,
  included,
  careDates,
  previousCareDates,
  careHistory,
  sessionChange,
  planError,
  type Area,
  type Plans,
  type Plan,
  type Selection,
} from "./care-plan";
import { AppText as Text, useOrzellPalette, todayIso } from "./ui";
import { StudioIcon } from "./StudioIcon";
const labels = { skin: "Cilt", hair: "Saç", nail: "Tırnak" };
export function AreaPicker({
  value,
  change,
  busy,
}: {
  value: Selection;
  change: (area: Area) => void;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          minHeight: 118,
          borderRadius: 20,
          overflow: "hidden",
          flexDirection: "row",
          backgroundColor: "#22152f",
        }}
      >
        <View
          style={{ flex: 1, justifyContent: "center", padding: 16, gap: 6 }}
        >
          <StudioIcon name="spark" size={21} color="#e8c9ff" />
          <Text
            accessibilityRole="header"
            style={{ color: "#fff5fb", fontWeight: "700", fontSize: 22 }}
          >
            Görsel AI danışmanlığı
          </Text>
          <Text style={{ fontSize: 13, color: "#dfcce9", lineHeight: 18 }}>
            Bir veya birden fazla alan seç.
          </Text>
        </View>
        <View style={{ width: 104, overflow: "hidden" }}>
          <Image
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            source={require("./assets/sectors.jpg")}
            accessible={false}
            resizeMode="stretch"
            style={{ width: 312, height: "100%" }}
          />
        </View>
      </View>
      <View
        style={{
          flexDirection: "row",
          padding: 4,
          borderRadius: 17,
          backgroundColor: p.field,
        }}
      >
        {areas.map((area) => (
          <Pressable
            key={area}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: included(value, area) }}
            aria-checked={included(value, area)}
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
              backgroundColor: included(value, area) ? p.raised : p.field,
            }}
          >
            <Text
              style={{
                fontWeight: "600",
                color: included(value, area) ? p.lavender : p.muted,
              }}
            >
              {included(value, area) ? "✓ " : ""}
              {labels[area]}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
function EditPlan({
  area,
  entry,
  suggestion,
  save,
  close,
}: {
  area: Area;
  entry?: Plan;
  suggestion?: string;
  save: (next?: Plan, persist?: boolean) => void;
  close: () => void;
}) {
  const p = useOrzellPalette();
  const [draft, set] = useState<Plan>(
    entry ?? { goal: "", step: "", date: todayIso(), interval: 0 },
  );
  const reusable = privateCare.validCareConsent(entry);
  const [consent, accept] = useState(false);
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
      {suggestion && (
        <View
          style={{
            padding: 12,
            borderRadius: 14,
            backgroundColor: p.raised,
            gap: 5,
          }}
        >
          <Text style={{ color: p.lavender }}>Rapordan seçtiğin adım</Text>
          <Text>{suggestion}</Text>
          <Pressable
            accessibilityRole="button"
            style={{ minHeight: 44, justifyContent: "center" }}
            onPress={() => {
              set({ ...draft, step: suggestion });
              ask(false);
              accept(false);
            }}
          >
            <Text style={{ color: p.lavender, fontWeight: "600" }}>
              Taslakta bu adımı kullan ›
            </Text>
          </Pressable>
        </View>
      )}
      {field("goal", "Bakım hedefim", 120)}
      {field("step", "Planladığım adım", 220)}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {(
          [
            [0, "Bugün"],
            [1, "Yarın"],
            [7, "1 hafta sonra"],
          ] as const
        ).map(([offset, label]) => {
          const date = todayIso(offset);
          const selected = draft.date === date;
          return (
            <Pressable
              key={offset}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                set({ ...draft, date });
                warn("");
                ask(false);
              }}
              style={{
                minHeight: 44,
                paddingHorizontal: 12,
                justifyContent: "center",
                borderRadius: 12,
                backgroundColor: selected ? p.raised : p.field,
              }}
            >
              <Text style={{ color: selected ? p.lavender : p.muted }}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {field("date", "Takip tarihi (YYYY-MM-DD)", 10)}
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {([0, 1, 7, 14, 28, -1] as const).map((v, i) => (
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
                  "Aylık",
                ][i]
              }
            </Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!draft.remind }}
        onPress={() => set({ ...draft, remind: !draft.remind })}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text>{draft.remind ? "☑" : "☐"} Takvimde bugünkü adımı hatırlat</Text>
      </Pressable>
      {reusable ? (
        <Text style={{ color: p.muted, fontSize: 13 }}>
          Bu alan için geçerli bakım programı iznin korunuyor.
        </Text>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          onPress={() => accept(!consent)}
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text style={{ lineHeight: 21 }}>
            {consent ? "☑" : "☐"} {labels[area]} hedefimi, adımımı, tarihleri ve
            tamamlanma geçmişimi silene kadar hesabımda saklamaya izin
            veriyorum.
          </Text>
        </Pressable>
      )}
      <Text style={{ color: p.muted, fontSize: 13 }}>
        Sağlık bilgisi yazma. Son 366 tamamlanma tarihi saklanır. Kaldır ile
        programı ve geçmişini silip izni geri çekebilirsin.
      </Text>
      {!!error && <Text accessibilityRole="alert">{error}</Text>}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if ((suggestion || entry?.revision) && !reusable && !consent) {
            warn("Değişikliği hesabına kaydetmek için izni işaretle.");
            return;
          }
          const issue = planError(
            draft,
            entry?.date === draft.date ? draft.date : todayIso(),
          );
          if (issue) {
            warn(issue);
            return;
          }
          save(
            { ...draft, goal: draft.goal.trim(), step: draft.step.trim() },
            reusable || consent,
          );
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
          {suggestion || consent || entry?.revision
            ? "Pasaportuma kaydet"
            : "Oturum takvimine ekle"}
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
export type PlanEditor = {
  revoke: (area?: Area) => void;
  suggest: (source: VisualCareSuggestion, area: Area) => boolean;
};
export function CarePlanner({
  browse,
  ref,
  choice,
  plans: temporary,
  api,
  update,
  busy: externalBusy,
  passport = false,
}: {
  choice: Selection;
  ref?: Ref<PlanEditor>;
  browse: BrowsePlan;
  api: MvpApiClient;
  plans: Plans;
  update: (next: Plans) => void;
  busy: boolean;
  passport?: boolean;
}) {
  const p = useOrzellPalette();
  const [open, toggle] = useState(passport);
  const [editing, edit] = useState<Area>();
  const [active, setActive] = useState(
    !AppState.currentState || AppState.currentState === "active",
  );
  const [limit, showMore] = useState(0);
  const [saved, store] = useState<Plans>({});
  const [pending, wait] = useState(true);
  const [failure, fail] = useState(false);
  const [reload, retry] = useState(0);
  const epoch = useRef(0);
  const lock = useRef(false);
  const sourceEpoch = useRef(0);
  const [sourceNotice, setSourceNotice] = useState("");
  const [suggestion, suggest] = useState<{
    area: Area;
    source: VisualCareSuggestion;
  }>();
  function clearSource() {
    sourceEpoch.current++;
    suggest(undefined);
    edit(undefined);
  }
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setActive(true);
        retry((value) => value + 1);
        return;
      }
      epoch.current++;
      setActive(false);
      store({});
      wait(true);
      clearSource();
      setSourceNotice("");
      showMore(0);
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!active) return;
    const id = ++epoch.current;
    wait(true);
    privateCare
      .readCarePlans(api)
      .then((rows) => {
        if (id === epoch.current) {
          store(rows);
          fail(false);
        }
      })
      .catch(() => {
        if (id === epoch.current) {
          store({});
          fail(true);
        }
      })
      .finally(() => {
        if (id === epoch.current) wait(false);
      });
    return () => {
      epoch.current++;
    };
  }, [api, reload, active]);
  useEffect(() => {
    if (editing && !included(choice, editing)) {
      clearSource();
    }
  }, [choice, editing]);
  useEffect(() => {
    if (!suggestion) return;
    return scheduleVisualExpiry(suggestion.source.expiresAt, () => {
      clearSource();
      setSourceNotice("Kaynak raporun süresi doldu. Yeni bakım taslağı açın.");
    });
  }, [suggestion]);
  useImperativeHandle(
    ref,
    () => ({
      revoke(area) {
        if (suggestion && (!area || suggestion.area === area)) {
          clearSource();
          setSourceNotice("Kaynak rapor kapatıldı. Bakım taslağı kaldırıldı.");
        }
      },
      suggest(source, area) {
        if (
          !active ||
          pending ||
          failure ||
          lock.current ||
          editing ||
          !included(choice, area) ||
          source.area.toLowerCase() !== area ||
          !activeWindow(source.expiresAt) ||
          source.step.length > 220
        )
          return false;
        sourceEpoch.current++;
        setSourceNotice("");
        suggest({ area, source });
        toggle(true);
        edit(area);
        return true;
      },
    }),
    [active, pending, failure, editing, choice, suggestion],
  );
  const plans = { ...temporary, ...saved };
  const busy = externalBusy || pending;
  const today = todayIso();
  const dates = careDates(plans, choice, today);
  const previous = previousCareDates(saved, choice, today);
  const history = careHistory(saved, choice, today);
  const due = dates.filter(
    (d) =>
      d.date === today &&
      plans[d.area]?.remind &&
      !plans[d.area]?.completed?.includes(today),
  );
  type Command =
    | {
        action: "save";
        draft: Plan;
        accepted: boolean;
        source?: VisualCareSuggestion;
      }
    | { action: "remove" }
    | { action: "progress"; day: string; done: boolean };
  async function change(area: Area, command: Command) {
    if (!active || busy || failure || lock.current) return;
    lock.current = true;
    const id = epoch.current;
    const sourceVersion = sourceEpoch.current;
    const current = () =>
      id === epoch.current &&
      (!AppState.currentState || AppState.currentState === "active");
    setSourceNotice("");
    wait(true);
    try {
      if (command.action === "save" && command.source) {
        // A stale/withdrawn source must not become a durable or temporary
        // care entry. Verify the same original step even if draft text changed.
        const sourceCurrent = () =>
          current() && sourceVersion === sourceEpoch.current;
        try {
          await verifyVisualCareSuggestion(api, command.source, sourceCurrent);
          if (!sourceCurrent()) return;
        } catch {
          if (sourceCurrent()) {
            clearSource();
            setSourceNotice(
              "Kaynak rapor veya izin artık geçerli değil. Plan kaydedilmedi.",
            );
          }
          return;
        }
      }
      if (!current()) return;
      const prior = saved[area];
      const rows =
        command.action === "save"
          ? await privateCare.saveCarePlan(
              api,
              area,
              prior,
              command.draft,
              command.accepted,
              today,
              command.source,
            )
          : prior
            ? command.action === "remove"
              ? await privateCare.removeCarePlan(api, area, prior)
              : await privateCare.changeCareCompletion(
                  api,
                  area,
                  prior,
                  command.day,
                  command.done,
                )
            : undefined;
      if (!current() || !rows) return;
      store(rows);
      fail(false);
      update(sessionChange(temporary, area));
      clearSource();
    } catch {
      if (current()) {
        fail(true);
        store({});
        clearSource();
      }
    } finally {
      lock.current = false;
      if (id === epoch.current) wait(false);
    }
  }
  if (!active) return null;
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
            {due.length
              ? "Bugün · " + due.map((d) => labels[d.area]).join(" ve ")
              : dates.length
                ? labels[dates[0]!.area] +
                  " · " +
                  dates[0]!.date.split("-").reverse().join(".")
                : passport
                  ? "Saç, cilt ve tırnak takibi"
                  : "Kendi adımlarını planla"}
          </Text>
        </View>
        <Text style={{ fontSize: 20, color: p.lavender }}>
          {open ? "−" : "+"}
        </Text>
      </Pressable>
      {!!sourceNotice && <Text accessibilityRole="alert">{sourceNotice}</Text>}
      {failure && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => retry(reload + 1)}
          style={{ padding: 12 }}
        >
          <Text accessibilityRole="alert">
            Takvim doğrulanamadı. Değişiklik yapmadan önce yeniden yükle ›
          </Text>
        </Pressable>
      )}
      {open && !pending && !failure && (
        <>
          <Text style={{ fontSize: 13, color: p.muted, lineHeight: 19 }}>
            İzin verirsen programın hesabında saklanır. Hatırlatmalar yalnız bu
            ekranda görünür. Fotoğraf aktarılmaz.
          </Text>
          {editing && included(choice, editing) ? (
            <EditPlan
              key={editing}
              area={editing}
              entry={plans[editing]}
              suggestion={
                editing === suggestion?.area
                  ? suggestion.source.step
                  : undefined
              }
              close={clearSource}
              save={(next, persist) => {
                if (!next && saved[editing])
                  return void change(editing, { action: "remove" });
                if (next && persist) {
                  const source =
                    editing === suggestion?.area
                      ? suggestion.source
                      : undefined;
                  return void change(editing, {
                    action: "save",
                    draft: next,
                    accepted: persist,
                    source,
                  });
                }
                // AI-derived entries require the explicit durable care purpose.
                if (suggestion) return;
                update(sessionChange(temporary, editing, next));
                clearSource();
              }}
            />
          ) : (
            <>
              {areas
                .filter((area) => included(choice, area))
                .map((area) => (
                  <View key={area}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => {
                        clearSource();
                        setSourceNotice("");
                        edit(area);
                      }}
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
                      {!!plans[area] && (
                        <>
                          <Text>{plans[area]!.goal}</Text>
                          <Text style={{ fontSize: 13, color: p.muted }}>
                            {saved[area]
                              ? "Pasaport · " +
                                (saved[area]?.completed?.length ?? 0) +
                                " adım tamamlandı"
                              : "Bu oturum"}
                          </Text>
                        </>
                      )}
                    </Pressable>
                    {plans[area] && (
                      <PlanDiscovery
                        key={plans[area]!.goal}
                        api={api}
                        area={area}
                        goal={plans[area]!.goal}
                        busy={busy}
                        browse={browse}
                      />
                    )}
                  </View>
                ))}
              {!!history.length && (
                <View
                  style={{
                    backgroundColor: p.field,
                    paddingHorizontal: 12,
                    borderRadius: 14,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      "Tamamlanan adımlar · " + history.length
                    }
                    accessibilityState={{ expanded: limit > 0 }}
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                    onPress={() => showMore(limit ? 0 : 6)}
                  >
                    <Text style={{ fontWeight: "600", color: p.lavender }}>
                      Tamamlanan adımlar · {history.length}
                    </Text>
                    <Text>{limit ? "−" : "+"}</Text>
                  </Pressable>
                  {history.slice(0, limit).map(({ area, date }) => (
                    <View
                      key={area + date}
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: p.border,
                        paddingVertical: 10,
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <Text>{date.split("-").reverse().join(".")}</Text>
                      <Text style={{ color: p.lavender }}>
                        ✓ {labels[area]}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          labels[area] +
                          " " +
                          date.split("-").reverse().join(".") +
                          " tamamlanmasını geri al"
                        }
                        disabled={busy}
                        onPress={() =>
                          void change(area, {
                            action: "progress",
                            day: date,
                            done: false,
                          })
                        }
                        style={{
                          minHeight: 44,
                          justifyContent: "center",
                          paddingHorizontal: 8,
                        }}
                      >
                        <Text style={{ color: p.lavender, fontSize: 13 }}>
                          Geri al
                        </Text>
                      </Pressable>
                    </View>
                  ))}
                  {limit > 0 && history.length > limit && (
                    <Pressable
                      accessibilityRole="button"
                      style={{ minHeight: 44, justifyContent: "center" }}
                      onPress={() => showMore(limit + 12)}
                    >
                      <Text>Önceki günleri göster ›</Text>
                    </Pressable>
                  )}
                </View>
              )}
              {previous.map(({ area, date }) => (
                <View
                  key={area + date}
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: p.border,
                    paddingVertical: 9,
                  }}
                >
                  <Text style={{ fontWeight: "600", color: p.muted }}>
                    Önceki takip · {labels[area]} ·{" "}
                    {date.split("-").reverse().join(".")}
                  </Text>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={
                      labels[area] +
                      " " +
                      date.split("-").reverse().join(".") +
                      " tamamladım"
                    }
                    accessibilityState={{ checked: false }}
                    disabled={busy}
                    onPress={() =>
                      void change(area, {
                        action: "progress",
                        day: date,
                        done: true,
                      })
                    }
                    style={{ minHeight: 44, justifyContent: "center" }}
                  >
                    <Text style={{ color: p.lavender }}>
                      ☐ O gün tamamladım
                    </Text>
                  </Pressable>
                </View>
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
                  {saved[d.area] && d.date <= today && (
                    <Pressable
                      accessibilityRole="checkbox"
                      disabled={busy}
                      accessibilityState={{
                        checked: !!saved[d.area]?.completed?.includes(d.date),
                      }}
                      onPress={() =>
                        void change(d.area, {
                          action: "progress",
                          day: d.date,
                          done: !saved[d.area]?.completed?.includes(d.date),
                        })
                      }
                      style={{ minHeight: 44, justifyContent: "center" }}
                    >
                      <Text style={{ color: p.lavender }}>
                        {saved[d.area]?.completed?.includes(d.date)
                          ? "☑ Tamamlandı"
                          : "☐ Tamamladım"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </>
          )}
        </>
      )}
    </View>
  );
}
