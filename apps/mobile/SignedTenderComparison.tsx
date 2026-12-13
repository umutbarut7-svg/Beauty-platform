import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  formatMinorUnits,
  signedTender,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

type Props = {
  api: MvpApiClient;
  businessId: string;
  day: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
type Result = Awaited<ReturnType<typeof signedTender.compareSignedTender>>;
type Method = signedTender.TenderMethod;

export function SignedTenderComparison({
  api,
  businessId,
  day,
  busy,
  run,
}: Props) {
  const palette = useOrzellPalette();
  const [methods, setMethods] = useState<Method[] | null>(null);
  const [method, setMethod] = useState<Method>("POS");
  const [proof, setProof] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const lock = useRef(false);
  const [terminal, setTerminal] =
    useState<Awaited<ReturnType<typeof signedTender.checkTokenxTerminal>>>();
  const [fiscal, setFiscal] =
    useState<
      Awaited<ReturnType<typeof signedTender.readTokenxFiscalParameters>>
    >();
  const epoch = useRef(0);

  useEffect(() => {
    setMethods(null);
    setTerminal(undefined);
    setFiscal(undefined);
    setProof("");
    setResult(null);
    return () => {
      epoch.current++;
      lock.current = false;
    };
  }, [api, businessId]);

  function submit(action: (current: number) => Promise<void>) {
    if (lock.current || busy) return;
    lock.current = true;
    const current = ++epoch.current;
    void run(async () => {
      try {
        await action(current);
      } catch (error) {
        if (current === epoch.current) throw error;
      }
    }).finally(() => {
      if (current === epoch.current) lock.current = false;
    });
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: "600" }}>İmzalı ekstre karşılaştırması</Text>
      <Text>
        Tamamlanmış iş günü için imzalı, kişisel veri içermeyen brüt toplam
        özeti kullanılır.
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() =>
          submit(async (current) => {
            setProof("");
            setResult(null);
            setMethods(null);
            const available = await signedTender.signedTenderMethods(
              api,
              businessId,
            );
            if (current === epoch.current) {
              setMethods(available);
              setMethod(available[0] ?? "POS");
            }
          })
        }
      >
        <Text style={{ color: palette.lavender }}>
          Doğrulama erişimini kontrol et
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() =>
          submit(async (current) => {
            setTerminal(undefined);
            const value = await signedTender.checkTokenxTerminal(
              api,
              businessId,
            );
            if (current === epoch.current) setTerminal(value);
          })
        }
      >
        <Text style={{ color: palette.lavender }}>
          TokenX pilot terminalini sorgula
        </Text>
      </Pressable>
      {terminal && (
        <Text accessibilityLiveRegion="polite">
          {terminal.status === "UNCONFIGURED"
            ? "TokenX pilot sorgusu bu işletmede kapalı."
            : "Yapılandırılmış terminal doğrulandı · " +
              (terminal.mode === "LIST"
                ? "Sepet listeleme"
                : "Anlık sepet modu") +
              ". Ödeme veya mutabakat durumu değişmedi."}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() =>
          submit(async (current) => {
            setFiscal(undefined);
            const value = await signedTender.readTokenxFiscalParameters(
              api,
              businessId,
            );
            if (current === epoch.current) setFiscal(value);
          })
        }
      >
        <Text style={{ color: palette.lavender }}>
          TokenX vergi kısımlarını sorgula
        </Text>
      </Pressable>
      {fiscal?.status === "UNCONFIGURED" && (
        <Text accessibilityLiveRegion="polite">
          TokenX vergi kısımları pilot sorgusu kapalı.
        </Text>
      )}
      {fiscal?.status === "FISCAL_PARAMETERS_READ" &&
        fiscal.sections.map(({ sectionNo, taxBasisPoints }) => (
          <Text key={sectionNo}>
            Kısım {sectionNo} · KDV %
            {(taxBasisPoints / 100).toLocaleString("tr-TR")}
          </Text>
        ))}
      {methods?.length === 0 && (
        <Text>Bu işletmede imzalı doğrulama kapalı.</Text>
      )}
      {methods && methods.length > 0 && (
        <>
          <View style={{ flexDirection: "row", gap: 16 }}>
            {methods.map((item) => (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityState={{ selected: method === item }}
                disabled={busy}
                onPress={() => {
                  if (lock.current || method === item) return;
                  setMethod(item);
                  setProof("");
                  setResult(null);
                }}
              >
                <Text style={{ color: palette.lavender }}>
                  {item === "POS" ? "POS" : "Havale"}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="İmzalı toplam özeti"
            placeholder="İmzalı JSON özeti"
            multiline
            maxLength={4096}
            autoCorrect={false}
            autoCapitalize="none"
            editable={!busy}
            value={proof}
            onChangeText={(value) => {
              if (lock.current) return;
              setProof(value);
              setResult(null);
            }}
            style={{
              color: palette.text,
              borderWidth: 1,
              borderColor: palette.border,
              padding: 10,
            }}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy || !proof.trim()}
            onPress={() =>
              submit(async (current) => {
                setResult(null);
                setProof("");
                const comparison = await signedTender.compareSignedTender(
                  api,
                  businessId,
                  { day, method },
                  proof,
                );
                if (current === epoch.current) setResult(comparison);
              })
            }
          >
            <Text style={{ color: palette.lavender }}>
              İmzayı doğrula ve karşılaştır
            </Text>
          </Pressable>
        </>
      )}
      {result && (
        <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
          <Text>
            {result.status === "TOTALS_MATCH"
              ? "İmzalı brüt toplamlar eşleşiyor"
              : result.status === "REVIEW_REQUIRED"
                ? "Toplam farkı var"
                : result.unknownTenderCount && result.unknownTenderCount !== "0"
                  ? "Ödeme yöntemi belirtilmemiş kayıtlar var"
                  : "Kapsam veya hesaplama temeli yetersiz"}
          </Text>
          <Text>
            Kanıt: {result.evidenceId} · İmzalayıcı: {result.signerId}
          </Text>
          <Text>
            Kayıtlı tahsilat:{" "}
            {formatMinorUnits(result.ledgerCollectedMinor, "TRY")}
          </Text>
          <Text>
            İmzalı tahsilat:{" "}
            {formatMinorUnits(result.observedCollectedMinor, "TRY")}
          </Text>
          <Text>
            Kayıtlı iade: {formatMinorUnits(result.ledgerRefundedMinor, "TRY")}
          </Text>
          <Text>
            İmzalı iade: {formatMinorUnits(result.observedRefundedMinor, "TRY")}
          </Text>
          {result.netVarianceMinor !== null && (
            <Text>
              Net fark: {formatMinorUnits(result.netVarianceMinor, "TRY")}
            </Text>
          )}
          <Text>Karşılaştırma sonucu finans kayıtlarını değiştirmez.</Text>
        </View>
      )}
    </View>
  );
}
