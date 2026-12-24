# Lamanor Launcher PATCH 30 — ayrıntılı uygulama ve yayın raporu

**Kaynak tabanı:** PATCH 29 kaynak paketi  
**PATCH 30 çalışma sürümü:** `package.json` sürümü `0.0.1` olarak bırakıldı. İlk gerçek yayın sürüm numarası Release Publisher çalıştırılırken yükseltilmelidir.  
**Kapsam:** Mod/instance mimarisi, yerel skin uygulaması, güncelleme dağıtımı, GitHub CI ve manuel yayın otomasyonu. Büyük arayüz/marka yenilemesi kapsam dışıdır.

---

## 1. Mod İndir ve Modlar — tek kurulum gerçekliği

### Önceki ayrım

Mod İndir Modrinth katalog verisini ve ikon URL'sini görebiliyor; Modlar ise diskteki JAR dosyalarını tarıyordu. İki ekran aynı kayıt kimliğiyle bağlanmadığında katalog kartında bulunan ikon, bağımlılık veya proje kimliği kurulu mod ekranında kaybolabiliyordu. Ortak `.minecraft/mods` klasörü de farklı Minecraft/loader kurulumlarını birbirine karıştırabiliyordu.

### PATCH 30 değişiklikleri

- `src/instance-profile.js` yeni `versionId + loader` profil modelini yönetir.
- `src/mod-metadata.js` JAR metadata formatlarını okur: Fabric `fabric.mod.json`, Quilt metadata'sı, Forge `META-INF/mods.toml`, NeoForge TOML ve eski Forge `mcmod.info`.
- `main.js` mod kurma/listeleme/açma-kapatma/kaldırma/ikon yenileme çağrılarını seçili profile yönlendirir.
- `preload.js` ve `src/ui-bridge.js` sürüm kimliği + loader argümanlarını IPC boyunca taşır.
- Modrinth'ten kurulan modlarda proje ID, mod sürümü, root JAR, bağımlılık dosyaları ve ikon URL'si `.lamanor-modrinth-installed.json` içinde saklanır.
- Manuel JAR'lar SHA-1 ile Modrinth version-file hash endpoint'inde eşleştirilir. Eşleşme bulunursa proje adı/sürümü/ikonu metadata cache'ine eklenir. Eşleşmeyen mod listeden düşürülmez; JAR metadata'sı veya dosya adıyla gösterilir.
- JAR metadata cache'i dosya boyutu ve `mtime` bilgisi değişmedikçe tekrar parse yapmaz. Eşleşmeyen ikon/proje bilgisi yeniden denenebilir.
- Mod kapatma `.jar` dosyasını `.jar.disabled` olarak yeniden adlandırır; kaldırma yalnızca seçili profil içindeki dosyayı hedefler.
- Bir Modrinth bağımlılığı, başka bir kurulu modun dependency listesinde de referans ediliyorsa silinmez.

### Veri düzeni

```text
.minecraft/
  versions/               # ortak Minecraft sürüm JAR/JSON
  libraries/              # ortak kütüphaneler
  assets/                 # ortak oyun varlıkları
  resourcepacks/          # Lamanor skin pack dahil ortak paket alanı
  saves/                  # bütün instance'larda ortak dünyalar
  screenshots/            # ortak ekran görüntüleri
  instances/
    <versionId>__fabric/
      mods/
      config/
      options.txt
      servers.dat
      instance.json
    <versionId>__forge/
      mods/
      config/
      options.txt
      servers.dat
      instance.json
    <vanillaVersion>__vanilla/
      mods/
      config/
      options.txt
      servers.dat
      instance.json
```

Her profile'ın `mods/` ve `config/` alanı ayrıdır. Dünyalar, screenshot, resourcepack, shaderpack, log ve crash-report alanları ortak Minecraft köküne junction/symlink ile bağlanır. Java/libraries/assets tekrar kopyalanmaz.

### Eski kullanıcı verisi

