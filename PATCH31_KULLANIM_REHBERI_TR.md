# Lamanor Launcher PATCH 31 — Ayrıntılı Kullanım ve Test Rehberi

Bu belge, PATCH 31 kaynaklarını Windows bilgisayarda CMD kullanarak çalıştırmak, Mod İndir/Modlar akışını denemek, yerel skin motorunu doğrulamak ve GitHub web arayüzü üzerinden projeye yüklemek için hazırlanmıştır.

> Önemli: PATCH 31 bir kaynak kodu düzeltme paketidir. Bu çalışma ortamında Windows üzerinde gerçek Minecraft oyunu çalıştırılmadı. Bu nedenle skin'in her Windows/Minecraft kombinasyonunda oyun içinde çalıştığı veya PATCH 31'in son kullanıcıya dağıtıma hazır bir Setup olduğu iddia edilmez. Gerçek test adımları bu rehberdedir.

## 1. PATCH 31'de neler değişti?

### Mod İndir ve %95'te kalma sorunu

- Modrinth kurulum görevleri benzersiz `taskId` ile izlenir. Bir modun ilerleme olayı başka modun kartını güncellemez.
- Modrinth ve Fabric/Forge/NeoForge/Quilt kurulum ilerlemeleri OYNA düğmesinin Minecraft başlatma ilerlemesinden ayrılmıştır.
- Mod/bağımlılık işlemi IPC'den döndüğü anda görev UI'dan kaldırılır. Mod ikonlarının ve SHA-1 metadata eşleşmesinin yenilenmesi arka planda sürer; bu tarama indirme yüzdesini ekranda kilitlemez.
- İndirme, SHA doğrulama, staging klasöründen profile aktarma ve tamamlama aşamaları ayrı raporlanır.
- “Mod klasörünü aç” yalnızca seçili kurulumun `mods` klasörünü açar; ekran görüntüleri klasörünü ayrıca açmaz.

### Dışarıdan mod ekleme

Modlar sayfasına `+ Mod Ekle` arayüzü eklendi.

- Kullanıcı `.jar` dosyalarını dosya seçiciyle seçebilir veya pencereye sürükleyip bırakabilir.
- Bir seferde en fazla 50 JAR; dosya başına en fazla 250 MB ve toplam en fazla 1 GB kabul edilir.
- JAR/ZIP imzası, arşivin okunabilirliği, loader metadata'sı ve SHA-1 tekrarı kontrol edilir.
- Modlar yalnızca seçili Minecraft profiline kopyalanır. Kaynak JAR, İndirilenler klasöründen silinmez veya taşınmaz.
- Kopyalama geçici dosya üzerinden yapılır, dosya boyutu ve hash yeniden doğrulanır, sonra hedefe atomik olarak taşınır.
- Yalnızca Modrinth üzerinden indirilen modlarda Modrinth'in bağımlılık grafiği otomatik çözümlenir. Dışarıdan elle eklenen JAR'ların bağımlılıkları otomatik indirilmez; modun sayfasından gerekli API/kütüphane modlarını ayrıca eklemek gerekebilir.

### Yerel Skin Engine

- Eski deneysel classpath skin JAR/resource-pack enjeksiyonu yeni başlatma akışında kullanılmaz. Skin işlemi oyun başlatmayı engellemez.
- Skin, seçili instance'ın `CustomSkinLoader/LocalSkin/skins/<OYUNCU_ADI>.png` dosyasına yazılır.
- `CustomSkinLoader/CustomSkinLoader.json` içindeki `LocalSkin` kaynağı yükleme listesinin ilk sırasına alınır; mevcut diğer yükleme kaynakları ve çoğu kullanıcı ayarı korunur.
- 64×64 PNG ve SHA-256 doğrulanır.
- Classic/Slim seçimine uygun PNG varyantı yazılır; Classic `default`, Slim `slim` model değeriyle ayarlanır.
- Görünümler ekranına 3D önizleme sıfırlama, 90 derece döndürme, yakınlaştırma ve Classic/Slim model göstergesi eklendi. Skin motoru kartı mod, PNG dosyası ve LocalSkin önceliğini ayrı ayrı raporlar.
- Vanilla kurulum seçiliyse kullanıcı onayıyla aynı Minecraft sürümüne Fabric kurulup aktif profil Fabric'e geçirilebilir.

