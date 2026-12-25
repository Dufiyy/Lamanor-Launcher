# Lamanor Launcher PATCH45 — Resmî Minecraft Skin Yükleme Akışı

## Bu sürüm neden hazırlandı?

Lamanor'un önceki skin uygulama akışı, Microsoft OAuth ve Minecraft Services doğrulama adımlarına bağlıydı. Kullanıcının Microsoft hesabıyla oturum açması tamamlanmasına rağmen Minecraft Services tarafında HTTP 403 alınabildiğinden skin yükleme akışı yarıda kalıyor ve tekrar tekrar oturum açma sayfası açılıyordu.

PATCH45, Görünümler ekranındaki **skin yükleme** işlemini bu özel Lamanor/Microsoft API yolundan ayırır. Kullanıcı seçtiği PNG'yi kendi Minecraft profil sayfasından yükler.

## Kullanıcı ne görecek?

1. Görünümler ekranında artık Lamanor hesabı e-posta/parola giriş formu bulunmaz. Bunun yerine resmî Minecraft skin yükleme adımları açıklanır.
2. Skin kartındaki işlem düğmesi **Yükle** olarak etiketlenir.
3. Kullanıcı bir görünümü seçip **Minecraft'a Yükle** düğmesine bastığında Lamanor, doğru Classic veya Slim PNG varyantını hazırlar.
4. PNG yerel olarak Windows **İndirilenler** klasörüne kaydedilir.
5. Minecraft'ın resmî skin profil sayfası varsayılan tarayıcıda açılır.
6. Windows Dosya Gezgini kaydedilen PNG'nin bulunduğu konumu gösterir.
7. Kullanıcı Minecraft sayfasında Microsoft hesabıyla oturum açar, doğru kol modelini seçer, Dosya Seç/Browse ile oluşturulan PNG'yi seçer ve Upload/Yükle düğmesine basar.

**Önemli:** PATCH45, web sitesine kullanıcı adına otomatik dosya yüklemez. Tarayıcıdaki hesap oturumu ve son yükleme onayı kullanıcı tarafından yapılır. Bu tasarım, uygulamanın Microsoft parolası veya tarayıcı çerezleriyle çalışmasını gerektirmez.

## Kullanılan resmî adres

`https://www.minecraft.net/tr-tr/msaprofile/mygames/editskin`

## Doğrulama ve güvenlik

Yeni yardımcı modül `src/official-skin-upload.js` gelen PNG verisini doğrular:

- PNG dosya imzası kontrol edilir.
- Minecraft skin boyutunun 64×64 piksel olduğu kontrol edilir.
- Dosya boyutu 5 MB ile sınırlandırılır.
- Base64 içeriği doğrulanır.
- Dosya adındaki yol ayırıcılar ve riskli karakterler temizlenir.
- Dosya benzersiz adla İndirilenler klasörüne yazılır.

Renderer doğrudan dosya sistemi yazma yetkisine sahip değildir. PNG, preload üzerinden sınırlı IPC çağrısıyla ana sürece gönderilir. Ana süreç doğrulamayı yapar, dosyayı yazar, resmî sayfayı açar ve dosyayı Explorer'da gösterir.

## Sürüm / yükleyici koruması

Bu skin yükleme iş akışı:

- `last_version` değerini değiştirmez.
- `last_loader` değerini değiştirmez.
- Fabric, Forge, NeoForge, Quilt veya Vanilla yükleyicisi kurmaz.
- Seçili Minecraft profilini değiştirmez.
- Microsoft Client ID ile Minecraft Services skin API isteği yapmaz.
- Lamanor Skin Network hesabına giriş veya skin yayımlama isteği yapmaz.

Microsoft Client ID genel launcher yapılandırmasında başka amaçlarla kalabilir; ancak PATCH45 Görünümler ekranındaki bu yükleme işlemi onu çağırmaz.

## Değiştirilen / eklenen dosyalar

- `index.html`: Eski Lamanor hesap formu kaldırıldı; resmî web yükleme açıklaması eklendi; skin kartı düğmesi “Yükle” oldu; skin uygulama akışı PNG dışa aktarma yöntemini kullanıyor; resmî skin sayfası ve İndirilenler düğmeleri bağlandı.
- `main.js`: `skins-export-official-upload` ve `open-downloads-folder` IPC işlemleri.
- `preload.js`: `skins.exportOfficialUpload()` ve `folders.openDownloadsDir()` köprüleri.
- `src/official-skin-upload.js`: PNG doğrulama ve güvenli dosya adı yardımcıları.
- `tools/test-official-skin-upload.js`: PNG doğrulama, güvenli dosya adı, IPC bağlantısı, resmî sayfa yönlendirmesi, Lamanor giriş yolunun yokluğu ve sürüm/yükleyici değişmemesi için test.
- `tools/check-project.js`: yeni modül/test sözdizimi ve UI sözleşmesi kontrolleri.
- `package.json`: `check:skin-official-upload` komutu ve tam test zincirine yeni test eklendi.

## Test sonucu

Bu kaynak paketi hazırlanırken aşağıdaki kontroller başarılı oldu:

- `node --check main.js`
- `node --check preload.js`
- `node --check src/official-skin-upload.js`
- `node tools/test-official-skin-upload.js`
- `node tools/test-profile-selection-isolation.js`
- `node tools/test-skin-visibility-contract.js`
- `node tools/test-skin-network-contract.js`
- `node tools/test-skin-apply-policy.js`
- `node tools/check-project.js --source-only`

Tam `npm run check` ve Windows `.exe` paketi bu ortamda üretilmedi. Kaynak paketi kullanıcı bilgisayarında bağımlılık kurulumu ve gerçek Electron/Windows testi gerektirir.

## Windows'ta çalıştırma

1. PATCH45 ZIP dosyasını yeni bir klasöre çıkar. Örneğin `C:\Lamanor\PATCH45`.
2. Node.js `22.12.0` veya daha yeni bir sürüm kurulu olmalı.
3. CMD aç ve proje klasörüne geç:

   ```bat
   cd /d "C:\Lamanor\PATCH45"
   ```

4. Bağımlılıkları yükle:

   ```bat
   npm ci --include=dev --no-audit --no-fund
   ```

5. Yeni skin akışını doğrula:

   ```bat
   npm run check:skin-official-upload
   ```

6. Kaynak denetimini çalıştır:

   ```bat
   npm run check:source
   ```

7. Launcher'ı kaynak klasöründen başlat:

   ```bat
   npm start
   ```

8. Görünümler ekranında bir skin seç ve **Minecraft'a Yükle** düğmesine bas. İndirilenler klasöründeki PNG dosyasını Minecraft web sayfasında seçip Upload/Yükle adımını kendin tamamla.

9. Windows kurulum dosyası oluşturmak istersen, testlerden sonra:

   ```bat
   npm run build:win
   ```

   Çıktı `dist` klasörüne yazılır.

## Gerçek kullanımda beklenen davranış

- Skin seçimi ve PNG hazırlama Lamanor içinde yapılır.
- Son resmî hesap yüklemesi Minecraft web sitesinde tamamlanır.
- Bu işlem Minecraft sürümünü veya Fabric/Forge seçimini değiştirmez.
- Minecraft sayfasındaki Upload düğmesine basılmadan skin hesabına yüklenmiş sayılmaz.
