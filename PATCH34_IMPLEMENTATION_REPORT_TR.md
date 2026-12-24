# Lamanor Launcher — PATCH34 özellik uygulaması ve yayın öncesi teknik durum raporu

**Kaynak tabanı:** PATCH33 Vercel Skin Engine  
**Kaynak paket tabanı:** `0.1.2` (kontrollü sürüm geçmişi geçişi için sabitlendi)  
**Dahili build kimliği:** `0.1.2-patch34-audited-release-baseline`  
**Hedef:** Lamanor'u genel kullanıcılara dağıtmadan önce özellik kapsamını genişletmek, dosya güvenliğini güçlendirmek ve gerçek yayın adımlarını tanımlamak.

> **Önemli:** PATCH34 kaynak kodunda yapılan değişiklikler yerel regresyon testlerini geçmiştir. Bu, genel kullanıma hazır olunduğu anlamına gelmez. Bu çalışma ortamında gerçek Windows 10/11 kurulumu, imzalı Setup, Microsoft hesabı, Xbox/XSTS, Mojang/Minecraft Services, Vercel deployment, GitHub Release yüklemesi veya oyun açılışı uçtan uca test edilmedi. Dış hesap ve anahtarları yalnızca proje sahibi yapılandırabilir.

## 1. PATCH34'te uygulanan değişiklikler

### 1.1. Görünüm dosyası içe aktarma

- Görünüm dosyası seçici PNG yanında JPG/JPEG, WebP ve BMP kabul edecek şekilde genişletildi.
- Kaynak görüntü için dosya boyutu, MIME türü ve piksel ölçüsü kontrolleri eklendi.
- 64×64 kare ve 2:1 eski tip dokular için dönüştürme hattı eklendi.
- HD kaynaklar için üst sınır 1024 piksel olarak tanımlandı; dönüştürülmüş sonuç Minecraft standardı 64×64 PNG varyantlarına hazırlanır.
- Kaydetme hattı, oyun tarafına gidecek çıktıyı PNG olarak üretir.
- Desteklenmeyen oranlar, aşırı büyük dosyalar ve çözümlenemeyen görseller hata mesajıyla reddedilir.

**Henüz görsel olarak kabul testi yapılması gerekenler:** farklı kaynaktan alınan 64×32 eski skinlerin kol/bacak yönleri; HD dokularda nearest-neighbor ölçekleme sonucu; Classic/Slim varyantının gerçek karakter üzerinde doğru eşlenmesi. Kaynak dönüşüm fonksiyonu mevcuttur fakat bu kombinasyonlar Windows GUI'de tek tek gözle doğrulanmalıdır.

### 1.2. Minecraft kullanıcı adına göre skin getirme

- Kullanıcı adıyla skin arama ana-süreç işlevi eklendi.
- Oyuncu kimliği Mojang profil servisiyle çözülür.
- Skin dokusu, imzalı Session Server `textures` verisinden alınır.
- Kabul edilen texture adresi yalnızca `https://textures.minecraft.net` hostudur.
- Sonuç geçerli 64×64 PNG olarak kontrol edilir; model bilgisi çıkarılır.
- IPC/preload köprüsü ve Görünüm Ekle arayüzü bağlandı.

Bu işlev dış Mojang servislerinin erişilebilirliğine ve rate-limit davranışına bağlıdır. Her oyuncunun profili herkese açık skin içermeyebilir. Ağ hatası, bulunamayan oyuncu ve geçersiz texture ayrı hata olarak ele alınmalıdır.

### 1.3. Offline yerel skin için CustomSkinLoader davranışı

- Seçili profile ait CustomSkinLoader varlığı aranır.
- Devre dışı dosya güvenli biçimde etkinleştirilebiliyorsa yeniden adlandırma yapılır.
- Mod yoksa Modrinth'in resmi CustomSkinLoader projesinden seçili Minecraft sürümü ve loader ile uyumlu sürüm aranır.
- Proje türü/kimliği doğrulanır; mevcut güvenli Modrinth indirme ve kurulum hattı kullanılır.
- Lamanor kullanıcının Minecraft sürümünü veya loader tercihini kendi kendine değiştirmez.
- Vanilla profile yerel PNG skin enjekte edilemeyeceği açıkça ele alınır; Vanilla için resmi Microsoft hesap skin'i kullanılmalıdır.

**Sınır:** CustomSkinLoader'ın Modrinth üzerinde istenen her Minecraft/loader kombinasyonu için sürümü bulunacağı garanti edilmez. Uyumluluk yoksa sessizce başka loader kurmak yerine kullanıcıya desteklenmeyen kombinasyon bildirilmelidir. Fabric/Forge/NeoForge/Quilt örnekleri gerçek VM'de test edilmelidir.

