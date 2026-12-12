import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";

export const capabilities = {
  accounting: {
    label: "Muhasebe ve tahsilat",
    description:
      "Kasa, POS ve havale kayıtları, mutabakat ve muhasebe çıktısı.",
    destination: "finance",
  },
  assistant: {
    label: "İşletme asistanı",
    description: "İşletme kaydına dayalı analiz ve öneriler.",
    destination: "assistant",
  },
  growth: {
    label: "Kampanyalar ve müşteri edinimi",
    description: "Kampanya bağlantıları, atıf ve talep sinyalleri.",
    destination: "growth",
  },
  booking: {
    label: "Randevular",
    description: "İşletmeye ait randevular ve hizmet sonuçları.",
    destination: "bookings",
  },
  suppliers: {
    label: "Tedarik ve B2B",
    description: "Tedarikçi kataloğu, teklifler ve stok bağlantıları.",
    destination: "b2b",
  },
} as const;

export const integrations = {
  externalPayments: "Canlı ödeme ve banka sağlayıcıları",
  eDocument: "E-Arşiv ve e-Fatura sağlayıcısı",
  messaging: "WhatsApp, e-posta ve SMS sağlayıcıları",
  socialAds: "Meta ve Google hesapları ve reklamları",
  externalAI: "Harici yapay zekâ sağlayıcısı",
} as const;

type Capability = keyof typeof capabilities;
type Integration = keyof typeof integrations;
const capabilityIds = Object.keys(capabilities) as Capability[];
const integrationIds = Object.keys(integrations) as Integration[];

export function businessConnectionRegistry(businessId: string) {
  return {
    businessId,
    workflows: capabilityIds,
    external: integrationIds,
  };
}

export async function readBusinessConnections(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  const data = object(
    await api.request<unknown>(
      `/businesses/${businessId}/connection-capabilities`,
    ),
  );
  if (
    data.businessId !== businessId ||
    !Array.isArray(data.workflows) ||
    !Array.isArray(data.external) ||
    data.workflows.length !== capabilityIds.length ||
    data.external.length !== integrationIds.length ||
    data.workflows.some((id, index) => id !== capabilityIds[index]) ||
    data.external.some((id, index) => id !== integrationIds[index])
  ) {
    throw new Error("Invalid connection registry");
  }
  return {
    workflows: capabilityIds.map((id) => ({ id, ...capabilities[id] })),
    external: integrationIds.map((id) => ({ id, label: integrations[id] })),
  };
}
