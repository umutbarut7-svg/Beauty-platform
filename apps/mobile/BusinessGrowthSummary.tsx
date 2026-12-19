import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";
import { socialTouchSummary } from "./social-growth-summary";
import { ShareChooser } from "./ShareChooser";
import { AdDrafts } from "./AdDrafts";
import { CampaignLinks } from "./CampaignLinks";
import { GrowthBookingSummary } from "./GrowthBookingSummary";
import { GrowthRetentionSummary } from "./GrowthRetentionSummary";
import { GrowthReferralSummary } from "./GrowthReferralSummary";

import {
  parseGrowthSummary,
  type GrowthSummary as Summary,
} from "./growth-summary-validation";

export function BusinessGrowthSummary(props: {
  authScopeKey: string;
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <GrowthSummary
      key={JSON.stringify([props.authScopeKey, props.businessId])}
      {...props}
    />
  );
}

function GrowthSummary({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [data, setData] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const locked = useRef(false);
  useEffect(() => {
    setData(null);
    setFailed(false);
    return () => {
      request.current += 1;
      locked.current = false;
    };
  }, [api]);
  async function load() {
    if (locked.current || busy) return;
    locked.current = true;
    const current = ++request.current;
    setData(null);
    setFailed(false);
    try {
      const result = await api.request<unknown>(
        `/businesses/${encodeURIComponent(businessId)}/growth/attribution/summary`,
      );
      const validated = parseGrowthSummary(result);
      if (!validated) throw new Error("Invalid growth summary");
      if (current === request.current) setData(validated);
    } catch (error) {
      if (current === request.current) {
        setFailed(true);
        throw error;
      }
    } finally {
      if (current === request.current) locked.current = false;
    }
  }
  const channels = data ? socialTouchSummary(data.sources) : null;
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Müşteri edinimi</Text>
      <Text>Son 30 günlük kayıtlı pazarlama etkileşimleri.</Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={styles.button}
        onPress={() => void run(load)}
      >
        <Text style={styles.white}>Büyüme verilerini yükle</Text>
      </Pressable>
      {failed ? (
        <Text accessibilityRole="alert">Veriler yüklenemedi.</Text>
      ) : !data ? (
        <Text>Özeti görüntülemek için verileri yükleyin.</Text>
      ) : (
        <>
          <Text>
            {new Date(data.since).toLocaleString("tr-TR")} –{" "}
            {new Date(data.until).toLocaleString("tr-TR")}
          </Text>
          <Text style={styles.heading}>Etkileşimler</Text>
          {!data.sources.length && <Text>Kayıtlı etkileşim bulunamadı.</Text>}
          {channels === null ? (
            <Text>Kaynak özeti doğrulanamadı.</Text>
          ) : (
            channels.map((item) => (
              <Text key={item.channel}>
                {item.channel}: {item.touches}
              </Text>
            ))
          )}
          {data.truncated && <Text>Yalnızca ilk 50 kaynak gösteriliyor.</Text>}
          <Text style={styles.heading}>
            Kanal bazında farklı kayıt kimlikleri
          </Text>
          {!data.identifiedSubjectsBySource.length && (
            <Text>Kimlik alanı bulunan kayıt yok.</Text>
          )}
          {data.identifiedSubjectsBySource.map((item) => (
            <Text key={item.source}>
              {item.source}: {item.subjects}
            </Text>
          ))}
          {data.identifiedSubjectsTruncated && (
            <Text>Yalnızca ilk 50 kaynak gösteriliyor.</Text>
          )}
          <Text>
            Kayıt kimlikleri doğrulanmış kullanıcı kimliği değildir ve birden
            fazla kaynakta bulunabilir. Bu sayılar yeni müşteri, tamamlanmış
            randevu veya gelir değildir.
          </Text>
          <Text>
            Kanal bazlı randevu dönüşümü ve gelir verisi henüz doğrulanmadı.
          </Text>
        </>
      )}
      <ShareChooser api={api} businessId={businessId} busy={busy} run={run} />
      <AdDrafts
        key={businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <CampaignLinks api={api} businessId={businessId} busy={busy} run={run} />
      <GrowthBookingSummary
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <GrowthRetentionSummary
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <GrowthReferralSummary
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12, marginVertical: 16 },
    heading: { fontSize: 18, fontWeight: "600", color: palette.text },
    button: { padding: 12, backgroundColor: palette.primary, borderRadius: 8 },
    white: { color: "white" },
  }),
);
