# Lamanor Launcher — Herkese açık Windows dağıtımı için adım adım yayın rehberi

Bu rehber, Lamanor'u kendi bilgisayarında çalıştırmaktan farklı olarak **başka kişilerin bilgisayarına güvenli biçimde kurulan ve güncellenen bir Windows uygulaması** hâline getirme sürecidir. Adımları sırayla tamamla. Özellikle imza, Microsoft hesabı ve gerçek Windows testlerini atlama.

## 0. Başlamadan önce: önemli kurallar

1. Tek ana depo olarak `Dufiyy/Lamanor-Launcher` kullanılacak. Yeni bir repo oluşturma.
2. Gerçek Microsoft client secret, GitHub PAT, Discord webhook, PFX veya PFX parolası kaynak koda yazılmayacak.
3. `src/remote-config.json` içine sadece halka açık yapılandırmalar yazılır. Microsoft Client ID gizli değildir; yine de yalnızca kendi Entra uygulama kaydına ait olmalıdır.
4. Bir Stable sürüm numarası bir kez kullanılır. Aynı SemVer ile başka bir Setup yayımlama.
5. `npm run check` başarılı olsa bile Windows VM kabul testi olmadan genel dağıtım yapma.
6. Stable ilk kurulumunu küçük test grubu ile başlat. Sorun varsa daha geniş kullanıcıya açma.

## 1. PATCH35 dosyalarını güvenli biçimde hazırlama

### 1.1. Yedek oluştur

Önce bilgisayarında PATCH33'ün ve varsa çalışan kullanıcı verilerinin bir yedeğini al. Sadece proje klasörünü değil, launcher'ın test edildiği Windows VM'deki aşağıdaki kullanıcı verilerini de ayrı yedekle:

