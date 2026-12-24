# PATCH39 — Lamanor Skin Network uygulama raporu

## 1. Hedef

PATCH39, Görünümler ekranındaki skin seçimini Lamanor hesabı ve doğrulanmış Minecraft Java UUID'siyle ilişkilendirir. Oyuncuların Ely.by veya LittleSkin hesabı açması gerekmez. Skin'in gerçek Minecraft istemcilerinde görünmesi için seçilen PNG, bağlı Minecraft hesabının resmî Java profil skin'i olarak yüklenir; Mojang Session Server'dan alınan imzalı `textures` verisi merkezi ağa kaydedilir.

Bu yöntem, yalnızca Lamanor istemcisindeki yerel dosyayı değiştirmekten farklıdır: resmî Minecraft profilinin skin'ini değiştirir. Kullanıcı ilk defa Minecraft hesabını güvenli Microsoft tarayıcı girişiyle bağlar ve ilk yayın öncesinde bu etkiyi açıkça onaylar. Sonraki seçimler aynı bağlı kimlik üzerinden otomatik yürür.

## 2. Kullanıcı akışı

1. Oyuncu Görünümler panelinden Lamanor hesabı oluşturur veya giriş yapar.
2. Microsoft/Xbox/Minecraft oturum akışıyla kendi Minecraft Java hesabını doğrular. Microsoft parolası Lamanor'a gönderilmez.
3. Minecraft Java UUID'si Lamanor hesabına atomik olarak bağlanır. Aynı UUID başka Lamanor hesabına bağlanamaz.
4. Oyuncu Görünümler'den bir PNG seçer ve `Bu Görünümü Kullan` düğmesine basar.
5. Launcher PNG'yi doğrular, resmi Minecraft Services skin upload API'sine gönderir ve profilini tekrar okuyarak UUID, ACTIVE skin, model ve texture URL'sini doğrular.
6. Backend Minecraft Services'e yeniden sorar; istemcinin bildirdiği UUID, kullanıcı adı, model ve aktif URL'nin eşleştiğini doğrular.
7. Backend aynı imzalı texture URL'sini `textures.minecraft.net` üzerinden redirect takip etmeden indirir; canonical dosyanın 64×64 PNG ve 512 KiB sınırında olduğunu doğrular. Bulut galerisine istemcinin iddia ettiği farklı bir PNG değil, Minecraft'ın gerçekten servis ettiği dosya yazılır.
8. Mojang Session Server `unsigned=false` üzerinden imzalı `textures` property döndürür. UUID, Base64 içindeki `profileId`, texture URL'si ve model eşleştirilir.
9. Supabase'te skin kaydı hazır yapılır ve o Minecraft UUID için tek aktif skin atomik olarak seçilir.
10. Lamanor hesabının bulut galerisi aynı hesapta yayınlanan skin'leri başka bilgisayarlarda da listeler. PNG URL'si yalnızca hazır ve o hesaba ait skin kayıtları için oluşturulur.
11. LamanorSkinBridge kurulu Paper sunucuları çevrimiçi online-mode UUID'lerini düzenli aralıkla çözümler ve imzalı skin'i izleyen istemcilere uygular.

## 3. Bileşenler

### Launcher

- `src/lamanor-skin-network.js`: Lamanor kayıt/giriş/çıkış, güvenli token saklama, Minecraft UUID bağlama, skin yayınlama ve durum sorgusu.
- `src/minecraft-account.js`: Public-client Microsoft OAuth/PKCE, Xbox/XSTS/Minecraft Services oturumu ve resmî skin upload.
- `main.js`: IPC kanalları, doğrulama, hesap eşlemesi ve yayın iş akışı.
- `preload.js`: sınırlı renderer IPC yüzeyi.
- `index.html`: Lamanor hesabı, Minecraft hesabı bağlama, Görünümler ve bulut galerisi.
- `src/public-skin-service.js`: herkese açık Mojang/Minecraft oyuncu araması; skin kaynağı Ely.by değildir.

### Vercel API

- `api/skin-network.js`: Supabase Auth, Minecraft UUID bağlama, profil doğrulama, skin yayınlama, imza durumu, hesap galerisi ve UUID-only public resolve.
- `vercel-skin-network/lib/core.js`: UUID/oyuncu adı, 64×64 PNG, hash, Minecraft texture URL ve Session Server imza doğrulaması.
- `SUPABASE_SERVICE_ROLE_KEY` yalnızca Vercel ortamında bulunur; launcher veya Paper eklentisine konmaz.

### Supabase

- `minecraft_accounts`: Lamanor sahibiyle doğrulanmış Minecraft Java UUID bağını tutar.
- `skin_profiles`: PNG hash'i, Classic/Slim modeli, imzalı texture value/signature, durum ve aktif kayıt bilgisini tutar.
- `activate_lamanor_skin`: Aynı UUID için tek aktif skin kuralını satır kilidi ve unique index ile atomik uygular.
- `link_lamanor_minecraft_account`: UUID sahipliğinin iki Lamanor hesabı arasında yarışla değişmesini engeller.
- `lamanor-skins`: sadece public okunabilen, API tarafından yazılan PNG bucket'ı. Tablo yazma işlemleri doğrudan istemcilere açılmaz.

