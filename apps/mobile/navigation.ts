export type Screen =
  | "discover"
  | "consultation"
  | "bookings"
  | "passport"
  | "account"
  | "workspace"
  | "setup"
  | "inventory"
  | "customers"
  | "b2b"
  | "insights";

export type Mode = "customer" | "business";
export type BusinessView = "daily" | "professional";
export type InsightSection =
  | "cash"
  | "accounting"
  | "growth"
  | "acquisition"
  | "contribution"
  | "earnings";
type Tab = { screen: Screen; label: string; mark: string };

export const tabs: Record<Mode, readonly Tab[]> = {
  customer: [
    { screen: "discover", label: "Keşfet", mark: "◇" },
    { screen: "bookings", label: "Randevular", mark: "▤" },
    { screen: "passport", label: "Bakımım", mark: "✧" },
    { screen: "account", label: "Hesabım", mark: "○" },
  ],
  business: [
    { screen: "workspace", label: "İşletmem", mark: "◇" },
    { screen: "bookings", label: "Randevular", mark: "▤" },
    { screen: "insights", label: "Kasa ve özet", mark: "▥" },
    { screen: "account", label: "Hesabım", mark: "○" },
  ],
};

export function tabForScreen(screen: Screen): Screen {
  switch (screen) {
    case "consultation":
      return "discover";
    case "setup":
    case "inventory":
    case "customers":
    case "b2b":
      return "workspace";
    default:
      return screen;
  }
}

export type WorkspaceDestination = {
  label: string;
  detail: string;
  screen: Screen;
  section?: InsightSection;
};

export const dailyDestinations: readonly WorkspaceDestination[] = [
  {
    label: "İşletme ayarları",
    detail: "Profil, hizmetler ve çalışma saatleri",
    screen: "setup",
  },
  { label: "Randevular", detail: "Takvim ve işlem durumu", screen: "bookings" },
  {
    label: "Müşteriler",
    detail: "Müşteri profilleri ve geçmişi",
    screen: "customers",
  },
  {
    label: "Kasa",
    detail: "Tahsilatlar ve gün sonu",
    screen: "insights",
    section: "cash",
  },
  {
    label: "Hizmet katkısı",
    detail: "Tahsilat, sarf ve komisyon",
    screen: "insights",
    section: "contribution",
  },
  {
    label: "Hakedişler",
    detail: "Personel performansı ve ödemeler",
    screen: "insights",
    section: "earnings",
  },
  {
    label: "Ürünler ve stok",
    detail: "Ürün satışı ve stok hareketleri",
    screen: "inventory",
  },
];

export const professionalDestinations: readonly WorkspaceDestination[] = [
  {
    label: "Muhasebe",
    detail: "Mutabakat, giderler ve raporlar",
    screen: "insights",
    section: "accounting",
  },
  {
    label: "Büyüme",
    detail: "Talep, tahminler ve asistanlar",
    screen: "insights",
    section: "growth",
  },

  { label: "Tedarikçiler", detail: "İşletmeler arası tedarik", screen: "b2b" },
];

export const insightLabels: Record<InsightSection, string> = {
  cash: "Kasa",
  accounting: "Muhasebe",
  growth: "Büyüme",
  acquisition: "Müşteri edinimi",
  contribution: "Hizmet katkısı",
  earnings: "Hakedişler",
};

export function connectionDestination(
  destination: "finance" | "assistant" | "growth" | "bookings" | "b2b",
): { screen: Screen; section?: InsightSection } {
  switch (destination) {
    case "bookings":
    case "b2b":
      return { screen: destination };
    case "finance":
      return { screen: "insights", section: "accounting" };
    case "assistant":
    case "growth":
      return { screen: "insights", section: "growth" };
  }
}
