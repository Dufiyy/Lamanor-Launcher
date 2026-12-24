> **Tarihsel belge:** Bu PATCH35 shader ve CustomSkinLoader/LocalSkin ara çözümünü açıklar. Shader kurulum bilgileri için geçerliliğini korur; skin uygulama bölümleri PATCH39 tarafından değiştirilmiştir. Güncel skin akışı: `LAMANOR_SKIN_NETWORK_PATCH39_TR.md`.

# Lamanor Launcher — Shader ve Skin Çalışma Zamanı Düzeltmeleri

**Patch:** PATCH35 çalışma kopyası  
**Kaynak tabanı:** 0.1.2  
**Tarih:** 23 Aralık 2026

Bu belge shader ve skin mağazasının ne kurduğunu, hangi Minecraft profiline yazdığını ve hangi davranışın teknik olarak mümkün olduğunu açıklar.

## 1. Profil nedir?

Bir Minecraft profili/kurulumu, launcher'ın seçtiği oyun sürümü ve yükleyici birleşimidir. Örnekler:

- Minecraft 1.21.4 — Vanilla
- Minecraft 1.21.4 — Fabric
- Minecraft 1.21.4 — Forge
- Minecraft 1.21.4 — NeoForge
- Minecraft 1.21.4 — Quilt

Aynı Minecraft taban sürümü farklı yükleyicilerle ayrı kurulum kimliklerine ve ayrı mod klasörlerine sahip olabilir. Lamanor bunları kurulum listesinde ayrı gösterir. Mevcut instance tasarımında dünyalar, shaderpacks ve resourcepacks gibi bazı klasörler ortak/paylaşımlı olabilir; bu, her dosyanın tamamen bağımsız kopyalandığı anlamına gelmez.

## 2. Shader kurulum davranışı

Shader ZIP dosyasını `shaderpacks` klasörüne kopyalamak tek başına yeterli değildir. Oyunun bu shader'ı çalıştırabilmesi için seçilen yükleyici/Minecraft sürümüyle uyumlu shader runtime gerekir.

| Seçili profil | Lamanor'un hazırladığı shader motoru | Davranış |
|---|---|---|
| Fabric | Iris | Mevcut Fabric profilinde kontrol edilir; yoksa tam Minecraft sürümü/yükleyici uyumlu Iris kurulumu yapılır. |
| Quilt | Iris | Modrinth'in tam sürüm uyumluluğu doğrulanır; uygun sürüm yoksa işlem durur. |
| NeoForge | Önce Iris, uyumlu sürüm yoksa Oculus | Her iki proje için de seçili Minecraft sürümü + NeoForge eşleşmesi Modrinth sürüm listesinde doğrulanır. |
| Forge | Oculus | Oculus'un aynı Forge/Minecraft sürümü için yayınlanmış sürümü aranır. Bulunamazsa farklı loader'a sessizce geçilmez. |
| Vanilla | Iris + Fabric | Mevcut Vanilla profili değiştirilmez. Aynı Minecraft taban sürümü için ayrı Fabric profili oluşturulur veya var olan uygun Fabric profili seçilir. |

Kurulum sırasında:

1. Seçili profilin Minecraft taban sürümü okunur.
2. Gerekli motor planı yükleyiciye göre seçilir.
3. Gerekliyse aynı oyun sürümü için loader profili hazırlanır. Var olan uygun profil bulunursa tekrar kurmak yerine seçilir.
4. Modrinth'in sürüm listesinde tam Minecraft sürümü ve tam loader eşleşmesi aranır.
5. Önce `release`, o sürüm için release bulunamazsa `beta`, sonra `alpha` tercih edilir. Listelenmeyen veya indirilebilir dosyası olmayan sürümler reddedilir.
6. Motor JAR'ı Modrinth indirme doğrulama/bağımlılık kurulum hattından geçer.
7. Shader ZIP'i tam seçilmiş runtime profiline bağlı `shaderpacks` klasörüne indirilir ve hash bilgisi kurulum indeksine yazılır.
8. Oyun içinde **Options → Video Settings → Shader Packs** bölümünden istenen shader etkinleştirilir. Paket dosyasını indirmek, performans/kalite ayarlarını kullanıcı adına seçmek anlamına gelmez.

Modrinth'te seçilen Minecraft sürümü için uyumlu motor bulunamazsa Lamanor başka Minecraft sürümünü veya loader'ı zorla kurmaz. Bu durumda hata mesajı gerçek uyumluluk eksikliğini gösterir. Özellikle Forge tarafında Oculus'un o oyun sürümüne ait paketi olup olmadığı canlı Modrinth sürüm listesinden kontrol edilir.

Kaynak paketleri shader runtime gerektirmez; `resourcepacks` klasörüne eklenmeye devam eder.

## 3. Skin sistemi: iki ayrı yöntem

### A. Resmî Minecraft hesabına skin yükleme

Bu yöntem Microsoft hesabının bağlı olduğu Minecraft Java profilindeki aktif skin'i değiştirir. Skin hesap profiline/UUID'ye bağlıdır; launcher'da yazılan çevrimdışı oyuncu adıyla aynı şey değildir. Hesap skin'i güncellendiğinde standart çevrimiçi Minecraft sunucularında diğer oyuncular da bu profil görünümünü alabilir. Sunucunun özel bir skin eklentisi/proxy sistemi varsa sunucu tarafı görünümü değiştirebilir.

Lamanor kaynak ayarındaki `src/remote-config.json` dosyasında `microsoftClientId` şu anda boş bırakılmıştır. Bu yüzden gerçek OAuth/Minecraft Services bağlantısı henüz etkin kabul edilemez. Lamanor'a ait Microsoft uygulama kimliği yapılandırılmalı; başka bir launcher'ın Client ID'si kullanılmamalıdır. Uygulama kimliği olmadan resmi hesap skin yüklemesi veya online Microsoft oyun oturumu çalışır diye varsayılmaz.