İlk profil oluşturulduğunda eski `.minecraft/mods` ve `.minecraft/config` içeriği yeni profile **kopyalanır**, taşınmaz/silinmez. Tek seferlik migrasyon kaydı Lamanor data alanında saklanır. Diğer profiller eski modları otomatik kopyalamaz; bu, Fabric/Forge/Vanilla modlarını birbirine karıştırmamak için kasıtlıdır. Eski kullanıcı `.minecraft` kökündeki orijinal mod/config dosyalarını geri dönüş için tutar.

### Profil ayarları bağlantısı

PATCH 30 sırasında ikinci bir tutarsızlık da giderildi: grafik ve çözünürlük ayarları daha önce ortak `.minecraft/options.txt` dosyasına yazılabiliyordu. Minecraft artık `gameDirectory` olarak seçili profile açılır. `last_version` yanında `last_loader` da saklanır; Grafik ve Çözünürlük işlemleri seçili instance'ın `options.txt` dosyasına yazılır.

### Bilinen sınırlar

- Modrinth'te bulunmayan, metadata'sı olmayan veya gömülü ikonu bulunmayan manuel JAR'lar genel ikonla gösterilebilir.
- JAR içindeki metadata, loader uyumluluğunu tek başına garanti etmez; uyumluluk Minecraft açılışıyla doğrulanmalıdır.
- İlk instance migration yalnızca bir profile yapılır. Diğer profillere mod kopyalamak istenirse kullanıcı açıkça mod yükleme işlemi yapmalıdır.

---

## 2. Görünümler — local skin engine

### PATCH 29 temel durumu

Yerel görünüm kaydı PNG'yi doğruluyor, seçili skin `active_skin.json` içinde saklanıyor ve dahili `lamanor-local-skin-runtime.jar` hazırlanarak Minecraft launch classpath'ine yedek yol olarak ekleniyordu. Fakat yalnızca classpath kaynağına güvenmek, Minecraft'ın modern resource manager/resource pack yükleme sırasına göre yeterince deterministik değildi.

### PATCH 30 değişiklikleri

- `src/skin-resource-pack.js` yönetilen resource-pack kayıtlarını ve `options.txt` düzenlemesini test edilebilir saf fonksiyonlara ayırır.
- Aktif skin PNG'si `lamanor-active-skin.zip` içine yazılır.
- `pack.mcmeta` tercihen kurulu Minecraft client JAR içindeki gerçek metadata'dan üretilir; bu yok veya bozuksa sürüm eşleme yedeği kullanılır.
- 1.21.9+ `min_format` / `max_format` tuple şeması ele alınır; eski sürümler `pack_format` kullanır.
- Pack içindeki PNG dosyaları tekrar okunur; boyut, PNG geçerliliği ve SHA-256 ile doğrulanır; geçici dosya sonrasında atomik değiştirme yapılır.
- Seçili profile'ın `options.txt` dosyasında `file/lamanor-active-skin.zip` en yüksek önceliğe eklenir. Yalnızca Lamanor'un kendi kaydı değiştirilir; kullanıcının diğer resource pack sırası ve `incompatibleResourcePacks` listesi korunur.
- Skin seçili değilse yalnızca Lamanor'un yönetilen paketi kapatılır; kullanıcının diğer paketleri silinmez.
- Mevcut classpath JAR yolu geriye dönük yedek olarak korunur. Oyun başlatmadan önce skin pack/JAR varlığı ve aktif PNG hash eşleşmesi kontrol edilir; ikisi de hazır değilse hatalı skinle oyun başlatmak yerine anlamlı hata döndürülür.

### Gerçek davranış sınırı

Bu, kullanıcının kendi Minecraft istemcisinde varsayılan oyuncu skin texture'larını resource pack üzerinden değiştirmeyi amaçlayan **yerel skin** yaklaşımıdır. Microsoft/Minecraft hesabının çevrimiçi profilini değiştirmez ve çevrimiçi sunucularda diğer oyuncuların aynı görünümü göreceğini garanti etmez. Gerçek client açılışıyla sürüm bazında test henüz yapılmadı.

