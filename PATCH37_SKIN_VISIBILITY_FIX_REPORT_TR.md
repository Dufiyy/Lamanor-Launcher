# Lamanor Launcher PATCH37 — Skin görünürlüğü düzeltme raporu

**Paket taban sürümü:** `0.1.2`  
**Build kimliği:** `0.1.2-patch37-vanilla-resourcepack-and-account-skin-routing`  
**Amaç:** Görünümler bölümünden seçilen skin'in tek oyunculu ve çok oyunculu kullanımında hangi motorla uygulandığını doğru yönetmek; Vanilla seçiminin Fabric'e sessizce dönüşmesini önlemek; Microsoft profil skin'i ile yerel skin'i birbirinden ayırmak.

## 1. Kullanıcıda gözlenen belirtiler

- Skin seçiliyor fakat tek oyunculuda beklenen görünüm gelmiyor.
- Vanilla seçildiğinde uygulama Fabric profiline dönüyor.
- Kendi Minecraft sunucusunda ve başka sunucularda eski skin görünmeye devam ediyor.

## 2. PATCH36 kaynaklarında bulunan kök nedenler

### 2.1 Vanilla → Fabric otomatik geçişi

`index.html` içindeki `applySkinToMinecraft()` fonksiyonunun Vanilla kolu `selectOrInstallLoaderProfile(version, 'fabric', ...)` çağırıyordu. Bu, kullanıcının seçili kurulumunu değiştirebiliyor ve skin uygulamayı loader değişimine bağlıyordu.

### 2.2 LocalSkin dosyası gerçek profil skin'i değildi

`main.js` yerel PNG'yi `CustomSkinLoader/LocalSkin` altına yazıyordu. Bu dosyanın bulunması, Vanilla Minecraft'ın onu okuyacağı anlamına gelmez. CustomSkinLoader yalnızca modlu istemcide çalışır.

### 2.3 Çevrimiçi hesap skin'i ayrı bir kaynaktan gelir

Microsoft hesabı ile oyun açıldığında Minecraft, hesabın Java profil skin'ini kullanır. Yerel fallback JAR veya resource pack bu dinamik profil skin'ini değiştirmez. Sunucu kendi SkinRestorer/proxy/plugin skin sistemiyle eski texture'ı veriyorsa istemci tarafındaki local PNG bunu aşamaz.

### 2.4 Eski `includeSkinJar: false` kuralı

Önceki PATCH36 launch hattı `buildLaunchPlan()` içine daima `includeSkinJar: false` veriyordu. Vanilla için var olan sınırlı runtime fallback böylece hiçbir zaman classpath'e eklenmiyordu. PATCH37 bu yolu yalnızca dar kapsamlı offline Vanilla fallback senaryosunda yeniden etkinleştirdi ve buna ek olarak kaynak paketini seçili instance içinde etkinleştirdi.

## 3. Uygulanan kod değişiklikleri

### `src/skin-apply-policy.js`

- Vanilla offline → `vanilla-fallback`, `changesLoader:false`.
- Microsoft → `official-account`, resmî profil skin'i.
- Modlu loader → `custom-skin-loader`, mevcut loader korunur.
- Yggdrasil → `provider-managed`, sağlayıcı profili ayrı kalır.
- Runtime injection; loader, auth mode, active engine, oyuncu adı, Minecraft sürümü, SHA-256 ve JAR doğrulaması eşleşmeden açılmaz.

### `index.html`

- Görünüm uygulama fonksiyonundan otomatik Fabric profil oluşturma/seçme çağrısı kaldırıldı.
- Client ID yapılandırılmış ve hesap bağlı değilse Microsoft güvenli tarayıcı girişi teklif edilir.
- Microsoft profiline skin yüklemeden önce mevcut profil skin'inin değişeceğini belirten açık onay gösterilir.
- Resmî yükleme iptal edilirse local-only fallback için ikinci, sınırlamayı anlatan onay gerekir.
- Client ID veya hesap yoksa yerel fallback'in çok oyunculuda eski skin'i değiştirmeyeceği açıkça gösterilir.
- Microsoft / Yggdrasil / offline hesap yolları birbirine sessizce düşmez.

### `main.js`

