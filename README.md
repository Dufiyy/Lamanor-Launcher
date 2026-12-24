# Lamanor Launcher

**Paket taban sürümü: `0.1.2` · PATCH40 Lamanor Skin Network Account UX**  
**Platform hedefi: Windows 10/11 x64**  
**Teknoloji: Electron + JavaScript + NSIS**

Lamanor Launcher, Minecraft kurulumlarını ve oyun başlatmayı tek bir masaüstü uygulamasında yönetir. Güncel geliştirme hattı PATCH39 Lamanor Skin Network altyapısı, PATCH40 hesap/giriş deneyimi, PATCH35 shader çalışma zamanı ve launcher güncelleme sistemini kapsar. `0.1.2` paket sürümü kontrollü geçiş tabanıdır; Supabase/Vercel dağıtımı, Lamanor Microsoft OAuth yapılandırması, Paper Bridge derlemesi ve gerçek Windows/Minecraft kabul testleri tamamlanmadan Stable sürüm ilan edilmemelidir.

> **Görsel tasarım kararı:** Mevcut Lamanor arayüzünün koyu orman/füme zemin, amber-altın vurgu, cam görünümlü paneller ve mevcut tipografi dili korunur. Yeni ekranlar ve özellikler bu tasarıma uyarlanır; ayrı bir görsel kimlik veya yeniden tasarım yapılmaz.

## PATCH40 — Lamanor Skin Network hesap deneyimi

- Lamanor hesap paneli Görünümler sayfasının en üstüne taşındı; artık skin listesinin/önizlemenin altında aranması gerekmiyor.
- Giriş yap ve Hesap oluştur akışları sekmeli, tek bir e-posta/parola formunda birleştirildi.
- Kayıtta görünen ad ve parola doğrulama alanları gösterilir; girişte yalnızca e-posta ve parola görünür.
- Parola göster/gizle, Türkçe hata açıklamaları ve e-posta doğrulama yönlendirmesi eklendi.
- Kullanıcı giriş yapmadan Bu Görünümü Kullan'a basarsa hesap paneli otomatik açılır. Seçtiği görünüm beklemede tutulur; giriş tamamlandığında aynı görünüm otomatik uygulanmaya devam eder.
- Lamanor hesabı merkezi skin sahipliği ve farklı cihazlar arası eşitleme için gereklidir. Bu, Minecraft hesabından ayrı bir Lamanor hesabıdır. Giriş oturumu Electron safeStorage ile korunur; parola kaydedilmez.
- PATCH40 değişiklik raporu: `docs/PATCH40_SKIN_ACCOUNT_UX_TR.md`.

## PATCH39 — Lamanor Skin Network (güncel skin mimarisi)

- [PATCH39 mimari ve güvenlik raporu](docs/LAMANOR_SKIN_NETWORK_PATCH39_TR.md)
- [PATCH39 yapılan kaynak değişiklikleri ve test raporu](docs/PATCH39_IMPLEMENTATION_REPORT_TR.md)
- [Supabase/Vercel ilk dağıtım rehberi](docs/LAMANOR_SKIN_NETWORK_DEPLOY_TR.md)
- [Paper sunucu köprüsü kurulumu](docs/LAMANOR_SKIN_BRIDGE_PAPER_TR.md)
- [PATCH39 kabul test matrisi](docs/SKIN_NETWORK_TEST_MATRIX_PATCH39_TR.md)

Görünümler ekranı artık Lamanor hesabı + doğrulanmış Minecraft Java UUID'si üzerinden çalışır. Oyuncu görünüm seçtiğinde launcher resmi Minecraft profil skin'ini yükler ve doğrular; backend Minecraft Services profilini tekrar kontrol eder ve Mojang Session Server'dan `unsigned=false` ile imzalı `textures` value/signature alır. Böylece MineSkin anahtarı veya Ely.by/LittleSkin skin hesabı gerekmez. Supabase/Vercel servisi ve Lamanor Microsoft Client ID henüz dağıtılmadı/yapılandırılmadı; gerçek kullanım öncesi deploy rehberi uygulanmalıdır.

Paper `LamanorSkinBridge`, online-mode UUID üzerinden aktif imzalı skin'i alıp Paper `PlayerProfile` ile izleyen istemcilere günceller. Standart sunucularda resmî Minecraft profil skin'i kullanılır; özel Lamanor ağı skin'inin Paper sunucuda anında yeniden uygulanması için Bridge gerekir. Offline-mode username fallback güvenlik nedeniyle kapalıdır.

