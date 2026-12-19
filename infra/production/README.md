# ORZELL Stockholm üretim temeli

Bu şablon, tek uygulama sunucusu ve yönetilen PostgreSQL ile ilk kontrollü üretim trafiğini hedefler. Uygulama/worker imajları ve migration mevcut Docker hedeflerinden üretilir. Preview bootstrap betiği preview veritabanı ve dev sırlarını kullanır. Üretim Compose dosyası bu giriş noktasını `entrypoint.cjs` ile değiştirir. AI ve diğer canlı sağlayıcıları açma yetkisi bu dağıtım tanımından bağımsızdır.

## Veritabanı yetkileri

Yalnız üretim `orzell` veritabanında, doğrulanmış TLS üzerinden bootstrap sahibi `orzell_admin` ile `bootstrap-roles.sql` çalıştırılır. SQL parola almaz ve yeni rolleri NOLOGIN oluşturur. Yetkili operatör ayrı SCRAM parolalarını güvenli oturumda atayıp rollere LOGIN verir ve yalnız ilgili konteynerlere salt okunur sır dosyası bağlar. Mevcut nesnelerin farklı sahibinden otomatik devir yapılmaz.

Migration konteyneri Prisma geçişi başarılı olduktan sonra `runtime-grants.sql` ile uygulama rolüne tablolar için DML, diziler için kullanım izni verir. `_prisma_migrations`, görüşler ve DDL bu yetkilerin dışında kalır. Görüş kullanan özellikler için gereken erişim tenant etkisi incelenerek açıkça eklenir.

## Üretim süreçleri

