import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

import {
  labels,
  parseReferralSummary,
  type Summary,
} from "./growth-referral-validation";
export { parseReferralSummary } from "./growth-referral-validation";
type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
export function GrowthReferralSummary(props: Props) {
  return <Panel key={props.businessId} {...props} />;
}
function Panel({ api, businessId, busy, run }: Props) {
  const [data, setData] = useState<Summary | null>(null),
    [failed, setFailed] = useState(false);
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setData(null);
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
    setData(null);
    setFailed(false);
    try {
      const value = parseReferralSummary(
        await api.request<unknown>(
          `/businesses/${encodeURIComponent(businessId)}/growth/referrals/summary`,
        ),
      );
      if (current !== epoch.current) return;
      if (!value) {
        setFailed(true);
        return;
      }
      setData(value);
    } catch (e) {
      if (current === epoch.current) {
        setFailed(true);
        throw e;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Text>Referans kayıtları · Son 30 gün</Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(load)}
      >
        <Text>Referans özetini yükle</Text>
      </Pressable>
      {failed && (
        <Text accessibilityRole="alert">Referans özeti doğrulanamadı.</Text>
      )}
      {data && (
        <>
          <Text>Toplam referans kaydı: {data.total}</Text>
          {data.states.map((row) => (
            <Text key={row.state}>
              {labels[row.state]}: {row.count}
            </Text>
          ))}
          <Text>
            Her kayıt yalnızca güncel durumunda sayılır. Bu bir dönüşüm hunisi,
            doğrulanmış müşteri sayısı veya gelir değildir.
          </Text>
        </>
      )}
    </View>
  );
}