### 1.4. Modrinth içerik türleri

Modrinth mağaza akışı üç kullanıcı içeriği türüne ayrıldı:

- Modlar → seçili profile ait `mods` klasörü.
- Resource packler → seçili profilin `resourcepacks` çalışma dizini.
- Shaderlar → seçili profilin `shaderpacks` çalışma dizini.

Her içerik tipi için arama ve kurulum ayrı proje tipiyle yapılır. İndirilen ZIP/JAR dosyalarında HTTPS, izin verilen Modrinth hostları, dosya boyutu, dosya imzası ve mevcut hash kontrolleri kullanılır. Kurulu resource pack ve shader listesi / kaldırma işlemleri de içerik türüne göre ayrılır.

**Sınırlar:** Shader dosyasının kurulması için oyun tarafında shader motoru gerekir. Iris/Oculus gibi uyumlu mod yoksa Lamanor shader'ı kurmuş olsa bile oyunda kullanılamayabilir. Resource pack ve shader klasörleri bu sürümde `src/instance-profile.js` içindeki mevcut ortak klasör politikasına tabidir; bu nedenle farklı loader/sürüm profilleri arasında paylaşılabilir. PATCH34, ayrı isimli instance ve tam profil izolasyonunu tamamlamaz.

### 1.5. Modrinth arama filtresi ve sıralama

- Yedek arama isteğinde proje türü, Minecraft sürümü, loader ve kategori filtreleri korunur.
- Önceki yedek aramanın filtresiz sonuç döndürmesi nedeniyle yanlış uyumlulukta öğe gösterme riski azaltıldı.
- A-Z sıralaması, o an yüklenmiş sonuç sayfası üzerinde Türkçe yerel sıralamayla yapılır.

**Sınır:** Modrinth API'si tam katalog için genel A-Z sıralaması sağlamadığından sayfa bazında istemci sıralaması tüm katalog üzerinde küresel alfabetik sıralama değildir. Arayüz etiketi/yardım metni bunu yanlış vaat etmemelidir.

### 1.6. Kurulu Modrinth modlarını güncelleme

- Seçili profilin Lamanor Modrinth kurulum indeksindeki projeler taranır.
- Her proje için aynı Minecraft sürümü ve loader ile uyumlu yeni sürüm aranır.
- Tek mod güncelleme ve toplu güncelleme akışı eklendi.
- Manuel içe aktarılan, Modrinth proje kimliğiyle eşleştirilemeyen JAR dosyaları otomatik güncellenmez.
- Güncelleme öncesinde mevcut dosyalar yedeklenir.
- Yedek manifestine dosya adı, boyut ve SHA-256 eklenir.
- Başarılı güncelleme sonrası geçmişte en fazla 20 kayıt ve 180 günlük saklama politikası uygulanır.
- Hata durumunda önceki mod dosyaları ve Modrinth indeks kaydı geri yüklenmeye çalışılır.

### 1.7. Mod güncelleme geçmişinden elle geri alma

- `mods-list-backups` ve `mods-rollback-backup` IPC uçları eklendi.
- Mod Güncelleme Merkezi içinde yedek geçmişi görüntülenir.
- Kullanıcı belirli bir yedeği seçip onayla geri yükleyebilir.
- Geri yükleme sırasında yedek manifesti, profil kimliği, dosya adı, dosya boyutu ve PATCH34 sonrası yedeklerde SHA-256 kontrol edilir.
- Etkin `.jar` ve devre dışı `.jar.disabled` biçimlerinin birbirini çoğaltması önlenir.
- Eski schemaVersion 1 yedekler geriye uyumluluk için kabul edilir; bu eski yedeklerde SHA-256 metadata bulunmayabileceği için PATCH34 yedeğiyle aynı doğrulama seviyesi varsayılmamalıdır.

**Kullanıcı uyarısı:** Geri yükleme yapılırken Minecraft tamamen kapatılmış olmalıdır. UI bunu açıkça sorar. Bu özellik kullanıcı tercihiyle mod dosyalarını değiştirir; yine de gerçek Windows kilitli-dosya ve rollback testleri yapılmalıdır.

### 1.8. İndirme motoru

- Büyük dosyaların tamamını Buffer olarak belleğe almak yerine stream ile geçici dosyaya yazan doğrulamalı indirme fonksiyonu kullanıma alındı.
- HTTPS zorunluluğu, yönlendirme sınırı, maksimum boyut, boyut ipucu ve hash doğrulama seçenekleri eklendi.
- İndirme tamamlanıp doğrulanmadan hedef dosya değiştirilmez.
- Her indirme denemesi için PID/rastgele değer içeren benzersiz geçici dosya oluşturulur.
- İndirme hatası veya hash uyuşmazlığında geçici dosya temizlenir ve izin verilen retry davranışı uygulanır.
- Modrinth kurulum yolları izin verilen Modrinth/CDN host listesiyle sınırlandırılır.

