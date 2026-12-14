import type { AssistantKind, AssistantResponse } from "./assistant-client.js";
export const assistantPrompts: Record<AssistantKind, readonly string[]> = {
  CUSTOMER_BEAUTY: [
    "Bakım tercihlerim",
    "Sonraki hizmet önerim",
    "Bakım zamanı önerim",
    "Hizmet geçmişim",
    "Hizmet bul: saç kesimi",
  ],
  BUSINESS_GROWTH: [
    "İşletme analizi",
    "Müşteri kazanımı",
    "Gelirimi artır",
    "Gelir ve gider tahmini",
    "Düşük stoktaki ürünler",
    "Hizmet talebi",
    "Boş saat kapasite",
  ],
  PROFESSIONAL_COPILOT: ["Mesleki becerilerim", "Mesleki gelişim geçmişim"],
};
export function assistantCanAsk(response: AssistantResponse | null) {
  return (
    !response ||
    (!response.pendingAction &&
      response.meta.capability !== "NOT_AVAILABLE" &&
      ["ACTIVE", "NEEDS_INFORMATION"].includes(response.status))
  );
}