- `%APPDATA%\Lamanor Launcher\`
- `%APPDATA%\.minecraft\` veya kullanıcının seçtiği Minecraft oyun klasörü
- Varsa launcher tarafından kullanılan ayrı test oyun dizinleri

Kullanıcıların gerçek `.minecraft` dünyalarını veya modlarını deneme sırasında silme. Test için ayrı Windows kullanıcı hesabı/VM ve ayrı oyun klasörü kullan.

### 1.2. ZIP'i çıkar

1. `Lamanor_Launcher_PATCH35_SHADER_SKIN_FIXED.zip` dosyasını boş bir klasöre çıkar.
2. Klasör yolunda Türkçe karakter/çok uzun yol kullanmamaya çalış. Örnek: `C:\Lamanor\PATCH35`.
3. ZIP'in içine `node_modules`, `dist`, `.env`, `release-config.json`, PFX veya kullanıcı token dosyası koyma.
4. Projeyi OneDrive senkronizasyon klasöründe build etmemen daha güvenlidir; eşzamanlı dosya kilidi oluşabilir.

### 1.3. Node ve bağımlılıklar

PowerShell aç, proje köküne geç:

```powershell
Set-Location C:\Lamanor\PATCH35
node --version
npm --version
```

Kaynak paketin CI'si Node.js `22.16.0` kullanır. Yerel geliştirme için Node.js 22.16.x x64 kur. Node sürümü 22.12.0'ın altında olmamalıdır.

Bağımlılıkları lockfile'a göre kur:

```powershell
npm ci --include=dev --no-audit --no-fund
```

`npm ci` hata verirse `package.json`/`package-lock.json` üzerine rastgele `npm install` uygulayıp hatayı gizleme. Önce tam hata metnini kaydet. `npm ci` mevcut lockfile'ı aynen uygular; dependency değiştirmek gerekiyorsa bilinçli olarak `npm install <paket>@<sürüm>` ile değiştir, ardından `npm run check` çalıştır ve hem package hem lockfile değişikliğini Git'e gönder.

### 1.4. Yerel kaynak kontrolleri

```powershell
node --check main.js
node --check preload.js
npm run check
```

Beklenen son satır:

```text
[BAŞARILI] Yerel kaynak regresyon kontrolleri tamamlandı.
```

Herhangi bir test başarısızsa yayın adımlarına geçme. İlk hatadan sonraki hatalar zincirleme olabilir; önce ilk başarısız testi çöz.

### 1.5. Uygulamayı geliştirici modunda aç

```powershell
npm start
```

İlk testler:
- Ana sayfa metinlerinde bozuk Türkçe karakter olmamalı.
- Görünümler alanı açılmalı.
- Modlar alanı açılmalı.
- Kurulum sürüm listesi gelmeli.
- Ayarlar kaydedilip yeniden açıldığında korunmalı.
- Konsol/loglarda tekrar eden IPC hatası, renderer exception veya beklenmeyen 404 olmamalı.

`npm start` ile açılan sürüm dağıtım Setup'ı değildir. Güncelleme mekanizması, Windows kurulum paketi ve imza ancak sonraki adımlarda test edilir.

## PATCH35 shader ve skin kabul testi

PATCH35, shader mağazasında seçili Minecraft sürümüne göre Iris/Oculus runtime kontrolünü ve yerel skin motorunun otomatik CustomSkinLoader kurulumunu ekler. Testler gerçek Windows/Minecraft kabul testleriyle tamamlanmalıdır.

1. Fabric profili seçiliyken bir shader paketi kurun. Kurulum sonunda profilde Iris modunun ve `shaderpacks` klasöründe ZIP dosyasının bulunduğunu doğrulayın. Minecraft içinde Video Settings → Shader Packs menüsünden paketi etkinleştirin.
2. Vanilla profilinden shader kurulumu başlatın. Vanilla profilinin korunduğunu, aynı oyun sürümüne ait ayrı Fabric profilinin oluşturulduğunu veya mevcutsa yeniden kullanıldığını doğrulayın.
3. Forge/NeoForge/Quilt için yalnızca seçili Minecraft sürümünü destekleyen Iris/Oculus sürümü varsa kurulumu kabul edin; uyumlu paket yoksa uygulamanın açık hata vermesi beklenir.
4. Yerel skin uygulamasını desteklenen modlu profilde deneyin. CustomSkinLoader ilgili profilin `mods` klasörüne kurulur; görünüm yalnızca bu istemcide görünür.
5. Minecraft hesabının resmî skin'ini diğer oyunculara da göstermek için Lamanor'a ait Microsoft Client ID yapılandırılmalı ve gerçek hesapla ayrı kabul testi yapılmalıdır. `src/remote-config.json` içindeki `microsoftClientId` boşken bu özellik canlı/çalışır kabul edilmemelidir.

Bu testte kullanıcı parolası, OAuth erişim tokenı veya başka bir gizli hesap bilgisi paylaşılmamalıdır.

## 2. Microsoft hesabı entegrasyonu yapılandırması

Bu bölüm, Görünümler sayfasından kullanıcının kendi Minecraft Java hesabına skin yüklemesi ve PATCH35 ile aynı bağlı hesabın oyun başlatma oturumunda kullanılması içindir. Kodda Microsoft online-token kimliği launch pipeline'ına bağlanmıştır; ancak gerçek Microsoft Client ID henüz boş olduğundan bu yol gerçek hesap/Windows testi yapılana kadar etkin ve doğrulanmış kabul edilmemelidir.

### 2.1. Kendi uygulama kaydını oluştur

Microsoft Entra portalında:

1. `App registrations` bölümüne gir.
2. `New registration` seç.
3. İsim: `Lamanor Launcher`.
4. Supported account types: kişisel Microsoft hesaplarını kapsayan seçenek. Mevcut kod `consumers` authority kullanır; kurumsal hesap desteği ayrıca geliştirilmedi.
5. Register sonrası `Application (client) ID` değerini kopyala.
6. Authentication → `Add a platform` → `Mobile and desktop applications` seç.
7. Redirect URI listesine tam olarak `http://localhost` ekle.
8. Public client flow ayarı gerekiyorsa masaüstü/PKCE akışına uygun şekilde etkinleştir.
9. **Client secret oluşturup uygulamaya gömme.** Native desktop akışında Authorization Code + PKCE kullanılır; public client secret saklayamaz.

Kod her oturumda localhost üzerinde kullanılabilir dinamik port açar ve kök callback (`/`) kullanır. Microsoft Entra masaüstü sistem tarayıcısı kaydında `http://localhost` URI’si seçilir; loopback portu dinamik olabilir.

### 2.2. Client ID'yi ayarla

`src/remote-config.json` dosyasını aç. Şu an ilgili alan boş:

```json
"microsoftClientId": ""
```

Yalnızca kendi Application (client) ID değerini çift tırnak içine yaz. Örnek biçim GUID'dir; aşağıdaki örnek gerçek bir kimlik değildir:

```json
"microsoftClientId": "00000000-0000-0000-0000-000000000000"
```

Dosyanın tüm JSON yapısını bozma. Sonra:

```powershell
node -e "JSON.parse(require('fs').readFileSync('src/remote-config.json','utf8')); console.log('remote-config JSON OK')"
npm run check
```