**Henüz tamamlanmayanlar:** genel Minecraft asset/library bütünlüğü için tüm cache dosyalarının manifest hash'ini her açılışta kontrol etme; HTTP Range ile kaldığı yerden devam; kullanıcı tarafından tüm büyük indirmelerin güvenli iptali; sınırlı paralel download pool ve indirme kuyruğunun global kaynak yönetimi. PATCH34 bunların hepsini tamamlamaz.

### 1.9. Herkese açık yayın için imza kapısı

- GitHub `publish-release.yml` akışına zorunlu Windows PFX secret kontrolü eklendi.
- `WINDOWS_SIGNING_PFX_BASE64` ve `WINDOWS_SIGNING_PFX_PASSWORD` yoksa public release workflow'u durur.
- PFX, yalnızca GitHub runner'ın geçici klasörüne yazılır; kaynak depoya veya artifact içine eklenmez.
- Electron Builder'a `CSC_LINK`, `CSC_KEY_PASSWORD` aktarılır.
- Release Studio `update-server.js`, `LAMANOR_REQUIRE_VALID_SIGNATURE=1` olduğunda Setup.exe Authenticode imzasının `Valid` olmasını zorunlu kılar.
- İmza geçerli değilse Setup dosyası GitHub'a yüklenmeden yayın işlemi durdurulur.
- Workflow sonunda geçici PFX kaldırılır.

**Bu kapı ancak GitHub Actions Secrets doğru bir code-signing PFX ile doldurulursa geçilir.** CI build'i halen imzasız test artifact'i üretebilir; bu artifact halka dağıtılmamalıdır.

## 2. Var olan güçlü altyapı korunmuştur

- Vanilla, Fabric, Quilt, Forge ve NeoForge kurulum akışları.
- Mojang version manifest ve Java runtime hazırlama mantığı.
- Loader installer doğrulaması ve aynı profile kurulum kuyruğu.
- Skin PNG hash doğrulaması ve LocalSkin runtime.
- Microsoft OAuth + PKCE + Xbox/XSTS + Minecraft Services profil ve skin upload kodu.
- Token'ın Electron `safeStorage` ile saklanması.
- Bağlı Microsoft oturumunun oyun başlatma hattına aktarılması: profil adı/UUID, erişim token'ı, `userType=msa`, XUID ve uygulama Client ID değerleri Minecraft argümanlarına yerleştirilir.
- Oyun başlatılırken kayıtlı Microsoft oturumu yenilenir; yenileme/kimlik doğrulama hatasında sessizce çevrimdışı hesaba düşülmez. Hesap bağlı değilse eski offline/legacy davranışı korunur.
- Vercel skin catalog şema/host/PNG/SHA-256 doğrulaması.
- Modrinth mod kurulumu, required dependency çözümü, staging/rollback ve hash kontrolleri.
- Stable/Beta update channel, NSIS, electron-updater, v2 policy manifest, Setup/Blockmap ve yayın geri-okuma doğrulaması.
- Release Studio'nun GitHub REST tabanlı idempotent asset upload/reconciliation mantığı.

## 3. Bu sürümde hâlâ eksik olan ve yanlış vaat edilmemesi gerekenler

| Konu | Durum | Neden önemlidir? |
|---|---|---|
| Vercel skin kataloğunun canlı alan adı | Kullanıcı yapılandıracak | `src/remote-config.json` içindeki `skinCatalogBaseUrl` boş |
| Vercel katalog içeriği | Kullanıcı ekleyecek | `vercel-skin-catalog/skins/catalog.json` başlangıçta boş |
| Microsoft Entra Client ID | Kullanıcı oluşturacak | `microsoftClientId` boş |
| Minecraft Services erişim yetkisi | Gerçek hesapla doğrulanacak | OAuth tamamlanması skin upload iznini garanti etmez |
| Microsoft ile Minecraft oyun oturumu | Kaynak kodunda launch pipeline'ına bağlandı; canlı test bekliyor | `src/remote-config.json` içindeki `microsoftClientId` boş. Bu nedenle OAuth → Xbox/XSTS → Minecraft Services → gerçek JVM başlatma zinciri dış yapılandırma ve sahip olunan hesapla doğrulanmadı |
| İsim verilebilir bağımsız instance'lar | Tamamlanmadı | Profil kimliği hâlâ `versionId__loader`; aynı sürüm+loader için ikinci ayrı instance yok |
| Profil başına tam data isolation | Kısmi | saves/screenshots/resourcepacks/shaderpacks vb. ortak klasör bağlantıları kullanır |
| Modrinth A-Z küresel sıralama | Tamamlanmadı | Yalnızca sayfa bazında sıralama |
| Modpack import/management | Genel kullanıcı akışında yok | Mevcut Modrinth mağazası Mod/Resource Pack/Shader odaklı |
| Tam skin pixel editor | Yok | 3D önizleme ve dosya dönüştürme, piksel boyama stüdyosu değildir |
| İndirme kaldığı yerden devam | Yok | Range/resume protokolü eklenmedi |
| Gerçek Windows VM kabulü | Yapılacak | Otomatik kaynak testleri GUI/driver/installer davranışını kanıtlamaz |