- `apply-skin-from-data` yerel IPC'si `offline` hesap modu dışında reddedilir.
- Vanilla seçiliyken CustomSkinLoader kurulumu yapılmaz; aynı Vanilla profilinde fallback runtime hazırlanır.
- `verifyLocalSkinRuntimeJar()` JAR manifestini, PNG sayısını, PNG 64×64 yapısını, normal dosya durumunu ve SHA-256'yı kontrol eder.
- `resolveVanillaSkinRuntimeForLaunch()` active skin, username, version, loader ve auth mode eşleşmesini doğrular.
- `buildLaunchPlan()` sadece doğrulanan offline Vanilla skin fallback için `includeSkinJar:true` alır.
- Microsoft/Yggdrasil çevrimiçi oturumlarında bu JAR eklenmez.
- Resmî profile upload başarılı olduktan sonra `active_skin.json` `MicrosoftAccountSkin` engine'i ile atomik yazılır. Persistence başarısızsa eski local-only kayıt kaldırılmaya çalışılır ve kullanıcıya warning dönülür.
- Oyun launch logu, kullanılan skin yolunu ve sınırlı kapsamını açıkça bildirir.

### Testler

- `tools/test-skin-apply-policy.js` genişletildi.
- `tools/test-skin-visibility-contract.js` eklendi ve `npm run check` zincirine dahil edildi.
- `tools/check-project.js` Vanilla'dan otomatik Fabric geçişi olmadığını, account upload akışını, local fallback onayını ve IPC auth-mode korumasını kontrol eder.

## 4. Bilinçli olarak yapılmayanlar

- Vanilla resource pack ve fallback JAR yalnızca çevrimdışı istemcinin varsayılan Steve/Alex dokularını değiştirir. Bunlar Microsoft profilinden gelen dinamik texture'ı veya sunucu plugin'inin gönderdiği skin'i genel olarak override edemez.
- Ely.by/LittleSkin sağlayıcı skin'i, sağlayıcı API'si üzerinden yükleme desteği ayrıca doğrulanmadan otomatik değiştirilmez; sağlayıcı profili kendi web panelinden yönetilir.
- Sunucuya girip SkinRestorer veya benzeri bir plugin'in DB/cache kaydını izinsiz/varsayımsal komutlarla değiştirme işlemi yapılmaz. Bu, sunucu yönetici yapılandırmasıdır.
- Client ID oluşturulmaz veya başka launcher'ın Client ID'si kullanılmaz.

## 5. Zorunlu dış yapılandırma

`src/remote-config.json` içindeki `microsoftClientId` boş kalmıştır. Lamanor'un kendi public-client Application ID değeri veya `LAMANOR_MICROSOFT_CLIENT_ID` ortam değişkeni yapılandırılmadan gerçek Microsoft OAuth ve resmî skin upload yapılamaz. Client secret pakete eklenmemelidir.

## 6. Test sonuçları

Bu çalışma kopyasında başarılı olan kontroller:

- `node tools/check-project.js` — başarılı.
- `node tools/test-skin-apply-policy.js` — başarılı.
- `node tools/test-skin-visibility-contract.js` — başarılı.
- `node tools/test-minecraft-account.js` — başarılı.
- `node tools/test-public-skin-service.js` — başarılı.
- `node tools/test-yggdrasil-account.js` — başarılı.
- `node tools/test-auth-selection.js` — başarılı.
- `node tools/test-minecraft-launch-auth.js` — başarılı.
- `node tools/test-local-skin-engine.js` — başarılı.
- `node tools/test-skin-runtime-policy.js` — başarılı.
- `node tools/test-safe-zip-path.js` — başarılı.
- `node tools/test-instance-profile.js` — başarılı.
- Ayrıca tam `npm run check` sırasında authlib-injector testine kadar önceki feedback, ZIP, instance, mod, skin, update, shader, release-history ve diğer listelenen kontroller başarılıydı.

**Tam test kısıtı:** Bu izole ortamda `npm ci --include=dev --no-audit --no-fund` ağ zaman aşımına uğradı. Bu nedenle `node_modules/adm-zip` boş/eksik kaldı ve `tools/test-authlib-injector.js` `Cannot find module 'adm-zip'` ile durdu. Bu bir authlib test başarısı değildir; tam `npm run check` bu ortamda tamamlanmış sayılmaz. Projenin `package.json` ve `package-lock.json` dosyaları `adm-zip` bağımlılığını içerir. Kullanıcının Windows ortamında temiz `npm ci` sonrasında tam test tekrarlanmalıdır.

