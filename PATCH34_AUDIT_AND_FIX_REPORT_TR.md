# Lamanor Launcher — PATCH34 ayrıntılı proje denetimi ve düzeltme raporu

**Denetim tarihi:** 22 Aralık 2026  
**İncelenen kaynak:** `Lamanor_Launcher_PATCH34_RELEASE_PREP.zip`  
**Paket/kaynak tabanı:** `0.1.2`  
**Hedef platform:** Windows 10/11 x64  
**Sonuç:** Yerel regresyon testleri başarılı; genel kullanıma açık yayın için hâlâ dış yapılandırma ve gerçek Windows/Minecraft kabul testleri gerekiyor.

---

## 1. Genel değerlendirme

Bu proje yalnızca Minecraft'ı açan küçük bir launcher değil. Kodların hedeflediği ürün; sürüm ve Java yöneticisi, mod yükleyici kurucusu, Modrinth içerik mağazası, skin/görünüm sistemi, kullanıcı profilleri, Microsoft hesap bağlantısı, otomatik güncelleme istemcisi, GitHub Release Studio ve geri bildirim servisini bir araya getiren kapsamlı bir masaüstü uygulaması.

Projenin güçlü tarafı, birçok özelliğin yalnızca ekranda tasarlanmış olmaması. Mod/skin indirme, dosya hash doğrulaması, geçici dosyadan atomik taşıma, mod yedeği ve geri alma, IPC sözleşmeleri, Stable/Beta manifestleri, Release asset geri okuma, checksum ve imza kapısı gibi gerçek çalışma kodları bulunuyor.

Temel problem, bazı özelliklerin kaynakta hazırlanmış olmasına rağmen dış servis yapılandırmasının yapılmamış veya gerçek ortamda test edilmemiş olması. Ayrıca sürüm numarası ve yayın geçmişinde eski/yeni sürüm çizgileri karışmış. Bu raporda kaynakta gerçekten bulunan davranışlar, eksik kalan kullanıcı özellikleri ve dışarıda tamamlanması gereken yayın işleri ayrı ele alınır.

## 2. Projede ne kurmaya çalışmışsın?

| Alan | Kodda gördüğüm amaç | Mevcut durum |
|---|---|---|
| Launcher ana uygulaması | Minecraft sürümü seçmek, kurmak ve oyunu başlatmak | Ana akış mevcut; Windows/JVM kabulü gerekiyor |
| Java yönetimi | Java'yı algılamak, sürüme göre uygun runtime hazırlamak | Kaynak akışı mevcut; temiz Windows makinede doğrulanmalı |
| Loader yönetimi | Vanilla, Fabric, Forge, NeoForge ve Quilt | Kurulum/metadata yardımcıları var; bütün kombinasyonlar test edilmedi |
| Mod mağazası | Modrinth üzerinden mod, resource pack ve shader aramak/kurmak | Arama/kurulum altyapısı mevcut |
| Mod güncelleme | Modrinth modlarının yeni sürümünü bulmak, yedeklemek ve geri almak | Modrinth'e bağlı modlar için mevcut; manuel JAR'lar otomatik güncellenmez |
| Skin/görünüm | PNG içe aktarmak, önizlemek, model seçmek, çevrimiçi hesaba uygulamak veya modlu profilde yerel kullanmak | İki ayrı yolun kodu mevcut; dış hesap/katalog yapılandırması eksik |
| Kullanıcı profilleri | Sürüm ve loader'a göre mod/config klasörlerini ayırmak | Kısmi izolasyon var; tam bağımsız instance sistemi değil |
| Microsoft hesabı | OAuth/PKCE ile hesap bağlamak, Minecraft profilini almak, skin yüklemek | Kod var; Client ID boş. Bu denetimde oyun oturumuna bağlantı da eklendi |
| Güncelleme sistemi | Stable/Beta, Setup, Blockmap, manifest ve zorunlu güncelleme | Büyük ölçüde uygulanmış; gerçek yayın kabulü gerekiyor |
| Release Studio | Launcher paketini üretmek ve GitHub Release/feed/duyuru yayınlamak | Kaynak kodu var; GitHub yetkisi, Windows runner ve imza sertifikası gerekiyor |
| Geri bildirim | Launcher'dan Vercel Function'a istek göndermek, sunucu tarafında Discord'a aktarmak | API kodu var; canlı deployment/secret doğrulaması yapılmadı |