Bu eksikler, ürün sayfasında ve duyurularda tamamlanmış özellik gibi tanıtılmamalıdır. Microsoft oyun oturumu artık kaynakta bağlanmıştır ancak gerçek Client ID/hesap/Windows doğrulaması bitene kadar “canlı olarak test edildi” diye tanıtılmamalıdır. İsim verilebilir bağımsız instance kapsamı ayrı geliştirme hedefidir.

## 4. Kaynak testleri

PATCH34 çalışma kopyasında şu komut çalıştırıldı:

```powershell
npm run check
```

Sonuç: **Başarılı.** Kontroller arasında JS sözdizimi, HTML inline script sözdizimi, JSON/lockfile, IPC sözleşmesi, Windows NSIS/updater, release workflow, feedback API, güvenli ZIP yolu, profile path, mod metadata, skin resource pack, update channel, local skin engine, skin runtime policy, manual mod import, skin catalog, Microsoft account helper, Microsoft oyun kimliği eşlemesi ve loader installer testleri bulunur.

Bu test sonucu yalnızca kaynak/test sözleşmelerinin geçtiğini gösterir. Windows NSIS paketi oluşturma ve Windows'ta gerçek oyun başlatma bu ortamda gerçekleştirilmemiştir.

## 5. Sürüm numarası kararı

`package.json`, `package-lock.json`, launcher arayüz sürüm metinleri, Release Studio örnekleri ve dahili build kimliği artık `0.1.2` tabanında tutarlıdır. Bu, `0.1.2` Setup dosyasının halka açık biçimde yayımlandığı anlamına gelmez; yalnızca yeni 0.1.x sürüm çizgisinin kontrollü başlangıç işaretçisidir. `tools/release-history-policy.json` yalnızca eski `1.3.6` sürümünü açıkça arşivlenmiş kabul eder; diğer tüm release/tag sürümleri yüksek-sürüm kontrolünde kalır. Eski GitHub Releases ve tag kayıtlarını silmeden Stable/Beta v2 pointer'larını baseline durumuna almak için kaynak `main` dalına gönderildikten sonra `node tools/reset-release-history.js --confirm 0.1.2` çalıştırılmalı ve `node tools/diagnose-updates.js` ile herkese açık feed doğrulanmalıdır. İlk yeni Beta `0.1.3-beta.1`, ilk yeni Stable `0.1.3` olmalıdır. Aynı SemVer farklı bir paket için tekrar kullanılmamalıdır.


## 6. Bu denetimde eklenen düzeltmeler

- `src/minecraft-launch-auth.js` eklendi: Microsoft profil UUID'sini normalize eder, kullanıcı adını, erişim token'ını ve Client ID'yi doğrular; oyun argümanları için `msa`, XUID ve Client ID alanlarını hazırlar.
- `main.js` içindeki `buildLaunchPlan()` artık bağlı Microsoft oturumu varsa çevrimiçi kimliği kullanır; bağlı hesap yoksa offline/legacy fallback korunur. Kaydedilmiş hesap oturumu yenilenemezse güvenli hata verilir ve offline hesaba sessiz geçilmez.
- `src/minecraft-account.js` Xbox Live `DisplayClaims` yanıtından XUID alıp geçici oyun oturumuna Client ID ile birlikte ekler. Kalıcı olarak yalnızca güvenli depolamadaki refresh token tutulur; erişim token'ı loglanmaz.
- `tools/test-minecraft-launch-auth.js` ile UUID/token/userType/XUID/Client ID haritalama ve offline fallback davranışı regresyon testine alındı.
- `main.js` build kimliği, alt bilgi sürüm fallback'i, Release Studio sürüm örnekleri ve Microsoft hesap durum metinleri güncellendi.

**Önemli dış bağımlılık:** `src/remote-config.json` içindeki `microsoftClientId` hâlâ boş. Bu yüzden Microsoft hesabıyla gerçek giriş/oyun başlatma bu kaynak testleriyle tamamlanmış sayılmaz. Lamanor'a ait geçerli uygulama kaydı ayarlanıp gerçek Minecraft Java hesabında uçtan uca test edilmelidir.
