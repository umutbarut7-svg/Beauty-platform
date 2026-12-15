"use client";
import { useState } from "react";
import {
  businessSchedule as s,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  canManage: boolean;
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const dayLabels = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
];
const typeLabels = {
  BREAK: "Mola",
  TIME_OFF: "İzin",
  BLOCKED: "Kapalı saat",
  OTHER: "Diğer",
};
export function BusinessSchedule({
  canManage,
  api,
  businessId,
  timezone,
  busy,
  run,
}: Props) {
  const [staff, setStaff] = useState<
      Awaited<ReturnType<typeof s.listScheduleStaff>>
    >([]),
    [selected, setSelected] = useState("");
  const [snapshot, setSnapshot] = useState<s.Schedule | null>(null),
    [hours, setHours] = useState<s.Hour[] | null>(null),
    [off, setOff] = useState<s.TimeOffDraft | null>(null),
    [offId, setOffId] = useState<string | undefined>(undefined),
    [notice, setNotice] = useState("");
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  function clear() {
    setSnapshot(null);
    setHours(null);
    setOff(null);
    setOffId(undefined);
  }
  function change(i: number, patch: Partial<s.Hour>) {
    setHours(
      (current) =>
        current?.map((h, j) => (i === j ? { ...h, ...patch } : h)) ?? null,
    );
  }
  async function mutate(fn: () => Promise<s.Schedule>) {
    clear();
    setNotice("Sonuç doğrulanana kadar personel planını yeniden yükleyin.");
    setSnapshot(await fn());
    setNotice("Personel planı kaydedildi.");
  }
  return (
    <section aria-label="Personel çalışma planı">
      <h3 id="business-hours" tabIndex={-1}>
        Personel çalışma saatleri ve izinler
      </h3>
      <p>
        İşletme yerel saat dilimi: {timezone}. Mevcut randevularla çakışan
        değişiklikler engellenir.
      </p>
      {notice && <p role="status">{notice}</p>}
      {btn("Personelleri yükle", async () => {
        clear();
        setSelected("");
        setStaff([]);
        const options = await s.listScheduleStaff(api, businessId);
        setStaff(options);
        setNotice(
          options.length ? "" : "Çalışma planı görüntülenebilen personel yok.",
        );
        if (options.length === 1 && options[0]) {
          setSelected(options[0].id);
          setSnapshot(
            await s.readSchedule(api, businessId, options[0].id, timezone),
          );
        }
      })}
      {!!staff.length && (
        <label>
          Personel
          <select
            value={selected}
            disabled={busy}
            onChange={(e) => {
              clear();
              const id = e.target.value;
              setSelected(id);
              if (id)
                void run(async () =>
                  setSnapshot(
                    await s.readSchedule(api, businessId, id, timezone),
                  ),
                );
            }}
          >
            <option value="">Seçin</option>
            {staff.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected &&
        btn("Çalışma planını yenile", async () => {
          clear();
          setSnapshot(
            await s.readSchedule(api, businessId, selected, timezone),
          );
        })}
      {snapshot && (
        <>
          <h4>Haftalık çalışma saatleri</h4>
          {snapshot.legacyHours && (
            <p>
              Eski üyelik saatleri mevcut. Bu kayıtların taşınması tamamlanmadan
              haftalık plan değiştirilemez.
            </p>
          )}
          {snapshot.hours.map((h) => (
            <p key={h.id}>
              {dayLabels[s.days.indexOf(h.dayOfWeek)]} · {h.startTime}–
              {h.endTime} · {h.isActive ? "Aktif" : "Pasif"}
              {h.legacy ? " · Eski üyelik" : ""}
            </p>
          ))}
          {canManage && !hours && !snapshot.legacyHours && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOff(null);
                setHours(
                  snapshot.hours.map(
                    ({ dayOfWeek, startTime, endTime, isActive }) => ({
                      dayOfWeek,
                      startTime,
                      endTime,
                      isActive,
                    }),
                  ),
                );
              }}
            >
              Haftalık saatleri düzenle
            </button>
          )}
          {canManage && hours && (
            <article>
              {hours.map((h, i) => (
                <div key={i}>
                  <label>
                    Gün
                    <select
                      disabled={busy}
                      value={h.dayOfWeek}
                      onChange={(e) =>
                        change(i, {
                          dayOfWeek: e.target.value as s.Hour["dayOfWeek"],
                        })
                      }
                    >
                      {s.days.map((d, j) => (
                        <option value={d} key={d}>
                          {dayLabels[j]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Başlangıç
                    <input
                      type="time"
                      disabled={busy}
                      value={h.startTime}
                      onChange={(e) => change(i, { startTime: e.target.value })}
                    />
                  </label>
                  <label>
                    Bitiş
                    <input
                      type="time"
                      disabled={busy}
                      value={h.endTime}
                      onChange={(e) => change(i, { endTime: e.target.value })}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={h.isActive}
                      onChange={(e) =>
                        change(i, { isActive: e.target.checked })
                      }
                    />
                    Aktif
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setHours(hours.filter((_, j) => j !== i))}
                  >
                    Aralığı kaldır
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={busy || hours.length >= 35}
                onClick={() =>
                  setHours([
                    ...hours,
                    {
                      dayOfWeek: "MONDAY",
                      startTime: "09:00",
                      endTime: "18:00",
                      isActive: true,
                    },
                  ])
                }
              >
                Çalışma aralığı ekle
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setHours(null)}
              >
                Vazgeç
              </button>
              {btn("Haftalık planı onayla", async () => {
                s.validateHours(hours);
                if (
                  window.confirm(
                    "Haftalık çalışma planının tamamı değiştirilsin mi?",
                  )
                )
                  await mutate(() =>
                    s.writeHours(api, businessId, snapshot, hours),
                  );
              })}
            </article>
          )}
          <h4>Mola ve izinler</h4>
          {!snapshot.timeOff.length && (
            <p>Yaklaşan mola veya izin bulunamadı.</p>
          )}
          {snapshot.timeOff.map((o) => (
            <article key={o.id}>
              <p>
                {typeLabels[o.type]} ·{" "}
                {s.displayLocal(o.startsAt, timezone).replace("T", " ")} –{" "}
                {s.displayLocal(o.endsAt, timezone).replace("T", " ")}
                {o.reason ? " · " + o.reason : ""}
              </p>
              {canManage &&
                !o.legacy &&
                Date.parse(o.startsAt) > Date.now() && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setHours(null);
                        setOffId(o.id);
                        setOff({
                          startsAt: s.displayLocal(o.startsAt, timezone),
                          endsAt: s.displayLocal(o.endsAt, timezone),
                          type: o.type,
                          reason: o.reason ?? "",
                        });
                      }}
                    >
                      Düzenle
                    </button>
                    {btn("İzni kaldır", async () => {
                      if (
                        window.confirm(
                          "Bu izin veya mola kaldırılarak saatler yeniden rezervasyona açılabilir. Onaylıyor musunuz?",
                        )
                      )
                        await mutate(() =>
                          s.removeTimeOff(api, businessId, snapshot, o.id),
                        );
                    })}
                  </>
                )}
            </article>
          ))}
          {canManage && !off && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setHours(null);
                setOffId(undefined);
                setOff({
                  startsAt: "",
                  endsAt: "",
                  type: "TIME_OFF",
                  reason: "",
                });
              }}
            >
              Mola veya izin ekle
            </button>
          )}
          {canManage && off && (
            <article>
              <label>
                Tür
                <select
                  disabled={busy}
                  value={off.type}
                  onChange={(e) =>
                    setOff({
                      ...off,
                      type: e.target.value as s.TimeOffDraft["type"],
                    })
                  }
                >
                  {s.offTypes.map((t) => (
                    <option key={t} value={t}>
                      {typeLabels[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Başlangıç
                <input
                  type="datetime-local"
                  disabled={busy}
                  value={off.startsAt}
                  onChange={(e) => setOff({ ...off, startsAt: e.target.value })}
                />
              </label>
              <label>
                Bitiş
                <input
                  type="datetime-local"
                  disabled={busy}
                  value={off.endsAt}
                  onChange={(e) => setOff({ ...off, endsAt: e.target.value })}
                />
              </label>
              <label>
                Açıklama
                <textarea
                  maxLength={500}
                  disabled={busy}
                  value={off.reason}
                  onChange={(e) => setOff({ ...off, reason: e.target.value })}
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOff(null)}
              >
                Vazgeç
              </button>
              {btn("Mola veya izni onayla", async () => {
                s.localTime(off.startsAt, timezone);
                s.localTime(off.endsAt, timezone);
                if (window.confirm("Personel izin planı değiştirilsin mi?"))
                  await mutate(() =>
                    s.writeTimeOff(api, businessId, snapshot, off, offId),
                  );
              })}
            </article>
          )}
        </>
      )}
    </section>
  );
}
