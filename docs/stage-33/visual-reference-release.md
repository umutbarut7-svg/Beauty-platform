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

## Özel hazırlık klasörü — çevrimdışı bütünlük ön kontrolü

Ayrı yetkiden sonra, POSIX üzerinde çalışma deposunun **dışında**, yalnızca
inceleme operatörünün erişebildiği bir klasör hazırlayın (`0700` klasörler,
`0600` dosyalar). Klasör veya veri GitHub'a, CI artefaktına, test günlüğüne
ya da ortak bir depoya alınmamalıdır. Klasörü inceleme esnasında değiştirmeyin.

- `manifest.json`: yukarıdaki `REFERENCE` manifesti.
- `validation-exclusions.json`: bağımsız sorumlu tarafından tutulan,
  aynı alana ait, kişisel veri içermeyen ayrı doğrulama setinin yalnızca
  tam bayt ve standart sRGB/RGBA çözülmüş piksel SHA-256 dizini.
  Biçim: `dataset: "VALIDATION"`, `area: "HAIR" | "SKIN" | "NAIL"`,
  `assetSha256: string[]`, `decodedPixelSha256: string[]`. Her iki dizinin
  adedi eşit olmalı; boş veya mükerrer dizin kabul edilmez. Önceki bayt
  dizinleri tarihsel teknik kontrolde desteklenir ancak yeni CLI ön
  kontrolünde piksel dizini zorunludur. Doğrulama görselleri bu klasöre
  kopyalanmaz; canlı müşteri verileri ve müşteri kimlikleri kullanılmaz.
- Manifestteki her `id` için aynı isimde alt klasör: `asset.bin` (lisansa
  uygun hazırlanmış, EXIF/IPTC/XMP ve yorum alanları taşımayan tek JPEG/PNG,
  en fazla 5 MiB ve 20 milyon piksel); `license-proof.bin`,
  `permission-proof.bin`, `privacy-proof.bin`, `expert-review.bin` (her biri
  en fazla 2 MiB). Her dosyanın tam baytlarının SHA-256 değeri manifestteki
  ilgili değerle eşleşmelidir. Belgelerin içeriği otomatik doğrulanmaz.

Bağımsız doğrulama sorumlusu, ayrıca onaylı ve ayrı bir özel klasörde
`validation-manifest.json` dosyasını `{dataset: "VALIDATION", area,
entries: [{id, assetSha256}]}` biçiminde ve her id için `asset.bin`
dosyasını hazırlar. Her varlığın hakları ve kişisel veri içermediği
insan tarafından doğrulanmalıdır. `apps/api` içinden:

```sh
node --import tsx scripts/build-visual-validation-index.ts HAIR /private/holdout-hair /private/review-hair
node --import tsx scripts/preflight-visual-reference.ts HAIR /private/review-hair
```

İlk komut mevcut indeksin üzerine yazmaz; yalnızca yeni, 0600 izinli hash
dizinini hazırlar. Ayrı doğrulama klasöründen hiçbir görüntü veya kanıt
referans klasörüne aktarılmaz.

Aynı komut `SKIN` ve `NAIL` için alan bazında uygulanır. Sonuç yalnızca alan,
manifest revision, doğrulama dizininin hash'i, kaynak adedi ve teknik
kontrol durumunu içerir; hata durumunda kaynak yolunu, içeriği veya uzman
kimliğini yazmaz. Değişen/olmayan dosyalar, bağlantılar, grup veya herkese
izinli dosyalar, yanlış format ve tam bayt düzeyinde holdout çakışması
reddedilir. Tam çözülmüş piksel eşitliği, farklı kayıpsız kodlamadan gelen
aynı görüntüyü de reddeder. Kayıplı yeniden kodlama, kırpma, ölçekleme ve
diğer yakın kopyalar için ayrıca bağımsız görsel inceleme gerekir; lisans,
açık izin, uzman imzası, kimliksizleştirme ve kalite bu hash'lerle
kanıtlanmaz. Başarılı
ön kontrol hiçbir yayın kaydı yaratmaz, pin ayarlamaz veya sağlayıcı çağırmaz;
`releaseApproved`, `humanReviewVerified` ve `providerValidated` false kalır.