Resmî yol etkin olduğunda Uygula işlemi Minecraft Services skin API'sine PNG yükler ve ardından bağlı hesap profilinden aktif skin/variant doğrulaması yapar. Oyun başlatma da bağlı Minecraft profilinin gerçek kullanıcı adı/UUID/token kimliğini kullanır.

### B. Yerel CustomSkinLoader skin'i

Bu yöntem hesap profilini değiştirmez. Seçili Minecraft profilinde CustomSkinLoader modunu kullanır ve `CustomSkinLoader/LocalSkin/skins/{USERNAME}.png` konumuna seçilen oyuncu adına ait 64×64 PNG yazar. `CustomSkinLoader.json` içindeki `LocalSkin` sağlayıcısı yükleme listesinin başına alınır; mevcut diğer sağlayıcı ayarları korunmaya çalışılır.

Yerel motorun kapsamı:

- Fabric, Forge, NeoForge ve Quilt profillerinde CustomSkinLoader otomatik olarak Modrinth'ten aranıp tam Minecraft sürümü/yükleyici eşleşmesi doğrulanarak kurulur.
- Aynı profile ait mod zaten mevcut fakat `.disabled` durumundaysa güvenli şekilde etkinleştirilmeye çalışılır.
- Vanilla profili doğrudan mod yükleyemez. Lamanor mevcut Vanilla kurulumunu değiştirmez; aynı Minecraft taban sürümünde ayrı Fabric profili oluşturur veya mevcut uyumlu Fabric profilini seçer.
- Seçilen PNG ve Slim/Classic model varyantı doğrulanır.
- Yerel skin yalnızca o CustomSkinLoader kurulmuş ve skin kaynağına erişen istemcide görünür. Başka oyunculara yerel PNG dosyası gönderilmez.

Bu nedenle yerel yöntemle seçilen görünümün başka sunuculardaki diğer oyunculara otomatik görünmesi beklenmemelidir. Diğer oyuncular normal hesap skin'ini veya sunucunun skin hizmetini görür. Herkese açık görünürlük için resmî hesap yolu veya sunucu tarafında skin hizmeti gerekir.

## 4. Neden eski skin'in her sunucuda görünüyordu?

Aynı skin'in farklı çevrimiçi sunucularda görünmesi, çoğunlukla Minecraft hesabının resmî profilinde kayıtlı olan skin'in kullanılmasına işaret eder. Skin çoğunlukla yalnızca yazılan nick'e bağlı bir dosya değildir; çevrimiçi hesap profili/UUID ile ilişkilidir. Tek başına Lamanor'un yerel PNG'sini değiştirmek bu hesap profilini değiştirmez.

Olası sebepler:

1. Microsoft/Minecraft hesabının resmî profilinde eski skin hâlâ aktiftir.
2. Yerel CustomSkinLoader modu seçili profil/oyun oturumunda çalışmıyor veya o profile uygulanmamıştır.
3. Skin'i değiştirmeye çalışan sunucu kendi skin eklentisini kullanıyordur.
4. Minecraft/skin servisleri veya sunucu geçici olarak önbellekteki eski dokuyu gösteriyordur.

İlk ayrım için Lamanor'da **Skin Motoru** kartı kontrol edilmelidir: “Resmî hesap skin'i etkin” hesap yolunu; “Yerel skin hazır” ise yalnızca bu bilgisayardaki CustomSkinLoader yolunu gösterir. Birinin diğerinin yerine geçtiği varsayılmamalıdır.

## 5. Kullanıcı kabul testi

1. Önce mevcut Minecraft ve Lamanor kullanıcı verisini yedekle; eski projeyi veya launcher kurulumunu silme.
2. Güncellenmiş kaynaklarla `npm ci --include=dev --no-audit --no-fund` ve `npm run check` çalıştır.
3. `npm start` ile launcher'ı aç.
4. Shader testi: Fabric profili seç, bir shader bul ve kur. Iris'in seçili profilin `mods` klasöründe etkin olduğuna ve ZIP'in `shaderpacks` klasörüne yazıldığına bak. Oyunda Shader Packs menüsünden etkinleştir.
5. Vanilla shader testi: Vanilla seçiliyken shader kur. Vanilla kurulumunun listede kaldığını, ayrı Fabric profilinin seçildiğini ve shader'ın o profile eklendiğini doğrula.
6. Skin testi: ayrı bir Fabric profili seç, skin uygula; CustomSkinLoader'ın aynı profile kurulduğunu, `LocalSkin/skins` dosyasının oluştuğunu ve `LocalSkin`'in yükleme listesinin ilk sırasında olduğunu kontrol et.
7. Forge, NeoForge ve Quilt için yalnızca seçilen tam Minecraft sürümü Modrinth'te destekleniyorsa test et; destek bulunmazsa Lamanor'un yanlış sürüm kurmak yerine anlaşılır hata göstermesi beklenir.
8. Resmî hesap skin testi, ancak Lamanor Client ID yapılandırıldıktan sonra yapılır. Skin yüklemesi tamamlandıktan sonra hesap profilindeki aktif görünüm doğrulanır.

## 6. Test kapsamı ve sınırlamalar

Kaynak testleri sürüm eşleştirme politikasını, release önceliğini, Vanilla→Fabric planını, HTML/JavaScript söz dizimini ve renderer/main/preload sözleşmesini denetler. Bunlar gerçek Modrinth indirme, Minecraft JVM açılışı veya canlı Microsoft hesap skin yüklemesi yerine geçmez. Bu son aşamalar gerçek Windows bilgisayarında yapılmalıdır.
