# ORZELL ilk üretim açılışı

## Maliyet ve onay

Stockholm, 730 saat, tek EC2 t3.medium ve tek AZ RDS db.t4g.small. Önceki planlama aralığı 70–85 USD/ay vergi hariç. Sağlık ölçümleri için ayrıca yaklaşık 1 USD/ay planlama payıyla 71–86 USD/ay, Türkiye AWS hesabında %20 KDV varsayımıyla 85,20–103,20 USD/ay karşılığı. Bu değerler düşük başlangıç hacmi için tahmindir. AWS Türkiye faturası TRY cinsindendir; gerçek vergi, satış kuru, transfer, log, S3, imaj ve backup kullanımını yetkili hesapta doğrula. OpenAI, ödeme ve mesajlaşma ücretleri ayrıdır. Tek sunucu ve tek AZ kapasitesi yüksek erişilebilirlik sağlamaz.

AWS planlama aralığı ve geçici 0,40 USD kabul onayı üretim kaynağı açma yetkisi vermez. Vergi dahil gerçek hesap toplamı, harcama ve dağıtım kararları ayrı tutulur.

- [AWS Türkiye vergi uygulaması](https://aws.amazon.com/tax-help/turkey/)
- [AWS EMEA KDV tablosu](https://aws.amazon.com/tax-help/emea-vat-tables/)
- [CloudWatch fiyatlandırması](https://aws.amazon.com/cloudwatch/pricing/)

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

## Uygulama sırası

1. #362, #363, #364 ve #365 zincirinin güncel başlarını, bağımsız onayı ve CI sonuçlarını doğrula. #366'yı mevcut Build 1242 mağaza kabulü için kullan. Uygulamanın onaylı SHA'sından API, migration, yönetim ve gateway imajlarını derle; digest manifestini inceleme kanıtına bağla. Eski imajları yeniden etiketleyerek kanıt üretme.
2. Ayrı harcama ve altyapı dağıtım onaylarıyla mevcut CloudFormation şablonlarının değişiklik setini incele ve uygula. Üretim hostunda onaylı Docker Engine/Compose v2, Python ve AWS CLI ile SSM yönetimini doğrula. Repo çalışma dizini `/opt/orzell`. ECR erişimi, alarm hedefi, Route 53 ve mevcut canlı DNS çakışmalarını doğrula. Onaylı CA paketini ve rol bazlı sır dosyalarını sağla; master sır runtime konteynere verilmez.
3. RDS'de PG17/pgvector, ayrı roller, parola ve TLS yapılandırmasını tamamla. Denetlenebilir bir geri yükleme tatbikatı ve veri/tenant bütünlüğü kanıtı oluştur. İlk migration için aynı üretim DB'den şifreli ve kullanılabilir snapshot oluştur. Mevcut RDS maliyeti, snapshot ve restore kapsamı onaylı olmalı.
4. Yetkili hostta `/var/lib/orzell/initial-launch` dizinini 0700 izinle hazırla. Manifestteki onaylı digest ve host değişkenlerini mevcut üretim Compose ortamına sağla. Dağıtım onayı sonrasında `initial-launch.py stage --manifest MANIFEST --expected-sha SHA --account ACCOUNT --database DB --snapshot SNAPSHOT --approved` komutu görüntüleri alır, snapshot'ı denetler, migration ve runtime grant işlemini bir kez çalıştırır. API, worker ve admin hazır olana kadar gateway kapalıdır.
5. Alarm şablonunu ve zamanlayıcıyı yalnız alarm maliyeti/dağıtımı onaylandığında etkinleştir. En az bir alarm teslimini ve normale dönüşü kontrollü biçimde doğrula. Mevcut test kanıtlarını tekrar kullan; canlı provider kapıları ayrı.
6. Onaylı DNS kayıtları hazır olduğunda, ayrı ingress/yayın kararıyla `initial-launch.py open --manifest MANIFEST --expected-sha SHA --account ACCOUNT --database DB --approved` çalışır. Yalnız aynı staged manifest açılır. Başlangıç veya HTTPS readiness başarısız olursa yeni gateway durdurulur. Başarılı readiness sonrasında yayınlanmış hizmet, kampanya, rezervasyon ve izinli sentetik tahsilat/mutabakat zinciri bütünleşik adayda doğrulanır. Build 1242 imzalama ve mevcut iç gruba dağıtım ayrıca onaylanır. Android en son.

## Geri dönüş

Başarılı migration kaydedildiyse core başlangıcı tekrar denenebilir ve migration yeniden çalışmaz. Migration sonucu belirsizse faz kaydını silme; schema geçmişini, snapshot'ı ve veri bütünlüğünü yetkili operatörle uzlaştır. Gateway geri çekilmesi veritabanını geri almaz. Önceki imaja dönüş yalnız şema geriye uyumluysa; DB geri yükleme ayrı onay ve veri uzlaştırması gerektirir. GitHub ve uygulama üzerinden müşteri trafiği açma, bu kontrollerden ayrı onaylıdır.