Client ID binary/Setup içinde bulunabilir; gizli kabul edilmez. Client secret, refresh token veya webhook ise binary'ye kesinlikle koyulmaz.

### 2.3. Gerçek hesap testleri

Kendi Minecraft Java sahibi test hesabınla:

1. Görünümler → Microsoft hesabını bağla.
2. Sistem tarayıcısı açılmalı; şifreyi Lamanor penceresine yazma.
3. OAuth iptalini test et. İptal edilen işlem hesap bağlı gibi görünmemeli.
4. Xbox profili olmayan veya Minecraft Java sahipliği bulunmayan hesap hatasını kontrol et.
5. Bağlandıktan sonra görünen oyuncu adı ve UUID'yi doğrula.
6. Bir 64×64 Classic PNG uygula.
7. Hesap profilini yeniden sorgulayıp aktif skin'in doğrulandığını kontrol et.
8. Slim PNG uygula ve model bilgisini kontrol et.
9. Launcher'ı kapat/aç; token kayıtlıysa DPAPI safeStorage'dan okunmalı.
10. Hesap bağlantısını kaldır; yerel oturum kaydı silinmeli.
11. Token, authorization code veya XSTS değeri log dosyasına yazılmamalı.
12. Launcher'ı aynı bağlı hesapla yeniden başlatıp Minecraft'ı aç; oyundaki profil adı/UUID'nin bağlı hesapla eşleştiğini ve başlatma argümanlarında `userType=msa` akışının kullanıldığını loglarda token göstermeden doğrula.
13. Bağlı hesabın refresh token'ını geçersiz/erişilemez kılan kontrollü bir testte oyun başlatmanın açık hata vermesini ve sessizce offline/legacy hesaba düşmemesini doğrula. Hesap bağlı değilken offline/legacy başlatmanın korunduğunu ayrıca test et.

HTTP 403 gelirse “skin yüklendi” diye kabul etme. Uygulama Client ID'si ve Minecraft Services erişimi için gerçek hata metnini, tarih/saat ve request ID varsa güvenli şekilde kaydet. Başka bir launcher'ın Client ID'sini kullanma.

## 3. Vercel skin kataloğunu canlıya alma

Katalog statik, salt-okunur dağıtım olarak tasarlanmıştır. Launcher'a Vercel/GitHub yazma token'ı verilmez. Katalog yönetimi GitHub commit/pull request üzerinden yapılır.

### 3.1. Vercel projesi

1. Vercel'e giriş yap.
2. Add New → Project.
3. GitHub bağlantısını kur ve mevcut `Dufiyy/Lamanor-Launcher` reposunu içe aktar.
4. Project Name örneği: `lamanor-skin-catalog` (benzersizlik nedeniyle farklı isim olabilir).
5. Root Directory: `vercel-skin-catalog`.
6. Framework Preset: `Other`.
7. Build Command: boş/override kapalı.
8. Output Directory: `.` veya Vercel'in statik kök için varsayılanı.
9. Install Command: proje bağımlılığı olmadığı için boş/varsayılan.
10. Production branch: `main`.
11. Deploy.

Vercel deployment `Ready` olduğunda proje alan adını Dashboard'dan kopyala. Alan adını tahmin etme.

### 3.2. Deployment testleri

Tarayıcıda:

```text
https://GERCEK-VERCEL-DOMAIN/
https://GERCEK-VERCEL-DOMAIN/skins/catalog.json
```

İkinci adres JSON döndürmeli. Başlangıçta `skins: []` olması beklenir; bu yalnızca altyapının deploy edildiğini gösterir, mağazada içerik olduğu anlamına gelmez.

### 3.3. Launcher'ı kataloğa bağla

`src/remote-config.json` içindeki:

```json
"skinCatalogBaseUrl": ""
```

alanını gerçek root domain ile doldur; `/skins/catalog.json` ekleme, sonda slash bırakma. Örnek biçim:

```json
"skinCatalogBaseUrl": "https://senin-gercek-projen.vercel.app"
```

Bunu yaptıktan sonra launcher paketinin yeniden build edilmesi gerekir; çünkü bu adres paketlenen kaynak ayarıdır.

### 3.4. Lisanslı skin ekleme

Yalnızca yeniden dağıtma iznine sahip olduğun skinleri ekle. Her öğe için kaynak URL'si ve lisans açık olsun. Başka sitelerde görünen skinleri otomatik kopyalama.

PowerShell örneği:

```powershell
node tools/add-skin-catalog-entry.js `
  --id cyber-knight-01 `
  --name "Cyber Knight" `
  --file "C:\Skins\cyber-knight.png" `
  --model slim `
  --category gaming `
  --categoryLabel "Oyun" `
  --author "Lamanor Community" `
  --license "CC-BY-4.0" `
  --source "https://izin-ve-lisans-kaydinin-bulundugu-gercek-kaynak" `
  --featured true `
  --downloads 0
```

`--file` gerçek 64×64 Minecraft skin PNG'sidir. `--thumb` verilmezse aynı PNG önizleme olarak kopyalanır; daha iyi kart görseli istersen ayrı PNG ile `--thumb` parametresi ekle.

Ardından yalnızca katalog için ilgili dosyaları commit et:

```powershell
git status --short
git add vercel-skin-catalog/skins/catalog.json vercel-skin-catalog/skins/raw vercel-skin-catalog/skins/thumb
git commit -m "Add licensed skin cyber-knight-01"
git push origin main
```

Vercel deployment `Ready` olduktan sonra JSON'u tekrar aç ve yeni skin ID'sinin bulunduğunu doğrula. Launcher → Görünüm İndir alanını yeniden aç.

**Katalog notları:**
- `featured`/`downloads` değerleri statik metadata'dır; gerçek indirme sayacı otomatik tutulmaz.
- Aynı skin ID'nin URL içeriğini değiştirme; yeni ID üret.
- PNG SHA-256 kontrolü launcher tarafında yapılır.
- Vercel domaini değişirse yeni launcher paketi gerekir; yalnızca kataloğa yeni skin eklemek yeni launcher paketi gerektirmez.

## 4. Feedback API / Discord geri bildirim servisi

Launcher `src/remote-config.json` içinde `feedbackApiUrl` olarak mevcut Vercel API endpoint'ini kullanır. Proje kaynaklarında hem `api/feedback.js` hem `vercel-api/api/feedback.js` bulunur; deployed Vercel projesinde kullanılan dosyanın PATCH27 sürümüyle aynı olduğundan emin ol.

1. Mevcut feedback Vercel projesini aç.
2. Projenin gerçek Root Directory ve deploy dalını kontrol et.
3. Deployed `api/feedback.js` dosyasını bu kaynak paketindeki `vercel-api/api/feedback.js` ile eşleştir.
4. `DISCORD_WEBHOOK_URL` Vercel Environment Variable olarak kalmalı; GitHub'a veya launcher'a ekleme.
5. `main` push / Production deploy sonrası endpoint'i GET ile kontrol et:

```text
https://lamanor-feedback-api.vercel.app/api/feedback
```

Beklenen yanıt içinde `templateVersion: PATCH27` ve `embedTemplate: category-color-map-v5-compact-header` olmalı. Bu host kullanıcı projesinde farklıysa gerçek deployed URL'yi `src/remote-config.json` içindeki `feedbackApiUrl` ile eşleştir; endpoint path `/api/feedback` olmalı.

Geri bildirim akışını test etmek için test Discord kanalında örnek hata bildirimi gönder. Webhook URL'sini asla bana/başka kişiye göndermene gerek yok.

## 5. GitHub deposunu yayın için hazırlama

### 5.1. Ana dal

- Repository: `Dufiyy/Lamanor-Launcher`.
- Production branch: `main`.
- GitHub Actions → CI workflow açık olmalı.
- `.github/workflows/ci.yml` push ve pull request üzerine kaynak testleri ve Windows x64 NSIS/Blockmap build çalıştırır.
- `.github/workflows/publish-release.yml` yalnızca `main` dalından manuel çalıştırılır.

Önerilen depo ayarları:
- `main` için branch protection/ruleset aç.
- PR üzerinden değişiklik yapmayı tercih et; en az CI başarı durumu gerektir.
- GitHub Actions'ın repository contents write iznini yalnızca release workflow için tut.
- `GITHUB_TOKEN` dışındaki PAT'i mümkün olduğunca kullanma.
- Security Advisories / private vulnerability reporting ve issue şablonlarını ekle.

### 5.2. PATCH35 kaynaklarını GitHub'a göndermeden önce

`src/remote-config.json` içindeki gerçek Vercel katalog domaini ve Client ID dışarıya açık olacak şekilde ayarlı olmalı. Bu iki değer kullanıcıdan kullanıcıya farklı değildir; tek launcher ürün konfigürasyonudur. JSON doğrula, sonra `npm run check` çalıştır.

`updates/news.json` şu an boş olabilir; yayın duyurusu Release Studio tarafından oluşturulmalıdır. `updates/v2/latest.json` / `.yml` gibi feed dosyalarını elle tahmin ederek üretme.

### 5.3. Yerel release config

Yerel release aracı için:

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\init-release-config.ps1
```

