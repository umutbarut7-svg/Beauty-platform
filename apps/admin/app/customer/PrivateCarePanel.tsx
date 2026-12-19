"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeWindow,
  privateCare as care,
  readSelfSession,
  scheduleVisualExpiry,
  todayIso,
  type MvpApiClient,
  type VisualArea,
} from "@beauty-platform/types";
export type CareSuggestion = {
  area: VisualArea;
  step: string;
  expiresAt: string;
  sessionId: string;
  attempts: number;
};
const labels = { hair: "Saç", skin: "Cilt", nail: "Tırnak" };
const frequency = [
  [0, "Bir kez"],
  [1, "Günlük"],
  [7, "Haftalık"],
  [14, "2 haftada bir"],
  [28, "4 haftada bir"],
  [-1, "Aylık"],
] as const;
export function PrivateCarePanel({
  api,
  busy,
  run,
  suggestion,
  onDismissSuggestion,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  suggestion?: CareSuggestion;
  onDismissSuggestion: () => void;
}) {
  const [plans, setPlans] = useState<care.Plans>();
  const [editing, setEditing] = useState<{
    area: care.Area;
    draft: care.Plan;
    source?: CareSuggestion;
  }>();
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");
  const [historyLimit, setHistoryLimit] = useState(6);
  const epoch = useRef(0);
  const today = todayIso();
  function clear() {
    epoch.current++;
    setPlans(undefined);
    setEditing(undefined);
    setAccepted(false);
    setMessage("");
    setHistoryLimit(6);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    return () => {
      epoch.current++;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  useEffect(() => {
    if (!editing?.source) return;
    return scheduleVisualExpiry(editing.source.expiresAt, () => {
      setEditing(undefined);
      setAccepted(false);
      setMessage("Kaynak raporun süresi doldu. Yeni bakım taslağı açın.");
    });
  }, [editing?.source]);
  const current = (token: number) =>
    epoch.current === token && !document.hidden;
  async function load() {
    clear();
    const token = epoch.current;
    try {
      const next = await care.readCarePlans(api);
      if (current(token)) setPlans(next);
    } catch (error) {
      if (current(token))
        setMessage(
          "Takvim doğrulanamadı. Değişiklikten önce yeniden yükleyin.",
        );
      throw error;
    }
  }
  async function verifySuggestion(source: CareSuggestion, token: number) {
    const report = await readSelfSession(
      api,
      source.area,
      { id: source.sessionId, expiresAt: source.expiresAt },
      () => current(token),
    );
    if (
      !report ||
      report.status !== "PLAN" ||
      report.attempts !== source.attempts ||
      !report.output?.steps.includes(source.step) ||
      !current(token)
    )
      throw new Error("Kaynak bakım önerisi artık doğrulanamıyor.");
  }
  function edit(area: care.Area, source?: CareSuggestion) {
    if (
      !plans ||
      (source && (!activeWindow(source.expiresAt) || source.step.length > 220))
    )
      return;
    setEditing({
      area,
      draft: {
        ...(plans[area] ?? { goal: "", step: "", date: today, interval: 0 }),
        ...(source ? { step: source.step } : {}),
      },
      source,
    });
    setAccepted(false);
    setMessage("");
  }
  function change<K extends keyof care.Plan>(key: K, value: care.Plan[K]) {
    setEditing((old) =>
      old ? { ...old, draft: { ...old.draft, [key]: value } } : old,
    );
    setMessage("");
  }
  async function mutate(action: () => Promise<care.Plans>, success: string) {
    clear();
    onDismissSuggestion();
    const token = epoch.current;
    try {
      const next = await action();
      if (current(token)) {
        setPlans(next);
        setMessage(success);
      }
    } catch (error) {
      if (current(token))
        setMessage(
          "Sonuç doğrulanamadı. Yeni kayıt göndermeden takvimi yenileyin.",
        );
      throw error;
    }
  }
  const old = editing && plans?.[editing.area];
  const reuse = care.validCareConsent(old);
  const dates = plans ? care.careDates(plans, "all", today) : [];
  const previous = plans ? care.previousCareDates(plans, "all", today) : [];
  const history = plans ? care.careHistory(plans, "all", today) : [];
  const proposal =
    suggestion &&
    activeWindow(suggestion.expiresAt) &&
    suggestion.step.length <= 220
      ? suggestion
      : undefined;
  return (
    <section
      id="private-care-calendar"
      tabIndex={-1}
      aria-label="Kişisel bakım takvimim"
      className="customer-visual-analysis"
    >
      <h3>Bakım takvimim</h3>
      <p>
        Saç, cilt ve tırnak bakım hedeflerini hesabında sakla; tamamladığın
        adımları takip et. Fotoğraf veya sağlık bilgisi paylaşılmaz.
      </p>
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        {plans ? "Takvimi yenile" : "Takvimi göster"}
      </button>
      {message && <p role="status">{message}</p>}
      {proposal && !editing && (
        <article className="passport-visit-card">
          <strong>Rapordan seçtiğin bakım önerisi</strong>
          <p>{proposal.step}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const token = ++epoch.current;
                try {
                  await verifySuggestion(proposal, token);
                  if (!plans) {
                    const next = await care.readCarePlans(api);
                    if (!current(token) || !activeWindow(proposal.expiresAt))
                      return;
                    setPlans(next);
                    const area = proposal.area.toLowerCase() as care.Area;
                    setEditing({
                      area,
                      source: proposal,
                      draft: {
                        ...(next[area] ?? {
                          goal: "",
                          step: "",
                          date: today,
                          interval: 0,
                        }),
                        step: proposal.step,
                      },
                    });
                    setAccepted(false);
                  } else
                    edit(proposal.area.toLowerCase() as care.Area, proposal);
                } catch {
                  if (current(token)) {
                    onDismissSuggestion();
                    setMessage(
                      "Kaynak bakım önerisi doğrulanamadı. Raporu yeniden açın.",
                    );
                  }
                }
              })
            }
          >
            Bakım taslağına aktar
          </button>
          <button type="button" disabled={busy} onClick={onDismissSuggestion}>
            Vazgeç
          </button>
        </article>
      )}
      {plans && editing && (
        <article className="passport-visit-card">
          <h4>{labels[editing.area]} bakım planı</h4>
          <label>
            Bakım hedefim
            <input
              value={editing.draft.goal}
              maxLength={120}
              disabled={busy}
              onChange={(e) => change("goal", e.target.value)}
            />
          </label>
          <label>
            Planladığım adım
            <textarea
              value={editing.draft.step}
              maxLength={220}
              disabled={busy}
              onChange={(e) => change("step", e.target.value)}
            />
          </label>
          <label>
            Takip tarihi
            <input
              type="date"
              value={editing.draft.date}
              disabled={busy}
              onChange={(e) => change("date", e.target.value)}
            />
          </label>
          <label>
            Sıklık
            <select
              value={editing.draft.interval}
              disabled={busy}
              onChange={(e) =>
                change(
                  "interval",
                  Number(e.target.value) as care.Plan["interval"],
                )
              }
            >
              {frequency.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!editing.draft.remind}
              disabled={busy}
              onChange={(e) => change("remind", e.target.checked)}
            />
            Bugünkü adımı bu takvimde hatırlat
          </label>
          {reuse ? (
            <p>Bu alan için geçerli bakım programı iznin korunuyor.</p>
          ) : (
            <label>
              <input
                type="checkbox"
                checked={accepted}
                disabled={busy}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              Bu bakım hedefi, adımı, tarihleri ve tamamlanma geçmişini silene
              kadar hesabımda saklamaya izin veriyorum.
            </label>
          )}
          <button
            type="button"
            disabled={busy || (!reuse && !accepted)}
            onClick={() =>
              void run(async () => {
                if (
                  !editing ||
                  (editing.source && !activeWindow(editing.source.expiresAt))
                )
                  return;
                const { area, draft } = editing;
                if (editing.source) {
                  const token = ++epoch.current;
                  try {
                    await verifySuggestion(editing.source, token);
                    if (!current(token)) return;
                  } catch {
                    if (current(token)) {
                      setEditing(undefined);
                      setAccepted(false);
                      onDismissSuggestion();
                      setMessage(
                        "Kaynak rapor veya izin artık geçerli değil. Plan kaydedilmedi.",
                      );
                    }
                    return;
                  }
                }
                const prior = plans[area];
                const problem = care.planError(
                  draft,
                  prior?.date === draft.date ? draft.date : today,
                );
                if (problem) {
                  setMessage(problem);
                  return;
                }
                await mutate(
                  () => care.saveCarePlan(api, area, prior, draft, accepted),
                  "Bakım planın hesabına kaydedildi.",
                );
              })
            }
          >
            Pasaportuma kaydet
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setEditing(undefined);
              setAccepted(false);
              onDismissSuggestion();
            }}
          >
            Vazgeç
          </button>
        </article>
      )}
      {plans && !editing && (
        <>
          {care.areas.map((area) => (
            <article className="passport-visit-card" key={area}>
              <strong>{labels[area]}</strong>
              {plans[area] && (
                <>
                  <p>{plans[area]!.goal}</p>
                  <p>
                    {plans[area]!.step} · {plans[area]!.completed?.length ?? 0}{" "}
                    tamamlanan adım
                  </p>
                </>
              )}
              <button type="button" disabled={busy} onClick={() => edit(area)}>
                {plans[area] ? "Planı düzenle" : "Plan ekle"}
              </button>
              {plans[area] && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const prior = plans[area];
                      if (
                        prior &&
                        window.confirm(
                          "Bu alanın bakım programı ve tamamlanma geçmişi silinsin, bakım izni geri çekilsin mi?",
                        )
                      )
                        await mutate(
                          () => care.removeCarePlan(api, area, prior),
                          "Bakım programı ve tamamlanma geçmişi kaldırıldı.",
                        );
                    })
                  }
                >
                  Planı kaldır
                </button>
              )}
            </article>
          ))}
          {dates.length + previous.length > 0 && (
            <section aria-label="Planlanan bakım adımları">
              <h4>Bakım adımları</h4>
              {[...previous, ...dates]
                .sort((a, b) => a.date.localeCompare(b.date))
                .map(({ area, date }) => {
                  const plan = plans[area]!;
                  const done = plan.completed?.includes(date);
                  return (
                    <article
                      key={area + ":" + date}
                      className="passport-visit-card"
                    >
                      <strong>
                        {labels[area]} · {date}
                      </strong>
                      <p>
                        {plan.step}
                        {done
                          ? " · Tamamlandı"
                          : date === today && plan.remind
                            ? " · Bugün"
                            : ""}
                      </p>
                      {date <= today && !done && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              mutate(
                                () =>
                                  care.changeCareCompletion(
                                    api,
                                    area,
                                    plan,
                                    date,
                                    true,
                                  ),
                                "Bakım adımı tamamlandı.",
                              ),
                            )
                          }
                        >
                          Tamamladım
                        </button>
                      )}
                    </article>
                  );
                })}
            </section>
          )}
          {history.length > 0 && (
            <section aria-label="Tamamlanan bakım adımları">
              <h4>Tamamlanan adımlar · {history.length}</h4>
              {history.slice(0, historyLimit).map(({ area, date }) => (
                <article
                  key={area + ":" + date}
                  className="passport-visit-card"
                >
                  <p>
                    {labels[area]} · {date}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        mutate(
                          () =>
                            care.changeCareCompletion(
                              api,
                              area,
                              plans[area]!,
                              date,
                              false,
                            ),
                          "Tamamlanma kaydı kaldırıldı.",
                        ),
                      )
                    }
                  >
                    İşareti kaldır
                  </button>
                </article>
              ))}
              {history.length > historyLimit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setHistoryLimit(historyLimit + 12)}
                >
                  Daha eski adımları göster
                </button>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