## 3. Güçlü ve gerçekten uygulanmış parçalar

### 3.1. Electron ve uygulama güvenliği

- Electron `nodeIntegration: false`, `contextIsolation: true` ve `sandbox: true` ile kurulmuş.
- Renderer, ana sürece doğrudan Node erişimiyle değil preload köprüsü ve tanımlı IPC kanalları üzerinden erişiyor.
- Pencere dışı navigasyon/yönlendirme ve `window.open` davranışlarına güvenlik sınırı konmuş.
- Regresyon kontrolü 84 IPC invoke kanalını kontrol ediyor.

Bu yapı doğru yönde. Yine de güvenli IPC'nin her yeni özellikte aynı desenle korunması gerekir.

### 3.2. Minecraft kurulum ve başlatma altyapısı

- Mojang sürüm metadata'sı ve sürüm zinciri işleniyor.
- Vanilla ve mod loader profilleri için ayrı kurulum mantığı mevcut.
- Java sürümü algılama ve oyuna uygun Java seçme kodu var.
- Kütüphane, asset ve native hazırlama adımları var.
- OpenGL/Windows GPU sürücü sorunları için tanılama ve kullanıcıya açıklama ekranı bulunuyor.

Bunlar kaynakta mevcut olsa da gerçek Minecraft JVM, GPU sürücüsü ve farklı Minecraft sürümleriyle canlı açılış testi yapılmadı.

### 3.3. Modrinth ve mod dosyası yönetimi

- Modrinth proje türüne göre mod, resource pack ve shader araması ayrılmış.
- Minecraft sürümü, loader ve kategori filtreleri korunuyor.
- İndirme/kurulum öncesi HTTPS, izin verilen host, dosya boyutu ve hash kontrolleri kullanılıyor.
- Modrinth proje kimliğiyle eşleşen kurulu modlar için güncelleme araması var.
- Güncellemeden önce mod dosyaları ve metadata yedekleniyor; hata halinde geri alma yolu bulunuyor.
- Kullanıcı elle JAR içe aktarabiliyor. İçe aktarma dosya imzası, boyut, duplicate hash ve varsa loader metadata kontrollerinden geçiyor.

Sınır: Modrinth proje kimliği olmayan elle içe aktarılmış JAR'ların kaynağı bilinmediği için otomatik güncellenmesi mümkün değil. Elle JAR içe aktarma, Modrinth modpack dosyası içe aktarma ile aynı şey değil.

### 3.4. Skin altyapısı

- Yerleşik skin verileri ve kullanıcı skin içe aktarma akışı var.
- PNG dışındaki bazı görsel türleri Minecraft PNG'ye dönüştürülüyor.
- Skin önizleme, model seçimi, döndürme ve yakınlaştırma kontrolleri var.
- Modlu profillerde CustomSkinLoader/LocalSkin kullanımı için kurulum ve yapılandırma kodu var.
- Microsoft hesabına gerçek profil skin'i yüklemek için OAuth → Xbox Live → XSTS → Minecraft Services akışı var.
- Skin yüklemesi sonrası profil tekrar okunarak aktif görünüm doğrulanıyor.

Sınır: Bu, tam piksel çizim/editör aracı değildir. Modlu profildeki LocalSkin görünümü yalnızca bu istemcide çalışır; diğer oyuncuların aynı görünümü göreceği garanti edilmez. Resmî hesap skin'i ise Microsoft/Minecraft Services erişimine bağlıdır.

### 3.5. Güncelleme ve yayın mimarisi

