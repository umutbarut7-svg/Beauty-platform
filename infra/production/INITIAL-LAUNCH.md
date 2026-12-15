# ORZELL ilk üretim açılışı

## Maliyet ve onay

Stockholm, 730 saat, tek EC2 t3.medium ve tek AZ RDS db.t4g.small. Önceki planlama aralığı 70–85 USD/ay vergi hariç. Sağlık ölçümleri için ayrıca yaklaşık 1 USD/ay planlama payıyla 71–86 USD/ay, Türkiye AWS hesabında %20 KDV varsayımıyla 85,20–103,20 USD/ay karşılığı. Bu değerler düşük başlangıç hacmi için tahmindir. AWS Türkiye faturası TRY cinsindendir; gerçek vergi, satış kuru, transfer, log, S3, imaj ve backup kullanımını yetkili hesapta doğrula. OpenAI, ödeme ve mesajlaşma ücretleri ayrıdır. Tek sunucu ve tek AZ kapasitesi yüksek erişilebilirlik sağlamaz.

AWS planlama aralığı ve geçici 0,40 USD kabul onayı üretim kaynağı açma yetkisi vermez. Vergi dahil gerçek hesap toplamı, harcama ve dağıtım kararları ayrı tutulur.

- [AWS Türkiye vergi uygulaması](https://aws.amazon.com/tax-help/turkey/)
- [AWS EMEA KDV tablosu](https://aws.amazon.com/tax-help/emea-vat-tables/)
- [CloudWatch fiyatlandırması](https://aws.amazon.com/cloudwatch/pricing/)

## AWS fiyat kataloğunda doğrulanan taban

14 Aralık 2026 İstanbul, Stockholm On-Demand, ayda 730 saat:

| Kalem                                                 | USD/ay, vergi hariç |
| ----------------------------------------------------- | ------------------: |
| EC2 Linux t3.medium, 0,0432 USD/saat                  |              31,536 |
| RDS PostgreSQL db.t4g.small Single-AZ, 0,033 USD/saat |              24,090 |
| 30 GB gp3 EBS, 0,0836 USD/GB-ay                       |               2,508 |
| 30 GB RDS gp3, 0,12 USD/GB-ay                         |               3,600 |
| Bir IPv4, 0,005 USD/saat                              |               3,650 |
| **Sabit AWS tabanı**                                  |          **65,384** |

%20 KDV ile taban **78,46 USD/ay karşılığı TRY**. ECR private depolama için örnek 10 GB yaklaşık 1 USD/ay. Aynı bölge ECR→EC2 transferi ücretlendirilmez. Değişken giderlerle mevcut AWS planı 85,20–103,20 USD/ay KDV dahil kalır; AWS Billing hesabı/vergi/kur kontrolü ve ayrı kaynak açılış onayı gerekir.

- [Stockholm EC2 fiyat listesi](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/eu-north-1/index.json)
- [Stockholm RDS fiyat listesi](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/eu-north-1/index.json)
- [IPv4](https://aws.amazon.com/vpc/pricing/) ve [ECR](https://aws.amazon.com/ecr/pricing/)

## İmaj ve sağlayıcı teslimi

`registry.yml` kalıcı özel `orzell/production` deposunu, ayrı `OrzellProductionPublisher` push ve `OrzellProductionHost` pull izinlerini tanımlar. Yayıncı incelenen aynı SHA'dan `api-<SHA>`, `migration-<SHA>`, `admin-<SHA>` ve `gateway-<SHA>` olarak dört değiştirilemez etiket basar. Manifest gerçek digest'leri kaydeder. Host hazırlama aşaması bu etiket/digest kayıtlarını denetler ve ECR parolasını yalnız geçici Docker config ve stdin üzerinden kullanır.

`#362` sağlayıcı rolü aynı üretim hostuna bağlanabilir. AI işlevi açık ve `ORZELL_OPENAI_SSM_ENABLED=true` ayarlanmışsa API/worker yalnız aynı Stockholm hesabındaki `/orzell/production/openai-api-key` SecureString'ini okur. Anahtar işlem ortamındadır. Dev/preview anahtarları ve doğrudan ortam anahtarı kabul edilmez. İşlev kapalıyken SSM okuması olmaz. Migration sır almaz. Canlı model çağrısı ve üretim bütçesi ayrı onaylıdır.

## Zorunlu hesap erişimleri

| Yetkili rol              | Gerekli kapsam                                                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS fatura yetkilisi     | Billing, Tax Settings ve fiyat doğrulaması; maliyet planının onayı                                                                                                                             |
| AWS altyapı uygulayıcısı | Yetkili üretim hesabında Stockholm değişiklik seti hazırlama; sadece ilgili CloudFormation servis rollerini PassRole; onaylı üretim rolleriyle ECR digest, EC2/VPC, RDS, alarm ve SNS yönetimi |
| AWS üretim operatörü     | SSM üzerinden ilgili EC2, yalnız üretim ECR pull, seçili RDS snapshot/restore ve tanım okuma, üretim sırlarının yetkili aktarımı; DNS kaydı değişiyorsa yalnız onaylı Route 53 kayıtları       |
| Uygulama runtime         | Ayrı PostgreSQL app rolü, ilgili S3 öneki, onaylıysa üretim OpenAI SecureString; admin/migration sırlarına erişim yok. Health publisher yalnız ORZELL/Production namespace                     |
| GitHub                   | Güncel başa yetkili bağımsız inceleme, zorunlu CI, birleştirme yetkisi ve ayrı kullanıcı kararı                                                                                                |
| Apple                    | Mevcut takım ve uygulamada yetkili Xcode imzalama ortamı, Apple Distribution kimliği ve profil; mevcut iç gruba TestFlight yetkisi, ayrı imzalama/dağıtım kararları                            |
| Garanti/Beko             | #24'teki tek dış erişim paketi. Gerçek kanal aktive edilene kadar banka/POS durumunu otomatik gerçekleşmiş sayma                                                                               |

## Hesap kanıtı ve üretim kimliği

#24'teki mevcut Billing ve Credits kanıtı yeniden alınmaz. Yetkili salt okunur oturumda `read-account-evidence.py --account ACCOUNT`, yalnız maskelenmiş vergi kayıt türü/ülke/durum ve Stockholm kaynak sayılarını çıkarır. Kimlik/vergi numarası, adres, kaynak kimliği ve banka bilgisi raporlanmaz. Bu envanter faturalama tutarı, kredi uygunluğu veya diğer bölge envanteri yerine geçmez. Yanıt alınamayan sorguları açık tut. Cost Explorer çağrısı, kaynak oluşturma veya plan değişikliği yapmaz.

`identities.yml` içindeki host instance profile yalnız SSM agent oturumu ve ilgili üretim stack kaydına erişim ile başlar. Registry, sağlayıcı ve izleme izinleri mevcut ayrı üretim şablonlarından onaylı kapsamda eklenir. Hostun bu temel rolü genel SSM sır okuması almaz. Artifact publisher, mevcut GitHub OIDC sağlayıcısı ile yalnız `orzell-production-artifacts` ortamına bağlanır. Bu ortamın izinli dalı, yetkili bağımsız inceleyicisi ve bypass ayarı doğrulanmadan kimlik devreye alınmaz. Staging operatörünün salt okunur RDS/snapshot ve AWS Billing yetkileri host runtime rolünden ayrı kalır.

## Yeni üretim sunucusunun kurulumu

CloudFormation temelini `OrzellProduction` stack adıyla ve ayrı AWS onayıyla aç. Yetkili operatör SSM üzerinden `ApplicationHost` üzerinde çalışır. Operatör imaj hazırlığı sırasında incelenmiş x86-64 Compose eklentisini ve doğrulanmış SHA-256 değerini sunucuya taşır. Host kurulumu hesabı/instance'ı IMDSv2 ve CloudFormation'dan doğrular; yetkili oturumun STS okuması ve bu stack için `cloudformation:DescribeStackResource` erişimi gerekir.

```sh
sudo python3 /opt/orzell/infra/production/bootstrap-host.py \
  --account ACCOUNT --instance INSTANCE \
  --compose-binary /path/to/reviewed/docker-compose-linux-x86_64 \
  --compose-sha256 REVIEWED_SHA256 --approved
```

AL2023 Docker paketini yalnız eksikse kurar, farklı var olan eklentiyi korur ve özel açılış durum dizinini hazırlar. Üretim imajı çalıştırma, DNS açma, metric zamanlayıcısını başlatma ve test grubuna dağıtım ayrı adımlardır. İmajı çalıştırmadan önce sır dosyalarına ait erişimleri ilgili konteyner UID'leri üzerinden doğrula.

- [AWS AL2023 üzerinde Docker](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-docker.html)
- [Docker Compose sistem geneli eklenti kurulumu](https://docs.docker.com/compose/install/linux/)

## Paketleme ve dokunulmaz imaj teslimi

- Korumalı `main` üzerindeki bağımsız incelenmiş SHA için `ORZELL production image package` iş akışı yalnız açık runner/depolama onayıyla çalıştırılır. Node ve Caddy baz digest'leri ayrıca incelenmiş olmalıdır. İş akışının AWS/OIDC izni yoktur. Sonuç, dört linux/amd64 imajı ve SHA-256 çıktısı olan bir günlük GitHub artifact'tidir.
- Onaylı ECR publisher oturumunda ve ayrı yazma/harcama onayıyla `publish-images.py` gerçek artifact'i ve bağımsız kayıttaki SHA-256 değerini kullanır. İmajın SHA, servis ve üretim host etiketlerini kontrol eder. ECR'de aynı tag ve aynı image config digest varsa yeniden push yapmaz. Çakışan değiştirilemez etikette durur. Çıktı manifestinde `applicationSha`, dört `images` digest'i ve `origins` içindeki web/admin/links hostları yer alır.
- `OrzellProductionPublisher` OIDC kimliği kullanılmadan önce GitHub ortamında gerçekten zorunlu bağımsız reviewer ve geçerli dal kısıtı bulunmalıdır. Plan bu korumayı sunmuyorsa publisher yolu açılmaz ve yetkili AWS operatörü için farklı bir kontrollü yöntem değerlendirilir.
- Tek salt okunur AWS işlemi: `python3 read-account-evidence.py --account ACCOUNT --invoice-month 2026-11`. Bu işlem mevcut kayıtları tekrar istemeden geçmiş kesinleşmiş fatura para birimini ve KDV satırını, Tax Settings durumunu ve Stockholm kaynak adetlerini okur. Gelecek ay fiyatı veya kredi uygulanması hesaplanmaz.

## Uygulama sırası

1. #362, #363, #364 ve #365 zincirinin güncel başlarını, bağımsız onayı ve CI sonuçlarını doğrula. #366'yı mevcut Build 1242 mağaza kabulü için kullan. Uygulamanın onaylı SHA'sından API, migration, yönetim ve gateway imajlarını derle; digest manifestini inceleme kanıtına bağla. Eski imajları yeniden etiketleyerek kanıt üretme.
2. Ayrı harcama ve altyapı dağıtım onaylarıyla mevcut CloudFormation şablonlarının değişiklik setini incele ve uygula. Üretim hostunda onaylı Docker Engine/Compose v2, Python ve AWS CLI ile SSM yönetimini doğrula. Repo çalışma dizini `/opt/orzell`. ECR erişimi, alarm hedefi, Route 53 ve mevcut canlı DNS çakışmalarını doğrula. Onaylı CA paketini ve rol bazlı sır dosyalarını sağla; master sır runtime konteynere verilmez.
3. RDS'de PG17/pgvector, ayrı roller, parola ve TLS yapılandırmasını tamamla. Denetlenebilir bir geri yükleme tatbikatı ve veri/tenant bütünlüğü kanıtı oluştur. İlk migration için aynı üretim DB'den şifreli ve kullanılabilir snapshot oluştur. Mevcut RDS maliyeti, snapshot ve restore kapsamı onaylı olmalı.
4. Yetkili hostta `/var/lib/orzell/initial-launch` dizinini 0700 izinle hazırla. Manifestteki onaylı digest ve host değişkenlerini mevcut üretim Compose ortamına sağla. Dağıtım onayı sonrasında `initial-launch.py stage --manifest MANIFEST --expected-sha SHA --account ACCOUNT --database DB --snapshot SNAPSHOT --approved` komutu görüntüleri alır, snapshot'ı denetler, migration ve runtime grant işlemini bir kez çalıştırır. API, worker ve admin hazır olana kadar gateway kapalıdır.
5. Alarm şablonunu ve zamanlayıcıyı yalnız alarm maliyeti/dağıtımı onaylandığında etkinleştir. En az bir alarm teslimini ve normale dönüşü kontrollü biçimde doğrula. Mevcut test kanıtlarını tekrar kullan; canlı provider kapıları ayrı.
6. Onaylı DNS kayıtları hazır olduğunda, ayrı ingress/yayın kararıyla `initial-launch.py open --manifest MANIFEST --expected-sha SHA --account ACCOUNT --database DB --approved` çalışır. Yalnız aynı staged manifest açılır. Başlangıç veya HTTPS readiness başarısız olursa yeni gateway durdurulur. Başarılı readiness sonrasında yayınlanmış hizmet, kampanya, rezervasyon ve izinli sentetik tahsilat/mutabakat zinciri bütünleşik adayda doğrulanır. Build 1242 imzalama ve mevcut iç gruba dağıtım ayrıca onaylanır. Android en son.

## Üretim RDS geri yükleme tatbikatı

- DB-first değişiklik setinde `ProvisionApplicationHost=false` iken RDS durumunu ve geri yüklenebilir zaman aralığını AWS üzerinden okuyun. TLS, SQL rolleri ve veri doğrulaması için sonraki onaylı aşamada üretim VPC’sindeki yetkili operatör bağlantısını kullanın. Gateway kapalı kalır.
- Ayrı geri yükleme onayında kaynak DB kimliğini, Stockholm hesabını, snapshot kimliğini veya UTC geri dönme zamanını ve ayrı test DB kimliğini kaydedin. Hedef için onaylı özel DB subnet grubu, operatöre sınırlı güvenlik grubu ve `rds.force_ssl` parametre grubunu açıkça seçin. Hedefi şifreli ve kamuya kapalı doğrulayın. Üretim API, worker, DNS ve sır dosyalarını test hedefine yönlendirmeyin. [RDS PITR](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html) · [Snapshot geri yükleme](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_RestoreFromSnapshot.html)
- Doğrulanmış RDS CA ile hedefe bağlanıp beklenen migration listesini, `btree_gist` ve `vector` uzantılarını, tablo sahipliğini ve ayrı uygulama rolünün erişimlerini karşılaştırın. Pilot verisi varsa aynı geri yükleme noktasını temsil eden yetkili tutanakla işletme bazında kayıt adetlerini ve para birimi başına finans toplamlarını uzlaştırın. Kanıta müşteri satırları veya sırlar koymayın.
- Kaynak ve hedef kimliği, kaynak geri yükleme noktası, aday SHA, gözlenen erişim ve veri kontrolleri, tatbikat sonucu ve hedefin kapatılma kaydını #24’e bağlayın. `LatestRestorableTime` yedek uygunluğu kanıtıdır. Üretim RDS geri yükleme kabulü, ayrı hedefteki gözlenen sonuçla tamamlanır.

## İlk yayın kapsamı ve pilot sonrası iş sırası

İlk pilotun B2B kapsamı mevcut tedarikçi kataloğu, teklif isteği, alıcı notu, fiyat veya ret yanıtı ve iptal akışıdır. 15 Aralık 2026 tarihinde teklif başına özel, yazılı işletme–tedarikçi sohbeti pilot sonrası geliştirme kapsamına onaylandı. Tasarım, teklifin alıcı ve tedarikçi taraflarının güncel yetkisini ayrı doğrular. Bildirim, spam sınırı, engelleme, şikâyet ve denetim B2C randevu konuşmalarından ayrı uygulanır. İlk yayın takvimi mevcut pilot kapsamıyla ilerler. Pilot sonrası uygulama, bağımsız inceleme, harcama ve yayın için mevcut onaylar geçerlidir.

## Kalıcı ürün ve teknoloji direktifi

ORZELL, karşılaştırılabilir işlerde hız, işlem kolaylığı, güvenilirlik ve işletmeye sağladığı değerle rakiplerinin önüne geçmeyi hedefler. Üstünlük, eşdeğer görevlerde ölçülen sonuçlarla değerlendirilir. Sade ve premium ORZELL deneyimi, orijinal marka kimliğiyle mobil, web ve masaüstünde aynı işi aynı kurallarla tamamlatır.

- Temel işlemlerde, kullanıcının ilgili ekrana ulaştığı noktadan hedefe 1–3 dokunuş veya tıklama amaçlanır. Gereksiz menüler, ara ekranlar, tekrar veri girişi ve eğitim ihtiyacı kaldırılır. İkonların anlamı, butonların eylemi ve hata sonrası izlenecek adım arayüzden anlaşılır. Zorunlu izin, güvenlik, ödeme ve finansal onay adımları korunur.
- AI asistanları, akıllı eşleştirme, otomasyon, müşteri kazanımı, rezervasyon, CRM, stok, finansal tahmin ve B2B aynı yetkili ve güncel ürün verileriyle bütünleşir. Öneriler kullanıcıyı doğrudan kaynak kayda, ilgili işleme veya çözüm ekranına götürür. Canlı finansal işlem ve veri değişikliği mevcut yetki ve onaylarla yürütülür.
- Mevcut teknolojiler yeniden geliştirilmez. Kural tabanlı ve yetkili kaynak verisi yeterliyse ücretli AI çağrısı yapılmaz. Gereksiz ağ çağrıları, yüklemeler, tekrarlar ve bekleme kaldırılır. Performans, güvenilirlik ve işlem maliyeti birlikte değerlendirilir.
- Pilot, müşteri memnuniyeti, işlem kolaylığı, rezervasyon dönüşümü, müşteri sadakati, işletme kazancı ve gönüllü organik tavsiye ile değerlendirilir. Müşteri ve çalışan bilgileri yalnız gerek duyulan kapsamda işlenir. Kullanıcıların her gün dönmesini sağlayan değer, tamamlanabilen iş ve ölçülen sonuç üzerinden geliştirilir.
- İlk yayın için doğrulanmış kritik işlev ve deneyim eksikleri önceliklidir. Bağımsız işler eşzamanlı ilerler. Build 1242 ve kabul kanıtları korunur. Android kabulü en sondadır. Güvenlik, finansal bütünlük, gizlilik, bağımsız inceleme ve ayrı harcama, kaynak açılışı, imzalama, birleştirme ve dağıtım onayları geçerlidir.

Uygulama ve ölçüm için [bütünleşik final yayın kabul ölçütlerini](../../docs/stage-33/orzell-final-candidate-20261213.md#ürün-ve-deneyim-kabul-ölçütleri) kullanın. Güncel öncelikler ve kanıtlar [GitHub #24](https://github.com/umutbarut7-svg/Beauty-platform/issues/24) üzerinden devredilir.

## Geri dönüş

Başarılı migration kaydedildiyse core başlangıcı tekrar denenebilir ve migration yeniden çalışmaz. Migration sonucu belirsizse faz kaydını silme; schema geçmişini, snapshot'ı ve veri bütünlüğünü yetkili operatörle uzlaştır. Gateway geri çekilmesi veritabanını geri almaz. Önceki imaja dönüş yalnız şema geriye uyumluysa; DB geri yükleme ayrı onay ve veri uzlaştırması gerektirir. GitHub ve uygulama üzerinden müşteri trafiği açma, bu kontrollerden ayrı onaylıdır.
