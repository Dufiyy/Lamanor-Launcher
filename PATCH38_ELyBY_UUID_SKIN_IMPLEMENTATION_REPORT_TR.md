# PATCH38 – Ely.by UUID Skin Isolation

## Amaç

PATCH36/PATCH37 sonrasında görülen Dufiy1/Dufiy2 skin karışmasını gidermek ve skin aramasını Microsoft Client ID'den bağımsız olarak Ely.by Skin System + Mojang fallback üzerinden yürütmek.

## Tespit edilen kök nedenler

1. Eski PATCH36 yaklaşımındaki ortak texture fan-out mantığı, seçilen tek dokuyu `usercache.json` üzerinden bulunan birden fazla oyuncu UUID'sine kopyalayabiliyordu. Bu gerçek UUID-skin eşlemesi değildir; oyuncuların skin'lerini birbirine bulaştırır.
2. PATCH37'deki eski `active_skin.json` modeli tek bir global son seçimi temsil ediyordu. Birden fazla oyun hesabı bulunan aynı Windows profili için doğru anahtar değildir.
3. Ely.by skin'i yerel dosyaya kaydetmek, Ely.by sunucularındaki profil skin'ini değiştirmez. Ely.by'nin belgelenmiş API'si UUID/profil/texture okumayı destekler; herkese açık belgelerde hesap skin'i değiştiren bir upload endpoint'i bulunmuyor.
4. Başka launcher kullanan oyuncunun görünümünü Lamanor istemcisi değiştiremez. Tüm sunucu oyuncularının aynı görünümü görmesi için server-side skin entegrasyonu gerekir.
5. Slim model seçildiğinde, daha önce genel görünüm klasörüne Classic/wide PNG yazılırken UUID kayıt metadata'sı Slim olabiliyordu. Bu tutarsızlık giderildi.

## PATCH38 uygulamaları

### 1. Sağlayıcı + UUID izolasyonu

Skin profil dosyaları `data/skin-profiles/<provider>/<sha256(providerId + NUL + uuid)>.json` biçiminde tutulur.

Desteklenen kimlik alanları:

- `ely.by + UUID`
- `littleskin + UUID`
- `microsoft + UUID`
- `offline + OfflinePlayer UUID`

Kullanıcı adı yalnızca görüntü/son bilinen ad alanıdır; ana anahtar değildir. Böylece aynı sağlayıcıdaki iki UUID'nin kaydı birbirinden ayrı kalır. Aynı kullanıcı adı farklı sağlayıcılarda bulunuyorsa kayıtları da ayrıdır. Kullanıcı adı değiştiğinde aynı UUID kaydı korunur.

Eski `active_skin.json` ve `usercache.json` genel dağıtım/fan-out yöntemi oyun başlatma sırasında kullanılmaz.

### 2. Ely.by ve Mojang profil sorguları

- Ely.by kimlik UUID'si: `GET https://authserver.ely.by/api/users/profiles/minecraft/{username}`
- Ely.by imzalı oyuncu texture profili: `GET https://skinsystem.ely.by/profile/{nickname}?unsigned=false`
- Mojang profil UUID sorgusu: `GET https://api.minecraftservices.com/minecraft/profile/lookup/name/{username}`
- Mojang imzalı textures profili: `GET https://sessionserver.mojang.com/session/minecraft/profile/{uuid}?unsigned=false`

Ely.by `/profile/{nickname}` yanıtı kendi skin verisi yoksa Mojang premium texture'ını proxy edip yeniden imzalayabilir. Bu nedenle Ely.by kaynaklı oyuncu araması, premium Mojang oyuncularını da görüntüleyebilir.

İstekler kaynak + kullanıcı adı bazında ayrılmış önbellek, PNG 64x64 doğrulaması, host allowlist, SHA-256 ve 429 bekleme yönetimiyle korunur.

### 3. Yerel skin uygulama

- Skin seçimi oyun hesabının sağlayıcısından bağımsız olarak hazırlanabilir.
- Modlu profilde CustomSkinLoader LocalSkin yalnızca o istemcide, seçili oyuncu adına göre uygulanır.
- Offline Vanilla fallback yalnızca Steve/Alex varsayılan dokularını değiştirir; çevrimiçi oyuncu kimliği skin'ini değiştirdiği iddia edilmez.
- Ely.by hesabıyla Vanilla oturumunda, aktif Ely profilinin sağlayıcı skin'i kullanılır.
- Microsoft çevrimiçi profilinde yerel PNG'nin hesaptan gelen skin'i ezmesine izin verilmez.
- Seçilen Slim/Classic PNG hem kütüphane dosyasına hem sağlayıcı+UUID kaydına aynı modelle kaydedilir.

### 4. Sunucu genelinde görünürlük

Ely.by Server Skins System eklentisi Paper/Spigot/Bukkit forklarında istemci modu olmadan çalışır; Ely.by kataloğunda oyuncu adı için skin varsa onu, yoksa Mojang API skin'ini kullanır. Böylece sunucu her oyuncunun görünümünü kendi oyuncu adına göre çözer.

Lamanor eklenti JAR'ını sunucuya otomatik yüklemez ve uzaktan sunucu dosyası değiştirmez. Sunucu sahibi resmi Ely.by sayfasından eklentiyi indirip sunucuya kurmalıdır.

### 5. Ely.by hesabına yükleme sınırı

Lamanor seçilen PNG'yi `data/skin-profiles/ely.by/<UUID>.json` içinde yerel olarak saklar ve `Lamanor Görünümler` klasörüne koyar. Ely.by'nin upload/katalog sayfasını açabilir. Ancak bu sayfa, Lamanor'dan otomatik hesap skin'i değiştiren API değildir. Kullanıcı Ely.by hesabında skin'i seçip/etkinleştirmelidir. Ely.by sitesine yüklenen skin'lerin herkese açık katalogda yer alabileceği de dikkate alınmalıdır.

Premium Mojang kullanıcı adı Ely.by'de rezerve/başka hesaba ait görünüyorsa o adı taklit ederek hesap açılmamalıdır; Ely.by destek süreci izlenmelidir.

## Testler

- `node tools/check-project.js` başarılı; kaynak, HTML, JSON, IPC, lockfile ve sürüm sözleşmeleri geçti.
- `tools/test-skin-profile-store.js` başarılı.
- `tools/test-public-skin-service.js` başarılı.
- `tools/test-yggdrasil-account.js` başarılı.
- `tools/test-auth-selection.js` başarılı.
- `tools/test-skin-apply-policy.js` başarılı.
- `tools/test-skin-visibility-contract.js` başarılı.
- `tools/test-minecraft-launch-auth.js` başarılı.
- `tools/test-local-skin-engine.js` başarılı.
- `tools/test-shader-runtime-policy.js` başarılı.

Test zincirindeki 24 komut başarılı, başarısız test yok. Yalnızca `tools/test-authlib-injector.js`, bu konteynerde `adm-zip` bulunmadığı için atlandı. Tam Windows `npm ci` + `npm run check`, gerçek Ely.by skin paneli ve sunucu testi kullanıcı makinesinde yapılmalıdır.

## Sürüm

`package.json` sürümü `0.1.2` olarak korunmuştur. Bu, PATCH38 geliştirme paketidir; `0.1.3` Stable yayını değildir.