Bu `release-config.json` oluşturur. Dosya `.gitignore` içindedir; GitHub'a gönderilmemelidir.

## 6. Windows kod imzalama — halka açık dağıtım için zorunlu kapı

PATCH35 release workflow'u imzasız yayına izin vermeyecek şekilde hazırlanmıştır. İmza olmadan CI artefact'ini iç test dışında dağıtma.

### 6.1. Sertifika

Güvenilir bir sertifika sağlayıcısından Lamanor yayıncısı adına Windows Code Signing sertifikası edin. OV/EV veya güvenilir cloud-signing sağlayıcısı seçeneklerini maliyet, kimlik doğrulaması, özel anahtar koruması ve yenileme koşullarıyla değerlendir. SmartScreen itibarının yeni sertifika ile anında oluşacağı garanti değildir.

### 6.2. GitHub Secrets

Repository → Settings → Secrets and variables → Actions → New repository secret:

- `WINDOWS_SIGNING_PFX_BASE64`: PFX dosyasının Base64 metni.
- `WINDOWS_SIGNING_PFX_PASSWORD`: PFX parolası.

Base64 üretmek için Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\secure\lamanor-code-signing.pfx")) | Set-Clipboard
```

Clipboard'daki metni `WINDOWS_SIGNING_PFX_BASE64` secret'a yapıştır. PFX ve parola hiçbir zaman projeye, commit'e, issue'ya veya sohbet mesajına eklenmemeli. PFX Base64 değeri GitHub repository secret boyut sınırını aşarsa PFX secret yöntemini zorlamayıp desteklenen güvenli bulut imzalama çözümü kullan; dosyayı küçültmek için sertifika zincirini/anahtarı gelişigüzel silme. Secret'ı terminale `Write-Host` ile yazdırma. PFX'i yalnızca yetkili kişiler oluştursun ve erişebilsin.

### 6.3. Workflow davranışı

Release action:
- Secret'lardan biri eksikse baştan durur.
- PFX'i runner temp klasörüne yazar.
- `CSC_LINK` ve `CSC_KEY_PASSWORD` ortam değişkenlerini electron-builder'a geçirir.
- `update-server.js` Setup.exe Authenticode imzasını doğrular.
- İmza `Valid` değilse Setup yüklenmez ve manifest/duyuru yayınlanmaz.
- İş bitince geçici PFX silinir.

CI workflow'u imzasız build alabilir; o çıktı yalnızca CI paketleme testidir. GitHub release için `publish-release.yml` kullanılmalıdır.

## 7. CI ve gerçek Windows build

### 7.1. CI sonucu

GitHub → Actions → `Lamanor Launcher CI` içinde hem kaynak kontrolü hem Windows paket işi yeşil olmalı. Build artifact'i test içindir; signing gate içermeyen CI artifact'i genel dağıtıma çıkarılmaz.

### 7.2. Yerel Windows build

Sertifika ortam değişkenleri yalnızca mevcut PowerShell oturumunda sağlanmışsa yerel build imzalanabilir. PFX parolasını dosyaya yazma; gizli giriş alıp sadece geçerli süreç ortamına aktar:

```powershell
$env:CSC_LINK = 'C:\secure\lamanor-code-signing.pfx'
$securePassword = Read-Host 'PFX parolası' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
    $env:CSC_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
