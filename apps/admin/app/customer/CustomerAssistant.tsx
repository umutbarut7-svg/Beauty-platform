"use client";
import { useState } from "react";
import {
  customerAssistant as a,
  assistantCanAsk,
  assistantCanSubmitQuestion,
  askAssistantServiceMatch,
  assistantServiceMatches,
  allowedResultTool,
  sharedBookingEnabled,
  passportServiceName,
  type PassportEntry,
  type OrzellShareTarget,
  type AssistantResponse,
  type MvpApiClient,
  type PublishedShareService,
  type customerPanel,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  actorId: string;
  bookings: readonly customerPanel.OwnBooking[];
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  bookingSetting?: string;
  discoveryEnabled?: boolean;
  onBook: (target: OrzellShareTarget) => Promise<void>;
  entry?: CustomerAssistantEntry;
  passport: readonly PassportEntry[];
};
export type CustomerAssistantEntry = {
  choices: a.BusinessChoice[];
  businessId: string;
  revision: number;
};
export function CustomerAssistant({
  api,
  actorId,
  bookings,
  busy,
  run,
  bookingSetting,
  discoveryEnabled = false,
  onBook,
  entry,
  passport,
}: Props) {
  const [choices, setChoices] = useState<a.BusinessChoice[] | null>(
      entry?.choices ?? null,
    ),
    [businessId, setBusinessId] = useState(entry?.businessId ?? "");
  const [response, setResponse] = useState<AssistantResponse | null>(null),
    [question, setQuestion] = useState<a.Question | null>(null),
    [failed, setFailed] = useState(false);
  const [publication, setPublication] = useState<PublishedShareService | null>(
      null,
    ),
    [evaluatedAt, setEvaluatedAt] = useState(0);
  const [serviceInput, setServiceInput] = useState("");
  const [searchRequest, setSearchRequest] = useState("");
  const selected = choices?.find((x) => x.businessId === businessId);
  const blocked = failed || !assistantCanSubmitQuestion(response);
  function reset() {
    setResponse(null);
    setQuestion(null);
    setSearchRequest("");
    setServiceInput("");
    setFailed(false);
    setPublication(null);
    setEvaluatedAt(0);
  }
  async function refresh() {
    reset();
    setBusinessId("");
    setChoices(null);
    const connected = await a.readChoices(api, actorId);
    setChoices(connected);
    if (connected.length === 1) setBusinessId(connected[0]!.businessId);
  }
  async function ask(q: a.Question) {
    if (!selected || blocked) return;
    const prior = assistantCanAsk(response) ? response : null;
    setResponse(null);
    setQuestion(q);
    setSearchRequest("");
    setPublication(null);
    setEvaluatedAt(0);
    try {
      const next = await a.ask(api, selected.businessId, q, prior);
      setResponse(next);
      setEvaluatedAt(Date.now());
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }
  async function search() {
    if (!selected || blocked || !discoveryEnabled) return;
    const request = `Hizmet bul: ${serviceInput.trim()}`;
    try {
      const next = await askAssistantServiceMatch(
        api,
        selected.businessId,
        request,
        assistantCanAsk(response) ? response : null,
      );
      setResponse(next);
      setQuestion(null);
      setPublication(null);
      setSearchRequest(request);
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }

  const discovery =
    response &&
    searchRequest &&
    !failed &&
    allowedResultTool("CUSTOMER_BEAUTY", response) === "discovery.search"
      ? assistantServiceMatches(response.result, searchRequest)
      : null;
  const result =
    response && question && !failed
      ? a.view(response, question, evaluatedAt)
      : null;
  const date = (v: string) =>
    new Date(v).toLocaleDateString("tr-TR", {
      timeZone: selected?.timezone ?? "UTC",
    });
  return (
    <section aria-label="Kişisel bakım asistanı">
      <h2 id="bakim-asistani" tabIndex={-1}>
        ORZELL kişisel bakım asistanı
      </h2>
      <p>
        Hesabınıza bağlı işletme kayıtlarından bilgi verir. Genel sohbet, tıbbi
        değerlendirme, otomatik randevu veya ücretli AI çağrısı değildir.
      </p>
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>
        Bağlı işletmelerimi yükle
      </button>
      {choices &&
        (!choices.length ? (
          <p>
            Hesabınıza bağlı tekil aktif ve herkese açık işletme profili
            bulunamadı.
          </p>
        ) : choices.length > 1 ? (
          <label>
            İşletme
            <select
              disabled={busy}
              value={businessId}
              onChange={(e) => {
                reset();
                setBusinessId(e.target.value);
              }}
            >
              <option value="">Seçin</option>
              {choices.map((x) => (
                <option key={x.businessId} value={x.businessId}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        ) : null)}
      {selected && (
        <>
          <p>
            {selected.name} · Yalnızca bu işletmedeki kendi kayıtlarınız
            kullanılır.
          </p>
          {!blocked &&
            (Object.keys(a.questions) as a.Question[]).map((q) => (
              <button
                type="button"
                key={q}
                disabled={busy}
                onClick={() => void run(() => ask(q))}
              >
                {q}
              </button>
            ))}
          {discoveryEnabled && !blocked && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(search);
              }}
            >
              <label>
                Asistanla hizmet bul
                <input
                  type="search"
                  value={serviceInput}
                  onChange={(event) => setServiceInput(event.target.value)}
                  minLength={2}
                  maxLength={120}
                  required
                  disabled={busy}
                />
              </label>
              <button
                type="submit"
                disabled={busy || serviceInput.trim().length < 2}
              >
                Hizmet ara
              </button>
            </form>
          )}
          {failed && (
            <p role="alert">İstek doğrulanamadı. Otomatik tekrar yapılmadı.</p>
          )}
          {response && !failed && (
            <div role="status">
              {response.pendingAction ? (
                <p>
                  Bu ekran işlem onaylamaz. Yeni soru bekleyen işlemi iptal
                  etmez.
                </p>
              ) : response.meta.capability === "NOT_AVAILABLE" ? (
                <p>Bu özellik şu anda kullanılamıyor.</p>
              ) : response.meta.noMatch || response.status === "NO_MATCH" ? (
                <p>Uygun sonuç bulunamadı.</p>
              ) : response.status === "NEEDS_INFORMATION" ? (
                <p>
                  Hesabınıza bağlı profil veya gerekli bilgi doğrulanamadı.
                  İşletme bağlantınızı kontrol edin; kimlik numarası
                  paylaşmayın.
                </p>
              ) : response.status === "COMPLETED" && result ? (
                <>
                  {result.kind === "preferences" && (
                    <>
                      <h3>Bakım tercihlerim</h3>
                      {result.state !== "available" && (
                        <p>Yeterli tercih bilgisi yok.</p>
                      )}
                      {result.preferences.map((x, i) => (
                        <p key={i}>
                          {x.value} ·{" "}
                          {x.certainty === "SUPPORTED"
                            ? "Verilerle desteklenen tercih"
                            : "Olası tercih"}
                        </p>
                      ))}
                      <p>
                        Tercihler kesin sonuç veya tıbbi değerlendirme değildir.
                      </p>
                    </>
                  )}
                  {result.kind === "history" && (
                    <>
                      <h3>Tamamlanan hizmetler</h3>
                      {result.state === "empty" && (
                        <p>Tamamlanmış hizmet kaydı yok.</p>
                      )}
                      {result.state === "unavailable" && (
                        <p>Hizmet geçmişi doğrulanamadı.</p>
                      )}
                      {result.items.map((x) => {
                        const own = bookings.find(
                          (b) =>
                            b.id === x.appointmentId &&
                            b.businessId === selected.businessId &&
                            b.status === "COMPLETED" &&
                            Date.parse(b.startsAt) === Date.parse(x.startsAt),
                        );
                        return (
                          <p key={x.appointmentId}>
                            {own?.serviceName ??
                              passportServiceName(
                                passport,
                                selected.businessId,
                                x.appointmentId,
                                x.startsAt,
                              ) ??
                              "Tamamlanan hizmet"}{" "}
                            · {date(x.startsAt)}
                          </p>
                        );
                      })}
                      <p>
                        Hizmet geçmişi doğrulanmış sonuç veya ödeme kaydı
                        değildir. Hizmet adları kişisel randevularınız veya
                        Beauty Passport kaydınızla eşleştiğinde gösterilir.
                      </p>
                    </>
                  )}
                  {result.kind === "suggestions" && (
                    <>
                      <h3>Geçmiş hizmetlere dayalı öneri</h3>
                      {!result.items.length && <p>Güncel öneri bulunamadı.</p>}
                      {result.items.map((x) =>
                        x.kind === "maintenance" ? (
                          <p key="maintenance">
                            {date(x.windowStart)} – {date(x.windowEnd)}
                          </p>
                        ) : (
                          <p key="service">
                            Bir hizmet önerisi mevcut.{" "}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  setPublication(null);
                                  if (Date.parse(x.expiresAt) <= Date.now())
                                    throw new Error("Suggestion expired");
                                  setPublication(
                                    await a.readSuggestedService(
                                      api,
                                      selected.businessId,
                                      x.serviceId,
                                    ),
                                  );
                                })
                              }
                            >
                              Güncel hizmeti doğrula
                            </button>
                          </p>
                        ),
                      )}
                      <p>
                        Öneriler zorunlu bakım, tıbbi tavsiye veya kesin sonuç
                        değildir.
                      </p>
                    </>
                  )}
                  {result.kind === "unavailable" && (
                    <p>Doğrulanabilir sonuç bulunmuyor.</p>
                  )}
                </>
              ) : discovery ? (
                <div>
                  <h3>Eşleşen hizmetler</h3>
                  {discovery.items.map((match) => (
                    <article key={match.businessId}>
                      <h4>{match.name}</h4>
                      {match.services.map((service) => {
                        const target = {
                          businessId: match.businessId,
                          serviceId: service.id,
                        };
                        return (
                          <p key={service.id}>
                            {service.name} · {service.price} {service.currency}
                            {sharedBookingEnabled(bookingSetting, target) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void run(async () => {
                                    await onBook(target);
                                    document
                                      .getElementById("yeni-randevu")
                                      ?.scrollIntoView();
                                  })
                                }
                              >
                                Randevu seçenekleri
                              </button>
                            )}
                          </p>
                        );
                      })}
                    </article>
                  ))}
                </div>
              ) : (
                <p>Doğrulanabilir sonuç bulunamadı.</p>
              )}
            </div>
          )}
          {publication &&
            result?.kind === "suggestions" &&
            result.items.some(
              (x) =>
                x.kind === "service" &&
                x.serviceId === publication.service.id &&
                Date.parse(x.expiresAt) > Date.now(),
            ) && (
              <article>
                <h3>{publication.service.name}</h3>
                {publication.professionals.map((p) => (
                  <p key={p.id}>
                    {p.displayName} · {p.price} {publication.service.currency} ·{" "}
                    {p.durationMinutes} dakika{" "}
                    {publication.locations.length > 0 &&
                      sharedBookingEnabled(bookingSetting, {
                        businessId: publication.business.id,
                        serviceId: publication.service.id,
                      }) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              if (
                                !result.items.some(
                                  (item) =>
                                    item.kind === "service" &&
                                    item.serviceId === publication.service.id &&
                                    Date.parse(item.expiresAt) > Date.now(),
                                )
                              ) {
                                setPublication(null);
                                return;
                              }
                              await onBook({
                                businessId: publication.business.id,
                                serviceId: publication.service.id,
                                professionalId: p.id,
                              });
                              document
                                .getElementById("yeni-randevu")
                                ?.scrollIntoView();
                            })
                          }
                        >
                          Randevu seçenekleri
                        </button>
                      )}
                  </p>
                ))}
                <p>
                  Güncel katalog bilgisi. Müsaitlik rezervasyon ekranında
                  yeniden kontrol edilir.
                </p>
              </article>
            )}
          {blocked && (
            <button type="button" disabled={busy} onClick={reset}>
              Yeni soru başlat
            </button>
          )}
        </>
      )}
    </section>
  );
}