---

## 3. Microsoft Account Skin Engine — neden etkinleştirilmedi?

Microsoft Identity Platform masaüstü uygulamalar için public-client OAuth akışını ve PKCE'yi destekler. Masaüstü paketi herkese dağıtılacağı için içine client secret gömmek doğru değildir. Bununla birlikte Microsoft OAuth token'ı almak ile Minecraft Services'in Lamanor Client ID'sini kabul etmesi farklı kontrollerdir.

2026 tarihli Microsoft Q&A başlıklarında bağımsız launcher geliştiricileri Minecraft Services `/authentication/login_with_xbox` çağrısında `403 Invalid app registration` bildirmiştir. Bir raporda Minecraft destek formu üzerinden allow-list onayı alındığı belirtilirken, Kasım 2026 tarihli başka bir rapor uygulamanın Xbox Developer/Partner Center kaydı bulunmasına rağmen 403 aldığını; Ekim 2026 tarihli gönüllü moderatör yanıtı ise bağımsız launcher'lar için bildiği ayrı ve garantili resmî başvuru yolu olmadığını belirtir. Bu forum raporları Microsoft'un bağlayıcı politikası değildir ve kendi aralarında çelişir.

Bu nedenle şu an güvenilir karar: Lamanor için kendi Client ID'si oluşturulmadan, Minecraft Services kendi kimliğini kabul ettiği gerçek isteklerle doğrulanmadan hesap giriş UI'si ve skin upload özelliği eklenmemeli. Başka bir launcher Client ID'si kullanmak, parolayı kendi formunda toplamak veya servis sınırlamasını atlatmak yok. Kullanıcının Lamanor ürününü satın alması gerekmez; fakat çevrimiçi Minecraft Java profil işlemi için ilgili Microsoft hesabının Java Edition sahipliğine/erişimine sahip olması gerekir.

Kaynaklar ve ayrıntılı karar: `docs/SKIN_ACCOUNT_ENGINE_TR.md`.

---

## 4. Otomatik güncelleme — NSIS Differential / Blockmap

### Build paketleme

`package.json`:

- `build.nsis.differentialPackage = "store-asar"`
- `build.asar.contentAlignment = 512`
- Windows hedefi x64 NSIS Setup olarak kalır.
- Stable/Beta Generic feed'leri aynı Raw depolama alanından okunur.

`store-asar`, ASAR içeriğini NSIS paketinde blok bazında daha tutarlı saklamayı hedefler; uygulama içindeki değişikliklerde byte farkının gereksiz büyümesini azaltabilir. Bu, indirme boyutunun her zaman belirli bir MB olacağını garanti etmez; gerçek delta, iki sürüm paketinin blok haritalarına ve değişen dosyalarına bağlıdır.

### Yayın zinciri

`update-server.js` yeni uygulama sürümü için şu sırayı zorunlu tutar:

1. Yerel kaynak kodunun GitHub `main` kaynaklarıyla eşleşmesi.
2. package/package-lock SemVer tutarlılığı.
3. Daha önce kullanılmamış, mevcut en yüksek release/tag sürümünden büyük yeni SemVer.
4. Windows x64 NSIS Setup derlemesi.
5. Setup dosyasının makul boyut kontrolü.
6. `${Setup.exe}.blockmap` varlık ve boyut kontrolü.
7. Setup SHA-256 + SHA-512 ve Blockmap SHA-256 hesaplama.
8. GitHub Release'e Setup ve Blockmap'in ayrı asset olarak yüklenmesi.
9. İki asset'i GitHub üzerinden tekrar indirerek boyut ve SHA-256 doğrulaması.
10. `latest.yml`/`beta.yml` electron-updater metadata ve `latest.json`/`latest-beta.json` politika manifesti.
11. Public GitHub Raw adresinden manifest ve metadata geri okunur.
12. Duyuru (`updates/news.json`) en son yayınlanır.