**Kullanımdan kaldırılanlar:** Görünümler ana akışında Ely.by skin yükleme/hesap kaydı, global `active_skin.json` skin kopyalama, `usercache.json` tüm oyunculara skin dağıtımı, LocalSkin/CustomSkinLoader üzerinden ağ yayını ve MineSkin imza kuyruğu kullanılmaz. Genel Yggdrasil oyun girişi eski/isteğe bağlı bir launcher hesap modu olarak ayrı tutulur; Lamanor Skin Network'ün parçası değildir.

## Mevcut uygulama alanları

- Ana ekran ve Minecraft başlatma akışı
- Kurulum/sürüm yönetimi
- Java çalışma zamanı algılama ve edinme
- Forge/Fabric gibi modlu kurulum akışları
- Modrinth üzerinden mod, resource pack ve shader arama/indirme
- Modrinth mod güncelleme merkezi ve doğrulamalı yedek/geri yükleme
- Görünüm/skin 3D önizleme, çok formatlı içe aktarma, kullanıcı adıyla arama ve katalog altyapısı
- RAM, grafik, çözünürlük, JVM ve başlangıç ayarları
- Oyun dizinleri, dosya doğrulama/onarım ve önbellek araçları
- Yenilikler/duyurular ve geri bildirim arayüzü
- GPU/OpenGL tanılama ve hata açıklamaları
- Stable/Beta tercihi ve yeni NSIS tabanlı güncelleme istemcisi

Bunlar kaynak kodunda bulunan mevcut yeteneklerdir; gerçek Windows ve Minecraft kabul testleri ayrıca tamamlanmalıdır. Güncel skin mimarisi için `docs/LAMANOR_SKIN_NETWORK_PATCH39_TR.md`, kurulum için `docs/LAMANOR_SKIN_NETWORK_DEPLOY_TR.md`, Paper eklentisi için `docs/LAMANOR_SKIN_BRIDGE_PAPER_TR.md` ve testler için `docs/TEST_STATUS_TR.md` esas alınmalıdır. PATCH36–PATCH38 belgeleri yalnızca tarihsel karşılaştırma içindir.


## PATCH37 — tarihsel yerel skin görünürlüğü düzeltmesi

- [PATCH37 tarihsel düzeltme raporu](PATCH37_SKIN_VISIBILITY_FIX_REPORT_TR.md)
- [PATCH37 tarihsel kabul testi](docs/PATCH37_SKIN_VISIBILITY_TR.md)

PATCH37, PATCH39'dan önceki ara çözümdür. Vanilla resource pack, CustomSkinLoader LocalSkin ve yerel fallback JAR davranışlarını açıklar; bunlar Lamanor Skin Network'ün merkezi skin yayınlama yolu değildir. Güncel Görünümler akışı için PATCH39 belgelerini kullanın. Eski `active_skin.json` veya `usercache.json` skin kopyalama davranışı yeniden etkinleştirilmemelidir.

## PATCH36 — Skin Studio, public skin API ve alternatif hesaplar

- [PATCH36 ayrıntılı uygulama ve denetim raporu](PATCH36_SKIN_STUDIO_IMPLEMENTATION_REPORT_TR.md)
- [Skin Studio kullanım ve kabul testi rehberi](docs/SKIN_STUDIO_PATCH36_KULLANIM_TR.md)

PATCH36, PATCH39 öncesi tarihsel sürümdür. O dönemde skin sistemi birbirinden bağımsız dört yola ayrılmıştı: herkese açık Minecraft profil/skin arama, resmî Microsoft/Minecraft hesabı skin görüntüleme-yükleme, Ely.by/LittleSkin Yggdrasil hesabıyla oyun başlatma ve çevrimdışı LocalSkin. Public arama, UUID → imzalı Session Server textures → güvenli PNG/cache akışını kullanır. Microsoft akışı aktif profil skin'ini yeniden okur ve upload sonrasında `ACTIVE` skin/model bilgisini doğrular. Alternatif sağlayıcılar sabit HTTPS API kökleriyle sınırlandırılır; tokenlar Electron `safeStorage` ile şifrelenir ve authlib-injector sabit sürüm/SHA-256 ile doğrulanır.

