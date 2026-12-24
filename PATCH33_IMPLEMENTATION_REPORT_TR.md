# Lamanor Launcher PATCH33 — Uygulama ve teknik denetim raporu

## PATCH33'ün hedefi

PATCH33, PATCH31 kaynak ağacını koruyarak Görünümler için kendi web kataloğunu ve Minecraft hesabı üzerinden skin uygulama yolunu ekler; ayrıca loader kurulumunun bazı riskli yazma/indirme adımlarını güçlendirir. Amaç, skin uygularken kullanıcının seçtiği Minecraft sürümünü otomatik olarak Fabric'e çevirmemek ve skin için ayrı bir Minecraft sürümü indirmemektir.

## 1. Görünümler: iki ayrı işlev olarak ele alındı

### A. Web kataloğu / Skin Marketplace

`vercel-skin-catalog/` klasörü yeni Lamanor katalog kaynağıdır. Moonweel'deki web-kataloğu yaklaşımını izler: launcher web'den katalog JSON'u ve PNG indirir. Bu paket Vercel üzerinde statik olarak yayınlanabilir.

- Katalog metadata'sı: `skins/catalog.json`.
- Ham skin dokuları: `skins/raw/<id>.png`.
- Küçük önizlemeler: `skins/thumb/<id>.png`.
- Yeni skin ekleme aracı: `tools/add-skin-catalog-entry.js`.
- Launcher tarafı parser/filtre: `src/skin-catalog.js`.
- Uzak PNG indirme: HTTPS ve 64×64 doğrulama + SHA-256 doğrulama.
- Katalog JSON cache: kısa süreli RAM cache + disk cache + sınırlı süre eski doğrulanmış katalog fallback'i.
- Katalog ID'si dışında host/path kabul edilmez; launcher URL'yi doğrulanmış kendi Vercel base URL'sinden üretir.
- Public upload API yoktur. Yönetim GitHub commit/pull request ile yapılır; Vercel/GitHub yazma token'ı launcher'a konmaz.

İlk `catalog.json` bilinçli olarak boştur. Kullanıcının lisanslı skin dosyalarını kendisinin eklemesi gerekir. Vercel projesi henüz deploy edilmedi ve gerçek domain bu kaynak ağacında bilinmiyor; `src/remote-config.json` içindeki `skinCatalogBaseUrl` boş bırakıldı. Kullanıcı gerçek Vercel domainini ekleyip Windows paketi yeniden oluşturmalıdır.

### B. Skin'i gerçek Minecraft hesabına uygulama

`src/minecraft-account.js` şu iş akışını uygular:

- Microsoft OAuth Authorization Code + PKCE.
- Sistem tarayıcısı ile login; parola Lamanor'a girilmez.
- Yalnızca localhost loopback callback; dinamik port ve state kontrolü.
- Microsoft → Xbox Live → XSTS → Minecraft Services profil akışı.
- Minecraft Java profile UUID/name doğrulaması.
- Refresh token `safeStorage` ile şifreli saklama.
- 64×64 PNG/model kontrolü.
- Skin upload sonrası profilin yeniden okunması; UUID + ACTIVE model kontrolü.
- Son uygulanan skin ad/model metadata'sının yerel hesap kaydında korunması.
- HTTP isteklerine zaman aşımı.

Önemli üretim engeli: `src/remote-config.json` içindeki `microsoftClientId` boş bırakıldı. Lamanor'un kendi Microsoft uygulama kaydı oluşturulmadan ve Minecraft Services uçtan uca gerçek hesapta test edilmeden Microsoft skin yükleme üretime hazır ilan edilemez. Özellikle Minecraft Services 403 döndürürse bu erişim/uygulama kimliği sorunudur; başka launcher Client ID'si kullanılarak aşılmamalıdır.

### C. Skin için sürüm değiştirme davranışı

Skin uygulamak için Fabric/Forge/NeoForge/Quilt kurulumu veya yeni Minecraft sürümü indiren otomatik akış kaldırıldı. Microsoft hesabı bağlıysa seçilen skin hesap profiline gönderilir; launcher'ın mevcut Vanilla veya modlu profilinin değiştirilmesi gerekmez.

Microsoft hesabı bağlı değilse:
- Vanilla profilde özel PNG'yi tek başına yazmak skin uygulamak değildir; kullanıcıya bu sınır açıkça anlatılır.
- Modlu profilde yalnızca önceden kurulu ve etkin CustomSkinLoader gibi yerel motor varsa isteğe bağlı local-only yol kullanılabilir. PATCH33 otomatik mod indirmez veya loader değiştirmez.
- Offline Vanilla'da mod/plugin olmadan her sürümde özel skin göstereceği iddia edilmez.

## 2. Vercel web katalog mimarisi

Katalog bilerek statik tutulur. Kullanıcıların launcher'ları sadece GET isteği yapar; yükleme yetkisi web uygulamasında bulunmaz. Bu, ilk sürüm için Vercel Functions + veritabanı + herkese açık upload endpoint'i oluşturmaktan daha az saldırı yüzeyi ve daha az bakım demektir.

Vercel projesinin Root Directory'si `vercel-skin-catalog` olarak ayarlanır. GitHub `main` dalına katalog JSON/PNG dosyaları gönderildiğinde Vercel yeni deployment çıkarır. Vercel Git entegrasyonu bağlı repodaki production branch push'ları için otomatik production deploy oluşturabilir. Gerçek domain çıktıktan sonra `skinCatalogBaseUrl` config'e yazılır.

Katalog dosyası değiştiğinde launcher'ın yeni sürümü gerekmez. Ancak ilk kurulum domaini bilmeden paketlenmişse veya domain değişirse launcher paketi yeniden üretilmelidir.

## 3. Kurulum motoru güçlendirmeleri