**Yerel skin'in sınırı:** CustomSkinLoader istemci taraflıdır. LocalSkin ile yüklenen görünümü normalde yalnızca bu istemcideki kullanıcı görür. Diğer oyuncuların da görmesi için onların istemcilerinde aynı skin kaynağı/uyumlu skin yükleyicisi veya sunucu tarafında uygun bir entegrasyon bulunmalıdır. Bu sistem Microsoft/Mojang çevrimiçi hesap skin'ini değiştirmez.

## 2. Windows'ta CMD ile projeyi açma

Visual Studio Code zorunlu değildir. Dosya Gezgini ve CMD yeterlidir.

### Gerekenler

- Windows 10 veya Windows 11, 64-bit.
- Node.js `22.12.0` veya daha yeni bir sürüm.
- İnternet bağlantısı (npm paketleri, Modrinth modları ve gerekirse oyun dosyaları için).

Node.js: https://nodejs.org/

Kurulum sırasında `Add to PATH` etkin olmalı. Node kurulduktan sonra açık CMD pencerelerini kapatıp yenisini açın.

### Projeyi çıkarma

1. `Lamanor_Launcher_PATCH31_SOURCE.zip` dosyasını indirin.
2. ZIP'e sağ tıklayıp **Tümünü Ayıkla** seçeneğini kullanın.
3. Örneğin `C:\Projects\Lamanor-Launcher-PATCH31` konumuna çıkarın.
4. Klasörü Dosya Gezgini'nde açın. `main.js`, `index.html`, `package.json` dosyaları doğrudan bu klasör içinde görünmelidir. Bir alt klasörün içine tekrar girmeyin.

### CMD'yi doğrudan proje klasöründe açma

1. Dosya Gezgini'nde proje klasörünün içindeyken adres çubuğuna tıklayın.
2. `cmd` yazın ve Enter'a basın.
3. CMD, doğrudan doğru proje klasöründe açılır.

Alternatif: CMD açıp `cd /d "C:\Projects\Lamanor-Launcher-PATCH31"` komutunu kullanabilirsiniz.

### Sürüm ve araç kontrolü

```bat
node -v
npm -v
```

Node sürümü `v22.12.0` veya üstü olmalıdır. `node` ya da `npm` tanınmıyorsa Node.js'i kurun/onarın, `Add to PATH` seçeneğini kontrol edin ve CMD'yi yeniden açın.

### Bağımlılıkları kurma

Proje klasöründeki CMD'de:

```bat
npm ci --include=dev --no-audit --no-fund
```

Bu komut `package-lock.json` içindeki sabitlenmiş bağımlılıkları kurar. `node_modules` klasörü kendiliğinden oluşur. Bu klasör GitHub'a yüklenmemelidir.

### Testleri çalıştırma

```bat
npm run check
```

Başarı halinde en sonda şu satır görülmelidir:

```text
[BAŞARILI] Yerel kaynak regresyon kontrolleri tamamlandı.
```

Test başarısız olursa launcher'ı yayınlamayın. Hata metninin tamamını kopyalayın.

### Launcher'ı CMD'den çalıştırma

```bat
npm start
```

Bu komut geliştirici çalışma kopyasını Electron ile açar. CMD'yi kullanmak için Visual Studio Code açmanız gerekmez.

Alternatif olarak proje kökündeki `start.bat` dosyasına çift tıklayabilirsiniz. Bu betik Electron/bağımlılıklar yoksa uygun yolu kullanarak bunları hazırlamaya çalışır.

## 3. Mod İndir test planı

İlk test için yedeği olan, yeni veya geçici bir Minecraft profili kullanın. Ana mod klasörünüzdeki modları ilk denemede değiştirmeyin.

1. Lamanor'u `npm start` ile açın.
2. Kurulumlar ekranından test edeceğiniz Minecraft sürümünü seçin. Örneğin Modrinth'te o sürüm için listelenen bir Fabric profili.
3. Mod İndir ekranına girin.
4. Test için küçük ve iyi bilinen bir mod arayın. Modun sayfasında seçtiğiniz Minecraft sürümü ve loader desteği bulunduğunu kontrol edin.
5. İndir'e basın.
6. Mod kartındaki metin sırasıyla uyumluluk/bağımlılık kontrolü, loader hazırlanması, dosya indirme, doğrulama ve tamamlama aşamalarını göstermelidir.
7. İşlem bittiğinde indirme düğmesi normal hâle dönmeli; kart yüklü durumunu göstermelidir.
8. Modlar sayfasına geçin. Mod adı ve metadata'sı görünmelidir.
9. Modu kapatıp tekrar açın. `mods` klasöründeki dosyanın `.jar` / `.jar.disabled` olarak değiştiğini kontrol edin.
10. Modu kaldırın. Mod listesi ve Mod İndir kartındaki yüklü durumu yenilenmelidir.
11. Launcher'ı kapatıp yeniden açın; aynı test profilinin durumunun doğru kaldığını kontrol edin.