**Yapılandırma ve doğrulama kapıları:** `src/remote-config.json` içindeki `microsoftClientId` boştur; gerçek Microsoft OAuth ve resmî profile skin upload testi için Lamanor'un kendi public-client Application ID değeri gerekir. Ely.by/LittleSkin gerçek hesaplarıyla giriş ve gerçek Minecraft JVM testi henüz bu geliştirme ortamında yapılmış değildir. Yerel `--source-only` kontrolleri ve listelenen birim testleri geçti; authlib-injector testi ve tam `npm run check`, Windows makinede `npm ci` tamamlandıktan sonra çalıştırılmalıdır. Bu ZIP/çalışma sürümü Stable yayın değildir.

## PATCH35 — Shader runtime ve yerel skin motoru (önceki aşama)

- [Shader ve skin çalışma zamanı rehberi](docs/SHADER_AND_SKIN_RUNTIME_TR.md)
- [PATCH35 değişiklik raporu](PATCH35_SHADER_SKIN_FIX_REPORT_TR.md)

PATCH35, shader yükleyici eşlemesi ve CustomSkinLoader otomatik kurulum akışını getirdi. PATCH36 bu altyapıyı koruyup hesap tabanlı skin yönetimini genişletir.

## Önceki PATCH34 çalışması ve yayın hazırlığı

- [PATCH34 uygulama ve teknik durum raporu](PATCH34_IMPLEMENTATION_REPORT_TR.md)
- [PATCH34 proje denetimi ve düzeltme raporu](PATCH34_AUDIT_AND_FIX_REPORT_TR.md)
- [Windows yayınlama rehberi](docs/PUBLIC_RELEASE_RUNBOOK_TR.md)
- [Windows Authenticode imzalama rehberi](SIGNING_WINDOWS_TR.md)

PATCH34 raporları tarihsel kayıttır. Güncel durum için `docs/LAMANOR_SKIN_NETWORK_PATCH39_TR.md` ve `docs/TEST_STATUS_TR.md` dosyalarını esas alın. Supabase/Vercel, Microsoft Client ID, Paper Bridge ve Windows/Minecraft kabul testleri tamamlanmadan Stable yayın yapılmamalıdır.

## Proje yapısı

| Yol | Amaç |
|---|---|
| `main.js` | Electron ana süreci, Minecraft işlemleri, dosya/Java işleri, güncelleme ve IPC handler'ları |
| `preload.js` | Renderer ile ana süreç arasındaki sınırlı IPC köprüsü |
| `index.html` | Mevcut Lamanor Launcher arayüzü ve renderer kodu |
| `src/` | UI köprüsü, SemVer, public skin araması, Microsoft hesabı, Lamanor Skin Network istemcisi, isteğe bağlı Yggdrasil oyun girişi ve shader politikaları |
| `api/skin-network.js` | Lamanor hesabı, Minecraft UUID sahipliği, skin yayını ve UUID tabanlı public çözümleme için Vercel API |
| `vercel-skin-network/` | Skin PNG doğrulama, UUID normalizasyonu ve Session Server imzalı texture yardımcıları |
| `supabase/` | Lamanor hesapları, Minecraft UUID bağları, skin geçmişi ve atomik aktif skin SQL şeması |
| `server-plugin/lamanor-skin-bridge/` | Paper 1.21.4 için doğrulanmış UUID ve imzalı skin özelliğini istemcilere dağıtan sunucu eklentisi kaynağı |
| `update-server.js` | Yerel Release Studio API'si ve GitHub yayın iş akışı |
| `update-studio.html` | Geliştirici yayın paneli |
| `tools/check-project.js` | Kaynak, UI, IPC, Skin Studio, güncelleme, yayın ve lockfile regresyon kontrolleri |
| `tools/build-windows.ps1` | Windows ikon üretimi, doğrulama ve NSIS paketleme |
| `updates/news.json` | İlk sürümde boş başlayan herkese açık yenilikler akışı |
| `src/remote-config.json` | GitHub yenilik/feed, Vercel skin kataloğu ve Skin Network API adresi, feedback API ve Microsoft Client ID yapılandırması |
| `vercel-skin-catalog/` | Salt-okunur Vercel skin kataloğu ve metadata |
| `vercel-api/` | Geri bildirim Vercel Function kaynağı |

## Geliştirici gereksinimleri