Yeni `src/loader-install.js` modülü ve `main.js` entegrasyonu:

- Loader sürüm JSON'unun atomik yazımı.
- JSON parse / ID / `inheritsFrom` doğrulaması.
- Forge ve NeoForge ayrımının doğru yapılması.
- Installer JAR magic/header ve boyut doğrulaması.
- Geçici dosyadan güvenli son dosyaya taşıma.
- Installer sonrası oluşan loader profilinin yeniden aranması.
- Aynı sürüm+loader için çakışan işlemleri sıraya alma.
- Geçici installer dosyalarını hata durumunda temizleme.

Bunlar kurulum güvenilirliği için ilk katmandır. Tam kurulum motoru kabulü için gerçek Windows'ta Mojang version manifest, kütüphane hash'leri, asset indirme, Java runtime, loader installer, onarım ve oyun başlatma testlerinin tamamı gerekir. Ayrıntılı test/öneri listesi `docs/PATCH33_INSTALLATION_HARDENING_TR.md` içindedir.

## 4. Modlar ve güncelleme

PATCH33, PATCH31'deki Modrinth ve GitHub tabanlı uygulama mimarisini silmez veya farklı bir yayın sunucusuna taşımaz. Bu turdaki esas kod değişikliği Görünümler ve loader kurulum güvenliğidir.

Modlar için devam eden hedefler: mod güncelleme öncesi snapshot, atomik staging, zorunlu/opsiyonel bağımlılık ayrımı, sürüm/loader uyumluluğu, çakışma raporu ve geri alma.

Launcher güncellemesi için GitHub Releases + Generic `latest.yml`/Beta metadata akışı korunur. Kaynak kodunu GitHub'a push etmek tek başına yeni kullanıcı güncellemesi yayınlamak değildir; mevcut yayın workflow'u Release Publisher adımını manuel başlatır. Stable/Beta ve Release Studio yayın testi ayrı kabul edilmelidir.

## 5. Yapılandırılması gereken gerçek değerler

`src/remote-config.json`:

- `skinCatalogBaseUrl`: Vercel deploy sonrası gerçek `https://<domain>.vercel.app`.
- `microsoftClientId`: Lamanor'un kendi Microsoft Entra Application (client) ID'si.

Bu iki değer farklı sistemlerdir. Vercel domaini katalog PNG/JSON dağıtımı içindir; Microsoft Client ID hesap OAuth/skin API akışı içindir. Birini ayarlamak diğerini etkinleştirmez.

## 6. Test sonuçları

Bu çalışma alanında `npm run check` çalıştırıldı ve bütün mevcut kaynak/regresyon testleri geçti. Çalışan test grupları:

- JavaScript syntax + HTML inline JS / project contract checks.
- Feedback API embed, safe ZIP path.
- Instance profile ve mod metadata.
- Skin resource pack ve local skin engine.
- Update channel ve release workflow sözleşmesi.
- Manual mod import.
- Vercel skin catalog şema/arama/filtre/hash testleri.
- Minecraft account helper testleri.
- Loader install hardening testleri.

Bununla birlikte aşağıdakiler bu ortamda yapılmış değildir:

- Vercel'e gerçek deployment.
- Gerçek domainle internetten katalog indirme.
- Gerçek Microsoft Entra Client ID ile OAuth.
- Gerçek Minecraft Java hesabına skin upload ve profile re-read.
- Windows 10/11 üzerinde oyun açma ve bütün loader kombinasyonları.
- GitHub Releases'e gerçek 0.0.2 paketi yayınlama ve kullanıcı VM'sinde auto-update.
- Electron Builder Windows kurulum paketi üretme (bu ortamda paket bağımlılıklarının tam kurulum/build'i yapılmadı).

Bu nedenle sonuç “kaynak kontrolleri geçti” şeklindedir; “gerçek kullanıcıya dağıtım onaylandı” değildir.

## 7. İlk kurulum / yayın sırası

1. PATCH33 kaynak klasörünü yedekle.
2. GitHub `main` dalına kaynak kodunu gönder; gerçek kullanıcı sürümünü yayınlama.
3. Vercel'de aynı repo için ayrı project oluştur; Root Directory `vercel-skin-catalog`.
4. Gerçek Vercel domainini `src/remote-config.json` içine yaz.
5. Lisanslı 3–5 test skin'i `tools/add-skin-catalog-entry.js` ile ekle ve push et.
6. Domain üzerinden katalog JSON ve raw PNG dosyalarının açıldığını doğrula.
7. Lamanor'un kendi Microsoft uygulama kaydını yapılandır; gerçek hesabınla kontrollü OAuth/API testi yap.
8. `npm ci --include=dev --no-audit --no-fund`, `npm run check`, `npm run build:win` çalıştır.
9. Temiz Windows 10/11 VM'de kurulum, katalog, skin upload, Vanilla/Fabric/Forge ve update testlerini gerçekleştir.
10. Bütün kabul testleri geçmeden Stable Release yayınlama.

## 8. Önerilen sonraki işler

Öncelik sırası:

1. Vercel domaininin yapılandırılması ve katalog içeriği.
2. Microsoft uygulama kimliği ile Minecraft Services erişiminin gerçek hesapta doğrulanması.
3. Offline kullanıcılar için ayrı karar: yalnızca önceden yüklü modlu local skin mi, yoksa Lamanor tarafından işletilen desteklenen multiplayer sunucu skin entegrasyonu mu?
4. Kurulum motorunda ağ kesintisi, onarım, runtime ve Forge/NeoForge installer VM matrisi.
5. Mod güncelleme rollback/snapshot sistemi.
6. GitHub Release Publisher, Stable/Beta, imzalı manifest, kod imzalama ve temiz VM auto-update kabul testi.
