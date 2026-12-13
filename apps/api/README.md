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
