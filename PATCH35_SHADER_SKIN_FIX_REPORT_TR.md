# Lamanor Launcher — PATCH35 Shader ve Skin Düzeltme Raporu

**Kaynak tabanı:** 0.1.2  
**Tarih:** 23 Aralık 2026  
**Kapsam:** Modrinth shader kurulumunun otomatikleştirilmesi, yerel skin motorunun loader profillerine otomatik bağlanması, skin görünürlüğünün doğru açıklanması.

## 1. Başlangıçta gözlenen kullanıcı sorunları

Kullanıcı, ana sayfa, Minecraft sürüm listesi, ayarlar, yenilikler ve güncelleme ekranının çalıştığını doğruladı. Profil/instance kavramı yeterince belirgin değildi. Modrinth mağazasında shader araması açılıyordu; fakat shader kurulumunun gerekli shader runtime'ı ve doğru profil kurulumunu modlar kadar otomatik yönetmediği bildirildi. Skin uygulaması yalnızca Fabric'te çalışıyor görünüyordu; seçilen skin'in çevrimiçi sunucularda eski hesap skin'inin yerini almadığı görüldü.

## 2. Shader sisteminde uygulanan değişiklikler

### 2.1 Runtime politikası

Yeni `src/shader-runtime-policy.js` şu eşlemeyi tanımlar:

| Seçili Minecraft loader | Runtime projesi | Runtime loader |
|---|---|---|
| Fabric | Iris | Fabric |
| Quilt | Iris | Quilt |
| NeoForge | Iris; uygun sürüm yoksa Oculus | NeoForge |
| Forge | Oculus | Forge |
| Vanilla | Iris | Yeni/var olan Fabric profili |

Eşleme her Minecraft sürümünde koşulsuz kurulum garantisi değildir. Kurulum sırasında Modrinth'in gerçek sürüm listesi seçili Minecraft sürümünü ve gerekli loader'ı doğrulamalıdır. Seçili sürümle eşleşen yayın bulunamazsa yanlış Minecraft sürümü veya loader sessizce kurulmaz.

### 2.2 Otomatik kurulum zinciri

`index.html` içindeki `ensureShaderRuntimeForProfile()`:

1. Kullanıcının seçtiği profile ait gerçek Minecraft temel sürümünü ve loader'ı alır.
2. `modrinth-shader-runtime-plan` IPC çağrısıyla runtime planını alır.
3. Vanilla seçiliyse mevcut Vanilla kurulumunu değiştirmez. Aynı taban sürüm için Fabric profilini listede arar; bulursa seçer, bulamazsa `window.installModLoaderForVersion()` üzerinden base game + loader + bağımlı dosyaları kurup profili listede doğrular.
4. Seçilen profile ait modları tarar. Iris/Oculus zaten varsa ve devre dışıysa etkinleştirir.
5. Runtime yoksa `window.lanor.modrinth.install()` üzerinden Modrinth mod kurulum motorunu çalıştırır. Bu hat, tam Minecraft sürümü/loader eşleşmesi, required dependency grafiği, HTTPS, hash ve JAR kontrollerini kullanır.
6. Shader ZIP'i, runtime'ın bulunduğu profile ait `shaderpacks` dizinine ekler. Kurulum kaydı sürüm/hash bilgisini tutar.
7. Kullanıcıya oyunun Shader Packs menüsünde paketi etkinleştirmesi gerektiğini bildirir.

Aynı Minecraft sürümü + loader profili zaten kuruluysa yeniden kurulum yapılmaz; mevcut profil seçilir ve `last_version` / `last_loader` ayarlarına kaydedilir. Böylece Launcher yeniden açıldığında seçimin kaybolmaması hedeflenir.

### 2.3 Runtime sürümü seçimi

Yeni `selectCompatibleModrinthVersion()`:

- `game_versions` alanında tam Minecraft sürümü eşleşmesi ister.
- Mod kurulumunda istenen loader'ın `loaders` alanında tam eşleşmesini ister.
- `status` açıkça `listed` değilse reddeder.
- Dosya URL'si ve dosya adı olmayan sürümleri reddeder.
- Önce `release`, sonra `beta`, sonra `alpha` tercih eder; aynı kanal içinde en yeni yayın tarihini seçer.

Bu politika shader/resource pack ZIP seçiminde de kullanılır; shader ZIP için loader facet'i zorlanmaz çünkü pack projesi loader moduyla aynı metadata türüne sahip değildir.

### 2.4 Dokunulmayan davranışlar

