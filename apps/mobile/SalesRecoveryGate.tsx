import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Pressable, View } from "react-native";
import {
  salesTicket,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import {
  readSalesRecovery,
  resumeSalesRecovery,
  cancelSalesRecovery,
  type SalesCommand,
} from "./sales-recovery";
type Access = {
  scope: string;
  writable: boolean;
  revision: number;
  invalidate: () => void;
};
const Context = createContext<Access | null>(null);
export function useSalesRecoveryAccess() {
  return useContext(Context);
}
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  children: ReactNode;
  initialJournal?: Awaited<ReturnType<typeof readSalesRecovery>> | null;
};
export function SalesRecoveryGate(props: Props) {
  const parent = useContext(Context);
  if (parent?.scope === JSON.stringify([props.authScopeKey, props.businessId]))
    return <>{props.children}</>;
  return (
    <Gate
      key={JSON.stringify([props.authScopeKey, props.businessId])}
      {...props}
    />
  );
}
const money = (v: string) => formatMinorUnits(v, "TRY");
function describe(c: SalesCommand) {
  if (c.kind === "collection")
    return (
      "Tahsilat · " +
      (c.method === "CASH" ? "Nakit" : c.method === "POS" ? "POS" : "Havale") +
      " · " +
      money(c.amountMinor) +
      " · " +
      c.saleId
    );
  if (c.kind === "ticket")
    return (
      (c.appointmentId
        ? "Randevu adisyonu · " + c.appointmentId
        : "Perakende adisyonu · " + (c.businessCustomerId ?? "Anonim satış")) +
      " · " +
      (c.discountPercent
        ? "%" + c.discountPercent + " adisyon indirimi · "
        : "") +
      c.products.length +
      " ürün satırı · " +
      money(
        c.products
          .reduce(
            (n, p) =>
              n +
              BigInt(
                salesTicket.discountedUnit(
                  p.expectedUnitAmountMinor,
                  c.discountPercent,
                ),
              ) *
                BigInt(p.quantity),
            0n,
          )
          .toString(),
      ) +
      " ürün bedeli"
    );
  if (c.kind === "staff-commission")
    return (
      "Personel komisyon hakedişi · " +
      c.staffId +
      " · Randevu " +
      c.appointmentId
    );
  if (c.kind === "staff-rate")
    return (
      "Personel komisyon oranı · " +
      c.staffId +
      " · %" +
      (c.basisPoints / 100).toFixed(2) +
      " · " +
      c.reason
    );
  if (c.kind === "staff-bonus")
    return (
      "Personel primi · " +
      c.staffId +
      " · " +
      money(c.amountMinor) +
      " · " +
      c.reason
    );
  if (c.kind === "staff-payment")
    return (
      "Personel ödemesi · " +
      c.staffId +
      " · " +
      money(c.amountMinor) +
      " · " +
      (c.method === "CASH" ? "Nakit" : "Havale") +
      " · " +
      c.reference +
      " · Hakediş " +
      c.earningId
    );
  return (
    "İade · " +
    c.ticketId +
    " / satır " +
    c.position +
    " · " +
    c.quantity +
    " adet · Para iadesi " +
    money(
      c.allocations.reduce((n, p) => n + BigInt(p.amountMinor), 0n).toString(),
    ) +
    " · Ödenmemiş iptal " +
    money(c.waivedMinor) +
    " · Stok geri girişi " +
    (c.restock ? "Evet" : "Hayır") +
    " · " +
    c.reason
  );
}
function Gate({
  api,
  authScopeKey,
  businessId,
  busy,
  run,
  children,
  initialJournal = null,
}: Props) {
  const palette = useOrzellPalette();
  const [journal, setJournal] = useState<Awaited<
    ReturnType<typeof readSalesRecovery>
  > | null>(initialJournal);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setJournal(initialJournal);
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, initialJournal]);
  function invalidate() {
    epoch.current++;
    setRevision((n) => n + 1);
    setJournal(null);
    setMessage(
      "İşlemin sonucu belirsiz olabilir. Sunucudaki kayıtları kontrol edin; fiziksel ödemeyi veya iadeyi tekrarlamayın.",
    );
  }
  async function act(action: "load" | "resume" | "cancel") {
    if (locked.current) return;
    const pending = journal?.pending;
    if (action !== "load" && !pending) return;
    locked.current = true;
    const current = ++epoch.current;
    setRevision((n) => n + 1);
    setJournal(null);
    setMessage("");
    try {
      if (pending && action === "resume")
        await resumeSalesRecovery(api, businessId, authScopeKey, pending);
      if (pending && action === "cancel")
        await cancelSalesRecovery(api, businessId, authScopeKey, pending);
      const next = await readSalesRecovery(api, businessId, authScopeKey);
      if (current === epoch.current) {
        setJournal(next);
        if (action !== "load")
          setMessage(
            action === "resume"
              ? "İşlem tamamlandı."
              : "Gönderilmemiş işlem iptal edildi.",
          );
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage(
          "Kurtarma durumu doğrulanamadı. Yeni finansal yazma işlemleri kapalı.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={action}
      style={{ paddingVertical: 8, minHeight: 48, justifyContent: "center" }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: "600" }}>Finansal işlem güvenliği</Text>
      {link(
        "Bekleyen ve tamamlanan işlemleri kontrol et",
        () => void run(() => act("load")),
      )}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {!journal && (
        <Text>
          Geçmiş kayıtları görüntüleyebilirsiniz. Yeni satış, tahsilat, iade ve
          personel kaydı için önce bekleyen işlemleri kontrol edin.
        </Text>
      )}
      {journal?.blockedByOtherDomain && (
        <Text>Bekleyen kasa işlemini kasa yönetiminden çözün.</Text>
      )}
      {journal?.pending && (
        <>
          <Text>Bekleyen işlem: {describe(journal.pending.command)}</Text>
          <Text>
            {journal.pending.status === "DISPATCHED"
              ? "Daha önce gönderilmiş olabilir. Fiziksel işlemi tekrar yapmayın."
              : "Henüz gönderilmemiş kayıt."}
          </Text>
          {link(
            "Aynı kaydı doğrula / tamamla",
            () => void run(() => act("resume")),
          )}
          {journal.pending.status === "PREPARED" &&
            link(
              "Gönderilmemiş kaydı iptal et",
              () => void run(() => act("cancel")),
            )}
        </>
      )}
      {!!journal?.completed.length && (
        <>
          <Text>Son tamamlanan işlemleriniz — tekrar kaydetmeyin</Text>
          {journal.completed.map((row) => (
            <Text key={row.id}>
              {describe(row.command)} · Tamamlandı · Kayıt: {row.resultId}
            </Text>
          ))}
        </>
      )}
      <Context.Provider
        key={revision}
        value={{
          scope: JSON.stringify([authScopeKey, businessId]),
          writable:
            !!journal && !journal.pending && !journal.blockedByOtherDomain,
          revision,
          invalidate,
        }}
      >
        {children}
      </Context.Provider>
    </View>
  );
}
