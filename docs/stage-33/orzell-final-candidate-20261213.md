# ORZELL birleşik sürüm adayı — 13 Aralık 2026

Aşama 7'nin doğrulanmış kaynak tabanı #356 başı `440a21fbe9432e954d40629f8c261d52b8dde8fa`. `pnpm-lock.yaml` SHA-256 değeri `eb27c39d94f45dd2e9789136f691de208e0e11f898bc3602f470c01f5de184dc`. CI #773, geçici PostgreSQL'de Prisma geçişlerini ve entegrasyon testlerini, çalışma alanı derlemeleri ile test, biçim, tip ve lint denetimlerini geçti. CI kanıtı bu kaynak revizyonuna aittir. [#356](https://github.com/umutbarut7-svg/Beauty-platform/pull/356) · [CI #773](https://github.com/umutbarut7-svg/Beauty-platform/actions/runs/49093359093)

| Kapı                               | Durum    | Kapanış kanıtı                                                                                                                 |
| ---------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| #356 kaynak doğrulaması            | PASS     | CI #773 ve eşleşen tam commit SHA                                                                                              |
| Birleşik aday incelemesi ve kabulü | AÇIK     | Güncel aday SHA'sı, zorunlu CI ve yetkili bağımsız inceleme. Korunan PR zinciri üzerinden alınır.                              |
| Web ve masaüstü etkileşimi         | AÇIK     | Aday ve izole API ile ortak test kaydı. İşletme değişimi, keşiften rezervasyona geçiş, kasa ve ayrı kiracı erişim sınırları.   |
| İmzalı fiziksel iPhone paketi      | BLOKE    | Bu adayın imzalı hedefi ve dağıtım yetkisi teyit bekliyor. Arşiv SHA-256, bundle kimliği, sürüm/build ve API hedefi eşleşmeli. |
| Fiziksel iPhone kabulü             | BEKLİYOR | İmzalı adayda tek birleşik test oturumu. Aşağıdaki cihaz kanıtı kaydedilir.                                                    |
| Android cihaz kabulü               | EN SON   | Adayın onaylı paket kimliği ve imzalı test paketi ile fiziksel cihaz kaydı.                                                    |
| Yayın ve pilot                     | BEKLİYOR | #24 güvenlik, gizlilik, finans, kurtarma ve kontrollü pilot koşulları ile yayın yetkisi.                                       |

## Güncel kaynaktan yerel proje üretimi

Üç geçmiş otomasyonun kaynak sabitlemeleri farklıdır. `stage33-native-builds.yml` eski `123e7339` ağacına `prepare-stage33-native.py` ile EPIFIZ önizleme katmanları uygular. `orzell-ios-simulator.yml` #320 `aa98097a` üzerine çevrimdışı ve imzasız simülatör çalışmasıdır. `orzell-android-emulator.yml` `589fe6ae` ve ona ait `stage33-native-config.cjs` kullanır. Orijinal kayıtları muhafaza edin. Yeni adayın üretimi, adayın kendi Expo yapılandırmasıyla ayrı gözden geçirilmiş bir iş akışı gerektirir.

1. Yetki verildiğinde tek kullanımlık bir checkout'ta birleşik adayın tam SHA'sını doğrulayın. Yukarıdaki sabitleme #356 kaynak tabanına aittir. Aşama 7 PR'ı ilerlerse son onaylanan SHA ve lockfile özetini yapı manifestine birlikte kaydedin.
2. CI'daki Node 24 ve pnpm 10.28.1 ile kilitli bağımlılıkları kurun ve ortak tip paketini derleyin. Expo'ya yalnızca onaylı izole API adresini `EXPO_PUBLIC_API_URL` olarak verin. Çevrimdışı simülatör için `https://127.0.0.1:9/api` kullanılabilir. Expo'nun açık ortam değişkenlerine gizli anahtar konmaz.
3. Kaynak ağacındaki `apps/mobile/app.json` ve `apps/mobile/app.config.js` ile yalnızca hedef platformun yerel projesini üretin. Mevcut uygulama ağacına önizleme betiği uygulanmaz. Yerel bağlantılar kapsamdaysa izole ve onaylı HTTPS alanı, platform ilişkilendirme dosyaları, imzalı yetki ve web geri dönüşü birlikte doğrulanır. `EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED`, `EXPO_PUBLIC_ORZELL_NATIVE_SERVICE_LINKS_ENABLED` ve `EXPO_PUBLIC_ORZELL_WEB_ORIGIN` yapı manifestine yazılır. Temel üretim adımları:

   ```sh
   pnpm install --frozen-lockfile
   pnpm --filter @beauty-platform/types build
   pnpm --filter @beauty-platform/mobile exec expo prebuild --platform ios --no-install --skip-dependency-update expo,react,react-native
   git diff --exit-code -- pnpm-lock.yaml apps/mobile/App.tsx apps/mobile/app.config.js
   ```

4. Üretilen hedefi imzalama öncesi doğrulayın. Build 1242 yapılandırması `com.orzell.app`, Apple takımı `CDL78S6U9A` ve 1.0.0 sürümünü kullanıyor. Android ayarı `dev.epifiz.preview` test kimliğini taşıyor. Bu yapılandırma değerleri imzalı dağıtım hedefinin onayı yerine geçmez. İmzalı hedef için onaylı kimliği, Apple takımını ve profili, ayrılmış benzersiz build numarasını ve iç test grubunu ayrıca doğrulayın. Android üretim adımı cihaz sırasının sonunda ve doğrulanmış Android hedefiyle planlanır.
5. Kaynak SHA'sı, kilit özeti, yapı akışı SHA'sı, platform, API hedefi, gizli olmayan bayraklar, paket kimliği ve sürümü, imza sınıfı, araç zinciri sürümü, arşiv SHA-256 ve işlem zamanını manifestte kaydedin. Simülatör veya emülatör kanıtını yalnızca kendi hedefiyle ilişkilendirin.

TestFlight 1241 ve ORZELL Acceptance 218 Build 1/2 önceki referanslardır. Acceptance 218 Build 2'nin imzalı yükleme ve test grubu atama kanıtı #320'ye aittir. Güncel aday için yeni imzalama, TestFlight ve dağıtım ayrı onaya bağlıdır. [Build 2 kanıtı](https://github.com/umutbarut7-svg/Beauty-platform/issues/24#issuecomment-7631095441)

## Tek birleşik fiziksel kabul

İzole API ve sentetik müşteri/işletme ile soğuk açılış, oturum, keşif ve paylaşılan bağlantı, rezervasyon ve iptal, işletme tarafında randevu/CRM/stok, sentetik tahsilat ve tek mutabakat, bakım geçmişi ve fotoğraf izin akışı, açık/koyu tema, ardından yeniden açılışta kalıcılık gözlenir. Her sonuç için PASS, FAIL veya BLOCKED durumuyla cihaz modeli, işletim sistemi, imzalı build, aday SHA'sı, izole API ve kanıt bağlantısı kaydedilir. Canlı sağlayıcı ve gerçek müşteri verisi ayrı pilot koşullarına bağlıdır. Önceki sürümlerin başarılı gözlemleri kendi sürümüne bağlı kalır. [Kabul ve yayın kapıları](https://github.com/umutbarut7-svg/Beauty-platform/issues/24)

Akıllı eşleştirme veya Bakım Asistanı sonucunda tek uygun şube ve uzman bulunan bir sentetik hizmet kullanın. Uzman fiyatı ve süresi katalog değerlerinden farklı olsun. Öneriyi açın, uygun saati seçin ve onaylayın. Ekrandaki tutar, para birimi ve süreyi işletmenin randevu ve CRM kaydıyla eşleştirin. İkinci senaryoda onaydan önce uzman fiyatını değiştirin. Yeni seçimi müşteri onaylayana kadar randevu ve CRM kaydının oluşmadığını doğrulayın. İşletme ile cihaz farklı saat dilimlerindeyse tarih ve saatleri işletme takvimine göre kontrol edin.

## Ürün ve deneyim kabul ölçütleri

[Kalıcı ürün direktifini](../../infra/production/INITIAL-LAUNCH.md#kalıcı-ürün-ve-teknoloji-direktifi) birleşik adayın tek kabul oturumunda uygulayın. Her yolculuğu aday SHA, platform ve özellik bayraklarıyla ilişkilendirin. Önceki başarılı ve etkilenmemiş kanıtı yeniden kullanın.

| Yolculuk               | Kabul koşulu                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Müşteri ve rezervasyon | Keşfet, akıllı eşleşme veya Bakım Asistanı sonucu doğru işletme ve hizmetle rezervasyona geçer. Güncel müsaitlik doğrulanır. Aynı gönderim çift rezervasyon oluşturmaz.                                                                                                                                                                                                                                           |
| İşletme ve büyüme      | Boş kapasite veya tekrar randevu önerisi doğru takvim ya da CRM ekranını açar. İzinli tavsiye/kampanya bağlantısından tamamlanan rezervasyona kadar ilişkilendirme mevcut veriyle izlenebilir. Öneri kendiliğinden kampanya başlatmaz.                                                                                                                                                                            |
| Günlük operasyon       | Yetkili kullanıcı randevudan CRM kaydına, stok ve tahsilat ekranlarına ulaşır. Stok uyarısı doğru işletmenin ürünlerini gösterir. Finansal tahmin para birimlerini ayrı tutar ve yetersiz veriyi belirtir. Tekrar gönderim tahsilatı veya stok hareketini çoğaltmaz.                                                                                                                                              |
| Mevcut B2B             | Alıcı ve tedarikçi kendi yetkili taraftan teklif notunu ve yanıtı görür. Diğer işletmelerin ticari verisi kapalıdır. Teklife özel sohbet pilot sonrasındadır.                                                                                                                                                                                                                                                     |
| Etkileşim ve bütünlük  | İlgili ekrandan temel işlemin sonraki güvenli adımı 1–3 dokunuş veya tıklama hedefiyle ölçülür. Rezervasyon ve ödeme gibi işlemlerin zorunlu alanları ve onayları ayrıca kaydedilir. Eğitim verilmeden mobil, web ve masaüstünde görev tamamlanır. Eylemler anlaşılır etiketli, klavyeyle ve ekran okuyucuyla erişilebilirdir. Hata, boş sonuç ve bağlantı kaybından güvenli çıkış vardır. Android son sıradadır. |
| Performans ve güven    | Aynı görev ve koşullarda etkileşim sayısı, görev süresi, p95 yanıt süresi, hata oranı ve ücretli sağlayıcı çağrıları karşılaştırılır. Kural tabanlı okuma işleminde ücretli AI çağrısı sıfırdır. İzolasyon, onaylar ve finans kayıtları uçtan uca korunur.                                                                                                                                                        |

Pilot ölçümlerinde süre, örnek sayısı, başlangıç değeri ve sonuç birlikte görülür. Sentetik kabul ve canlı pilot ayrı kaydedilir. Karşılaştırma için eşdeğer görev, cihaz ve ağ koşulları kullanılır. Ölçüm yoksa sonuç açık kalır.

Web ve masaüstü müşteri kabulünde, güncel eşleşmesi bulunan kayıtlı bir hizmet talebiyle başlayın. Randevu seçenekleri aynı oturumda ve doğru işletme ile hizmet için açılır. Tek uygun konum ve uzman olduğunda ilk saatler otomatik yüklenir. Saati seçip talebi onaylayın ve oluşan kaydın Hesabım bölümünde göründüğünü doğrulayın. Yanlış şube veya işletmenin yerel takviminde farklı bir gün içeren teklif gösterilmez. Kampanya izni yalnız kampanya bağlantısından gelen akışta verilebilir.

İşletme kabulünde tamamlanan randevudan adisyonu açın. iPhone aynı eylemle kayıtlı adisyonu, kalan tutarı ve işletme hesabının finansal kurtarma durumunu alır. Bekleyen işlem veya doğrulanamayan kurtarma durumu yeni yazmayı kapalı tutar. iPhone ve webde tam kalan tutarı veya bir kısmını hazırlayın. Önizlemede ödeme yöntemi ve tutarı doğrulayıp kaydı ayrıca onaylayın. Sarfı açtığınızda kayıtlı fiş varsa onu, ilk kayıtsa ilgili işletmenin ürünlerini görün. Stok düşümünü yalnız sarf onayından sonra kontrol edin.

Kampanya kabulünde izinli bir kampanya bağlantısıyla gelen randevuyu tamamlayın ve sentetik tahsilat ile kısmi iade kaydedin. Finans yetkili büyüme panelinde kampanyanın tahsilatını ve iade sonrası tutarını ilgili para biriminde doğrulayın. Ölçüm izni geri çekildiğinde o randevu kampanya toplamından çıkar, finans kaydı korunur. Beauty Passport önerisi açık ve uygun olduğunda iPhone’da rezervasyon ekranına, işletme asistanındaki kapasite gözlemi ise güncel randevu listesine bağlanır.

| Başarı göstergesi    | Ölçüm                                                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Müşteri memnuniyeti  | Gönüllü kısa memnuniyet yanıtlarının puanı ve yanıt sayısı                                                                                                            |
| İşlem kolaylığı      | Yardımsız tamamlanan görevler / gözlenen görevler. Tamamlanma süresi ve etkileşim sayısı ayrıca kaydedilir.                                                           |
| Rezervasyon dönüşümü | Onaylanan benzersiz rezervasyonlar / rezervasyona başlayan benzersiz oturumlar                                                                                        |
| Müşteri sadakati     | 30 gün içinde yeniden tamamlanan rezervasyonu olan müşteri sayısı / 30 günlük takibi tamamlanmış müşteri grubu                                                        |
| İşletme kazancı      | Karşılaştırılabilir pilot dönemlerinde işletme ve para birimi başına doğrulanmış tahsilatlar eksi iade ve işlem ücretleri. Kayıtlı işletme giderleri ayrı gösterilir. |
| Organik tavsiye      | Ücretli olmayan izinli tavsiye bağlantısıyla ilişkilendirilmiş ilk tamamlanan rezervasyonlar / ilk tamamlanan rezervasyonlar                                          |

Ölçümde mevcut izinli kayıtları ve toplu sonuçları kullanın. Müşteri kimliği, özel mesaj, tedarikçi notu ve ödeme ayrıntılarını kabul kaydına taşımayın. Sonuçlar doğrulanana kadar rakip üstünlüğü veya ticari kazanç beyan edilmez. Bağımsız inceleme, fiziksel iPhone ve mevcut ayrı yayın onayları final kapılarıdır.

## İmzalı iOS yapılandırma ön kontrolü

Expo SDK 57'nin çevrimdışı çözümlemesinde ORZELL, `com.orzell.app`, Apple takımı `CDL78S6U9A`, sürüm `1.0.0`, build `1` ve Android önizleme paketi `dev.epifiz.preview` görüldü. Bunlar kaynak değerleridir. App Store Connect kaydı, boş build numarası, sertifika ve profil eşleşmesi imzalama yetkili ortamında doğrulanır. Kaynak yapılandırmasında iOS uygulama ikonu tanımlı değildir. Repo içindeki onaylı O/Z referans görseli ekran markası olarak korunur. Cihaz ikonunda O/Z kullanılacaksa onaylı bağımsız ikon dosyası ve arşivdeki ikon doğrulanır.

İmzalı iOS adayının Expo config, prebuild ve arşiv adımlarında aynı ortam değerlerini kullanın:

- `ORZELL_SIGNED_IOS_CANDIDATE=true`
- `ORZELL_IOS_APPROVED_BUNDLE_ID`, `ORZELL_IOS_APPROVED_TEAM_ID`, `ORZELL_IOS_APPROVED_VERSION`, `ORZELL_IOS_APPROVED_BUILD_NUMBER`
- `ORZELL_IOS_APPROVED_API_URL` ve `EXPO_PUBLIC_API_URL` için aynı onaylı izole HTTPS API adresi

Bu ön kontrol yapılandırma eşleşmesini denetler. API ortamının fiziksel izolasyonu, TestFlight hedefi ve imzalama yetkisi ayrıca doğrulanır. Onay değerleri config'i değiştirmez. Hedef kimlik, sürüm veya build değeri kaynaktan farklıysa önce korumalı PR zincirinde onaylı yapılandırma değişikliğini kaydedin. Normal geliştirme ve geçmiş imzasız aday iş akışları bu bayrağa bağlı değildir.

## ORZELL 1.0.0 build 1242 hazırlığı

Kullanıcının App Store Connect'te doğruladığı mevcut kayıt ORZELL, Apple uygulama ID `6826621993`, SKU `ORZELL-IOS-001` ve paket kimliği `com.orzell.app`. Son görünen build 1241. Build 1242 yeni aday olarak Expo'da ayarlandı. Kullanılabilirliği yükleme öncesi mevcut kayıttaki bekleyen yüklemelerle birlikte doğrulanır. Hedef mevcut `ORZELL iç test` grubu, doğrulanmış mevcut test kullanıcısı ve iPhone 17 Pro Max.

`apps/mobile/assets/orzell-ios-icon.png`, onaylı JPEG'in üst O/Z monogramının `600x600+324+0` alanından kare kırpma ve orantılı ölçekleme ile elde edildi. Orijinal kaynak korunuyor. iOS yapılandırması 1024×1024 opak PNG'yi kullanıyor. Çevrimdışı Expo ön kontrolü kimliği, 1.0.0 build 1242 ve ikon yolunu sentetik HTTPS ortamıyla doğruladı. Gerçek izole hedef, arşivdeki profil/sertifika eşleşmesi ve iç dağıtım imzalama ortamında doğrulanacak.

İmzalı aday hazırlanırken `ORZELL_IOS_APPROVED_SOURCE_SHA` tam, onaylı kaynak SHA'sı olmalı ve `git rev-parse HEAD` ile birebir eşleşmeli. Kaynak ve onaylı API adresi üretilen iOS `Info.plist` dosyasına yazılır. Arşivden `ORZELLApprovedSourceSHA` ve `ORZELLApprovedAPIURL` değerlerini yayın manifestiyle karşılaştırın. Bu değerler build kaydını bağlar; cihaz kabulünde API bağlantısını ayrıca doğrulayın. İmzalı adayda yerel hizmet bağlantıları açıksa `ORZELL_IOS_APPROVED_WEB_ORIGIN` ile `EXPO_PUBLIC_ORZELL_WEB_ORIGIN` birebir eşleşmeli. İlişkilendirme, imza ve TestFlight için mevcut ayrı onaylar geçerlidir.

Tercih edilen kabul hedefi, uygun mevcut bilgisayarda ayrı sentetik PostgreSQL ve aday API'si ile yalnız test cihazına açık HTTPS erişimi. Bu yöntem yeni bulut sunucusu gerektirmez. Mevcut yetkili özel ağ kullanılır. Sonlandırılmış AWS ortamı kapsam dışı. Kurulum, harcama, imzalama ve yükleme ayrı onaya bağlıdır.