- Resource pack kurulumu Iris/Oculus gerektirmez.
- Shader paketi yalnızca indirilir; oyunun grafik menüsünde etkinleştirme kullanıcı tarafından yapılır.
- Forge sürümü için uygun Oculus paketi bulunamazsa Fabric/NeoForge'a otomatik geçiş yapılmaz.

## 3. Skin sisteminde uygulanan değişiklikler

### 3.1 Arayüzdeki hatalı engel kaldırıldı

Önceki renderer akışı, CustomSkinLoader profile kurulmamışsa `applyFromData` IPC çağrısına ulaşmadan duruyordu. Halbuki `main.js` içinde `ensureCustomSkinLoaderForProfile()` zaten resmi Modrinth `CustomSkinLoader` projesini bulup kurabilecek şekilde vardı.

PATCH35'te frontend bu yanlış önkoşul kontrolünü kaldırır. Uygula akışı artık:

1. Skin PNG'sini 64×64 doğrular ve Classic/Slim seçimine göre doğru UV varyantını hazırlar.
2. Bağlı, yapılandırılmış ve yenilenebilir Microsoft hesabı varsa skin'i Minecraft Services hesabına yükler ve aktif profil üzerinden doğrular.
3. Resmî hesap akışı yoksa yerel skin için geçerli Minecraft profilini ve oyuncu adını doğrular.
4. Vanilla seçiliyse mevcut Vanilla profilini değiştirmeden aynı Minecraft sürümü için uygun Fabric profilini bulur/oluşturur ve seçimi kalıcılaştırır.
5. Fabric, Forge, NeoForge veya Quilt seçiliyse o loader profiline özel CustomSkinLoader modunu Modrinth'ten tam sürüm/yükleyici uyumluluğuyla kurar veya mevcut modu etkinleştirir.
6. Seçilen 64×64 PNG'yi `CustomSkinLoader/LocalSkin/skins/<USERNAME>.png` dosyasına atomik yazar.
7. `CustomSkinLoader.json` içinde `LocalSkin` sağlayıcısını ilk sıraya alır ve mevcut diğer loadlist sağlayıcılarını korur.
8. Skin dosyası/hash/yükleme listesi tanılamasıyla profile yazılan dosyayı doğrular.

### 3.2 Loader desteği ve gerçek sınırlar

Yerel CustomSkinLoader Modrinth sürümünün mevcut oyun sürümü/loader kombinasyonunu gerçekten desteklemesi gerekir. Fabric, Forge, NeoForge ve Quilt için destekli release varsa otomatik kurulum yapılabilir. Her tarihsel/future Minecraft sürümüne uyumluluk garanti edilmez; Modrinth listesinde eşleşme bulunamazsa işlem anlaşılır hatayla durmalıdır.

Vanilla profile doğrudan mod yüklenmez. Yalnızca yerel skin kullanıcısı için ayrı Fabric profilini seçer/kurar; Vanilla profili dosyaları ve oyun sürümü değiştirilmez. Daha sonra kullanıcı Kurulumlar alanından Vanilla'ya geri dönebilir.

### 3.3 Skin neden diğer sunucularda değişmiyordu?

Bu, launcher'ın tek başına düzeltebileceği bir istemci-render problemi değildir. İki ayrı skin yolu vardır:

**Resmî hesap skin'i:** Minecraft Java hesabının aktif skin dokusudur. Çevrimiçi kimlik/UUID profiline bağlıdır; çevrimdışı yazılan oyuncu adıyla aynı kavram değildir. Bu skin standart çevrimiçi sunucularda diğer oyunculara da sunulabilir. Sunucuların kendi skin eklentileri bu görünümü geçersiz kılabilir.

**Yerel CustomSkinLoader skin'i:** PNG dosyası sadece bu bilgisayardaki istemcide render edilir. Sunucuya veya diğer oyunculara otomatik gönderilmez. Başka oyuncular Lamanor'un yerel dosyasını kendiliğinden göremez.

Kaynak yapılandırmada `src/remote-config.json` → `microsoftClientId` hâlâ boş. Bu yüzden resmî Microsoft hesabı login/skin upload hattı gerçek hesapla denenmiş değildir. Lamanor'a ait Microsoft Entra uygulama kimliği kaydedilmelidir. Başka bir launcher'ın Client ID'si kullanılmamalı; kullanıcı parolası istenmemeli ve servis denetimleri aşılmaya çalışılmamalıdır.

Aynı eski skin'in birden çok standart çevrimiçi sunucuda görünmesi çoğunlukla Minecraft hesabının resmî profilindeki skin'in etkin olduğunu gösterir. Eğer belirli tek sunucuda farklı bir skin zorlanıyorsa o sunucunun skin plugin/proxy ayarları da sebep olabilir.

