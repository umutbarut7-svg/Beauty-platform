# API

NestJS ve Fastify tabanlı modüler monolit API ile background worker giriş
noktaları için ayrılmıştır. Domain modülleri transport ve persistence
detaylarından bağımsız tutulmalıdır.

## Google İşletme Profili bağlantı pilotu

Google OAuth varsayılan olarak kapalıdır. Kontrollü pilot için kayıtlı Google
OAuth web uygulaması, onaylı İşletme Profili erişimi ve aşağıdaki sunucu
değerleri gerekir. Değerleri istemci ortamına veya Git'e eklemeyin.

- `ORZELL_GOOGLE_OAUTH_ENABLED=true` hesap bağlantısını açar.
- `ORZELL_GOOGLE_OAUTH_CLIENT_ID` ve `ORZELL_GOOGLE_OAUTH_CLIENT_SECRET`
  Google web uygulaması kimlik bilgileridir.
- `ORZELL_GOOGLE_OAUTH_REDIRECT_URI` kayıtlı HTTPS dönüş adresidir ve
  `/connectors/oauth/google/callback` ile biter.
- `ORZELL_CONNECTOR_KEYS` anahtar kimliğini 32 baytlık base64url AES
  anahtarına eşleyen JSON nesnesidir. `ORZELL_CONNECTOR_ACTIVE_KEY` yeni
  kayıtların anahtar kimliğidir. Rotasyonda eski anahtarı, eski kayıtlar
  yenilenene veya bağlantılar tekrar kurulana kadar erişilebilir tutun.

Bağlantı ORZELL içinde kaldırıldığında o işletmenin şifreli token kayıtları ve
bekleyen yetkilendirmesi silinir. Google hesabındaki uygulama iznini kaldırmak
ayrı bir Google işlemi gerektirir. Bağlantı kaydı sağlayıcının canlı durum
kontrolü yerine kullanılmaz.