Bir asset'in aynı isimle var olması halinde farklı binary ile otomatik üzerine yazılmaz. İlk upload isteği zaman aşımına uğrarsa GitHub varlık listesi kontrol edilir; yarım `starter` varlığı gerektiğinde silinip yeniden yüklenir. Tam Setup, her zaman kurtarma/ilk kurulum fallback'i olarak kalır.

### Geçiş davranışı

PATCH 29'un mevcut Setup'ı `store-asar` aynı paketleme tercihiyle üretilmediyse PATCH 29 → PATCH 30 ilk geçişinde tam Setup gerekebilir. PATCH 30 sonrasında aynı NSIS/`store-asar` yöntemiyle üretilmiş iki sürüm arasında uygun olduğunda Blockmap fark indirmesi kullanılabilir. Kullanıcılara her sürümde her zaman küçük güncelleme geleceği vaadi verilmemelidir.

### Stable/Beta

- Stable default.
- Beta kullanıcı tarafından Ayarlar'dan açıkça seçilir.
- Tercih kalıcı olarak saklanır ve seçimden sonra hemen yeni kanala güncelleme kontrolü başlar.
- Updater `allowPrerelease` ve channel adını seçime göre yapılandırır; downgrade kapalıdır.
- Stable yayın daha yeni Beta işaretçisini geriye taşımaz.

### Güncelleme ile oyun verisi ayrımı

Launcher NSIS paketi yalnızca `app` dosyalarını günceller. Minecraft root, instance mods/config, saves, skins ve kullanıcı ayarları kurulum paketinin hedefi değildir. Oyun veri klasörlerinin silinmemesi/korunması ayrıca gerçek Windows upgrade testinde doğrulanmalıdır.

---

## 5. GitHub kaynaktan dağıtım — fiziksel sunucusuz model

Kaynak depo public kalır (kullanıcının tercihi). Launcher kullanıcılarına kaynak kodunu klonlatmak gerekmez. Kullanıcılar public GitHub Release Setup asset'ini, Raw updater metadata'sını ve manifestleri okur. Kaynağın public olması, updater'ın çalışması için teknik şart değildir; şart olan kullanıcının erişebildiği Release/manifest URL'leridir. Ancak bu proje için Public repo kararı korunmuştur.

### CI workflow

`.github/workflows/ci.yml`:

- Her main push ve pull request'te Ubuntu üzerinde `npm ci` + `npm run check`.
- Windows runner, `tools/build_icon.ps1` ile `.gitignore` altında tutulduğu için repository'de bulunmayan `src/icon.ico` dosyasını üretir.
- `npm run build:win` ile NSIS x64 package smoke test.
- Setup ve `.blockmap` dosyaları doğrulanıp 14 gün artifact olarak saklanır.

### Manuel yayın workflow'u

`.github/workflows/publish-release.yml`:

- Yalnızca `main` branch, `workflow_dispatch`.
- Windows runner, Node 22, `npm ci`, `npm run check`.
- Temporary `release-config.json` oluşturulur; Git'e commit edilmez.
- `GITHUB_TOKEN` yalnızca Actions runtime'da `GH_TOKEN` olarak aktarılır.
- Yerel Release Studio Node API'si runner üzerinde `127.0.0.1` port 43173'te başlatılır.
- Workflow girdisi SemVer + `stable`/`beta` + release lead alır.
- API, `update-server.js` içindeki tam build + Release + checksum + manifest + duyuru akışını yürütür.
- Her durumda Release Studio süreci kapatılır.

Yayın akışı, kişisel token veya sürekli açık bilgisayar sunucusu gerektirmez. Repository Actions ayarları Contents write iznini engelliyorsa `GITHUB_TOKEN` ile yazma izni verilmelidir. `contents: write` yalnızca workflow scope'unda tanımlıdır.

### Yayın sırasında geliştiricinin yapacağı