Bir mod indirmesi hâlâ %95'te kalırsa şu bilgileri kaydedin: Minecraft sürümü, loader, Modrinth proje adı/URL'si, kartta yazan son metin, işlemden sonra mod JAR'ının oluşup oluşmadığı ve `%APPDATA%\Lamanor Launcher\logs` altındaki ilgili log. Yalnızca yüzde değerine bakarak sorunun ağ, yükleyici veya bağımlılık olduğunu söylemek mümkün değildir.

## 4. Dışarıdan JAR mod ekleme

1. Önce Kurulumlar bölümünde Fabric/Forge/NeoForge/Quilt gibi mod destekleyen bir profil seçin. Vanilla profile JAR eklenmez.
2. Modlar sayfasını açın.
3. `+ Mod Ekle` düğmesine basın.
4. `Bilgisayardan dosya seç` ile bir veya daha fazla `.jar` seçin ya da JAR dosyalarını sürükleyip bırakın.
5. Listelenen dosya adlarını ve boyutlarını kontrol edin.
6. `Seçilen modları ekle` düğmesine basın.
7. Başarılı dosyalar seçili profilin mod klasörüne kopyalanır. Kaynak dosya İndirilenler klasöründe kalır.
8. Modrinth'ten gelmeyen JAR'larda bağımlılıkları modun kendi sayfasından kontrol edin.

Seçili profile ait klasör genel olarak şu biçimdedir:

```text
%APPDATA%\.minecraft\instances\<MINECRAFT_KURULUM_KIMLIGI>__<LOADER>\mods
```

Örnek profil adı `fabric-loader-0.16.9-1.21.4__fabric` gibi olabilir. Gerçek klasör adını Lamanor'un **Mod klasörünü aç** düğmesiyle açmak daha güvenlidir. Bu düğme artık yalnızca mod klasörünü açar.

## 5. Skin'i gerçek Minecraft istemcisinde test etme

### Ön koşullar

- Profilde kullanılacak Minecraft oyuncu adı doğru girilmiş olmalı (3–16 karakter; A–Z, a–z, 0–9 ve `_`).
- Seçili Minecraft kurulumu gerçek oyun sürümünü göstermeli.
- CustomSkinLoader uyumlu loader ve oyun sürümünde seçili profilin `mods` klasöründe bulunmalı. Lamanor, Görünümler ekranında gerektiğinde Modrinth üzerinden uyumlu sürümü yüklemeyi dener.
- Skin PNG 64×64 olmalı.

CustomSkinLoader'ın güncel Modrinth sayfası Fabric, Forge, NeoForge ve Quilt istemcilerini desteklediğini, yerel skin dosyalarını varsayılan olarak `CustomSkinLoader/LocalSkin/skins/<USERNAME>.png` altında aradığını belgeliyor: https://modrinth.com/mod/customskinloader

### Uygulama

1. Minecraft açıksa tamamen kapatın.
2. Lamanor'u açın ve doğru Minecraft kurulumunu seçin.
3. Profil simgesinden Minecraft oyuncu adını kontrol edin. Bu ad, `LocalSkin/skins` dosya adının temelidir.
4. Görünümler sayfasına gidin.
5. Kütüphaneden görünümü seçin. Classic veya Slim modelinin doğru olduğunu kontrol edin.
6. `Bu Görünümü Kullan` düğmesine basın.
7. Vanilla ise Fabric kurulumu için sorulan onayı verin. Yeni Fabric kurulumu tamamlandığında Lamanor seçili profili ona geçirir.
8. Skin Engine kartında üç kontrolün yeşil olduğunu doğrulayın: CustomSkinLoader modu, 64×64 yerel PNG ve LocalSkin önceliği.
9. `Skin klasörünü aç` ile PNG'nin doğru kullanıcı adıyla doğru profil klasöründe bulunduğunu kontrol edin.
10. Minecraft'ı Lamanor'dan yeniden başlatın. Bir dünyadaysanız dünyayı kapatıp tekrar açın; sunucudaysanız sunucudan çıkıp tekrar katılın.