- Windows 10 veya 11, 64-bit
- Node.js `22.12.0` veya üzeri
- npm (Node.js ile gelir)
- Git for Windows
- GitHub CLI (`gh`) — yalnızca Release Studio/yayınlama için
- `Dufiyy/Lamanor-Launcher` deposunda gerekli yazma ve Release yetkileri — yalnızca yayınlama için

## Yerel kurulum ve ilk kontrol

Proje klasöründe PowerShell veya CMD açın:

```powershell
npm ci --include=dev --no-audit --no-fund
node tools/check-project.js
```

Uygulamayı geliştirici modunda başlatın:

```powershell
npm start
```

`start.bat` Windows üzerinde ilk çalıştırma kolaylığı sağlar; bağımlılıklar yoksa `package-lock.json` üzerinden `npm ci` çalıştırır.

## Windows kurulum paketi

Önce Windows üzerinde kaynak kontrollerini tamamlayın, sonra:

```powershell
.\build.bat
```

veya:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\build-windows.ps1
```

Build betiği `src/icon.png` üzerinden `src/icon.ico` üretir, kilitli bağımlılıkları kurar, kontrolleri çalıştırır ve `Lamanor-Launcher-<version>-Setup.exe` NSIS x64 paketini oluşturur. İlk aşamada bu paket yalnızca test içindir; otomatik olarak GitHub'a yayımlanmaz.

## Güncelleme altyapısının tasarımı

Yeni istemci kodu `electron-updater` ve NSIS tam kurulum paketi kullanacak şekilde hazırlanmıştır. Feed sağlayıcısı Generic HTTP(S) olarak yapılandırılmıştır; herkese açık dosyalar aynı GitHub deposunun `main` dalında tutulur:

- Stable politika: `updates/v2/latest.json`
- Beta politika: `updates/v2/latest-beta.json`
- Stable updater metadata: `updates/v2/autoupdate/latest.yml`
- Beta updater metadata: `updates/v2/autoupdate/beta.yml`
- Yenilikler: `updates/news.json`

Generic provider kullanıldığında Release dosyaları ile `.yml` metadata dosyalarının yayın sunucusuna ayrı yüklenmesi gerekir. Lamanor Release Studio bu dosyaları GitHub Release/Contents API akışında yönetmek üzere tasarlanmıştır. Yayın işlemi, varlıkları geri okuyup boyut ve özet doğrulamasını tamamlamadan duyuru feed'ini güncellememelidir. (Resmî açıklama: [electron-builder Auto Update](https://www.electron.build/v26/docs/features/auto-update/), [Troubleshooting](https://www.electron.build/v26/docs/troubleshooting/)).

**Önemli test sınırı:** Kaynak kodunda güncelleme kontrolü, politika manifesti, checksum karşılaştırması, kanal seçimi, indirme ve kurulum akışları bulunması; gerçek Windows kurulum/yükseltme testinin yerine geçmez. Zorunlu güncelleme, gerçek sanal makine testleri başarılı olmadan açılmamalıdır.

## Sürüm politikası

- Mevcut kaynak tabanı: `0.1.2`; bu sürüm reset sonrası başlangıç işaretçisidir, yayınlanmış yeni bir kurulum paketi iddiası değildir.
- Önce `node tools/reset-release-history.js --confirm 0.1.2` ile Stable/Beta manifestleri kontrollü baseline durumuna alınır.
- İlk yeni Beta örneği: `0.1.3-beta.1`; ilk yeni Stable örneği: `0.1.3`.
- Sadece `1.3.6` sürümü arşivlenmiş eski yayın olarak yüksek-sürüm karşılaştırmasından çıkarılır; eski GitHub Release ve tag kayıtları silinmez.
- Stable kullanıcıları yalnızca kararlı yayın alır; Beta kullanıcıları Beta kanalında test eder ve kanal davranışı ayrıca doğrulanır.
- Aynı SemVer numarası farklı bir ikili dosya için tekrar kullanılmaz.
- Yayınlanan sürümün `package.json` / `package-lock.json`, Release asset'i, `.yml` metadata'sı ve politika JSON'u birbiriyle tutarlı olmalıdır.

## Release Studio

`update.bat` geliştirici yayın panelini başlatır. İlk çalıştırmada yerel `release-config.json` oluşturulur; bu dosya `.gitignore` içindedir ve Git'e eklenmez. Panel varsayılan olarak `http://127.0.0.1:43173/` adresinde çalışır.