- Stable/Beta kanalları ayrı tutuluyor.
- Yeni manifest v2 düzeni, NSIS Setup, `latest.yml`/`beta.yml` ve Blockmap yapısı var.
- Setup için SHA-256/SHA-512 ve Blockmap checksum kontrolleri uygulanıyor.
- GitHub Release asset yükleme sonrası dosya tekrar indirilerek boyut ve hash doğrulanıyor.
- Yayın öncesi yerel ve GitHub `main` kaynaklarının parmak izi/sürüm eşleşmesi kontrol ediliyor.
- Kod imzası zorunlu yayın workflow'u PFX Secrets yoksa duracak şekilde hazırlanmış.

Önemli sınır: Workflow dosyasında imza kapısının bulunması, gerçek bir sertifikanın veya GitHub Secrets değerlerinin tanımlandığını kanıtlamaz.

## 4. Bulduğum eksikler — önem sırasına göre

### P0 — Genel yayını durduran eksikler

| Eksik | ZIP içindeki kanıt | Etkisi / yapılması gereken |
|---|---|---|
| Microsoft Client ID yok | `src/remote-config.json` → `microsoftClientId: ""` | Microsoft hesap bağlantısı ve online game session gerçek kullanımda başlatılamaz. Lamanor'a ait Entra uygulaması oluşturulmalı ve GUID eklenmeli. Başka launcher'ın Client ID'si kullanılmamalı. |
| Skin kataloğu canlı değil | `skinCatalogBaseUrl: ""`; `vercel-skin-catalog/skins/catalog.json` içinde `skins: []` | Kod arama/şema doğrulama altyapısına sahip olsa da kullanıcıya gösterilecek çevrimiçi katalog adresi ve içerik yok. Vercel domaini ve lisanslı skin metadata/PNG kayıtları eklenmeli. |
| İmzalı Windows yayın doğrulanmadı | Workflow `WINDOWS_SIGNING_PFX_BASE64` ve `WINDOWS_SIGNING_PFX_PASSWORD` bekliyor | PFX ve GitHub Actions Secrets kurulmadan herkese açık imzalı Release alınamaz. Sertifika `Valid` olarak doğrulanmalı. |
| Temiz Windows build/test yok | Bu ortamda Windows NSIS build çalıştırılmadı | Linux kaynak testleri Windows Setup'ın kurulacağını, güncelleme yapacağını veya Minecraft başlatacağını kanıtlamaz. Temiz Windows 10/11 VM kabul testi şart. |
| Sürüm geçmişi canlıya uygulanmadı | `tools/reset-release-history.js` hazır; canlı GitHub'a çalıştırılmadı | Stable/Beta public pointer'ları baseline'a alınmadan ilk yeni 0.1.x yayını yapılmamalı. Bu denetimde dış GitHub dosyaları değiştirilmedi. |

### P1 — Ürün hedefinde eksik kalan işlevler

**Bağımsız instance sistemi tam değil.** `src/instance-profile.js` profil kimliğini `MinecraftVersion__Loader` biçiminde oluşturuyor. Aynı Minecraft sürümü ve loader için iki farklı isimli bağımsız kurulum oluşturulamıyor. `mods` ve `config` ayrılıyor; ancak `saves`, `screenshots`, `resourcepacks`, `shaderpacks`, `server-resource-packs`, `crash-reports` ve `logs` ortak klasörlerle bağlanıyor. Bu mevcut politika bilinçli olabilir ama “tam izole instance” değildir.

**Modpack içe aktarma yok.** Kodda Modrinth içerik türü olarak modpack terimi geçse de baştan sona modpack manifestini okuyup sürüm/loader/proje bağımlılıklarını çözen, dosyaları güvenli staging alanına kuran ve profile bağlayan tam bir kullanıcı akışı bulunmuyor. Elle JAR import bunun yerini tutmuyor.

**Tam piksel skin editörü yok.** Önizleme/döndürme/yakınlaştırma/model seçimi ve dosyadan içe aktarma mevcut. Doğrudan yüzey üzerinde piksel boyama, katman, silgi, renk paleti, undo/redo, UV bölge editörü ve dışa aktarma iş akışı tamamlanmış değil.