Beklenen dosyalar:

```text
<SEÇİLİ_INSTANCE>\CustomSkinLoader\CustomSkinLoader.json
<SEÇİLİ_INSTANCE>\CustomSkinLoader\LocalSkin\skins\<OYUNCU_ADI>.png
```

`CustomSkinLoader.json` içinde `loadlist` dizisinin ilk öğesi `LocalSkin` olmalıdır. PNG dosyası 64×64 olmalı ve oyunda giriş yapılan oyuncu adıyla aynı adı taşımalıdır.

### Skin hâlâ görünmüyorsa

1. Minecraft'ı kapatın.
2. Lamanor'da aynı Minecraft sürümü ve loader'ın seçili olduğunu doğrulayın.
3. Oyuncu adının oyunun kullandığı adla bire bir eşleştiğini kontrol edin.
4. Skin Engine kartından **Tanılamayı çalıştır** düğmesine basın.
5. `CustomSkinLoader modu`, `64×64 yerel PNG`, `LocalSkin önceliği` satırlarının sonuçlarını kaydedin.
6. **Skin klasörünü aç** düğmesinin gösterdiği yolda PNG dosyasının bulunduğunu doğrulayın.
7. Minecraft'ın `logs/latest.log` dosyasını ve CustomSkinLoader loglarını inceleyin. Başka bir skin/texture modu oyuncu dokularını ezebilir.

Önemli: LocalSkin yerel istemci görünümüdür. Başka oyuncuların bu görünümü görmesini sağlamaz. CustomSkinLoader geliştiricisinin kullanım açıklaması da LocalSkin'in başkalarına görünmeyeceğini ve skin değişiminden sonra sunucuya yeniden katılmayı/dünyayı yeniden açmayı önerir: https://github.com/xfl03/MCCustomSkinLoader/wiki/How-to-Use

## 6. Görünümler ekranı

- Soldaki Görünüm Kütüphanesi'nden bir skin seçilir.
- 3D karakter sürüklenerek döndürülebilir.
- `90° döndür` karakteri çeyrek tur döndürür.
- `Yakınlaştır` kaydırıcısı önizleme büyüklüğünü değiştirir.
- `Görünümü sıfırla` kamera/önizleme konumunu ve yakınlaştırmayı varsayılana döndürür.
- `CLASSIC · GENİŞ KOL` veya `SLIM · İNCE KOL` göstergesi seçili model türünü açıklar.
- `Bu Görünümü Kullan` seçilen görünümü aktif Minecraft profiline uygular.
- Skin Engine kartı gerçek profil klasöründeki kurulum, PNG ve yapılandırmayı tanılar.

## 7. GitHub'a web tarayıcısından yükleme (GitHub Desktop gerekmez)

GitHub Desktop'ta dosyaları görmek, tek başına GitHub'a göndermek değildir. Değişiklikler önce yerel bilgisayarda kalır. Desktop akışında önce Commit, sonra Push origin gerekir. Bunları yapmak istemiyorsanız aşağıdaki web yolunu kullanın.

### ZIP'i doğru hazırlama

1. `Lamanor_Launcher_PATCH31_SOURCE.zip` dosyasını indirin.
2. ZIP'i Dosya Gezgini'nde **Tümünü Ayıkla** ile açın.
3. GitHub'a ZIP dosyasının kendisini yüklemeyin. ZIP'i açın ve içindeki kaynak dosyaları yükleyin; GitHub yüklenen ZIP'i otomatik olarak proje klasörüne açmaz.
4. `node_modules`, `dist`, `release`, `release-config.json`, `.env`, sertifika ve özel anahtar dosyalarını yüklemeyin.
5. `.github/workflows` klasörünü de yükleyin. Bu klasör CI ve yayın workflow'larını içerir.

### Önce yeni dal oluşturun

1. https://github.com/Dufiyy/Lamanor-Launcher adresini açın ve hesabınıza giriş yapın.
2. Dosya listesinin üst tarafındaki dal menüsünde `main` seçili olmalı.
3. Dal menüsüne basın, yeni dal alanına `patch31-integration` yazın.
4. `Create branch: patch31-integration from main` seçeneğiyle dalı oluşturun.
5. Sayfanın artık `patch31-integration` dalını gösterdiğini doğrulayın.