1. Kaynakları `main` dalına push et.
2. İlk önce CI workflow'unun tamamlandığını kontrol et.
3. Actions > Lamanor Launcher Release Publisher > Run workflow.
4. Örnek ilk yayın: `0.0.2`; beta: `0.0.2-beta.1`.
5. Yalnızca ilk kez kullanılan sürüm numarasını kullan.
6. Release ve Raw manifestlerin public URL'den doğrulanmasını bekle; duyuru en son yazılır.

İlk PATCH 30 release'i bu ortamdan GitHub'a gönderilmedi ve Actions workflow'u gerçek repoda çalıştırılmadı.

---

## 6. PATCH 30 doğrulama sonuçları

Yerel komut:

```cmd
npm run check
```

Son koşuda başarılı olan alt testler:

- Proje kaynak ve HTML inline JS kontrolü.
- JSON, package/lockfile sürüm bütünlüğü.
- 69 IPC invoke kanalı ve UI sözleşmesi.
- Updater ve GitHub yayın/asset/hash regresyonları.
- `test-safe-zip-path.js` — normal/kaçış/absolute/drive/ADS/NUL yolları.
- `test-instance-profile.js` — instance path, symlink, legacy mods/config copy, ortak save linkleri, profil izolasyonu ve idempotency.
- `test-mod-metadata.js` — Fabric/Quilt/Forge/NeoForge/eski Forge metadata parse.
- `test-skin-resource-pack.js` — metadata format, options preservation, managed pack on/off, invalid JSON, texture safe path.
- `test-update-channel.js` — stable default / beta opt-in.
- `test-release-workflow.js` — manual publisher, main-only, Windows runner, GITHUB_TOKEN aktarımı, Release Studio çağrısı, CI icon generation, Setup + Blockmap sözleşmesi.
- Her iki GitHub Actions YAML dosyası PyYAML ile parse edildi.

**Gerçek Windows/GitHub/Minecraft testleri yapılmadı.** Bu çalışma ortamında Windows NSIS build, Windows GUI kurulum, PowerShell Release Workflow çalıştırması, GitHub'a Release yayınlama, gerçek Minecraft JVM/GPU başlatması, Modrinth gerçek indirme ve Microsoft token/profile çağrısı gerçekleştirilmedi. Kaynak testleri bunların yerini tutmaz.

## 7. Sonraki gerçek kabul testi kontrol listesi

- [ ] PATCH 30 dosyaları public `main` dalına push edildi.
- [ ] `Lamanor Launcher CI` Ubuntu kaynak job'ı geçti.
- [ ] Windows x64 build job'ı Setup + Blockmap artifact'i üretti.
- [ ] Temiz Windows 10/11 sanal makinesinde kurulum tamamlandı.
- [ ] PATCH 29'dan yükseltmede kullanıcı worlds/config/skins korunuyor.
- [ ] PATCH 30'dan sonraki sürümde diferansiyel indirme gerçekten kullanılıyor.
- [ ] Offline, kesilen indirme, yanlış hash ve eksik Blockmap fallback davranışı test edildi.
- [ ] Vanilla, Fabric, Forge, NeoForge ve Quilt için ayrı profil oluşturuldu.
- [ ] Mod install / dependency / toggle / remove / icon eşleşmesi gerçek oyunda test edildi.
- [ ] Grafik ve çözünürlük ayarı seçili profilin options.txt dosyasına yazıldı ve oyunda uygulandı.
- [ ] Skin resource pack ilgili Minecraft sürümünde oyuncu modelinde görüldü.
- [ ] Microsoft Account Skin Engine yalnızca Lamanor kendi Client ID'si Minecraft Services tarafından kabul edilirse etkinleştirildi.

---

## 8. Kapsam dışı / sonraki kararlar

Yeni marka, ana ekran görseli, navigasyon tasarımı ve launcher'ın tüm genel görünümünün yenilenmesi sonraya bırakıldı; mevcut tasarım bu PATCH 30 çalışmasında yeniden tasarlanmadı.
