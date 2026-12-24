> **Tarihsel belge:** Bu dosya PATCH37 yerel skin motorunu anlatır. PATCH39 ile Görünümler ana akışı Lamanor hesabı + doğrulanmış Minecraft UUID + imzalı Lamanor Skin Network üzerinden çalışır. Bu belgedeki `active_skin.json`, LocalSkin, resource-pack fallback ve JAR açıklamaları yeni Skin Network kurulum talimatı olarak kullanılmamalıdır. Güncel belgeler: `LAMANOR_SKIN_NETWORK_PATCH39_TR.md`, `LAMANOR_SKIN_NETWORK_DEPLOY_TR.md` ve `LAMANOR_SKIN_BRIDGE_PAPER_TR.md`.

# Lamanor Görünüm Motoru — PATCH37 güncel davranış

Bu belge PATCH31–PATCH36 tarihsel skin notlarını güncel PATCH37 davranışına göre düzeltir. Özellikle önceki PATCH35 açıklamasındaki “Vanilla seçilince ayrı Fabric profili oluştur” yaklaşımı artık geçerli değildir.

## 1. Skin seçimi üç farklı kaynağa ayrılır

### Resmî Microsoft / Minecraft Java profili

- Standart Vanilla tek oyunculu ve online-mode çok oyunculu için aynı görünümü kullanmanın ana yoludur.
- Lamanor, seçilen 64×64 PNG'yi Minecraft Services `POST /minecraft/profile/skins` akışına gönderir.
- Upload sonrasında hesap profili yeniden okunur; UUID, ACTIVE skin, varyant ve texture URL doğrulanır.
- Oyun başlatılırken seçili hesap modu Microsoft olmalıdır. Başlatma kimliği aynı Minecraft profilinden alınır.
- Resmî hesap skin'i diğer sunuculara sunulabilir; ancak sunucunun özel skin plugin/proxy sistemi daha yüksek öncelik verebilir.
- Lamanor'un kendi Microsoft public-client ID değeri gerekir. `src/remote-config.json` içindeki `microsoftClientId` bu çalışma paketinde boştur. Başka launcher'ın ID'si kullanılmamalıdır.

### Offline Vanilla yerel fallback

- Vanilla kurulum aynen korunur; Görünüm seçmek Fabric kurmaz veya mevcut kurulumu değiştirmez.
- Lamanor, seçilen Classic/Slim PNG varyantlarıyla sınırlı bir runtime JAR oluşturur ve JAR'ın manifestini, PNG boyutlarını ve SHA-256 değerini doğrular.
- Başlatma öncesi `active_skin.json` içindeki engine, username, Minecraft sürümü, auth mode ve JAR SHA-256 tekrar eşleştirilir.
- Yalnızca doğrulanan offline Vanilla eşleşmesinde runtime JAR, Minecraft client JAR'ından önce classpath'e eklenir.
- Bu yöntem istemcinin varsayılan Steve/Alex fallback player texture kaynaklarını değiştirir. Minecraft hesabından veya sunucudan gelen özel texture property'sini değiştirmez. Dolayısıyla mevcut çevrimiçi hesap skin'i veya sunucu eklentisinin zorladığı eski skin bu yöntemle ezilemez.

### Modlu profil — CustomSkinLoader LocalSkin

- Seçili Fabric/Forge/NeoForge/Quilt profili değiştirilmez.
- Uyumlu CustomSkinLoader Modrinth yayını seçili Minecraft sürümü + loader için doğrulanarak kurulabilir.
- PNG oyuncu adına göre profildeki `CustomSkinLoader/LocalSkin` altına yazılır ve `LocalSkin` loadlist'te ilk sıraya alınır.
- Bu görünüm bu istemcide görünür; otomatik olarak diğer oyunculara gönderilmez.

## 2. Skin uygulama akışı

1. Skin PNG dosyası ve Classic/Slim model varyantı doğrulanır.
2. Lamanor hesap türü okunur.
3. Microsoft seçiliyse resmî profile upload yapılır; yerel LocalSkin veya fallback JAR çevrimiçi oturumun üzerine yazılmaz.
4. Offline seçiliyse ve Microsoft Client ID yapılandırılmışsa launcher önce güvenli Microsoft tarayıcı girişini teklif eder; bağlanan hesapta resmî profile yükleme açık onayla yapılır.
5. Kullanıcı resmî upload istemez veya Client ID yoksa yalnızca yerel fallback'in sınırlı olduğunu açıkça kabul ederek yerel yolu seçebilir.
6. Yggdrasil hesabı seçiliyse skin ilgili sağlayıcının (Ely.by/LittleSkin) profilinde yönetilir; yerel PNG sağlayıcı profilini otomatik değiştirmez.
7. Vanilla yerel uygulama Fabric profiline geçmez. Modlu yerel uygulama da mevcut loader'ı değiştirmez.

## 3. Neden saf Vanilla'da her özel skin zorla gösterilemez?