### Kaynakları yükleyin

1. Repo sayfasında `Add file` → `Upload files` seçin.
2. ZIP'ten çıkardığınız PATCH 31 klasörünün içeriğini (klasörlerin kendisi ve dosyalar) tarayıcıdaki yükleme alanına sürükleyip bırakın. Alternatif olarak dosya seçiciyi kullanın.
3. Klasör yapısını koruduğunuzu kontrol edin. Örneğin `src/ui-bridge.js`, GitHub'da `src/ui-bridge.js` yoluna gitmelidir; proje köküne `ui-bridge.js` adıyla düzleştirilmemelidir.
4. `.github/workflows/ci.yml` ve `.github/workflows/publish-release.yml` dosyalarının da yüklendiğini kontrol edin.
5. Aynı isimli dosya varsa yeni sürümüyle değiştirilmelidir.
6. Sayfanın altındaki Commit message alanına şu mesajı yazın: `PATCH 31 - Skin ve mod akışı düzeltmeleri`.
7. `Commit directly to the patch31-integration branch` seçeneğini bırakın ve `Commit changes`/`Propose changes` düğmesine basın.

GitHub web yüklemesi en fazla 100 dosyayı aynı anda kabul eder ve tarayıcıyla yüklenen her dosya 25 MiB ile sınırlıdır. Bu PATCH 31 kaynak paketi, `node_modules` ve derleme çıktıları olmadan hazırlanmıştır; büyük bağımlılık klasörlerini eklemeyin. Kaynak paketi 100 dosyadan fazla görünürse iki yükleme partisi yapabilirsiniz. Resmî açıklama: https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository

### Pull Request ve kontrol

1. Yükleme dalında commit tamamlanınca GitHub `Compare & pull request` düğmesi gösterebilir. Göstermezse `Pull requests` → `New pull request` seçin.
2. `base: main`, `compare: patch31-integration` seçin.
3. Başlık: `PATCH 31 Integration`.
4. PR açıklamasında mod görev ilerlemesi, manuel JAR ekleme ve CustomSkinLoader LocalSkin değişikliklerini belirtin.
5. Pull Request oluşturun.
6. `Checks` sekmesinde `Lamanor Launcher CI` iş akışını izleyin. Kaynak kontrolleri ve Windows x64 paketleme kontrolü başarılı olmalıdır.
7. İnceleme ve testten sonra `Merge pull request` ile main'e aktarın.

**Henüz Release yayınlamayın.** Önce kendi Windows bilgisayarınızda `npm run check`, Mod İndir, dış mod ekleme ve oyunda skin testleri tamamlanmalıdır. CI'nin yeşil olması gerçek Minecraft oyun testi yerine geçmez.

## 8. Windows Setup oluşturma

Gerçek testler başarılı olduktan sonra proje kökündeki CMD'de:

```bat
build.bat
```

Betik bağımlılıkları temiz kurar, kaynak kontrolü yapar, Windows ikonunu üretir ve `dist` içinde NSIS Setup oluşturur. Başarılı olursa masaüstünde `Lamanor_Launcher_Kullanici` klasörü oluşturur. İmza sertifikası tanımlı değilse Windows SmartScreen uyarısı çıkabilir. Bu nedenle Setup'ı genel kullanıcılara dağıtmadan önce Windows testini ve kod imzalama planını tamamlayın.

## 9. Sürüm numarası uyarısı

`PATCH 31` geliştirme paketi adıdır; `package.json` içindeki uygulama sürümü şimdilik `0.0.1` olarak bırakılmıştır. Bu kaynak düzeltmesini yükledikten hemen sonra `0.0.2-beta.1` yayınlamayın. Önce CI ve gerçek oyun testleri tamamlanmalı, ardından sürüm numarası ve Release akışı bilinçli şekilde seçilmelidir.

## 10. Hata bildirirken gönderilecek bilgiler

- Windows sürümü.
- `node -v` çıktısı.
- `npm run check` çıktısı.
- Minecraft sürümü ve loader.
- Modrinth mod proje sayfası ve %95'te kaldığı son arayüz yazısı.
- Skin Engine kartındaki üç kontrolün durumu.
- Oyun `latest.log` içindeki hata bölümü.
- Lamanor logunda ilgili zaman aralığı.

Microsoft/Minecraft hesabı parolası, OAuth token'ı, kişisel erişim anahtarı veya sertifika dosyası göndermeyin.
