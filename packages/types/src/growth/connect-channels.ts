export const connectChannels = [
  {
    id: "INSTAGRAM",
    name: "Instagram",
    placements: ["Profil bağlantısı", "Hikâye bağlantı çıkartması"],
    guidance: "Hikâye çıkartmasını Instagram’da elle ekleyin.",
    connection: "MANUAL",
  },
  {
    id: "TIKTOK",
    name: "TikTok",
    placements: ["Uygun hesapta profil bağlantısı"],
    guidance:
      "Video hedef bağlantısını yalnızca hesabınız TikTok’ta uygun görünüyorsa kullanın.",
    connection: "MANUAL",
  },
  {
    id: "GOOGLE",
    name: "Google İşletme Profili",
    placements: ["Rezervasyon bağlantısı", "Web sitesi alanı"],
    guidance:
      "İşletme profilindeki uygun bağlantı alanını Google’da düzenleyin.",
    connection: "MANUAL",
  },
  {
    id: "WHATSAPP",
    name: "WhatsApp Business",
    placements: ["İzinli görüşme", "Onaylı URL düğmesi içeren şablon"],
    guidance: "Mesaj göndermeden önce alıcının iletişim iznini doğrulayın.",
    connection: "MANUAL",
  },
  {
    id: "YOUTUBE",
    name: "YouTube",
    placements: ["Kanal profili", "Uygun uzun video açıklaması"],
    guidance: "Shorts açıklamasındaki bağlantılar tıklanabilir değildir.",
    connection: "MANUAL",
  },
] as const;

export type ConnectChannelId = (typeof connectChannels)[number]["id"];

export function connectChannel(id: string) {
  return connectChannels.find((channel) => channel.id === id) ?? null;
}
