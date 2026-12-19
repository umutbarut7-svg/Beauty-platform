import { Comparisons, useOpeningRead } from "./Comparisons";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import {
  dailyClose,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { ManualTenderComparison } from "./ManualTenderComparison";
import { TenderLinks } from "./TenderLinks";
import {
  readRevenueSummary,
  type RevenueSummary,
} from "./financial-reconciliation";
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (v: string, currency = "TRY") => formatMinorUnits(v, currency);
export function FinancialReconciliation(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <View style={{ gap: 16 }}>
      <Panel
        key={JSON.stringify([props.authScopeKey, props.businessId])}
        {...props}
      />
      <TenderLinks {...props} />
    </View>
  );
}
function Panel({ api, businessId, busy: parentBusy, run }: Props) {
  const palette = useOrzellPalette();
  const first = useOpeningRead(() => load());
  const busy = parentBusy || first === "loading";
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setSummary(null);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function load() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setSummary(null);
    try {
      const value = await readRevenueSummary(api, businessId);
      if (current === epoch.current) setSummary(value);
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={action}
      style={{ paddingVertical: 8 }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Son 30 günlük finans özeti
      </Text>
      <Text>
        Bugün hariç son 30 tamamlanmış gün. Kayıtlı gelirler, işletme kârı veya
        doğrulanmış banka bakiyesi değildir.
      </Text>
      {first === "failed" && !summary && (
        <Text accessibilityRole="alert">Gelir özeti alınamadı.</Text>
      )}
      {link(
        first === "loading" ? "Özet hazırlanıyor…" : "Gelir özetini yenile",
        () => void run(load),
      )}
      {summary && (
        <>
          <Text>
            {[
              Date.parse(summary.start),
              Date.parse(summary.endExclusive) - 86400000,
            ]
              .map((v) =>
                new Date(v).toLocaleDateString("tr-TR", { timeZone: "UTC" }),
              )
              .join(" – ")}
          </Text>
          {!summary.fullHistoryPossible && (
            <Text>İşletme kayıt geçmişi 30 günü kapsamıyor.</Text>
          )}
          {!summary.totals.length && (
            <Text>Bu dönemde finans kaydı bulunamadı.</Text>
          )}
          {summary.totals.map((t) => (
            <View key={t.currency} style={{ gap: 4 }}>
              <Comparisons
                title={"Tahsilat ve kesintiler · " + t.currency}
                rows={[
                  ["Tahsilat", t.grossRevenueMinor],
                  ["İade", t.refundsMinor],
                  ["Komisyon", t.commissionMinor],
                  ["Platform", t.platformFeeMinor],
                ].map(([name, value]) => ({
                  name: name!,
                  value: value!,
                  display: money(value!, t.currency),
                }))}
              />
              <Text>
                Net kayıtlı gelir: {money(t.netRevenueMinor, t.currency)}
              </Text>
            </View>
          ))}
        </>
      )}
      <ManualTenderComparison
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
        completedThrough={
          summary
            ? dailyClose.previousCalendarDay(summary.endExclusive)
            : undefined
        }
      />
    </View>
  );
}