### Kontrollü sürüm geçmişi geçişi

Kaynak sürümü `0.1.2` baseline olarak sabitlenmiştir. Yeni yayın öncesinde reset aracı stable ve beta v2 manifestlerini `channelState: baseline` olarak yazar, GitHub API üzerinden geri okur ve Raw GitHub üzerinden herkese açık içeriği doğrular. Araç eski Releases/tag kayıtlarını silmez. Yalnızca `tools/release-history-policy.json` içinde açıkça listelenen `1.3.6` sürümü high-water karşılaştırmasından çıkarılır. Beklenmeyen mevcut manifest sürümüyle karşılaşırsa üzerine yazmak yerine durur.

Komut yalnızca kaynak kodu `main` dalına gönderildikten ve GitHub token/`gh auth login` erişimi hazır olduktan sonra çalıştırılmalıdır:

```powershell
node tools/reset-release-history.js --confirm 0.1.2
```

Ardından `node tools/diagnose-updates.js` ile stable/beta baseline doğrulanır. İlk uygulama yayını `0.1.3` (Beta için `0.1.3-beta.1`) olarak yapılır.

Yayınlama ön koşulları:

1. `main` dalındaki kaynak kodları yerel kaynaklarla birebir aynı olmalı.
2. `package.json` ve `package-lock.json` sürüm/bağımlılık bilgileri eşleşmeli.
3. `npm ci` ve `node tools/check-project.js` başarılı olmalı.
4. NSIS paketi Windows makinesinde oluşturulmalı ve sanal makinede kurulmalı.
5. Stable/Beta feed metadata ve politika JSON'ları herkese açık URL'lerden geri okunup doğrulanmalı.
6. News feed en son adımda yazılmalı.

Yeni sürüm çizgisi için kaynak commit'i ve ilk `0.1.3` Release aynı işlem değildir. Önce kaynak kodu GitHub `main` dalına aktarılır; Windows kurulum ve uygulama testleri geçmeden Release yayınlanmaz.

## Güvenlik ve gizli bilgiler

- `release-config.json`, `.env`, sertifika dosyaları (`.pfx`, `.p12`, `.cer`, `.pvk`) ve parolalar Git'e eklenmez.
- Discord webhook URL'si EXE kaynaklarına sabitlenmez. Public GitHub belgesine koyulursa herkese açık hale gelir; bu yöntem gizli saklama sağlamaz.
- Windows SmartScreen uyarısı kodla gizlenmez. Yayın sertifikası ve Authenticode imzası ayrıca yapılandırılmalıdır. Ayrıntı: `SIGNING_WINDOWS_TR.md`.

## Şu anki doğrulama durumu

Statik JavaScript sözdizimi, gömülü HTML JavaScript'i, JSON/lockfile tutarlılığı, IPC eşleşmeleri, görsel kimlik kontrolleri, NSIS/updater sözleşmesi ve Stable/Beta SemVer senaryoları bu paketin hazırlanması sırasında çalıştırılır. Ancak bu geliştirme ortamı gerçek Windows NSIS kurulumunu, Minecraft açılışını veya sanal makinede güncelleme kurulumunu kanıtlamaz. Durum ve sonraki kabul testleri: [`docs/TEST_STATUS_TR.md`](docs/TEST_STATUS_TR.md).


## Geri bildirim API yapılandırması

- Launcher, Discord webhook'una doğrudan bağlanmaz. Mesaj ve isteğe bağlı ekran görüntüsünü yalnızca Vercel Function'a JSON POST olarak gönderir.
- API adresi `src/remote-config.json` içindeki `feedbackApiUrl` alanında tutulur. Bu adres gizli değildir; Discord webhook URL'si değildir.
- Discord webhook adresi yalnızca Vercel Project → Settings → Environment Variables altında `DISCORD_WEBHOOK_URL` olarak saklanmalıdır.
- Vercel Function gövdesi `message`, `version` ve isteğe bağlı `screenshot.dataBase64` alanlarını kabul eder. PNG/JPEG/WEBP görseller 2 MB ile sınırlandırılır.
- Vercel Firewall üzerinde `/api/feedback` + `POST` için IP başına hız sınırı etkin olmalıdır. Rate limit kötüye kullanımı azaltır, ancak genel bir endpoint için mutlak kimlik doğrulama sağlamaz.
- Kaynak paketteki Vercel adresi şu anda kullanıcı tarafından metin ve görsel gönderimiyle test edilmiş branch domain'idir. Genel dağıtımdan önce Vercel'in Domains sayfasından doğrulanan Production domain ile `feedbackApiUrl` güncellenmelidir.
- `feedbackConfigUrl` / public GitHub webhook belgesi akışı kaldırılmıştır. Discord webhook URL'si EXE'ye veya Git deposuna yazılmamalıdır.


