# PATCH 31 — GitHub web arayüzünden kaynak yükleme

Bu yöntem GitHub Desktop gerektirmez. Yüklemeden önce ZIP'i bilgisayarında açmış olmalısın. GitHub'a ZIP arşivini tek dosya olarak yüklemek kaynak kodunu güncellemez; ZIP'in içindeki klasör/dosyaları yükle.

## 1. Kaynak ZIP'i çıkar

`Lamanor_Launcher_PATCH31_SOURCE.zip` dosyasını indir ve Dosya Gezgini'nde **Tümünü Ayıkla** ile aç. Proje kökünde `main.js`, `index.html`, `package.json`, `src`, `tools` ve `.github` görünmelidir.

`node_modules`, `dist`, `release`, `release-config.json`, `.env`, özel anahtar/sertifika dosyaları yüklenmemelidir.

## 2. GitHub'da dal oluştur

1. https://github.com/Dufiyy/Lamanor-Launcher adresini aç.
2. Dosya listesinin üstündeki dal menüsünden `main` seçili olduğunu doğrula.
3. Dal menüsünü aç, `patch31-integration` yaz.
4. `Create branch: patch31-integration from main` seçeneğine bas.
5. Artık bu dalda olduğunu sayfanın üstünden doğrula.

## 3. Dosyaları yükle

1. `Add file` → `Upload files` seç.
2. PATCH 31 klasörünün içeriğini (dosya ve klasörleri) yükleme alanına sürükleyip bırak.
3. Klasör yapısını koru. Örneğin `src/ui-bridge.js` dosyası GitHub'da `src/ui-bridge.js` olarak görünmeli.
4. `.github/workflows/ci.yml` ile `.github/workflows/publish-release.yml` dosyalarının da yüklendiğini kontrol et.
5. Aynı isimli var olan kaynak dosyalar yeni sürümle değiştirilmeli.
6. Sayfanın altındaki commit message alanına `PATCH 31 - Skin ve mod akışı düzeltmeleri` yaz.
7. `Commit directly to patch31-integration` seçeneğini seçip `Commit changes` düğmesine bas.

GitHub web yüklemesi tek seferde en fazla 100 dosya ve dosya başına 25 MiB kabul eder. PATCH 31 kaynak arşivi eski tarihçe raporları çıkarılmış, `node_modules` olmadan hazırlanmış ve bu sınıra göre düzenlenmiştir. Resmî doküman: https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository

## 4. Pull Request aç

1. Yükleme sonrası `Compare & pull request` görünürse ona bas. Görünmezse `Pull requests` → `New pull request` seç.
2. `base` dalını `main`, `compare` dalını `patch31-integration` yap.
3. Başlık `PATCH 31 Integration` olsun.
4. Pull Request'i oluştur.
5. `Checks` alanında `Lamanor Launcher CI` başarılı olmalı.
6. Kaynak ve Windows paket testleri başarılı olmadan Pull Request'i birleştirme.

## 5. Neden GitHub Desktop'ta görünmüyordu?

GitHub Desktop'ta dosyaları açıp değiştirmek, dosyaları yalnızca bilgisayarındaki yerel kopyada değiştirir. GitHub sunucusuna göndermek için Desktop'ta önce **Commit**, sonra **Push origin** yapılır. Bu iki işlemden biri yapılmadıysa web sitesinde değişiklik görünmez. Bu rehberde doğrudan GitHub web arayüzüyle yükleme yöntemi kullanılıyor.

## 6. Release yayınlama

PATCH 31'i `main` dalına yüklemek ile kullanıcılara yeni Launcher sürümü yayınlamak farklı işlemlerdir. Önce CMD'de `npm run check`, `npm start`, gerçek mod/skin testleri ve GitHub Actions CI tamamlanmalı. Daha sonra ayrı bir kararla Beta/Stable sürümü yayınlanmalıdır. Henüz gerçek Minecraft testleri tamamlanmadan `Run workflow` ile Release yayınlama.