## 4. Profil açıklaması

Profil, aynı Minecraft ana sürümünün ayrı yükleyici kurulumudur. Örneğin `1.21.4 Vanilla` ile `1.21.4 Fabric` ayrı kurulum kimliklerine ve ayrı mods klasörlerine sahiptir. Bu, her oyun dosyasının tam kopyası olan bağımsız sandbox anlamına gelmez; mevcut instance politikasında saves, shaderpacks ve resourcepacks gibi ortak/paylaşılan klasörler bulunabilir.

## 5. Değiştirilen dosyalar

- `index.html`: Shader runtime hazırlama; var olan veya yeni Fabric profilini seçme; shader ZIP'in runtime profilinde kurulması; local skin otomatik kurulum yolu; resmi hesap ve local-only görünürlük metinlerinin ayrıştırılması.
- `main.js`: `shader-runtime-policy` importu, Modrinth sürüm seçiminde exact game-version/loader politikası, içerik ZIP'lerinde release önceliği ve shader runtime plan IPC.
- `preload.js`: `modrinth.shaderRuntimePlan()` IPC köprüsü.
- `src/shader-runtime-policy.js`: loader/runtime eşlemesi ve uyumlu sürüm seçme fonksiyonu.
- `src/ui-bridge.js`: var olan profile seçimini `last_version` / `last_loader` ayarlarına kaydetme ve gerçek loader profili kurulum akışı.
- `tools/test-shader-runtime-policy.js`: loader eşlemesi, Vanilla dönüşüm planı ve sürüm seçimi testleri.
- `tools/check-project.js`: PATCH35 shader/skin ve profile seçim sözleşmesi kontrolleri.
- `package.json`: `npm run check` zincirine shader runtime politikası testi ve `check:shaders` komutu.
- `README.md`, `docs/LOCAL_SKIN_RUNTIME_TR.md`, `docs/PUBLIC_RELEASE_RUNBOOK_TR.md`, `docs/TEST_STATUS_TR.md`: güncel davranış ve yayın/test sınırları.

## 6. Test sonucu

`npm run check` çalışma kopyasında sıfır çıkış koduyla tamamlandı. Test paketi kaynak sözdizimi, HTML inline script, JSON/manifest, IPC sayımı (85 invoke kanalı), update/release, instance, mod, skin, hesap kimlik eşlemesi ve yeni shader runtime policy testlerini içerdi.

Bu testler gerçek Modrinth indirme/oyun başlatma/skin render testlerinin yerine geçmez. Bu denetim ortamında `electron` ve `electron-builder` bağımlılıkları kullanılabilir olmadığından gerçek Windows Setup build'i alınmadı. Ayrıca `npm ci` denemesi bu ortamda zaman aşımına uğradı; kullanıcı Windows bilgisayarında önceki PATCH34 paketi için `npm ci` başarıyla tamamlanmıştı ve bu yama yeni npm bağımlılığı eklemez.

## 7. Son kullanıcı kabul testi

Yeni PATCH35 ZIP'i Windows bilgisayarında ayrı klasöre çıkarıldıktan sonra:

```cmd
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

Sonra en az şu gerçek uygulama testleri yapılmalıdır:

1. Fabric profiliyle shader kur; `mods` altında Iris, `shaderpacks` altında shader ZIP'i doğrula ve Minecraft içindeki Shader Packs menüsünden etkinleştir.
2. Vanilla profiliyle shader kur; Vanilla profilinin listede kaldığını ve ayrı Fabric profilinin seçilip kaydedildiğini doğrula.
3. Forge, NeoForge ve Quilt profillerinde seçili oyun sürümüne gerçek Modrinth runtime release'i varsa kurulum ve oyun açılışını test et; yoksa açık uyumluluk hatası beklenir.
4. Fabric/Forge/NeoForge/Quilt profillerinin her birinde yerel skin uygula ve CustomSkinLoader'ın ilgili profile ayrı ayrı kurulduğunu doğrula.
5. Vanilla'da yerel skin uygula; mevcut Vanilla korunmalı ve ayrı Fabric profilinde yerel skin görünmelidir.
6. Lamanor Client ID yapılandırıldıktan sonra gerçek Microsoft hesabına test skin'i yükle; Minecraft profile active skin doğrulaması ve standart çevrimiçi sunucuda görünürlüğü test et.

Stable `0.1.3` yayınlamadan önce bu Windows kabul testleri tamamlanmalıdır.