## PATCH 20 — Geri bildirim hata teşhisi

Hata yanıtları nesne olarak döndüğünde artık `[object Object]` gösterilmez. Vercel HTTP durumları (401/403/404/413/429/502/503/5xx) açıklanır; mevcutsa `x-vercel-id` hata mesajına eklenir.


## PATCH 21 — Production geri bildirim adresi

Geri bildirim API adresi doğrulanmış Vercel Production domain olarak sabitlenmiştir: `https://lamanor-feedback-api.vercel.app/api/feedback`. Discord webhook adresi istemci kaynaklarında yer almaz. Ayrıntılar için `LAMANOR_PATCH_21_TR.md` dosyasına bakın.

---

## PATCH 22 — Kategori renkli Discord geri bildirim Embed'i

Bu sürümde Discord Embed oluşturucu ayrıca `vercel-api/api/feedback.js` altında verilmiştir. Embed'in görünmesi için bu dosyayı Vercel'e bağlı `lamanor-feedback-api` GitHub deposundaki `api/feedback.js` dosyasına kopyalayıp commit etmek gerekir. Bu dosya Vercel function'ı olarak dağıtılır; Electron launcher paketinin içine webhook veya server secret eklenmez. Ayrıntılı adımlar `LAMANOR_PATCH_22_TR.md` dosyasındadır.


## PATCH 23 — Discord ID iletişim alanı

Bu sürümde e-posta alanı kaldırıldı; yerine isteğe bağlı Discord kullanıcı ID alanı eklendi. Kullanıcı kimliği 17–20 rakam olmalıdır. Embed'de `👤 <@ID>` olarak görünür ve yalnızca bu ID için gerçek Discord mention izni tanımlanır. Bu nedenle kullanıcı kendi ID'sini girmelidir; boş bırakılırsa kimse etiketlenmez.

Vercel API deposunu ayrıca güncelleyin: `vercel-api/api/feedback.js` içeriğini Vercel'e bağlı GitHub deposundaki `api/feedback.js` ile değiştirin, `main` branch'ine commit edin ve Production deployment'ın `Ready` olmasını bekleyin. Vercel'deki `DISCORD_WEBHOOK_URL` değişkenini koruyun.

## PATCH 23 — Discord ID ile iletişim

Geri bildirim formunda e-posta alanı kaldırıldı ve isteğe bağlı Discord kullanıcı ID alanı eklendi. Kullanıcı ID'si 17–20 rakam olmalıdır. Embed içindeki iletişim alanı `👤 <@ID>` biçiminde gösterilir. Discord `allowed_mentions.users` listesi yalnızca formda verilen ID'ye izin verir; bu gerçek bir mention bildirimi üretir. Kullanıcı kendi Discord ID'sini girmelidir. Alan boş bırakılırsa kimse etiketlenmez.

**Vercel'de ayrıca güncelleme gerekir:** `vercel-api/api/feedback.js` dosyasını Vercel projesine bağlı GitHub deposundaki `api/feedback.js` ile değiştirin, `main` branch'ine commit edin ve Production deployment'ın `Ready` olmasını bekleyin. `DISCORD_WEBHOOK_URL` Environment Variable'ını koruyun.


## PATCH 24 — Geri Bildirim ve RAM ayarları

### Geri bildirim modalı
- Pencere yalnızca sağ üstteki X düğmesiyle kapanır.
- Overlay/backdrop tıklaması ve Escape kapatma davranışı devre dışıdır.
- İkincil Vazgeç kapatma düğmesi kaldırılmıştır.

### RAM görünümü
- Sistem önerisi altındaki açıklama metni kaldırılmıştır.
- Seçili RAM miktarının yanındaki tekrar eden “önerinin altında/üzerinde” açıklaması kaldırılmıştır.

