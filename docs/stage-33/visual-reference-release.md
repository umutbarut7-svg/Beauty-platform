# Görsel AI: uzman incelemeli referans sürümü

Bu hazırlık yalnızca kişisel veri içermeyen uzman sınıflandırmalarını saç,
cilt veya tırnak analizi için bağlam olarak kullanır. Yüklenen müşteri
fotoğrafı tek görsel girdidir; referanslardan benzerlik, başarı oranı, kesin
ölçüm, teşhis veya skor çıkarıldığı iddia edilemez. Canlı görsel sağlayıcı
kabulü ve maliyet kapısı değişmemiştir.

- Kaynak materyali özel hazırlık ortamında tutun. Web lisansını ve kullanım
  hakkını kaynak bazında, pilot medya için ayrıca açık izni doğrulayın.
  Bağımsız doğrulama/holdout verisi bu tabloda bulunmamalıdır; kişisel
  fotoğraflar mevcut izinli MvpPhoto akışına aittir, buraya bağlanmaz.
- `reviewReferenceManifest` bir alan, sürüm ve en fazla 32 kaynağın kesin
  manifestini doğrular. Her kayıt varlık SHA-256, kaynak türü ve konumu,
  lisans kimliği, lisans/izin/mahremiyet/uzman inceleme kanıtının SHA-256
  değeri, yetkili uzman referansı, amaç ve sabit kozmetik sınıflandırmalar
  içermelidir. Hash biçimi tek başına izin kanıtı değildir; kanıtın aslını
  bağımsız insan incelemesi ve onaylı saklama süreci doğrulamalıdır.
- Çalışma alanı gerçek verileri seed etmez ve kamuya açık yazma endpoint'i
  yoktur. Ayrı yetkili aktarım ve denetim onayından sonra incelenmiş
  manifestin tam digest'i `MvpVisualReferenceRelease` kaydında
  `approvedAt`, `expiresAt`, alan ve digest ile saklanabilir. Varsayılan
  boş `MVP_VISUAL_HAIR_REFERENCE_DIGEST`,
  `MVP_VISUAL_SKIN_REFERENCE_DIGEST`, `MVP_VISUAL_NAIL_REFERENCE_DIGEST`
  hiçbir referans yüklemez. Eksik/yanlış/iptal/eskimiş pin analiz isteğini
  durdurur; keyfi kaynak veya başka alan verisine geri düşülmez.
- İstek yalnızca doğrulanmış sabit sınıflandırma etiketlerini gönderir;
  kaynak URL, kanıt, kimlik, lisans ve görsel dosyası gönderilmez.
  Bütçe tavanı genişletilmez. Sonuçta yalnızca kullanılan digest saklanır;
  kullanıcı geri çekimi/sona erme temizliğinde referans bağlantısı kaldırılır.
  İptal yeni istekleri durdurur; arşivlenmiş eski raporların ayrıca
  incelenmesi gerekir.

Bu pakette gerçek referans görseli, kişisel fotoğraf veya uzman onayı
içe aktarılmadı; veritabanı migrasyonu yalnız kod adayıdır. Lisans kaynağı
doğrulaması, uzman etiketleme, gerçek referans varlık deposu, ayrı holdout,
ürün içeriği/önce-sonra değerlendirmesi ve bağımsız kalite kabulü açık.