- Mevcut API ve migration imajlarını onaylı digest değerleriyle `ORZELL_API_IMAGE` ve `ORZELL_MIGRATION_IMAGE` olarak ver. `ORZELL_DB_HOST` RDS uç noktasını, `ORZELL_RDS_CA_FILE` doğrulanmış AWS CA paketini göstermeli.
- Uygulama ve migration parolalarını ayrı, yalnız ilgili süreçlere okunabilir dosyalarda tut. Mevcut API/worker çalışma ayarlarını korumalı `ORZELL_RUNTIME_ENV_FILE` üzerinden sağla. `DATABASE_URL` üretim giriş noktasında, parolayı yazdırmadan üretilir. API ve worker için `orzell_app`, migration için `orzell_migrate` kullanılır.
- API ve worker, mevcut EC2 uygulama kimliğini kullanabilmek için host ağına bağlanır. Yalnız güvenilir ve digest ile sabitlenen üretim süreçleri bu ağda çalıştırılır. Güvenlik grubunda 3001 kapalı kalır. Mevcut HTTPS gateway API'ye host loopback üzerinden bağlanır. Migration özel profildedir ve ayrı sır dosyasını kullanır.
- Onaylı snapshot ve yayın penceresi hazırken [ilk yayın sırasındaki `initial-launch.py stage` adımını](INITIAL-LAUNCH.md#uygulama-sırası) kullanın. Bu adım onaylı digest’leri ve snapshot’ı doğrular, migration sonucunu kaydeder ve API, worker ve işletme panelini gateway kapalıyken hazırlar.

## Müşteri ve işletme HTTPS katmanı

`compose.ingress.yml`, onaylı müşteri web/gateway ve işletme paneli imajlarını mevcut API'ye bağlar. Yönetim paneli hostta yalnız loopback port 3000 üzerinden erişilebilir. Gateway API'ye 3001 üzerinden ulaşır. Web ve yönetim hostları kendi `/api` bağlantısını kullanır. İmajları ilgili HTTPS API adresleriyle derle ve onaylı digest değerlerini kullan.

`ORZELL_WEB_HOST`, `ORZELL_ADMIN_HOST` ve `ORZELL_LINKS_HOST` için doğrulanmış ayrı üretim DNS adları gerekir. Mevcut canlı link adresi veya DNS kaydı ancak yönlendirme, rollback ve dağıtım ayrı ayrı onaylandığında değiştirilir. Bağlantı hostu yalnız hizmet keşfi, rezervasyon sayfası, gerekli statik dosyalar ve onaylı iOS ilişkilendirme dosyasını sunar. Android dağıtım hedefi ayrı kabul aşamasında doğrulanır.

DNS hazırlığı ve ayrı trafik açılışı onayı tamamlandığında [ilk yayın sırasındaki `initial-launch.py open` adımını](INITIAL-LAUNCH.md#uygulama-sırası) kullanın. Gateway kayıtlı adayla açılır ve üretim TLS durumunu ayrı kalıcı volume’da tutar. DNS, sertifika ve gerçek HTTPS `/health/ready` sonucu canlı kabulde doğrulanır. Katalog açıldığında `verify-public-release.py` seçilen yayınlanmış işletme/hizmet kimliğiyle katalog, CORS, hizmet sayfası ve iOS bağlantısını salt okunur kontrol eder. İlk rezervasyon kabulü için mevcut işletme/hizmet kapsamını `ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED` üzerinden API ve web birlikte kullanır. Kampanya ve rezervasyon ayarları varsayılan olarak kapalıdır.

### Müşteri edinimi ve web çalışma alanı

Müşteri hostu Keşfet, Hesabım, bekleme listesi ve geçerli referans önizlemelerini mevcut Next uygulamasına yönlendirir. Bağlantı hostu bu müşteri yollarına gelen GET ve HEAD isteklerini onaylı müşteri hostuna taşır. Randevu hedefi ve sorgu parametreleri korunur. Referans önizlemesi dönüşüm veya ödül üretmez.

Keşif ve hesap için mevcut `ORZELL_WEB_DISCOVERY_ENABLED` ve `ORZELL_WEB_CUSTOMER_ENABLED` ayarları kullanılır. Bekleme listesi ve başvuru sırasıyla `ORZELL_WEB_WAITLIST_ENABLED` ve `ORZELL_LAUNCH_INTEREST_ENABLED` ile açılır. `ORZELL_REFERRAL_SHARE_ENABLED` referans önizlemesi ve hesap içi paylaşımı denetler. Compose bu özellikleri varsayılan olarak kapalı tutar ve web paylaşım adresini üretim müşteri hostundan alır.

Randevu mesajlaşması için mevcut `ORZELL_APPOINTMENT_MESSAGING_ENABLED` ayarı API ve web paneline aynı değerle aktarılır. Varsayılan değer kapalıdır. Mobil adayda mevcut iOS ayarı ayrıca gerekir. Müşteri ve işletme navigasyonu kendi onaylı üretim HTTPS hostlarına gider. İşletme paneli müşteri hostuna açılmaz.

Randevu mesaj bildirimleri yalnız uygulama içinde ve genel metinle teslim edilir. Gönderim ve bildirim aynı veritabanı işleminde kaydedilir. Hassas içerik veya mesaj önizlemesi e-postaya, SMS'e ya da push sağlayıcısına aktarılmaz. İlk kontrollü açılış öncesinde gerçek cihazda randevu sahibi, atanmış personel değişikliği, bildirim tercihi, okundu kaydı, engelleme, moderasyon ve kapalı özellik senaryolarını doğrula.

### Kamusal politika sayfaları

Müşteri HTTPS hostu `/privacy`, `/terms`, `/data-deletion` ve `/support` yollarını sunar. Onaylı tam Türkçe metinleri üretim Compose ortamına sırasıyla `ORZELL_PUBLIC_PRIVACY_TEXT`, `ORZELL_PUBLIC_TERMS_TEXT`, `ORZELL_PUBLIC_DATA_DELETION_TEXT` ve `ORZELL_PUBLIC_SUPPORT_TEXT` olarak aktar. Çok satırlı metinleri Compose ortamında gerçek satır sonlarıyla sağla. Destek metni gerçek ve onaylı iletişim/başvuru kanalını içermelidir. Bunlar halka açık içerik alanlarıdır. Sır, müşteri bilgisi ve taslak metin içermezler.

Metni tanımlanmamış sayfa 404 döndürür. Mağaza ve sağlayıcı panellerine eklemeden önce yayın onayı alınmış metinlerin üretim HTTPS adresinde oturumsuz açıldığını ve güncel sürümü gösterdiğini doğrula. Ayrı yetkili HTTPS kabulünde, dört bağımsız onaylı metni yukarıdaki ortam değişkenlerine güvenli biçimde sağlayıp `python3 verify-public-release.py --web-host APPROVED_WEB_HOST --policies-only` çalıştır. Bu salt okunur kontrol müşteri/işletme kaydı gerektirmez; yönlendirme, 404, yanlış HTML/SPA fallback ve onaylı içerikten farklı metni reddeder. Başarı yalnız sunulan metin eşleşmesini doğrular; hukuki onay, sağlayıcı kabulü veya dağıtım yetkisi değildir. Gerçek URL/metin kabulünü kullanıcı erişimi ve App Store beyanı öncesinde ayrı kaydet; katalog doğrulamasının yerine kullanma.

## Kapasite ve süreklilik

- Her API süreci için en çok 8, worker için 4 ve migration için 1 Prisma bağlantısı ayrılır. Havuz bekleme sınırı 10 saniyedir. Replika eklemeden önce toplam havuz bütçesi ile yönetim/göç rezervini ölçülen PostgreSQL `max_connections` ve yük sonuçlarıyla karşılaştır. Host ağındaki 3001 portu nedeniyle aynı makinede ikinci API kopyası açılmaz. Birden fazla host için giriş katmanı ve kapasite bütçesi ayrı doğrulanır.
- Worker varsayılan olarak yalnız gizlilik temizliği yapar. `ORZELL_WORKER_MODE=full` ancak ilgili iş ve sağlayıcı onaylarıyla kullanılır. Sağlık kontrolü son tamamlanan döngüyü izler ve fiziksel silme teslimatını kanıtlamaz. Docker'ın unhealthy durumunu operatöre ileten alarm bağlantısını canlı öncesi doğrula.
- API, worker ve migration log dosyaları konteyner başına 30 MB civarında sınırlandırılır. RDS bağlantı ve EC2 CPU kredi alarmlarının gerçek hesapta SNS hedefine ulaştığını doğrula.

## İmaj ve AWS açılış doğrulaması

İnceleme kaydından uygulama SHA'sını ve dört ECR referansını içeren, sır taşımayan release manifestini kullan. Beklenen şekil `{"applicationSha":"<40 hex>","images":{"api":"...@sha256:...","migration":"...@sha256:...","admin":"...@sha256:...","gateway":"...@sha256:..."}}`. Üretim imaj ve hostname değişkenleriyle `verify-release.py --manifest <manifest> --expected-sha <incelenen-sha> --account <hesap>` çalıştır. Manifest üretici imzası yerine geçmez; digest kaynağı bağımsız inceleme kanıtında yer alır.

Yetkili AWS oturumunda imajlar mevcut olduğunda `--check-ecr` ile gerçek digest kayıtlarını doğrula. RDS oluşturulmuşsa `--rds-id` ayrıca özel ağ, şifreleme, silme koruması, TLS parametresi, yedek saklama ve güncel PITR zamanını okur. PITR zamanının bulunması, geri yükleme denemesinin tamamlandığını göstermez. Bu komutlar kaynak açmaz, yükleme veya geri yükleme başlatmaz.

## Yayın öncesi doğrulama

1. Stockholm'da PostgreSQL 17'nin desteklenen minor sürümünü ve pgvector uzantısını doğrula. App ve worker için ayrı yetkili uygulama DB rolü, migration için ayrı DDL rolü hazırla. RDS master sırrı yalnız yetkili bootstrap işlemi için kullanılır.
2. Mevcut sertifika/DNS ve HTTPS gateway akışını üretim hostlarına bağla. DB bağlantısında AWS RDS CA ile sertifika kontrolünü ve TLS'i zorunlu tut. EC2 IMDSv2 hop limiti 1; sağlayıcı erişimini yalnız yetkili süreçlere teslim eden kimlik bağlaması doğrulanmalı.
3. İmajları SHA/digest ile sabitle. Migration öncesi snapshot al. Ayrı geri yükleme denemesinde kapsamlı migration ve veri bütünlüğü kontrolü yap. Bir sürüm geri alınırken şema geriye uyumlu kalmalı. Geriye uyumsuz değişikliklerde DBA onayı ve doğrulanmış veri uzlaştırma planı gerekir.
4. Mevcut SSM yönetim yolunu, EC2 ve RDS alarm teslimini, ayrıca HTTPS readiness, worker heartbeat, kuyruk ve kasa/mutabakat ölçümlerini doğrula. Tarih/SHA/kanıt ekle. Gerçek sağlayıcılar yalnız ayrı yetki ve mevcut test kanıtı ile açılır.
5. DB snapshot, PITR geri yükleme, uygulama ve worker kontrollü yeniden başlatma ve iPhone bütünleşik kabulü geçmeden gerçek kullanıcı erişimini açma. Android kabulü son fiziksel adımdır.

## İşletme maliyeti

Aylık 730 saat, tek AZ, On-Demand, kredi veya taahhüt indirimi yok. EC2 t3.medium yaklaşık 31,54 USD, RDS db.t4g.small yaklaşık 24,09 USD ve IPv4 yaklaşık 3,65 USD. 30 GiB EBS ve 30 GiB RDS depolamayla temel yaklaşık 65 USD/ay. Düşük pilot hacmi için toplam AWS planlama aralığı 70–85 USD/ay (vergi hariç). Depolama, ağ, yedekleme, log, alarm, kayıt deposu ve DNS ücretleri kullanıma bağlıdır. OpenAI, ödeme ve mesajlaşma ücretleri ayrıdır. Gerçek hesap/vergi tahmini ayrıştırılmadan provision etme. Tek EC2 ve tek-AZ DB arızasında kesinti beklenir; bu yapılandırma çok-AZ yüksek erişilebilirlik sağlamaz.