**İndirme kuyruğu ve devam etme eksik.** Büyük dosyalar stream ile geçici dosyaya alınıyor, boyut/hash kontrolünden sonra hedefe taşınıyor. Buna karşın genel amaçlı HTTP Range ile kaldığı yerden devam, kullanıcı iptalini bütün indirme akışına yayma, kuyruk ve sınırlandırılmış eşzamanlı indirme yönetimi tam değil.

**Modrinth A–Z sıralaması küresel değil.** Sıralama yalnızca o anda yüklenmiş sayfada uygulanıyor; tüm katalog sayfaları arasında global alfabetik sıralama anlamına gelmiyor.

**Shader runtime otomasyonu eksik.** Shader dosyalarını arayıp kurmak tek başına yeterli değil. Kullanıcının seçtiği Minecraft/loader kombinasyonunda Iris/Oculus gibi uyumlu shader motorunun bulunması gerekir; launcher bunu bütün kombinasyonlarda otomatik garanti etmiyor.

### P2 — Teknik borç ve bakım riskleri

- `main.js` yaklaşık 350 KB, `index.html` yaklaşık 1.27 MB ve `update-studio.html` yaklaşık 143 KB. Renderer ve ana süreçte çok fazla davranış tek dosyada toplanmış. Yeni özellik eklemek zamanla regresyon riskini ve merge çatışmalarını artırır. Uzun vadede modüllere ayırmak iyi olur.
- `api/feedback.js` ve `vercel-api/api/feedback.js` şu anda aynı içerikte iki kopya. İleride birinin değiştirilip diğerinin unutulmaması için tek kaynak veya otomatik eşitlik testi tercih edilmeli.
- `package.json` içindeki `appId` `com.lanor.launcher`. “Lamanor” yazımına göre farklı görünüyor; fakat bunu otomatik değiştirmedim. Windows uygulama kimliği kurulu kopya/upgrade davranışını etkileyebileceği için mevcut kullanıcı tabanı ve geçmiş yayınlar incelenmeden değiştirilmeli.
- Eski PATCH30/31/33 raporları kendi dönemlerindeki sürüm ve özellik durumlarını anlatıyor. Bu nedenle bazı eski belgelerde 0.0.1/0.0.2 veya “Microsoft oyun açılışı offline” gibi tarihsel bilgiler bulunabilir. Güncel durum için `README.md`, `PATCH34_IMPLEMENTATION_REPORT_TR.md` ve `docs/TEST_STATUS_TR.md` kullanılmalı.
- `npm ci` bu sandbox çalışmasında zaman aşımına uğradı. Bu yüzden temiz bağımlılık kurulumunu başarılı ilan etmiyorum; Windows makinede lockfile üzerinden temiz kurulum ayrıca yapılmalı.

## 5. Bu denetimde doğrudan yaptığım düzeltmeler

### 5.1. Sürüm numarası tutarsızlığını giderdim

Önceden paket/lockfile, arayüz fallback'i ve bazı yayın aracı örnekleri farklı sürümleri gösteriyordu. Şimdi:

- `package.json` = `0.1.2`.
- `package-lock.json` kök paket sürümü = `0.1.2`.
- Launcher arayüzünün statik ve dinamik yedek sürümü = `0.1.2`.
- `main.js` dahili build kimliği = `0.1.2` tabanından türetiliyor.
- Release Studio örnekleri `0.1.3` ve `0.1.3-beta.1`.
- Güncel README, PATCH34 raporu ve test durumu aynı sürüm çizgisini anlatıyor.

### 5.2. Eski `1.3.6` yayın geçmişi için kontrollü geçiş hazırladım

Yeni `tools/release-history-policy.json` yalnızca tam eşleşen `1.3.6` değerini arşivlenmiş eski yayın çizgisi kabul ediyor. `v1.3.6` ve `V1.3.6` normalleştiriliyor; `1.3.60` gibi benzer sürümler yanlışlıkla hariç tutulmuyor.

