# Lamanor Launcher PATCH44 — Microsoft OAuth ve Minecraft Services HTTP 403 düzeltmesi

## Bulgular

Kullanıcının paylaştığı ekran görüntüsündeki metin, Minecraft Services çağrısının HTTP 403 ile reddedildiğini söylüyor. Kaynak kodunda bu çağrı `src/minecraft-account.js` içindeki `exchangeMicrosoftForMinecraft()` fonksiyonunda şu uç noktaya gidiyor:

`https://api.minecraftservices.com/authentication/login_with_xbox`

Tarayıcıya gösterilen “Microsoft hesabı doğrulandı” sayfası, yerel OAuth callback sunucusunun `code` ve `state` parametrelerini aldığını belirtir. Bu, Microsoft OAuth izin adımının bittiğini gösterir; Xbox/XSTS, Minecraft Services oturumu ve Minecraft Java profil sahipliği henüz tamamlanmış değildir. Önceki metin kullanıcıya doğrulama tamamen bittiği izlenimini veriyordu.

Ayrıca önceki `login()` akışı Microsoft refresh tokenını ancak Minecraft Services oturumu oluşturulduktan sonra kaydediyordu. `login_with_xbox` 403 verdiğinde token saklanmadığı için hesap bağlı görünmüyor ve sonraki görünüm uygulama denemesinde kullanıcı tekrar tarayıcıya gönderiliyordu.

## PATCH44 değişiklikleri

1. `src/remote-config.json` içindeki `microsoftClientId`, kullanıcı tarafından OAuth URL'sinde verilen `07149722-042b-417c-a323-9497e4a5420b` değeriyle dolduruldu.
2. OAuth callback HTML metni değiştirildi: sayfa artık yalnızca Microsoft izin yanıtının alındığını ve Launcher'ın Xbox Live / Minecraft Java denetimine devam ettiğini açıklıyor.
3. Minecraft Services `login_with_xbox` 403 yanıtı `MS_MINECRAFT_APP_NOT_APPROVED` koduyla sınıflandırılıyor. Kullanıcıya hatanın parola veya localhost callback hatası olmadığı; Client ID için Minecraft Services uygulama kaydı/onayının gerektiği açıklanıyor.
4. Yalnızca bu uygulama kaydı 403 hatasında, Microsoft OAuth token yanıtındaki refresh token `safeStorage` ile şifrelenip bekleyen kayıt olarak yazılıyor. Düz token dosyaya yazılmıyor.
5. Bekleyen kayıtta Minecraft UUID ve oyuncu adı boş kalıyor. `status()` bunu `pendingMinecraftVerification` olarak bildiriyor; arayüz Minecraft Java hesabını doğrulanmış gibi göstermiyor.
6. Sonraki deneme kayıtlı refresh tokenı yeniliyor; tarayıcı girişi açmıyor. Minecraft Services erişimi daha sonra izinli hâle gelirse başarılı profil yanıtı UUID/oyuncu adını kayda yazar ve durum doğrulanmış hesaba dönüşür.
7. `tools/test-minecraft-pending-auth.js` regresyon testi eklendi ve `npm run check` zincirine bağlandı.
8. Paket sürümü `0.1.3` olarak güncellendi.

## Test sonuçları

Başarılı:

- `node tools/test-minecraft-account.js`
- `node tools/test-minecraft-pending-auth.js`
- `node tools/test-skin-apply-policy.js`
- `node tools/test-profile-selection-isolation.js`
- `node tools/test-lamanor-skin-network.js`
- `node tools/test-skin-network-api.js`
- `node tools/check-project.js --source-only`

Tam `npm run check` veya Windows NSIS installer build'i bu ortamda tamamlanmadı. `npm ci --include=dev --no-audit --no-fund` komutu kurulum ortamında zaman aşımına uğradı; bu nedenle tam test zinciri ya da `.exe` üretildiği iddia edilmemektedir.

## Önemli dış servis gereksinimi

Client ID'nin `remote-config.json` içine yazılması, Minecraft Services API erişim onayını otomatik vermez. Microsoft OAuth callback, Xbox Live ve XSTS başarılı olup `login_with_xbox` 403 veriyorsa reddetme Minecraft Services tarafındadır. Microsoft Q&A'de 2026 yılında aynı uç nokta 403 hatası için Entra uygulama ayarının tek başına yeterli olmadığı, Minecraft Services tarafında uygulama kaydı/onayı gerektiği açıklanmış; aynı yanıtta Minecraft yardım sayfası ve başvuru formu işaret edilmiştir.

İncelenen kaynaklar:

- Microsoft Q&A: https://learn.microsoft.com/en-us/answers/questions/5984225/minecraft-services-http-403-invalid-app-registrati
- Minecraft Help sayfası: https://help.minecraft.net/hc/en-us/articles/16254801392141
- Q&A yanıtında belirtilen Microsoft Forms başvuru sayfası: https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=v4j5cvGGr0GRqy180BHbR-ajEQ1td1ROpz00KtS8Gd5UNVpPTkVLNFVROVQxNkdRMEtXVjNQQjdXVC4u
- Microsoft Entra localhost redirect URI kılavuzu: https://learn.microsoft.com/en-us/entra/identity-platform/reply-url

Başvuru/izin kararı Lamanor geliştiricisi tarafından ilgili Microsoft/Minecraft kanalı üzerinden alınmalıdır. Bu paket hiçbir servis kısıtlamasını atlatmaz ve başka launcher Client ID'si kullanmaz.

## Kullanım

Windows'ta PATCH44 ZIP'i ayrı klasöre çıkarın, Node.js 22.12.0 veya üzeri kurulu olsun, proje klasöründe şunları çalıştırın:

```bat
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

Windows yükleyicisi oluşturmak için testlerden sonra:

```bat
npm run build:win
```

Bu arşiv kaynak kod paketidir; hazır `.exe` değildir. `npm ci` veya build tamamlanmadan eski masaüstü kısayolunu PATCH44 sanmayın. Önce `npm start` ile yeni kaynak klasöründen açın.