### Vercel Embed güncellemesi
- Vercel projesine dağıtılacak dosya pakette `api/feedback.js` yolundadır.
- PATCH24 API GET isteğinde `templateVersion: PATCH24` döndürür.
- `GET https://lamanor-feedback-api.vercel.app/api/feedback` yanıtında bu alan görünmüyorsa yeni API henüz Production'a dağıtılmamıştır veya yanlış Vercel proje/branch güncellenmiştir.
- `DISCORD_WEBHOOK_URL` Vercel Environment Variables içinde korunur; kaynak koda eklenmez.


## PATCH 25

Kategoriye göre Embed renkleri, kare geri bildirim geçmişi, tam genişlikli Yenilikler/Modlar ekranları, Yenilikler yenileme ikonunun kaldırılması ve Modrinth ikon önbelleği aktarımı için `LAMANOR_PATCH_25_TR.md` dosyasına bakın. Vercel API dosyası `vercel-api/api/feedback.js` konumundadır.


## PATCH 26
Embed metin temizliği ve Çalışma zamanı/Çözünürlük özel dropdown arayüzleri için `LAMANOR_PATCH_26_TR.md` dosyasına bakın. Vercel API için ayrıca `api/feedback.js` fonksiyonunu `Lamanor_Vercel_API_PATCH26` paketinden güncelleyin.


## PATCH 27 notu
Embed kategorisi yalnızca doğrudan kategori adıyla gösterilir, takip kodu tekrarlanmaz ve tarih alanında TSİ eki bulunmaz. Çalışma zamanı ve Çözünürlük seçimleri kare köşeli Lamanor panelleriyle güncellendi. Ayrıntı: `LAMANOR_PATCH_27_TR.md`.

## PATCH 29 — CSS ve ZIP güvenliği

PATCH 29, ana sayfa arka planında CSS kurallarının metin olarak görünmesine neden olan `</html>` sonrası stilleri doğru stylesheet içine taşır. Ayrıca Java runtime ZIP çıkarımında yol taşmasını engelleyen doğrulama, renderer dinamik metin kaçışı ve dış gezinme sınırları ekler. Kontrol komutları: `npm run check`.

---

## PATCH 30 — Mod profilleri, yerel Skin Engine ve diferansiyel yayın

PATCH 30, mod yönetimini Minecraft `sürüm kimliği + loader` profillerine ayırır. Her profilin kendi `mods/` ve `config/` klasörü vardır; kayıtlı mod bilgileri proje kimliği, dosya özeti, sürüm, bağımlılık ve ikon metadata'sıyla eşleştirilir. İlk profil oluşturulurken eski `.minecraft/mods` ve `.minecraft/config` içeriği kopyalanır; eski kaynak klasörler silinmez. Dünyalar ve ortak oyun kaynakları ortak Minecraft kökünde kalır. Ayrıntı: [`docs/MODS_INSTANCE_ENGINE_TR.md`](docs/MODS_INSTANCE_ENGINE_TR.md).

> **Tarihsel bilgi — PATCH30/31 yerel skin motoru:** Bu aşamada CustomSkinLoader `LocalSkin` ve classpath/resource-pack denemeleri kullanılıyordu. Bu akış yalnızca yerel istemcinin görünümünü değiştirebilir; çevrimiçi profil veya diğer oyuncuların gördüğü skin için merkezi kimlik paylaşımı sağlamaz. PATCH39 ile Görünümler ana akışından çıkarılmıştır. Eski teknik ayrıntılar [`docs/LOCAL_SKIN_RUNTIME_TR.md`](docs/LOCAL_SKIN_RUNTIME_TR.md) ve [`docs/SKIN_ACCOUNT_ENGINE_TR.md`](docs/SKIN_ACCOUNT_ENGINE_TR.md) içinde yalnızca geçmiş kayıt olarak tutulur.

Windows NSIS paketleri `differentialPackage: "store-asar"` ve `asar.contentAlignment: 512` ile oluşturulur. Yayın sırasında Setup.exe ile `.blockmap` GitHub Release'e ayrı ayrı yüklenir; boyut ve SHA-256 tekrar indirilerek doğrulanır. Stable varsayılandır; Beta isteğe bağlı kullanıcı kanalıdır. Ayrıntı: [`docs/DIFFERENTIAL_UPDATER_TR.md`](docs/DIFFERENTIAL_UPDATER_TR.md).