Yeni `tools/reset-release-history.js`:

- Açık `--confirm 0.1.2` parametresi olmadan çalışmaz.
- Yalnızca `main` dalını hedefler.
- GitHub token'ını environment veya `gh auth token` üzerinden alır.
- Stable `latest.json` ve Beta `latest-beta.json` dosyalarını ayrı denetler.
- Mevcut sürüm baseline veya açık allowlist'teki `1.3.6` değilse üzerine yazmak yerine durur.
- GitHub API geri okuması ve herkese açık Raw GitHub doğrulaması yapar.
- Eski Release ve tag kayıtlarını silmez.

Yayıncı `update-server.js`, Release/tag yüksek sürüm kontrolünde yalnızca bu allowlist değerini dışarıda bırakır; diğer tarihsel SemVer kayıtları sürüm numarasının tekrar kullanılmasını engeller.

Launcher'ın güncelleme manifesti okuyucusu ve `tools/diagnose-updates.js` artık indirme paketi olmayan `channelState: baseline` pointer'ını doğru tanıyor. Böylece reset sonrasında istemci baseline'ı hatalı Setup manifesti gibi görmüyor.

**Bu araç bu denetimde çalıştırılmadı.** GitHub'daki gerçek JSON dosyalarına erişim ve yazma yetkisi bu ZIP içeriğinden doğrulanamaz; canlı yayın geçmişi değiştirilmedi.

### 5.3. Microsoft hesabını gerçek oyun başlatma planına bağladım

Önceki kodda Microsoft OAuth/Xbox/XSTS/Minecraft Services skin yükleme yolu vardı; fakat `buildLaunchPlan()` her durumda offline UUID, rastgele token ve `userType=legacy` üretiyordu. Yani skin hesabına bağlı görünse bile oyun oturumu bu hesaptan gelmiyordu.

Şimdi:

- `src/minecraft-launch-auth.js` eklendi.
- Minecraft profil adı ve UUID biçimi doğrulanıyor.
- Access token boş/bozuk veya kontrol karakterli ise reddediliyor.
- Microsoft Client ID GUID biçiminde doğrulanıyor.
- `userType=msa`, XUID ve Client ID başlatma değişkenlerine aktarılıyor.
- Bağlı hesap varsa oyun başlatılmadan önce oturum yenileniyor.
- Bağlı hesap yenilenemez/doğrulanamazsa açık hata dönüyor; offline/legacy hesaba sessiz düşüş yok.
- Microsoft hesabı bağlı değilse eski offline/legacy başlatma yolu korunuyor.
- Access/refresh token günlük dosyasına yazılmıyor.

Bunun otomatik testi `tools/test-minecraft-launch-auth.js` olarak `npm run check` zincirine eklendi.

**Canlı kullanım için hâlâ `microsoftClientId` gerekiyor.** Kod bağlantısı yapıldı; gerçek Microsoft hesabı ve Windows JVM ile doğrulama yapılmadı.

### 5.4. Kullanıcıya gösterilen durum ve belgeleri yeniledim

- Bağlı Microsoft hesabı durum yazısı, aynı hesabın oyun açılışında da kullanılacağını anlatıyor.
- Kaydedilmiş hesap var ama Client ID yoksa arayüz bunu ayrı hata durumu olarak gösteriyor.
- README, yayın rehberi, skin hesap rehberi ve test durumu eski “oyun açılışı kesin offline” ifadesinden arındırıldı.
- Release Studio örnek sürümleri ve skin tanı aracı build kimliği güncellendi.

## 6. Test ve doğrulama sonucu

Aşağıdaki komut bu çalışma kopyasında çalıştırıldı:

```powershell
npm run check
```

**Sonuç: BAŞARILI.** Sıfır çıkış koduyla tamamlandı. Çıktıda doğrulanan başlıca gruplar:

- JavaScript dosyalarının sözdizimi.
- `index.html` ve `update-studio.html` içindeki inline JavaScript blokları.
- HTML sınırları, JSON ve sürüm yapılandırması.
- 84 IPC invoke sözleşmesi.
- Windows NSIS / Generic updater kaynak sözleşmeleri.
- GitHub Release/asset ve Release Studio testleri.
- Geri bildirim API testi.
- Güvenli ZIP yolu/path traversal testleri.
- Instance profili, symlink/junction ve migration testleri.
- Mod metadata, manuel JAR import, resource pack, mod yedek/rollback testleri.
- Skin engine, runtime policy ve catalog testleri.
- Microsoft hesap helper ve yeni Minecraft launch-auth mapping testleri.
- Loader install, stable/beta kanal ve release-history baseline testleri.
- Lockfile statik doğrulaması (291 paket kaydı).

**Bu başarı Windows build veya canlı servis testi değildir.** Gerçek NSIS Setup, Authenticode imzası, Microsoft OAuth, Minecraft Services, Minecraft JVM/GPU, GitHub Release/manifest reseti ve Vercel deployment bu ortamda yapılmadı.

## 7. Yayına gitmeden önce uygulanacak doğru sıra

1. Lamanor'a ait Microsoft Entra uygulama kaydını oluştur; `src/remote-config.json` içindeki `microsoftClientId` değerini ayarla. Client secret üretip uygulamaya koyma.
2. Vercel skin kataloğu Production domainini ayarla; `catalog.json` içine lisanslı/test amaçlı metadata ve 64×64 PNG kayıtları ekle.
3. Windows makinede Node.js `22.12.0+` ile `npm ci --include=dev --no-audit --no-fund` çalıştır; ardından `npm run check`.
4. Kaynak kodunu GitHub `main` dalına gönder. Yayıncı yerel `package.json` sürümü ve uzak kaynak bütünlüğünün aynı olmasını bekliyor.
5. GitHub CLI ile doğru repo hesabına giriş yap; `node tools/reset-release-history.js --confirm 0.1.2` komutunu çalıştır. Önce remote manifestleri gözden geçir; beklenmeyen sürüm görürse reset aracını zorlamaya çalışma.
6. `node tools/diagnose-updates.js` çalıştır; Stable ve Beta baseline public URL üzerinden doğrulanmalı.
7. Temiz Windows 10/11 VM'de Setup kurulum, yükseltme, kaldırma, kullanıcı verisi koruma ve Minecraft Vanilla/loader testlerini yap.
8. Gerçek hesapla Microsoft OAuth → Xbox/XSTS → Minecraft profile → oyun başlatma ve skin upload akışlarını test et. Oturum yenileme hatasında offline fallback olmadığını da doğrula.
9. Code-signing PFX ve GitHub Actions Secrets ayarla; yayın workflow'unun Authenticode `Valid` imza kapısını geçtiğini doğrula.
10. Tüm zorunlu kabul testleri geçtikten sonra kullanılmamış yeni SemVer ile yayın yap. İlk yeni Beta için `0.1.3-beta.1`, ilk yeni Stable için `0.1.3` önerilir.

## 8. Bilinçli olarak otomatik değiştirmediğim şeyler

- GitHub Releases/tags veya public update JSON dosyalarını değiştirmedim/silmedim.
- Microsoft Client ID, Vercel domaini, Discord webhook veya imza sertifikası uydurmadım.
- `appId: com.lanor.launcher` değerini değiştirmedim; bu Windows uygulama kimliği ve mevcut kurulumların upgrade zinciri için önemlidir.
- Bağımsız instance, modpack import, pixel art editor ve gelişmiş indirme kuyruğunu yarım/riski yüksek şekilde ekleyip tamamlanmış gibi göstermedim.

Bu teslim, kaynak kodu ve belgeleri düzenlenmiş denetim paketidir. Genel kullanıma çıkış için yukarıdaki dış yapılandırma ve gerçek ortam kabul adımları hâlâ zorunludur.