Google yetkilendirme ayrıntıları [OAuth web sunucusu kılavuzunda](https://developers.google.com/identity/protocols/oauth2/web-server) yer alır.

## Meta, YouTube ve TikTok bağlantı pilotları

Her sağlayıcı için bağımsız web uygulaması kimliği, sunucu sırrı ve kayıtlı
HTTPS dönüş adresi kullanın. Yapılandırma yoksa bağlantı kapalıdır.

| Sağlayıcı | Sunucu değişkeni öneki  | Dönüş adresi sonu                    |
| --------- | ----------------------- | ------------------------------------ |
| Meta      | `ORZELL_META_OAUTH_`    | `/connectors/oauth/meta/callback`    |
| YouTube   | `ORZELL_YOUTUBE_OAUTH_` | `/connectors/oauth/youtube/callback` |
| TikTok    | `ORZELL_TIKTOK_OAUTH_`  | `/connectors/oauth/tiktok/callback`  |

Her önek için `ENABLED`, `CLIENT_ID`, `CLIENT_SECRET` ve `REDIRECT_URI`
gerekir. TikTok web uygulamasının client key değeri `CLIENT_ID` alanına
girilir. Meta için ayrıca uygulamayla uyumlu `ORZELL_META_GRAPH_VERSION`
gerekir. OAuth uygulama izinleri ilgili sağlayıcıdan alınır. İstemciye
uygulama sırrı veya token verilmez.

Meta bağlantısı sayfa keşfi izinleriyle başlar. Facebook gönderi pilotu
için `ORZELL_META_PUBLISH_ENABLED=true`, bağlı Instagram hesabını
keşfetmek için `ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED=true` ve
reklam ölçümlerini okumak için `ORZELL_META_ADS_SYNC_ENABLED=true`
ek OAuth izni gerektirir. Yetki kapsamı değiştiğinde hesap yeniden bağlanır.
Süresi dolan Meta yetkisi yeniden bağlanarak alınır.

Instagram Reels pilotu için bağlı profesyonel hesap, Instagram içerik
yayınlama izni ve `ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED=true`,
`ORZELL_META_INSTAGRAM_PUBLISH_ENABLED=true`,
`ORZELL_META_INSTAGRAM_REELS_ENABLED=true` gerekir.
`ORZELL_INSTAGRAM_PILOT_BUSINESS_ID` tek yetkili işletmeyi,
`ORZELL_INSTAGRAM_PILOT_REEL_URL` ise önceden onaylanan herkese açık
`.mp4` veya `.mov` dosyasını belirtir. Video adresi
`ORZELL_PUBLIC_ORIGIN` ile aynı HTTPS kökeninde olmalıdır. Yayın açık
işletme onayıyla başlar. Sağlayıcı videoyu işledikten sonra panel onaylanan
yayını ilk medya kapsayıcısını kullanarak tamamlar.

YouTube ayrı salt okunur yetki kullanır. Google İşletme Profili yetki
kayıtlarıyla paylaşılmaz. ORZELL içinden bağlantıyı kaldırmak yalnızca
seçili işletme ve sağlayıcının yerel kayıtlarını siler. Sağlayıcı
hesabındaki uygulama yetkisi ayrıca yönetilir.

### YouTube video görünürlüğü

Özel yükleme varsayılandır. Mevcut varlık SHA-256 doğrulaması ve işletme
yetkileri uygulanır. Denetlenmiş API projesiyle kontrollü pilotta
`ORZELL_YOUTUBE_AUDITED_PROJECT_ENABLED=true` ve
`ORZELL_YOUTUBE_AUDITED_PILOT_CHANNEL_ID` ayarlanır. Yalnızca bu kanal için
kullanıcı özel, liste dışı veya herkese açık seçeneklerinden birini seçebilir.
Yükleme onayında kanal ve seçilen görünürlük gösterilir.

Panel yükleme isteğinin kabulünü, işlemeyi ve YouTube’un onaylanan
görünürlükte hazır olduğunu ayrı gösterir. Görünürlük sağlayıcı tarafında
değiştiğinde veya denetim kısıtı nedeniyle özel kaldığında yayın başarı
olarak gösterilmez. Pilot anahtarı YouTube proje denetiminin yerine geçmez.
[YouTube API denetim koşulu](https://developers.google.com/youtube/data/revision_history)
ve [yükleme arayüzü gereksinimleri](https://developers.google.com/youtube/terms/required-minimum-functionality)
uygulanır.

### TikTok doğrudan video yayını

Doğrudan yayın kendi `ORZELL_TIKTOK_DIRECT_OAUTH_` yapılandırmasını ve
`/connectors/oauth/tiktok_direct/callback` HTTPS dönüş adresini kullanır.
Bu kayıt yalnızca `user.info.basic` ve `video.publish` izinlerini ister.
TikTok envanteri ve gelen kutusu yetkileri kendi mevcut bağlantısında kalır.

Canlı pilot için önce TikTok Content Posting API denetimi ile `video.publish`
izni tamamlanır. Ardından `ORZELL_TIKTOK_DIRECT_AUDITED_APP_ENABLED=true`
ve TikTok’ta sahipliği doğrulanmış
`ORZELL_TIKTOK_DIRECT_APPROVED_PREFIX` tanımlanır. Bu önek,
`ORZELL_PUBLIC_ORIGIN` ile aynı HTTPS kökenini ve eğik çizgiyle biten özel
bir yolu kullanır. `ORZELL_TIKTOK_DIRECT_MEDIA` bir işletme kimliği
haritasıdır. Her kayıt `openId`, `videoUrl` ve `durationSeconds` içerir.
Her `videoUrl`, doğrulanmış önek altında, herkese açık, sürümü sabitlenmiş
ve yönlendirmesiz bir MP4 dosyasına işaret eder.

Yayınlayan kişi videoyu ve hedef hesabı görür, görünürlüğü seçer,
ticari içerik ve etkileşim seçeneklerini inceler ve gönderimi açıkça
onaylar. Web ve masaüstünde video panelde oynatılır. Yerel mobil
uygulamada aynı sabitlenmiş video sistem tarayıcısında açılır ve kullanıcı
panele dönüp önizlemeyi incelediğini işaretler. Mobil önizleme akışı
TikTok’un uygulama denetimine sunulur. TikTok’un isteği alması ve yayını
tamamlaması ayrı durumlardır.
[İçerik paylaşım kuralları](https://developers.tiktok.com/docs/en/content-sharing-guidelines)

## Google Takvim pilotu

Takvim listesi için ayrı `ORZELL_GOOGLE_CALENDAR_OAUTH_` yapılandırması
kullanılır. HTTPS dönüş adresi `/connectors/oauth/google_calendar/callback`
ile biter. İşletme Profili ve YouTube yetkileriyle kimlik bilgisi paylaşılmaz.
Envanter uç noktasını etkinleştirmek için sunucuda
`ORZELL_GOOGLE_CALENDAR_SYNC_ENABLED=true` gerekir. OAuth yetkisi
`calendar.calendarlist.readonly` ile sınırlıdır. İşletme paneli takvim
adlarını ve birincil takvim bilgisini gösterir. Etkinlik verisi okunmaz.

## TokenX terminal pilotu

Sorgu varsayılan olarak kapalıdır. Kontrollü pilotta
`ORZELL_TOKENX_TERMINAL_READ_ENABLED=true`,
`ORZELL_TOKENX_PILOT_BUSINESS_ID` ve
`ORZELL_TOKENX_PILOT_TERMINAL_ID` tek işletme ve terminali tanımlar.
`ORZELL_TOKENX_AUTH_ORIGIN`, `ORZELL_TOKENX_TERMINAL_ENDPOINT`,
`ORZELL_TOKENX_CLIENT_ID` ve `ORZELL_TOKENX_CLIENT_SECRET` için sağlayıcının
onayladığı ortam bilgileri kullanılır. Uç noktalar TokenX HTTPS alan adlarında
olmalıdır. Finans okuma izni olan kullanıcı, panelden terminal modunu
sorgulayabilir. Sorgu ödeme, ekstre alımı veya mutabakat kaydı oluşturmaz.

`ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT` ayarlandığında aynı pilot
işletmenin terminalindeki kısım numaraları ve KDV oranları ayrıca okunabilir.
Sağlayıcının onaylı Get Fiscal Parameters HTTPS adresini kullanın. Canlı
sorgu pilot için kapalı kalır. Hizmetler vergi kısımlarına otomatik eşlenmez.

TokenX ödeme bildirimleri, ayrı `ORZELL_TOKENX_WEBHOOK_ENABLED=true` ayarıyla
`POST /payment-webhooks/tokenx` rotasında kabul edilir. Pilot işletme, istemci
ve terminal aynı sunucu ayarlarından doğrulanır. Sağlayıcı
`Authorization: Bearer <secret>` başlığında yalnızca bu uç nokta için
ayrılmış `ORZELL_TOKENX_WEBHOOK_SECRET` değerini iletmelidir. En az 32
rastgele baytı base64url biçiminde kodlayın. Yalnızca sepet referansı ve olay
türü kaydedilir. İletilen tutarlar, kart ve fiş ayrıntıları işlenmez.
Bildirimler kasa veya ödeme defterine yazmaz.

Google Analytics için ayrı `ORZELL_GOOGLE_ANALYTICS_OAUTH_` yapılandırması
ve `/connectors/oauth/google_analytics/callback` dönüş yolu kullanılır.
Rapor için ayrıca `ORZELL_GOOGLE_ANALYTICS_REPORT_ENABLED=true`,
`ORZELL_GOOGLE_ANALYTICS_PILOT_BUSINESS_ID` ve
`ORZELL_GOOGLE_ANALYTICS_PROPERTY_ID` gerekir. Rapor işletmenin seçili GA4
mülkündeki son 30 tamamlanmış günün toplamlarını gösterir.

Google Places doğrulaması için `ORZELL_GOOGLE_PLACES_ENABLED=true`,
`ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID`, `ORZELL_GOOGLE_PLACES_PLACE_ID`
ve Places API ile sınırlandırılmış sunucu anahtarı
`ORZELL_GOOGLE_PLACES_API_KEY` gerekir. Canlı sorgu pilot onayıyla açılır.

Google Ads hesap envanteri için ayrı `ORZELL_GOOGLE_ADS_OAUTH_`
yapılandırması ve `/connectors/oauth/google_ads/callback` dönüş yolu gerekir.
`ORZELL_GOOGLE_ADS_SYNC_ENABLED=true`,
`ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID`,
`ORZELL_GOOGLE_ADS_API_VERSION` ve `ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN`
pilot envanter sorgusunu açar. Kampanya değişikliği ve harcama yapmaz.

Google İşletme Profili değerlendirmeleri, işletme fotoğraf kayıtları ve
rezervasyon bağlantısı uygunluk sorgusu mevcut Google yetkisiyle çalışır.
Pilot için ayrı ayrı `ORZELL_GOOGLE_REVIEW_SYNC_ENABLED`,
`ORZELL_GOOGLE_MEDIA_SYNC_ENABLED` ve
`ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED` kullanılır.

WhatsApp teslimat bildirimleri pilotta `/connector-webhooks/whatsapp`
üzerinden alınır. `ORZELL_WHATSAPP_WEBHOOK_ENABLED=true`,
`ORZELL_WHATSAPP_WEBHOOK_APP_SECRET` ve
`ORZELL_WHATSAPP_WEBHOOK_VERIFY_TOKEN` gerekir. Bildirimler kayıtlı pilot
WABA ve gönderen numarasına ve mevcut ORZELL hatırlatma makbuzuna bağlanır.

Google rezervasyon bağlantısı yazımı ayrıca
`ORZELL_GOOGLE_PLACE_ACTION_CREATE_ENABLED`,
`ORZELL_GOOGLE_PLACE_ACTION_PILOT_BUSINESS_ID` ve
`ORZELL_GOOGLE_PLACE_ACTION_PILOT_LOCATION_ID` ile tek işletme ve konuma
sınırlandırılır. Yalnızca yayındaki, web rezervasyonu açık ORZELL hizmet
bağlantısı işletme onayıyla gönderilir.

Google Ads arama reklamı taslağı doğrulaması için ayrıca
`ORZELL_GOOGLE_ADS_VALIDATE_ENABLED=true`, `ORZELL_GOOGLE_ADS_API_VERSION=v26`
ve `ORZELL_PUBLIC_ORIGIN` gerekir. Uç nokta, kullanıcı tarafından onaylanan
TRY taslağını Google Ads `validateOnly` ile denetler. Kampanya oluşturmaz.

Ayrı kampanya oluşturma pilotu `ORZELL_GOOGLE_ADS_PAUSED_CREATE_ENABLED=true`
ve `ORZELL_GOOGLE_ADS_PAUSED_CREATE_ACCOUNT_ID` ile aynı pilot işletmenin
tek hesabına açılır. Beş dakika içinde doğrulanmış aynı teklif ve ayrı
işletme onayıyla Search kampanyası, reklam grubu, anahtar kelime ve reklam
duraklatılmış olarak oluşturulur. Kampanya, grup ve reklam durumları
Google Ads üzerinden kontrol edilir. Sonuç belirsizse ORZELL ikinci bir
oluşturma isteğine izin vermez ve işletme kayıtlı hesabı kontrol eder.

Onaylı ORZELL randevusunu Google Takvim'e eklemek için ayrı
`ORZELL_GOOGLE_CALENDAR_EVENTS_OAUTH_` yetkisi,
`/connectors/oauth/google_calendar_events/callback`,
`ORZELL_GOOGLE_CALENDAR_EVENTS_ENABLED=true`,
`ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_BUSINESS_ID` ve
`ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_CALENDAR_ID` gerekir. Akış, tek
ikincil takvime müşteri bilgisi veya davetli eklemeden etkinlik oluşturur.
İptal ve saat değişikliği eşitlemesi kapsamda açık kalır.

Meta Ads kampanya taslağı pilotu `ORZELL_META_ADS_DRAFT_ENABLED=true`,
`ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID` ve
`ORZELL_META_ADS_DRAFT_PILOT_ACCOUNT_ID` ile sınırlıdır. Ayrı
`ORZELL_META_ADS_WRITE_OAUTH_` yetkisi ve
`/connectors/oauth/meta_ads_write/callback` kullanılır. Açık işletme
onayından sonra yalnız duraklatılmış kampanya kaydı oluşturulur.

Google Takvim'de yalnızca ORZELL'e ait doğrulanmış etkinliklerin saat ve
iptal eşitlemesi `ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED=true` ile açılır.
İşletme her değişikliği onaylar ve Google ETag eşleşmesi aranır.

WhatsApp gelen kutusu mevcut imzalı pilot webhook'u kullanır.
`ORZELL_WHATSAPP_INBOX_ENABLED=true`,
`ORZELL_WHATSAPP_INBOX_ENCRYPTION_KEY` ve onaylı
`ORZELL_WHATSAPP_INBOX_RETENTION_HOURS` gerekir. Yalnızca müşterinin
ayrı izin ve numara doğrulamasından sonraki metin mesajları içerilir.
Saklama süresi geçmiş mesajlar panellerde gizlenir. Fiziksel temizleme
yalnızca onaylı pilot takviminde
`ORZELL_WHATSAPP_INBOX_PURGE_ENABLED=true` ile
`node dist/connector-operations/whatsapp-inbox-retention.js` komutundan
çalıştırılır.
