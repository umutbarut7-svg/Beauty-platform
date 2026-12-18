"use client";
import { useState, useRef } from "react";
import {
  cashRecovery as r,
  financialCash as c,
  ApiError,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (n: string, currency: string) =>
  currency === "TRY"
    ? formatMinorUnits(n, currency)
    : n + " " + currency + " (alt birim)";
const describe = (command: r.RecoveryCommand) =>
  command.kind === "open"
    ? "Kasa açılışı · " + money(command.amountMinor, "TRY")
    : command.kind === "close"
      ? "Kasa kapanış sayımı · " +
        money(command.countedMinor, "TRY") +
        " · " +
        command.varianceReason
      : (command.direction === "IN" ? "Nakit giriş" : "Nakit çıkış") +
        " · " +
        money(command.amountMinor, "TRY") +
        " · " +
        command.reason;
export function BusinessCashDesk({
  api,
  businessId,
  actorId,
  busy,
  run,
}: Props) {
  const [data, setData] = useState<c.CashSnapshot | null>(null);
  const [journal, setJournal] = useState<Awaited<
    ReturnType<typeof r.readCashRecovery>
  > | null>(null);
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof c.readCashMovements>
  > | null>(null);
  const [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [moveAmount, setMoveAmount] = useState(""),
    [moveReason, setMoveReason] = useState(""),
    [direction, setDirection] = useState<"IN" | "OUT">("IN");
  const [draft, setDraft] = useState<{
      requestId: string;
      command: r.RecoveryCommand;
    } | null>(null),
    [notice, setNotice] = useState("");
  const writing = useRef(false);
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  async function load() {
    setJournal(null);
    setHistory(null);
    setDraft(null);
    setData(null);
    setNotice("Kurtarma kaydı doğrulanana kadar yazma kapalı.");
    setData(await c.readCashDesk(api, businessId));
    setJournal(await r.readCashRecovery(api, businessId, actorId));
    setAmount("");
    setReason("");
    setMoveAmount("");
    setMoveReason("");
    setNotice("");
  }
  const pendingOpening = r.reviewPreparedOpening(
    data,
    journal?.pending ?? null,
  );
  const openingReview = c.openingCountReview(data, amount);
  const writable =
    !!data &&
    data.currency === "TRY" &&
    !!journal &&
    !journal.pending &&
    !journal.blockedByOtherDomain;
  function build(movement: boolean) {
    if (!writable || !data || draft) return;
    try {
      let command: r.RecoveryCommand;
      if (movement) {
        if (!data.current) throw new Error("Açık kasa gerekli.");
        const amountMinor = c.tryMinor(moveAmount, true),
          why = moveReason.trim();
        if (!why || why.length > 500)
          throw new Error("Hareket nedenini yazın.");
        if (
          direction === "OUT" &&
          BigInt(amountMinor) > BigInt(data.current.expectedClosingMinor)
        )
          throw new Error("Çıkış beklenen nakdi aşamaz.");
        command = {
          kind: "movement",
          shiftId: data.current.id,
          direction,
          amountMinor,
          reason: why,
        };
      } else {
        const countedMinor = c.tryMinor(amount),
          why = reason.trim();
        if (
          why.length > 500 ||
          (data.current &&
            BigInt(countedMinor) !==
              BigInt(data.current.expectedClosingMinor) &&
            !why)
        )
          throw new Error("Kasa farkı için açıklama yazın.");
        command = data.current
          ? {
              kind: "close",
              shiftId: data.current.id,
              countedMinor,
              varianceReason: why,
            }
          : {
              kind: "open",
              amountMinor: countedMinor,
              lastClosedId: data.lastClosed?.id ?? null,
            };
      }
      setDraft({
        requestId: crypto.randomUUID(),
        command: r.parseRecoveryCommand(command),
      });
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Geçersiz kasa işlemi.",
      );
    }
  }
  async function act(fn: () => Promise<unknown>, success: string) {
    if (writing.current) return;
    writing.current = true;
    setJournal(null);
    setDraft(null);
    setHistory(null);
    setData(null);
    setNotice(
      "Sonuç belirsizse yeni işlem oluşturmayın; aynı fiziksel para hareketini tekrarlamayın. Sunucu kaydını yenileyin.",
    );
    try {
      await fn();
      try {
        await load();
        setNotice(success);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw error;
        setJournal(null);
        setData(null);
        setNotice(
          success +
            " Güncel kasa okunamadı. İşlemi tekrarlamadan kasayı yenileyin.",
        );
      }
    } finally {
      writing.current = false;
    }
  }
  async function historyPage() {
    const shift = data?.current ?? data?.lastClosed;
    if (!shift || (history && !history.nextCursor)) return;
    const prior = history;
    setHistory(null);
    const next = await c.readCashMovements(
      api,
      businessId,
      shift.id,
      shift.currency,
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((v) => v.id) ?? []);
    setHistory({
      items: [
        ...(prior?.items ?? []),
        ...next.items.filter((v) => !seen.has(v.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  return (
    <section aria-label="Kasa yönetimi">
      <h3 id="business-cash" tabIndex={-1}>
        Kasa yönetimi
      </h3>
      <p>
        Fiziksel nakit sayımı ve satış dışı hareket kaydı. POS, banka veya yeni
        ödeme işlemi başlatılmaz.
      </p>
      {btn("Kasayı ve bekleyen işlemleri kontrol et", load)}
      {notice && <p role="status">{notice}</p>}
      {!journal && <p>Yeni kayıt için önce bekleyen işlemleri kontrol edin.</p>}
      {data && (
        <>
          <p>{data.current ? "Kasa açık" : "Açık kasa yok"}</p>
          {data.current && (
            <dl>
              <dt>Açılış nakdi</dt>
              <dd>{money(data.current.openingMinor, data.current.currency)}</dd>
              <dt>Beklenen nakit</dt>
              <dd>
                {money(
                  data.current.expectedClosingMinor,
                  data.current.currency,
                )}
              </dd>
            </dl>
          )}
          {data.lastClosed && (
            <dl>
              <dt>Son kapanış sayımı</dt>
              <dd>
                {money(
                  data.lastClosed.countedClosingMinor ?? "0",
                  data.lastClosed.currency,
                )}
              </dd>
              <dt>Son kasa farkı</dt>
              <dd>
                {money(
                  data.lastClosed.closingVarianceMinor ?? "0",
                  data.lastClosed.currency,
                )}
              </dd>
            </dl>
          )}
          <h4>Hareket geçmişi</h4>
          {(history?.items ?? data.movements).map((m) => (
            <p key={m.id}>
              {m.direction === "IN" ? "Giriş" : "Çıkış"} ·{" "}
              {money(
                m.amountMinor,
                (data.current ?? data.lastClosed)?.currency ?? data.currency,
              )}{" "}
              · {m.reason}
            </p>
          ))}
          {(data.current || data.lastClosed) &&
            (!history || history.nextCursor) &&
            btn(
              history ? "Daha eski hareketler" : "Hareket geçmişini yükle",
              historyPage,
            )}
          {data.currency !== "TRY" && (
            <p>Bu para biriminde manuel kayıt etkin değil.</p>
          )}
        </>
      )}
      {journal?.blockedByOtherDomain && (
        <p>
          Bekleyen satış veya tahsilat işlemini çözmeden kasa kaydı yapılamaz.
        </p>
      )}
      {writable && !draft && data && (
        <>
          <label>
            {data.current
              ? "Fiziksel kapanış sayımı (TL)"
              : "Açılış nakdi (TL)"}
            <input
              inputMode="decimal"
              maxLength={20}
              disabled={busy}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {openingReview && <p role="status">{openingReview}</p>}
          {data.current && (
            <>
              <label>
                Kasa farkı açıklaması
                <textarea
                  maxLength={500}
                  disabled={busy}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <p>
                Sayım farkı:{" "}
                {(() => {
                  try {
                    return money(
                      (
                        BigInt(c.tryMinor(amount)) -
                        BigInt(data.current!.expectedClosingMinor)
                      ).toString(),
                      "TRY",
                    );
                  } catch {
                    return "—";
                  }
                })()}
              </p>
            </>
          )}
          <button
            type="button"
            disabled={busy || !amount.trim()}
            onClick={() => build(false)}
          >
            {data.current ? "Kapanışı hazırla" : "Açılışı hazırla"}
          </button>
          {data.current && (
            <>
              <h4>Satış ve iade dışı nakit hareketi</h4>
              <label>
                Yön
                <select
                  disabled={busy}
                  value={direction}
                  onChange={(e) =>
                    setDirection(e.target.value === "OUT" ? "OUT" : "IN")
                  }
                >
                  <option value="IN">Giriş</option>
                  <option value="OUT">Çıkış</option>
                </select>
              </label>
              <label>
                Tutar (TL)
                <input
                  inputMode="decimal"
                  maxLength={20}
                  disabled={busy}
                  value={moveAmount}
                  onChange={(e) => setMoveAmount(e.target.value)}
                />
              </label>
              <label>
                Neden
                <textarea
                  maxLength={500}
                  disabled={busy}
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={busy || !moveAmount.trim() || !moveReason.trim()}
                onClick={() => build(true)}
              >
                Hareketi hazırla
              </button>
            </>
          )}
        </>
      )}
      {draft && writable && (
        <article>
          <p>{describe(draft.command)}</p>
          {draft.command.kind === "open" && openingReview && (
            <p role="status">{openingReview}</p>
          )}
          <p>
            Tutarı ve fiziksel sayımı kontrol edin. İlk onay yalnızca sunucuda
            kalıcı hazırlık kaydı oluşturur.
          </p>
          {btn("Kalıcı işlem kaydını hazırla", async () => {
            const d = draft;
            if (
              window.confirm(
                describe(d.command) + " · Hazırlık kaydedilsin mi?",
              )
            )
              await act(
                () =>
                  r.prepareRecovery(
                    api,
                    businessId,
                    actorId,
                    d.requestId,
                    d.command,
                  ),
                "Hazırlık kaydı sunucuda. İşlemi tamamlamak için bekleyen kaydı kontrol edin.",
              );
          })}
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>
            Vazgeç
          </button>
        </article>
      )}
      {journal?.pending && (
        <article>
          <h4>Sunucuda bekleyen kasa işlemi</h4>
          <p>{describe(journal.pending.command)}</p>
          <p>
            {journal.pending.status === "DISPATCHED"
              ? "İşlem gönderilmiş olabilir. Fiziksel hareketi tekrarlamayın."
              : "Henüz gönderilmemiş hazırlık."}
          </p>
          {pendingOpening && (
            <p role={pendingOpening.blocked ? "alert" : "status"}>
              {pendingOpening.message}
            </p>
          )}
          {!pendingOpening?.blocked &&
            btn("Aynı kayıtla işlemi doğrula / tamamla", async () => {
              const op = journal.pending!;
              if (
                window.confirm(
                  "Yalnızca mevcut sunucu kaydı işlenecek. Fiziksel hareket tekrarlanmayacak. Onaylıyor musunuz?",
                )
              )
                await act(
                  () => r.executeRecovery(api, businessId, actorId, op),
                  "Kasa işlem makbuzu doğrulandı.",
                );
            })}
          {journal.pending.status === "PREPARED" &&
            btn("Gönderilmemiş hazırlığı iptal et", async () => {
              const op = journal.pending!;
              if (
                window.confirm(
                  "Yalnızca hazırlık kaydı iptal edilsin mi? Fiziksel para hareketi geri alınmaz.",
                )
              )
                await act(
                  () => r.cancelRecovery(api, businessId, actorId, op),
                  "Gönderilmemiş hazırlık iptal edildi.",
                );
            })}
        </article>
      )}
      {!!journal?.completed.length && (
        <>
          <h4>Son tamamlanan işlemleriniz</h4>
          <p>Bağlantı kesintisinden sonra bu kayıtları kontrol edin.</p>
          {journal.completed.map((op) => (
            <p key={op.id}>
              {describe(op.command)} · İstek: {op.requestId}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