$env:LAMANOR_REQUIRE_VALID_SIGNATURE = '1'
```

Parola PowerShell geçmişine yazılmaz; ancak electron-builder çalışırken süreç ortam değişkeninde bulunur. Build bittiğinde değişkenleri temizle:

```powershell
Remove-Item Env:CSC_LINK, Env:CSC_KEY_PASSWORD, Env:LAMANOR_REQUIRE_VALID_SIGNATURE -ErrorAction SilentlyContinue
```

Ardından:

```powershell
npm ci --include=dev --no-audit --no-fund
npm run check
npm run build:win
Get-AuthenticodeSignature .\dist\Lamanor-Launcher-0.1.2-Setup.exe | Format-List Status,StatusMessage,SignerCertificate
```

`Status : Valid` beklenir. Setup dosya adı package version ile eşleşir; gerçek release workflow ise kendi input sürümünü build sırasında uygular.

## 8. Stable/Beta yayınını çalıştırma

**İlk defa halka açılırken doğrudan Stable 1.0.0 yapmak zorunda değilsin.** Sürüm numarasını GitHub'daki son Release, tag ve feed geçmişine göre seç. Önceden kullanılmış SemVer numarasını tekrarlama.

### 8.1. Ön kontrol

- `main` üzerinde son PATCH35 kaynakları bulunmalı.
- `npm run check` başarılı olmalı.
- CI Windows package işi başarılı olmalı.
- Microsoft Client ID ve Vercel catalog URL yapılandırılmış olmalı.
- katalogda lisanslı test skin'i bulunmalı.
- Code signing secrets hazır olmalı.
- Windows VM kabul testi başarılı olmalı.
- `updates/news.json` ve duyuru metni için yayın notlarını hazırla.

### 8.2. Action'ı başlat

GitHub → Actions → `Lamanor Launcher Release Publisher` → Run workflow:

- Branch: `main`.
- `version`: seçtiğin yeni SemVer. Örneğin `0.0.3-beta.1` (sadece gerçekten bu versiyon uygunsa).
- `channel`: `beta` veya `stable`.
- `release_lead`: kullanıcıya gösterilecek kısa, doğru açıklama.

Kurallar:
- Beta sürümü `0.0.3-beta.1` gibi prerelease eki taşımalı.
- Stable sürümü `0.0.3` gibi prerelease eki taşımamalı.
- Sürüm, mevcut kanal manifestinden ve tarihsel GitHub Release/tag high-water değerinden büyük olmalı.

### 8.3. Yayın akışının yaptığı işlemler

Workflow Windows runner üzerinde lockfile kurulumunu ve testleri çalıştırır; PFX secret'ını geçici olarak kurar; Release Studio servisini başlatır; NSIS Setup ve Blockmap üretir; Setup imzasını kontrol eder; GitHub Release asset'lerini yükler; SHA-256/SHA-512 ve boyutu doğrular; Stable/Beta metadata ve v2 politika JSON'larını GitHub'a yazar; public Raw adreslerinden geri okuyarak doğrular; yalnızca bundan sonra duyuruyu günceller.

`package.json` sürümü runner'da release input'una göre değiştirilir; kaynak repo main'deki temel sürüm bilgisi aynı commit'te otomatik commit edilmez. Bu nedenle yerel/repo temel sürümünü kendin koru ve release numaralarının geçmişle çakışmadığını doğrula.

### 8.4. Yayından sonra doğrula

GitHub'da:
- Release tag doğru mu?
- Setup.exe var mı?
- Setup.exe.blockmap var mı?
- Release doğru Stable/Beta işaretinde mi?

Raw feed yolları:
- `updates/v2/latest.json`
- `updates/v2/latest-beta.json`
- `updates/v2/autoupdate/latest.yml`
- `updates/v2/autoupdate/beta.yml`
- `updates/news.json`

Her URL'yi public tarayıcıda aç. JSON sürüm ve kanal bilgisi doğru olmalı; `.yml` aynı Setup dosyası sürüm ve SHA-512 bilgilerini taşımalı. Yayıncı geri-okuma kontrolü başarısızsa kullanıcıya duyuru yapılmamalı.

## 9. Windows VM kabul testi — Stable öncesi zorunlu

En az iki temiz Windows ortamı kullan:
- Windows 11 x64 güncel, standart kullanıcı yetkisi.
- Windows 10 x64 destek aralığındaki son güncellemeler, standart kullanıcı yetkisi.

Ayrıca Türkçe karakter, boşluk ve uzun kullanıcı klasörü yolu olan bir test hesabı oluştur. Kullanıcı adı/Windows profili özel karakter içerdiğinde dosya yollarını kontrol et.

### 9.1. Temiz kurulum

1. Setup imzasını kontrol et.
2. Setup'a çift tıkla; yayıncı adı doğru görünmeli.
3. Kurulum dizinini değiştirerek kur.
4. Başlat menüsü/kısayol masaüstü doğru oluşmalı.
5. İlk açılışta hata veya boş pencere olmamalı.
6. Launcher'ı kapat/aç; ayarlar korunmalı.
7. Uninstall yap; kullanıcı dünyalarını, skinlerini ve kişisel verilerini istemeden silmemeli.

### 9.2. Minecraft temel başlatma

- Temiz Vanilla bir sürüm kur.
- Java yokken otomatik Java hazırlamayı test et.
- Launcher'dan başlat; giriş menüsüne ulaş.
- Oyun klasörü/asset/log/yükleme hatalarını kontrol et.
- Oyun kapandığında launcher tekrar kullanılabilir olmalı.

### 9.3. Loader matrisi

Ayrı test profillerinde Vanilla, Fabric, Quilt, Forge ve NeoForge kur. Her biri için gerçek desteklenen sürüm seç. Loader installer hata verdiğinde yarım kalmış profil listede “kurulu” gibi gösterilmemeli. Aynı profile iki kez install başlatıldığında kuyruk/kilit bozulmamalı.

### 9.4. Modrinth

- Fabric 1.21.x için Sodium ara ve kur.
- Uyumlu başka bir mod ile required dependency çözümünü kontrol et.
- Minecraft sürüm/loader filtresini değiştir ve sonuçların filtreyi kaybetmediğini kontrol et.
- Resource pack ara, kur, listede gör ve kaldır.
- Shader ara, kur, listede gör ve kaldır.
- Shader kurulurken Lamanor seçili profile göre Iris/Oculus motorunu aynı Minecraft sürümüne uyumlu Modrinth sürümünden otomatik hazırlamalı; Vanilla seçiliyse mevcut kurulum korunarak ayrı Fabric profili oluşturulmalı. Uyumlu runtime yoksa yanlış sürüm kurmak yerine açık hata gösterilmeli.
- Bir Modrinth modu için güncelleme bulunduğunda tekli güncelle.
- Birden çok güncelleme varsa toplu güncellemeyi dene.
- Yedek geçmişini aç ve doğru dosyaların listelendiğini kontrol et.
- Test modunu bilerek eski sürüme alıp yedekten geri yükle.
- Minecraft çalışırken rollback deneyerek dosya kilidi ve kullanıcı uyarısını kontrol et; test verisini kullan.
- Modrinth indeksinde olmayan elle eklenmiş JAR'ın otomatik güncellenmediğini doğrula.

### 9.5. Görünümler

- 64×64 PNG içe aktar.
- 64×32 eski skin içe aktar.
- JPG, JPEG, WebP ve BMP dosyalarını dene.
- Bozuk PNG, 10 MB üstü dosya, 1024 px üzeri ve desteklenmeyen oranları dene; kullanıcı dostu reddetme beklenir.
- Classic ve Slim modellerini önizle.
- Kullanıcı adına göre skin arat; var olmayan kullanıcıyı dene.
- Vercel katalogdan skin indir; ağ bağlantısını kesip daha önce cache edilmiş ve edilmemiş skin davranışını gözlemle.
- Microsoft hesabıyla resmi skin yüklemeyi test et.
- Offline modlu profile CustomSkinLoader otomatik kurulumunu test et.
- Uyumlu mod sürümü bulunmayan kombinasyonda launcher'ın sürümü/loader'ı gizlice değiştirmediğini doğrula.

### 9.6. Güncelleme

En önemli test iki ayrı kurulumla yapılır:
1. Önceki release Setup'ını kur.
2. Launcher'ı aç, Stable kanalı seçili olsun.
3. Yeni Stable yayını çıktıktan sonra update check çalıştır.
4. İndirme yüzdesi, boyut, checksum, metadata ve kurulum handoff doğrula.
5. Güncelleme bitince launcher yeni sürümde açılmalı.
6. İkinci VM'de Beta opt-in ver; Beta release görmeli.
7. Beta opt-in kapat; Stable kanalına dönmeli.
8. Yanlış hash/bozuk metadata/404 durumlarında kurulum başlamamalı.
9. Zorunlu güncelleme ilk halka açık sürümde kapalı (`mandatory=false`) tutulmalı; bunu daha sonra ayrıca test et.

### 9.7. Gizlilik ve hata raporları

- Loglarda Microsoft access/refresh token, XSTS token, OAuth code, e-posta, parola, webhook veya özel anahtar olmamalı.
- Geri bildirim API'sine ekran görüntüsü eklerken kullanıcıya bunun dış servise gönderileceği açıkça anlatılmalı.
- Geri bildirim rate-limit ve API unavailable durumlarını test et.
- Uninstall sonrası kişisel veri davranışını gizlilik politikasına göre test et.

## 10. İlk dağıtım halkaları

Önerilen sıra:

1. **Internal:** yalnızca geliştirici + 1–2 test VM.
2. **Closed Beta:** güvendiğin 5–10 kullanıcı; otomatik güncelleme Beta opt-in.
3. **Canary Stable:** sınırlı duyuru; kritik hata/installer başarısızlığı varsa sonraki yayını durdur.
4. **Public Stable:** test hataları yoksa daha geniş duyuru.

Sorun bulunursa yeni sürüm oluştur. Aynı SemVer ile düzeltilmiş EXE yükleyip eski asset üzerine yazma. Kritik güvenlik sorunu varsa update manifest ve release kanalını dikkatle yönet; kullanıcıya hangi sürümü kurması gerektiğini bildir.

## 11. Her ay yapılacak bakım

- `npm audit`/dependabot ve Electron güncellemelerini incele; major güncellemeyi otomatik kabul etme.
- GitHub Actions CI ve Release workflow sonuçlarını izle.
- Vercel skin catalog deployment, bandwidth ve dosya sayısını izle.
- Feedback API error/rate-limit oranını izle.
- Sertifika sona erme tarihini ve zaman damgası zincirini kontrol et.
- Stable/Beta manifestlerinin public raw erişimini kontrol et.
- Windows 10/11 güncellemeleri sonrası en az bir temel smoke test yap.
- Skin içeriklerinin lisans ve kaynak bilgisini sakla.
- Kullanıcılardan gelen hata raporlarını tekrar üretilebilir testlere dönüştür.

## 12. Yayın öncesi karar kapısı

Aşağıdaki koşulların tümü tamamlanmadan **GENEL KULLANIMA HAZIR** ilan etme:

- [ ] `npm ci` ve `npm run check` başarılı.
- [ ] GitHub `main` PATCH35 kaynaklarıyla aynı.
- [ ] Vercel skin katalog canlı ve içinde lisanslı gerçek test içeriği var.
- [ ] Microsoft Client ID yapılandırıldı; Minecraft Services skin upload ve aynı hesapla online oyun başlatma gerçek hesapta doğrulandı.
- [ ] Bağlı Microsoft oturumunun yenileme hatasında sessiz offline fallback yapmadığı; hesap bağlı değilken offline/legacy yolun korunduğu test edildi.
- [ ] Geri bildirim API sürümü ve Discord aktarımı test edildi.
- [ ] GitHub Actions signing secrets güvenli şekilde tanımlandı.
- [ ] Setup Authenticode imzası `Valid`.
- [ ] Setup/Blockmap Release ve v2 manifestleri public raw üzerinden doğrulandı.
- [ ] Temiz Windows 10/11 VM kurulum testleri geçti.
- [ ] Vanilla + Fabric + Quilt + Forge + NeoForge başlatma testi geçti.
- [ ] Mod, resource pack, shader, mod update, backup rollback testleri geçti.
- [ ] Skin import, username lookup, Vercel download, CustomSkinLoader testleri geçti.
- [ ] Önceki sürümden Stable ve Beta update testi geçti.
- [ ] Gizlilik politikası, kullanım koşulları, lisans ve destek kanalı yayımlandı.
- [ ] Zorunlu güncelleme ilk halka açık release'te kapalı.

## 13. Kullanıcıya dürüstçe açıklanması gereken ürün sınırları

- Microsoft hesabına skin yüklemek ile Minecraft'ı Microsoft online oturumuyla başlatmak farklı işlemlerdir. PATCH35 kaynak kodu bağlı Microsoft oturumunu oyun başlatmaya aktarır; ancak `microsoftClientId` yapılandırması ve gerçek Windows/JVM kabul testi tamamlanana kadar bu entegrasyon canlıda doğrulanmış sayılmaz.
- Offline Vanilla profilde özel skin'i modsuz uygulama garantisi yoktur. Modlu profil CustomSkinLoader'a bağlıdır.
- Modrinth shader kurulumu öncesinde Iris/Oculus runtime otomatik kontrol/kurulum yapmalı; shader ZIP'i seçili runtime profilinin shaderpacks klasörüne yazılmalı. Kullanıcı oyunun Shader Packs menüsünden paketi etkinleştirmelidir.
- Mod güncelleme merkezi yalnızca Lamanor'un izlediği Modrinth proje kayıtlarını otomatik günceller; manuel JAR dosyalarının kaynağı bulunmuyorsa bunları otomatik güncellemez.
- Aynı Minecraft sürümü + loader için bağımsız isimli ayrı instance'lar henüz yoktur; mevcut profil kimliği sürüm+loader bazlıdır.
- Resource pack/shader gibi bazı dizinler profiller arasında paylaşılır.

Bu sınırlar düzeltilmeden tanıtım metinlerinde “tam bağımsız profiller”, “resmî Microsoft launcher girişi”, “her sunucuda offline skin” veya “tüm modları otomatik güncelleme” ifadeleri kullanılmamalıdır.