### GitHub Actions ile yayınlama

1. PATCH 30 kaynaklarını `Dufiyy/Lamanor-Launcher` deposunun `main` dalına gönderin.
2. GitHub deposunda **Settings → Actions → General → Workflow permissions** bölümünden gerekiyorsa `Read and write permissions` seçeneğini etkinleştirin. Yayın workflow'u YAML içinde `contents: write` ister ve `GITHUB_TOKEN` kullanır; kişisel token veya kendi sunucunuz gerekmez.
3. GitHub **Actions → Lamanor Launcher Release Publisher → Run workflow** yolunu açın. Yalnızca `main` dalında çalıştırın.
4. Yeni ve daha önce kullanılmamış bir sürüm girin. Örnek Stable: `0.1.3`; Beta: `0.1.3-beta.1`. Beta seçildiyse ön sürüm eki zorunludur.
5. Workflow Windows runner üzerinde `npm ci`, `npm run check`, NSIS build, Setup/Blockmap doğrulaması ve Release Studio üzerinden GitHub Release/manifest/news yayınını yürütür.

İlk kez PATCH 29'dan PATCH 30'un `store-asar` paket biçimine geçerken tam Setup indirmesi gerekebilir. En sağlıklı diferansiyel deneyim için ilk genel sürümün de bu yapılandırmayla paketlenmesi ve sonraki sürümlerin aynı paketleme hattında üretilmesi gerekir. Yayın işleminden önce Windows sanal makinesinde temiz kurulum, mevcut sürüm üzerine yükseltme ve geri dönüş testleri yapılmalıdır.

**Test sınırı:** `npm run check` kaynak regresyon paketidir; Windows Actions workflow'unun GitHub üzerinde gerçekten çalıştırılması, kurulumun sanal makinede denenmesi ve Minecraft'ın ilgili sürüm/loader kombinasyonunda başlatılması ayrıca gereklidir. PATCH 30 bu ortamda gerçek bir GitHub Release veya Windows Setup yayınlamış değildir.

Uygulama ve mimari ayrıntıları: [`docs/PATCH30_RELEASE_REPORT_TR.md`](docs/PATCH30_RELEASE_REPORT_TR.md) ve [`docs/TEST_STATUS_TR.md`](docs/TEST_STATUS_TR.md).


## PATCH 31 — Mod akışı, dış JAR ve LocalSkin iyileştirmeleri

PATCH 31, Modrinth kurulum görevlerini `taskId` ile izler; tamamlanan görev yüzdesini metadata taramasından bağımsız temizler. Modlar ekranına JAR seçici ve sürükle-bırak içe aktarma arayüzü eklenmiştir. Dışarıdan eklenen JAR'lar boyut, imza, arşiv, loader ve SHA-1 kontrollerinden geçirilerek yalnızca seçili profile kopyalanır. Dış modların bağımlılıkları otomatik kurulmaz.

PATCH31'in LocalSkin/CustomSkinLoader uygulama yolu tarihsel kalmıştır; PATCH39 ana görünüm uygulama akışında kullanılmaz. Görünümler önizlemesinde sıfırlama, 90° döndürme, yakınlaştırma ve Classic/Slim göstergesi korunur. `PATCH31_KULLANIM_REHBERI_TR.md` CMD üzerinden çalıştırma, gerçek mod/skin testleri ve GitHub web arayüzünden kaynak yükleme adımlarını açıklar. `PATCH31_DEGISIKLIK_RAPORU_TR.md` teknik değişiklikleri ve test sınırlarını listeler. Ayrı, kısa web yükleme kontrol listesi: `PATCH31_GITHUB_WEB_YUKLEME_TR.md`.

## PATCH38 — tarihsel Ely.by denemesi (PATCH39 ile değiştirildi)

PATCH38, `providerId + UUID` izolasyonu ve Ely.by sunucu yaklaşımını araştıran bir ara sürümdü. Bu tasarım artık Lamanor Görünümler akışının parçası değildir. Lamanor Skin Network, kendi hesabını ve Supabase/Vercel altyapısını kullanır; oyuncuların Ely.by hesabı açması gerekmez. PATCH38 belgeleri yalnızca tarihsel karşılaştırma içindir.

`package.json` sürümü `0.1.2` olarak kalır; PATCH39 geliştirme paketidir, `0.1.3` Stable yayını değildir.
