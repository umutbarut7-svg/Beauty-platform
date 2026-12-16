"use client";
import { useState } from "react";
import { SemanticPilotPanel } from "./SemanticPilotPanel";
import {
  assistantPrompts,
  assistantCanAsk,
  assistantCanSubmitQuestion,
  createAssistantClient,
  allowedResultTool,
  businessGuidanceCards,
  businessOperationsResult,
  businessAssistantDestinationLabels,
  type BusinessAssistantDestination,
  marketplaceObservationView,
  professionalResultView,
  professionalTimelineView,
  professionalSources,
  type AssistantKind,
  type AssistantResponse,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  role: string;
  onOpen: (destination: BusinessAssistantDestination) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const date = (v: string) => new Date(v).toLocaleDateString("tr-TR");
function Result({
  kind,
  response,
  onOpen,
  busy,
}: {
  kind: AssistantKind;
  response: AssistantResponse;
  onOpen: Props["onOpen"];
  busy: boolean;
}) {
  const tool = allowedResultTool(kind, response);
  if (!tool)
    return <p>Bu ekranda doğrulanabilir ayrıntılı sonuç bulunmuyor.</p>;
  if (
    tool === "inventory.low_stock" ||
    tool === "financial.forecast_summary" ||
    tool === "financial.daily_close_status" ||
    tool === "growth.completed_booking_summary"
  ) {
    const result = businessOperationsResult(tool, response.result);
    if (!result) return <p>İşletme kayıtları doğrulanamadı.</p>;
    return (
      <>
        <h5>{result.title}</h5>
        {!result.rows.length && <p>{result.empty}</p>}
        {result.rows.map((row, index) => (
          <p key={index}>{row}</p>
        ))}
        {result.detail && <p>{result.detail}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpen(result.destination)}
        >
          {businessAssistantDestinationLabels[result.destination]}
        </button>
        {tool === "financial.forecast_summary" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpen("contribution")}
          >
            {businessAssistantDestinationLabels.contribution}
          </button>
        )}
      </>
    );
  }
  if (tool === "marketplace.demand" || tool === "marketplace.capacity") {
    const rows = marketplaceObservationView(response.result, tool);
    return (
      <>
        <h5>
          {tool === "marketplace.demand"
            ? "Hizmet talebi gözlemleri"
            : "Kapasite gözlemleri"}
        </h5>
        {!rows.length && <p>Gösterilebilir gözlem yok.</p>}
        {rows.map((x, i) => (
          <p key={i}>
            {date(x.observedAt)} ·{" "}
            {x.slots === undefined
              ? "Talep sinyali"
              : "Gözlemde boş kapasite: " + x.slots}
          </p>
        ))}
        <p>
          Geçmiş gözlemlerdir; güncel uygunluk veya doğrulanmış talep değildir.
        </p>
        {tool === "marketplace.capacity" &&
          rows.some((row) => (row.slots ?? 0) > 0) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpen("appointments")}
            >
              Güncel randevuları aç
            </button>
          )}
      </>
    );
  }
  if (tool === "professional_intelligence.context") {
    const view = professionalResultView(response.result);
    return (
      <>
        <h5>Mesleki beceri ve uzmanlık kayıtları</h5>
        {view.state !== "available" && <p>Yeterli veri yok.</p>}
        {view.skills.map((x, i) => (
          <p key={i}>
            Beceri · {x.evidenceCount} kanıt ·{" "}
            {x.verified ? "Kanıt durumu doğrulanmış" : "Doğrulanmamış"}
          </p>
        ))}
        {view.specializations.map((_, i) => (
          <p key={i}>Uzmanlık kaydı</p>
        ))}
        {view.truncated && <p>İlk 50 kayıt değerlendirildi.</p>}
        <p>Resmi yeterlilik veya lisans değildir.</p>
      </>
    );
  }
  if (tool === "professional_intelligence.timeline") {
    const rows = professionalTimelineView(response.result);
    return (
      <>
        <h5>Mesleki gelişim geçmişi</h5>
        {!rows?.length && <p>Gösterilebilir kayıt yok.</p>}
        {rows?.map((x, i) => (
          <p key={i}>
            Gelişim kaydı · {professionalSources[x.sourceType]} ·{" "}
            {date(x.occurredAt)}
          </p>
        ))}
      </>
    );
  }
  if (
    tool === "business_intelligence.insights" ||
    tool === "business_intelligence.opportunities" ||
    tool === "business_intelligence.recommendations"
  ) {
    const expected =
      tool === "business_intelligence.insights"
        ? "insight"
        : tool === "business_intelligence.opportunities"
          ? "opportunity"
          : "recommendation";
    const cards = businessGuidanceCards(response.result, expected);
    return (
      <>
        <h5>
          {expected === "insight"
            ? "İşletme analizleri"
            : expected === "opportunity"
              ? "Müşteri kazanım fırsatları"
              : "Büyüme önerileri"}
        </h5>
        {!cards.length && <p>Gösterilebilir analiz yok.</p>}
        {cards.map((x, i) => (
          <div key={i}>
            <h6>{x.title}</h6>
            <p>{x.guidance}</p>
            <p>{date(x.observedAt)}</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpen(x.destination)}
            >
              {businessAssistantDestinationLabels[x.destination]}
            </button>
          </div>
        ))}
        <p>
          Öneriler geçmiş işletme verisine dayanır. Karar vermeden önce güncel
          kasa ve randevu kayıtlarını kontrol edin.
        </p>
      </>
    );
  }
  return <p>Sonuç bu ekranda desteklenmiyor.</p>;
}
const questions = new Map([
  ["Gelirimi artır", "Gelirimi nasıl artırabilirim?"],
  ["Müşteri edinim özeti", "Son 30 günde ilk ve tekrar gelen müşteriler"],
  ["Müşteri kazanımı", "Yeni müşterilere nasıl ulaşabilirim?"],
  ["Gün sonu kasa kontrolü", "Kasa kapanışında fark var mı?"],
  ["Gelir ve gider tahmini", "Gelir ve giderlerim nasıl görünüyor?"],
  ["Düşük stoktaki ürünler", "Hangi ürünleri sipariş etmeliyim?"],
  ["Boş saat kapasite", "Hangi saatlerim boş?"],
  ["İşletme analizi", "İşletmem nasıl gidiyor?"],
  ["Hizmet talebi", "En çok hangi hizmetler talep ediliyor?"],
]);
function Panel({
  api,
  businessId,
  busy,
  run,
  onOpen,
  kind,
}: Props & { kind: AssistantKind }) {
  const [response, setResponse] = useState<AssistantResponse | null>(null),
    [failed, setFailed] = useState(false),
    [notice, setNotice] = useState("");
  const [last, setLast] = useState("");
  const blocked = !assistantCanSubmitQuestion(response);
  async function ask(prompt: string) {
    if (failed || blocked || !assistantPrompts[kind].includes(prompt)) return;
    try {
      setLast(questions.get(prompt) ?? prompt);
      const client = createAssistantClient(api, businessId);
      const active = assistantCanAsk(response) ? response : null;
      const session = active ?? (await client.start(kind));
      setResponse(session);
      if (!assistantCanAsk(session)) return;
      const answer = await client.ask(session.sessionId, prompt);
      if (answer.sessionId !== session.sessionId)
        throw new Error("Yanıt bu görüşmeye ait değil.");
      setResponse(answer);
      setNotice("");
    } catch (error) {
      setFailed(true);
      setNotice("Yanıt alınamadı. Sorunuz yeniden gönderilmedi.");
      throw error;
    }
  }
  return (
    <article className="oz-guide">
      <h4>
        {kind === "BUSINESS_GROWTH"
          ? "İşletme AI asistanı"
          : "Profesyonel AI asistanı"}
      </h4>
      <p>
        Bugün neyi inceleyelim? Bir soru seç. Yanıtı kayıtlarına göre
        hazırlayacağım. İşlem başlatmam.
      </p>
      {!blocked &&
        !failed &&
        assistantPrompts[kind].map((prompt) => (
          <button
            type="button"
            key={prompt}
            disabled={busy}
            onClick={() => void run(() => ask(prompt))}
          >
            {questions.get(prompt) ?? prompt}
          </button>
        ))}
      {last && <p className="oz-question">{last}</p>}
      {notice && <p role="alert">{notice}</p>}
      {response && !failed && (
        <div role="status">
          {response.pendingAction ? (
            <p>
              Onay gerekiyor; bu ekran onay vermez. Yeni oturum bekleyen işlemi
              iptal etmez.
            </p>
          ) : response.meta.capability === "NOT_AVAILABLE" ? (
            <p>Bu özellik şu anda kullanılamıyor.</p>
          ) : response.meta.noMatch || response.status === "NO_MATCH" ? (
            <p>Uygun sonuç bulunamadı.</p>
          ) : response.status === "NEEDS_INFORMATION" ? (
            <p>
              {["customerId", "professionalId"].includes(
                response.question?.field ?? "",
              )
                ? "Hesabınıza bağlı tekil aktif profil bulunamadı. Profil bağlantınızı kontrol edin."
                : "Ek bilgi gerekiyor; bu ekranda desteklenen seçeneklerden birini seçin."}
            </p>
          ) : response.status === "COMPLETED" ? (
            <Result
              kind={kind}
              response={response}
              onOpen={onOpen}
              busy={busy}
            />
          ) : (
            <p>
              Oturum durumu:{" "}
              {response.status === "FAILED"
                ? "Başarısız"
                : response.status === "CANCELLED"
                  ? "İptal edildi"
                  : "Açık"}
            </p>
          )}
        </div>
      )}
      {(blocked || failed) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setResponse(null);
            setFailed(false);
            setNotice("");
          }}
        >
          Yeni soru başlat
        </button>
      )}
    </article>
  );
}
export function BusinessAssistants(props: Props) {
  const manager = ["BUSINESS_OWNER", "BUSINESS_ADMIN"].includes(props.role);
  if (!manager && props.role !== "STAFF") return null;
  return (
    <section aria-label="ORZELL AI asistanları">
      <h3 id="business-assistants" tabIndex={-1}>
        ORZELL AI asistanları
      </h3>
      {manager && (
        <Panel
          key={props.businessId + ":business"}
          {...props}
          kind="BUSINESS_GROWTH"
        />
      )}
      {manager && (
        <SemanticPilotPanel key={props.businessId + ":semantic"} {...props} />
      )}
      <Panel
        key={props.businessId + ":professional"}
        {...props}
        kind="PROFESSIONAL_COPILOT"
      />
    </section>
  );
}