Gerçek Microsoft hesabı, gerçek Minecraft JVM, Windows Setup ve sunucu plugin davranışı bu geliştirme ortamında test edilmemiştir.

## 7. Son kullanıcı için kabul ölçütü

Aynı skin'in Vanilla singleplayer ve standart multiplayer'da görülmesi için:

1. Kendi Lamanor Microsoft Client ID değeri yapılandırılmalı.
2. Kullanıcı kendi Microsoft hesabını tarayıcıyla bağlamalı.
3. Skin seçerken resmî profile upload onaylanmalı.
4. Launcher auth mode Microsoft olmalı ve aynı hesapla oyun açılmalı.
5. Sunucu kendi skin plugin'ini kullanıyorsa plugin'deki eski skin kaydı/cache ayrıca güncellenmeli.

Sadece offline Vanilla fallback kullanılırsa bu ölçüt sağlanmaz. Bu nedenle PATCH37 paketini `0.1.3` Stable olarak ilan etmek için gerçek Windows + hesap + sunucu kabul testi beklenmelidir.


## Ek PATCH37 doğrulaması — Vanilla resource pack

Çevrimdışı Vanilla yerel görünümünde `lamanor-active-skin.zip` artık seçili profilin `options.txt` dosyasında etkinleştirilir. Resource pack her oyun açılışında dosya türü, içerik, PNG ölçüsü, SHA-256 ve gerçek `resourcePacks` listesi üzerinden doğrulanır. Doğrulama geçmezse yeniden üretilir; Microsoft/Yggdrasil çevrimiçi oturumlarında veya başka loader profillerinde otomatik etkinleştirilmez. Classpath JAR sınırlı bir yedek olarak kalır.


## Ek inceleme: tek oyunculu Vanilla görünümünün uygulanmaması

PATCH37 denetiminin son turunda önceki akışta ikinci bir engel daha bulundu: Eski Lamanor skin resource pack'i oluşturulabiliyor olsa da Minecraft başlatılırken `setSkinResourcePackForGameDirectory(..., false)` çağrısı ile her seferinde kapatılıyordu. Yeni Görünümler akışı da resource pack'i etkinleştirmiyordu. Bu nedenle yalnızca JAR fallback'e güvenmek tek oyunculu Vanilla görünümü için yeterli değildi.

Bu çalışma kopyasında düzeltildi:

- Offline Vanilla skin uygulanırken `lamanor-active-skin.zip` oluşturulur ve doğrulanır.
- Paket, `P.MC_DIR/resourcepacks` altında saklanır; instance profilindeki `resourcepacks` dizini paylaşılan kök dizine güvenli junction/symlink ile bağlıdır.
- Seçili instance'ın `options.txt` dosyasına `file/lamanor-active-skin.zip` etkin paket olarak eklenir; diğer resource pack sırası korunur.
- Oyun başlatılırken aktif skin kaydı kullanıcı adı, Minecraft sürümü, offline auth modu ve JAR SHA-256 eşleşmesiyle doğrulanır. Ardından resource pack yeniden doğrulanır/oluşturulur ve etkin bırakılır.
- Microsoft veya Yggdrasil çevrimiçi oturumlarında ve modlu profillerde bu Vanilla paketi kapalı tutulur.
- Tanılama artık options.txt dosyasını değiştirmeden gerçek `resourcePacks` alanını okuyarak etkinlik durumunu raporlar.

Classpath JAR, eski kaynak yükleme yolları için yedek olarak korunur. Gerçek Minecraft 1.21.4 Windows istemcisinde görünüm doğrulaması bu ortamda yapılamadı; bu yüzden paket kullanıcı kabul testi bekler.

## Microsoft masaüstü OAuth yönlendirmesi

Giriş callback'i Microsoft'un masaüstü sistem tarayıcısı için önerdiği standart `http://localhost` adresine alındı. Her oturumda dinamik localhost portu kullanılır; callback kök `/` yolunu kabul eder. Test ve kurulum rehberleri buna göre güncellendi.
