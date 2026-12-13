import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import {
  FORECAST_HORIZONS,
  readForecast,
  type Forecast,
  type ForecastHorizon,
} from "./financial-forecast";
type Props = {
  authScopeKey: string;
  businessId: string;
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
export function FinancialForecast(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <Panel
      key={JSON.stringify([props.authScopeKey, props.businessId])}
      {...props}
    />
  );
}
function Panel({ businessId, api, busy, run }: Props) {
  const palette = useOrzellPalette();
  const [horizon, setHorizon] = useState<ForecastHorizon>(30);
  const [result, setResult] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const epoch = useRef(0);
  const locked = useRef(false);
  useEffect(() => {
    setResult(null);
    setFailed(false);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function load() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setResult(null);
    setFailed(false);
    try {
      const data = await readForecast(api, businessId, horizon);
      if (current === epoch.current) setResult(data);
    } catch (error) {
      if (current === epoch.current) {
        setFailed(true);
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>Gelir tahmini</Text>
      <Text>
        Son 60 tamamlanmış günün kayıtlarından hesaplanır. Geçmişin eksiksizliği
        doğrulanmamıştır.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {FORECAST_HORIZONS.map((days) => (
          <Pressable
            key={days}
            accessibilityRole="button"
            accessibilityState={{ selected: horizon === days }}
            disabled={busy}
            onPress={() => {
              if (locked.current) return;
              setHorizon(days);
              setResult(null);
              setFailed(false);
            }}
            style={{
              padding: 10,
              borderRadius: 8,
              backgroundColor:
                days === horizon ? palette.raised : palette.surface,
            }}
          >
            <Text>{days} gün</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(load)}
      >
        <Text style={{ color: palette.lavender }}>Tahmini hesapla</Text>
      </Pressable>
      {failed && <Text accessibilityRole="alert">Tahmin doğrulanamadı.</Text>}
      {result &&
        !result.forecasts.some((row) => row.status === "AVAILABLE") && (
          <Text>Güvenilir hesaplama için yeterli kayıt bulunamadı.</Text>
        )}
      {result?.forecasts.map((row) => (
        <View key={row.currency} style={{ gap: 6 }}>
          <Text>
            {row.currency} · {result.horizonDays} günlük tahmin
          </Text>
          {row.status === "AVAILABLE" ? (
            <>
              <Text>
                Brüt tahmini gelir:{" "}
                {formatMinorUnits(row.grossRevenueMinor, row.currency)}
              </Text>
              <Text>
                Tahmini iade: {formatMinorUnits(row.refundsMinor, row.currency)}
              </Text>
              <Text>
                Tahmini ücret ve komisyon:{" "}
                {formatMinorUnits(row.feesMinor, row.currency)}
              </Text>
              <Text>
                Gider öncesi tahmini net gelir:{" "}
                {formatMinorUnits(row.netRevenueMinor, row.currency)}
              </Text>
              {row.operatingExpenseProjection && (
                <>
                  <Text>
                    Tahmini kayıtlı işletme gideri:{" "}
                    {formatMinorUnits(
                      row.operatingExpenseProjection.expenseMinor,
                      row.currency,
                    )}
                  </Text>
                  <Text>
                    Kayıtlı gider sonrası tahmini gelir:{" "}
                    {formatMinorUnits(
                      row.operatingExpenseProjection.netAfterExpenseMinor,
                      row.currency,
                    )}
                  </Text>
                </>
              )}
              {row.operatingExpenseProjection === null && (
                <Text>
                  Gider tahmini için her iki geçmiş dönemde de kayıt gerekiyor.
                </Text>
              )}
            </>
          ) : (
            <Text>Yeterli veri yok.</Text>
          )}
        </View>
      ))}
      <Text>
        Bu sonuç gelir garantisi, kâr veya nakit akışı tahmini değildir. Para
        birimleri ayrı gösterilir.
      </Text>
    </View>
  );
}
