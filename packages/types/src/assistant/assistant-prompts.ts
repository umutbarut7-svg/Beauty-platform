import type { AssistantKind, AssistantResponse } from "./assistant-client.js";
export const assistantPrompts: Record<AssistantKind, readonly string[]> = {
  CUSTOMER_BEAUTY: [
    "Bakım tercihlerim",
    "Sonraki hizmet önerim",
    "Bakım zamanı önerim",
    "Hizmet geçmişim",
  ],
  BUSINESS_GROWTH: [
    "İşletme analizi",
    "Müşteri kazanımı",
    "Müşteri edinim özeti",
    "Gelirimi artır",
    "Gelir ve gider tahmini",
    "Gün sonu kasa kontrolü",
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

// A new read after a terminal answer uses a fresh server session.
export function assistantCanSubmitQuestion(response: AssistantResponse | null) {
  return (
    assistantCanAsk(response) ||
    (response !== null &&
      !response.pendingAction &&
      response.meta.capability !== "NOT_AVAILABLE" &&
      (response.status === "COMPLETED" || response.status === "NO_MATCH"))
  );
}