### Paper Bridge

- Paper 1.21.4, Java 21 hedeflenir.
- Yalnızca `online-mode=true` gerçek Minecraft UUID'si kullanılır.
- Skin çözümleme UUID-only endpoint üzerinden yapılır; kullanıcı adı fallback'i yoktur.
- İmzalı `textures` property'si profil UUID'siyle tekrar karşılaştırılır.
- `PlayerProfile` üzerinden `textures` property uygulanır ve `Player#setPlayerProfile` ile izleyen istemcilere güncelleme gönderilir.
- JAR kaynağı projeye dahildir; bu ortamda Gradle mevcut olmadığı için derlenmiş JAR oluşturulmamıştır.

## 4. Eski sistem temizliği

Görünümler ana akışından çıkarılanlar:

- Ely.by skin kaydı/yükleme ve `skin-prepare-ely-profile` yolu.
- Ely.by/LittleSkin'i Lamanor görünüm kimliği kabul etme.
- Global `active_skin.json` üzerinden tek skin'i farklı hesaplara aktarma.
- `usercache.json` içindeki tüm oyunculara aynı dokuyu kopyalama.
- CustomSkinLoader LocalSkin dosyasını merkezi ağ kaydı gibi kullanma.
- MineSkin hesabı, API anahtarı veya harici skin imzalatma kuyruğu.

Eski LocalSkin/Offline/Yggdrasil yardımcılarının bazıları kaynakta geriye dönük uyumluluk için kalır; Lamanor Skin Network'ün `Bu Görünümü Kullan` yolunda çağrılmaz. Genel Yggdrasil oyun girişi ayrı, isteğe bağlı eski bir hesap modu olarak kalır; Lamanor skin hesabı değildir.

## 5. Güvenlik ilkeleri

- Lamanor oturum tokenları Electron `safeStorage` ile şifrelenir.
- Microsoft parolası alınmaz; public-client OAuth tarayıcı akışı kullanılır.
- Minecraft access token yalnızca sunucu tarafı anlık profil doğrulaması için iletilir; kaydedilmez ve loglanmaz.
- Service-role key yalnızca Vercel ortamında kalır.
- Skin upload yalnızca bağlı Lamanor sahibi ve aynı anda doğrulanmış Minecraft UUID'si için yapılır.
- UUID sahipliği ve aktif skin seçimi PostgreSQL RPC ile atomik yönetilir.
- Paper Bridge offline-mode username fallback yapmaz.
- Public resolve yalnızca UUID alır; mutable kullanıcı adıyla kimlik doğrulamaz.
- PNG, texture URL, imzalı property, UUID ve model kontrolleri hem launcher hem API tarafında yapılır.

## 6. Görünürlük kapsamı ve sınırlamalar

- Tek oyunculu ve standart online-mode sunucular: Microsoft Minecraft Java hesabının resmî skin'i değiştiği için diğer launcher'lar da aynı profil skin'ini kullanır.
- LamanorSkinBridge kurulu Paper sunucusu: aktif imzalı kayıt oyuncu girişinde ve periyodik senkronla çevrimiçi oyunculara gönderilir.
- Üçüncü taraf sunucu kendi skin eklentisiyle başka skin dayatıyorsa, o sunucunun eklenti/cache ayarı ayrıca değiştirilmelidir.
- Offline-mode/AuthMe sunucuları bu sürümde desteklenmez; güvenilir kimlik doğrulaması olmadan kullanıcı adı UUID yerine kullanılamaz.
- Microsoft public-client Application ID ve Supabase/Vercel dağıtımı olmadan ağ canlı çalışmaz.

## 7. Yapılandırma ve test kapıları

`docs/LAMANOR_SKIN_NETWORK_DEPLOY_TR.md` dosyası Supabase SQL, Vercel Environment Variables, Microsoft public-client ID ve Paper Bridge kurulumunu açıklar. `src/remote-config.json` içindeki `skinNetworkApiUrl` ve `microsoftClientId` bilerek boş bırakılmıştır; gerçek kullanıcı hesabı/servis bilgisi olmadan sahte endpoint eklenmemiştir.

Bu çalışma alanında `npm run check:source`, `npm run check:skin-network` ve listelenen bağımsız skin testleri başarıyla çalıştırılmıştır. Tam `npm run check` bu ortamda `adm-zip` bağımlılığı bulunmadığı için tamamlanmamış; Paper JAR da Gradle bulunmadığı için derlenmemiştir. Supabase/Vercel deploy, gerçek Microsoft OAuth, iki gerçek hesaplı Minecraft testi ve Paper sunucu kabul testi henüz yapılmamıştır. PATCH39 geliştirme paketidir; `0.1.3` Stable yayını değildir.