Saf Vanilla istemcide her oyuncunun adına bağlı özel texture'ı yerel PNG ile her sunucuya zorla uygulayan bir skin API'si yoktur. Resource pack varsayılan oyuncu dokularını değiştirebilir; ancak Microsoft hesabının veya sunucunun gönderdiği dinamik oyuncu texture property'sini genel olarak değiştirmez. Bu nedenle:

- Standart online-mode sunucu + Microsoft hesabı: resmî Minecraft profil skin'i kullanılmalıdır.
- Offline-mode / proxy / SkinRestorer türü sunucu: sunucu tarafındaki skin eşlemesi veya cache, profil skin'inin üzerine yazabilir. Yönetici sunucu eklentisinin kendi profilini/cache'ini güncellemelidir.
- Offline Vanilla + sadece yerel PNG: yalnızca varsayılan fallback kaynaklarında sınırlı sonuç sağlar; eski özel skin'i her yerde değiştirme garantisi yoktur.
- Modlu istemci + CustomSkinLoader: yerel istemci görünümü için alternatif; sunucuya veya diğer oyunculara skin yüklemez.

## 4. PATCH37'de kapatılan eski davranışlar

- Görünüm uygulama işlevinin Vanilla seçiliyken `selectOrInstallLoaderProfile(..., "fabric")` çağırması kaldırıldı.
- Yerel `apply-skin-from-data` IPC'si yalnızca `offline` hesap modunda çalışır.
- Microsoft account upload sonrasında `active_skin.json` `MicrosoftAccountSkin` olarak kalıcı güncellenir; eski local-only record yanlışlıkla tekrar seçilmez.
- Yerel fallback JAR, Microsoft/Yggdrasil online oturumlarında ve modlu profillerde inject edilmez.
- Local-only fallback seçimi, kullanıcının sınırlamaları açıkça onaylamasını gerektirir.

## 5. Test ve kabul kapıları

Otomatik kontroller:

- `tools/test-skin-apply-policy.js`: Vanilla profili sabit kalır; modlu profil mevcut loader'da kalır; runtime injection yalnızca doğru auth/user/version/hash için açılır.
- `tools/test-skin-visibility-contract.js`: UI Microsoft login/upload akışını sunar, local-only sınırlamasını açıkça onaylatır, skin apply sırasında Fabric oluşturmaz.
- `tools/test-minecraft-account.js`: Microsoft profil okuma/upload/ACTIVE skin doğrulaması.
- `tools/test-public-skin-service.js`: public profile lookup, textures imzası, cache/PNG/URL kontrolleri.

Gerçek kabul testleri Windows bilgisayarında yapılmalıdır:

1. Microsoft Client ID yapılandırıldıktan sonra Microsoft hesabını bağla.
2. Görünümler'den yeni skin seç; resmî profile yükleme onayını ver.
3. Hesap kartında aktif skin önizlemesinin değiştiğini doğrula.
4. Launcher hesap türünün Microsoft olduğunu doğrula.
5. Vanilla tek oyunculuya gir; skin'i üçüncü şahıs görünümünde kontrol et.
6. Standart online-mode sunucuya gir; skin'i kontrol et.
7. Kendi sunucunda hâlâ eski skin görünürse sunucu yazılımı, `online-mode`, proxy ve SkinRestorer/skin plugin cache'ini kontrol et. Client-side Vanilla runtime bu sunucu override'ını silemez.
8. İsteğe bağlı offline Vanilla fallback testini ayrıca yap; bu resmî profile upload ile karıştırılmamalıdır.

Kaynak testlerinin geçmesi, gerçek Microsoft hesabı veya belirli bir sunucudaki skin sonucunu kanıtlamaz. Yayın kararı Windows + gerçek hesap + gerçek sunucu testinden sonra verilmelidir.


## Ek PATCH37 doğrulaması — Vanilla resource pack

Çevrimdışı Vanilla yerel görünümünde `lamanor-active-skin.zip` artık seçili profilin `options.txt` dosyasında etkinleştirilir. Resource pack her oyun açılışında dosya türü, içerik, PNG ölçüsü, SHA-256 ve gerçek `resourcePacks` listesi üzerinden doğrulanır. Doğrulama geçmezse yeniden üretilir; Microsoft/Yggdrasil çevrimiçi oturumlarında veya başka loader profillerinde otomatik etkinleştirilmez. Classpath JAR sınırlı bir yedek olarak kalır.


## PATCH37 ek düzeltmesi

Offline Vanilla için skin resource pack artık yalnızca diske yazılmaz; seçili Vanilla instance'ının `options.txt` listesine etkin paket olarak kaydedilir. Launcher oyun açılışında pack'in SHA-256, PNG içerik ve etkinlik durumunu doğrular, gerekirse aktif skin PNG verisinden yeniden üretir. Oyun başlangıcında bu pack artık koşulsuz kapatılmaz. Classpath JAR yalnızca ikinci fallback olarak kalır. Microsoft/Yggdrasil oturumlarında yerel pack etkinleştirilmez.
