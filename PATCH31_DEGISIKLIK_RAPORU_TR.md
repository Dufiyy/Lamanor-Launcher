# Lamanor Launcher PATCH 31 — Teknik Değişiklik Raporu

## Kapsam

PATCH 31, önceki PATCH 30 kaynakları temel alınarak Modrinth kurulum ilerlemesi, dışarıdan JAR içe aktarma, CustomSkinLoader LocalSkin entegrasyonu ve Görünümler arayüzünün geliştirilmesine odaklanır. Ana sayfanın genel tasarımı bu çalışmada değiştirilmemiştir.

## 1. Modrinth progress ve %95 kilitlenme

- Modrinth progress event payload'larında `projectId` ve `taskId` taşınır.
- Renderer yalnızca aynı `taskId` için gelen olayları ilgili kartta işler.
- Loader kurulumu `installation-progress` olayı ile ayrı izlenir; Modrinth dosya indirimi `modrinth-install-progress` kanalında kalır.
- OYNA düğmesi yalnızca gerçek launch durumu aktifken launch progress alır.
- Modrinth install Promise'ı sonuçlandığında kendi `msDl[id]` kaydı temizlenir ve UI yeniden render edilir.
- Mod metadata/ikon/hash yenilemesi arka plana alınır; yavaş metadata taraması tamamlanma UI'sını bekletmez.
- Modrinth staging indirmesi, bağımlılık çözümlemesi, hash doğrulaması ve atomik commit aşamaları korunmuştur.

## 2. Manual mod importer

- Mods view `+ Mod Ekle` butonu ve modal dosya çalışma alanı içerir.
- Dosya seçici ve drag/drop aynı `importDropped` IPC hattını kullanır.
- Preload, Electron `webUtils.getPathForFile(file)` ile File nesnesinin yerel kaynağını alır ve yalnızca güvenli metadata/path bilgilerini main sürece aktarır.
- `src/manual-mod-import.js` normal `.jar` dosyası, normal dosya/symlink durumu, boyut limitleri, ZIP/JAR imzası, arşiv okunabilirliği, loader metadata ve SHA-1 tekrarını doğrular.
- Kopyalama `.part` ara dosyasına yapılır; boyut ve hash tekrar doğrulanır; sonra hedefe rename yapılır.
- Kaynak dosya silinmez veya taşınmaz.
- Manuel JAR bağımlılıkları otomatik çözülmez; UI bu sınırlamayı kullanıcıya açıklar.
- `open-mods-dir` artık yalnızca seçili instance mods klasörünü açar.

## 3. CustomSkinLoader LocalSkin

- Skin uygulama akışı seçili instance'ın `mods` klasöründeki etkin CustomSkinLoader JAR'ını arar.
- Modrinth uyumluluk sorgusu loader sürüm kimliği yerine gerçek Minecraft oyun sürümünü kullanır.
- Gerekli durumda modrinth-install çağrısı seçili profile yönlendirilir.
- 64×64 PNG doğrulanır.
- Classic/Slim varyantı skin modeline göre seçilir.
- Skin, seçili profilin `CustomSkinLoader/LocalSkin/skins/<USERNAME>.png` yoluna atomik yazılır.
- `CustomSkinLoader.json` içinde LocalSkin ilk sıraya alınır; önceki diğer loadlist girdileri korunur.
- Tanılama mod varlığını, dosya varlığını/geçerliliğini ve LocalSkin önceliğini raporlar.
- Oyun başlatılırken skin tekrar seçili gameDirectory'ye yazılır/doğrulanır. Skin hatası oyun başlatma işlemini engellemez.
- Eski classpath skin JAR/resource-pack entegrasyonu yeni aktif skin yolunda kullanılmaz.

### Önemli platform sınırı

CustomSkinLoader Modrinth sayfası Fabric, Forge, NeoForge ve Quilt için istemci desteği ve varsayılan LocalSkin yolu bildirir: https://modrinth.com/mod/customskinloader

LocalSkin istemcide yerel görünüm sağlar; başka oyunculara skin gönderme veya Mojang/Microsoft çevrimiçi profilini değiştirme özelliği değildir. Resmî kullanım kılavuzu LocalSkin'in başkalarına görünmeyeceğini ve skin yenilemek için sunucuya yeniden katılmayı/dünyayı tekrar açmayı belirtir: https://github.com/xfl03/MCCustomSkinLoader/wiki/How-to-Use

## 4. Görünümler UI

- 3D önizlemeyi sıfırlama.
- 90° döndürme.
- 80–135% yakınlaştırma.
- Classic/Slim model chip'i.
- Skin Engine checklist ve tanılama ayrıntıları.
- Seçili profile ait LocalSkin klasörünü açma.
- Aktif skin seçimi ve yeniden başlatma notu.

## 5. Kaynak kontrolleri

`npm run check` bu çalışma ortamında başarılı tamamlandı.

Kontrol edilen başlıca alanlar:

- JS syntax ve HTML inline script parse.
- HTML kapanış/CSS stylesheet sınırı ve dinamik metin kaçışları.
- 71 IPC invoke kanalının main/preload sözleşmesi.
- Mod metadata okuma.
- Instance profil ve symlink/path korumaları.
- CustomSkinLoader config ve LocalSkin yolları.
- Manuel JAR import testi.
- Mod progress task id/cleanup UI sözleşmesi.
- Safe ZIP path traversal testi.
- Stable/Beta channel.
- GitHub Release ve Blockmap workflow sözleşmesi.
- Geri bildirim API testleri.

## 6. Gerçek ortamda henüz yapılması gerekenler

Bu çalışma ortamında Windows Electron uygulaması ve gerçek Minecraft oyunu çalıştırılmadı. Şu kontroller kullanıcı Windows bilgisayarında yapılmalıdır:

1. `npm ci --include=dev --no-audit --no-fund`.
2. `npm run check`.
3. `npm start`.
4. Modrinth'ten gerçek bir mod ve gerekli bağımlılıklarını indirip Modlar sayfasında doğrulama.
5. Manuel JAR içe aktarma, aç/kapat, kaldırma.
6. Fabric/Forge/NeoForge/Quilt oyun başlatma.
7. Classic ve Slim LocalSkin'in gerçek Minecraft dünyasında görünmesi.
8. CustomSkinLoader ve varsa başka texture/skin modlarıyla çakışma kontrolü.
9. Windows x64 Setup ve Blockmap üretimi.

Bu nedenle PATCH 31 kaynak kodu kontrolleri başarılı olsa da gerçek Minecraft skin davranışı henüz bu ortamda doğrulanmış değildir.
