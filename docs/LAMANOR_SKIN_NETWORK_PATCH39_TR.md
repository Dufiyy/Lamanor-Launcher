> **ARŞİV —** Bu dosya PATCH39 davranışını kaydeder. PATCH46 ile Minecraft Services üzerinden skin bağlama/yayınlama akışı kaldırılmış, online-mode Paper bağlantı kodu ve MineSkin imzalı merkezi ağ getirilmiştir. Yeni kurulum için [`../PATCH46_CROSS_LAUNCHER_SKIN_NETWORK_TR.md`](../PATCH46_CROSS_LAUNCHER_SKIN_NETWORK_TR.md) kullan.

# PATCH39 — Lamanor Skin Network

## Amaç

PATCH39, Görünümler ekranındaki görünüm seçimini Lamanor hesabına ve doğrulanmış Minecraft Java UUID'sine bağlar. Ely.by/LittleSkin kaydı, MineSkin hesabı veya harici skin imzalama API anahtarı Lamanor Skin Network için gerekmez.

## Kullanıcı akışı

1. Oyuncu Görünümler bölümünde Lamanor hesabı oluşturur veya giriş yapar.
2. İlk skin yayınında kendi Minecraft Java hesabını Microsoft sistem tarayıcısı üzerinden bağlar. Lamanor, Minecraft Services profilinden gerçek Java UUID'sini doğrular.
3. Oyuncu skin seçip **Bu Görünümü Kullan** dediğinde launcher PNG'yi 64×64 ve 512 KiB sınırında doğrular.
4. Launcher seçilen skin'i doğrulanmış Minecraft Java profiline yükler ve Minecraft Services profilini yeniden okuyarak `ACTIVE` skin URL'si ile Classic/Slim modelini kontrol eder.
5. Launcher PNG, aynı Minecraft erişim jetonu ve beklenen aktif texture URL'siyle Lamanor API'ye yayın isteği gönderir. Minecraft jetonu yalnızca isteğin doğrulanması için kullanılır; Lamanor veritabanına yazılmaz.
6. API aynı Minecraft Services profilini sunucu tarafında tekrar doğrular. UUID, kullanıcı adı, aktif texture URL'si ve model birebir eşleşmelidir.
7. API, `sessionserver.mojang.com/session/minecraft/profile/{uuid}?unsigned=false` adresinden Session Server'ın imzalı `textures` property'sini alır. Oturum UUID'si, Base64 içindeki `profileId`, skin URL'si ve model doğrulanır.
8. API, imzalı texture URL'sinden PNG'yi redirect takip etmeden yeniden indirir; dosyanın 64×64 PNG ve 512 KiB sınırında olduğunu doğrular. Böylece bulut önizlemesi Minecraft profilinin gerçekten servis ettiği canonical PNG olur.
9. İmzalı `value` + `signature`, Supabase veritabanında skin kaydına yazılır. PostgreSQL RPC aynı Minecraft UUID için yalnızca bir aktif skin bırakır.
10. Lamanor hesabının bulut galerisi, yalnızca o hesaba ait hazır skin kayıtlarının public PNG URL'lerini döndürür; başka bir hesabın skin geçmişi listelenmez. Yeni bilgisayarda Görünümler galerisi bu kayıtları doğrulayarak içeri alır.
11. Paper sunucusunda LamanorSkinBridge kuruluysa oyuncu girişinde ve çevrimiçi senkron sırasında UUID üzerinden aktif kayıt okunur; Paper `PlayerProfile` bu imzalı property ile güncellenir.

## Skin'in her yerde görünmesi

- **Tek oyunculu ve standart online-mode sunucular:** Resmî Minecraft profil skin'i de güncellendiği için Minecraft'ın normal profil sistemi yeni görünümü kullanır.
- **Lamanor Skin Network kullanan Paper sunucuları:** LamanorSkinBridge, aktif imzalı texture property'sini oyuncuya uygular ve Paper bunu oyuncuyu gören istemcilere yeniden gönderir.
- **Rastgele üçüncü taraf sunucular:** Launcher o sunucunun yazılımını veya skin cache'ini yönetemez. Sunucu kendi skin eklentisiyle başka görünümü zorluyorsa o eklenti ayrıca düzenlenmelidir.
- **Offline-mode sunucular:** Bridge güvenli varsayılan olarak UUID-only lookup yapar ve username fallback kabul etmez. Bu nedenle offline-mode/AuthMe entegrasyonu bu sürümde desteklenmez.

## Kimlik ve veri modeli

- Lamanor hesabı: Supabase Auth e-posta/parola oturumu.
- Minecraft hesabı: Microsoft OAuth → Xbox/XSTS → Minecraft Services Java profili.
- Ana kimlik: Doğrulanmış Minecraft Java UUID. Kullanıcı adı yalnızca görüntüleme alanıdır.
- Bir Minecraft UUID yalnızca bir Lamanor hesabına bağlanabilir. PostgreSQL `link_lamanor_minecraft_account` RPC'si eşzamanlı sahiplik yarışını atomik olarak önler.
- Skin geçmişi `minecraft_account_id + SHA-256 + model` ile tutulur. Bir Minecraft hesabında tek aktif ve imzalı skin bulunabilir.
- Lamanor oturum jetonları launcher'da Electron `safeStorage` ile şifrelenir.
- Minecraft access token geçici profil doğrulama isteği için API'ye gönderilir; kaydedilmez ve loglanmaz.
- Bulut galeri resimleri public PNG varlıklarıdır; URL yalnızca Supabase `lamanor-skins` bucket'ındaki doğrulanmış sahiplik yolu üzerinden üretilir.

## Kullanımdan kaldırılan skin yolları

Skin Studio'nun ana görünüm uygulama akışından şu eski yollar çıkarılmıştır:

- Ely.by skin yükleme/hesap oluşturma butonları ve `skin-prepare-ely-profile` IPC'si.
- Ely.by/LittleSkin hesabını Lamanor skin kimliği kabul etme.
- Global `active_skin.json` veya `usercache.json` üzerinden skin'i başka oyunculara kopyalama.
- CustomSkinLoader LocalSkin dosyasını Lamanor Network'ün merkezi kaydı yerine kullanma.
- MineSkin kuyruğu veya MineSkin API key ile imzalama.

Genel Yggdrasil/authlib-injector oyun oturumu kodu, eski launcher hesap türleriyle geriye uyumluluk için ayrı ve isteğe bağlı kalır; Lamanor Skin Network hesabı veya skin yayınlama yolu değildir. Mojang public player lookup da yalnızca Mojang/Minecraft Services + Session Server kullanır; Ely skin sağlayıcısı içermez.

## Sunucu köprüsü

- Hedef: Paper 1.21.4 API, Java 21.
- API endpoint HTTPS olmalıdır: `https://<vercel-project>.vercel.app/api/skin-network`.
- Join'de UUID çözümleme ve çevrimiçi oyuncularda periyodik senkron yapılır.
- Paper PlayerProfile `textures` property'sine imzalı `value` ve `signature` konur; UUID değiştirilmez.
- API'de skin yoksa oyuncunun mevcut Mojang skin'i korunur.
- Bridge JAR kaynak olarak pakettedir; bu çalışma ortamında Gradle bulunmadığı için derlenmiş JAR teslim edilmemiştir.

## Henüz canlıya alınmamış gereksinimler

- Supabase projesi ve SQL şeması kurulmalı.
- `api/skin-network.js` Vercel Production'a deploy edilmeli.
- Vercel'e yalnızca `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` eklenmeli.
- `src/remote-config.json` içindeki `skinNetworkApiUrl`, gerçek Vercel endpoint'iyle doldurulmalı.
- Lamanor'a ait Microsoft public-client Application ID `microsoftClientId` alanına yerel olarak eklenmeli. Client secret kullanılmamalı.
- Paper sunucu için Bridge JAR Windows/Linux Java 21 + Gradle ortamında derlenip test sunucusuna kurulmalı.

## Sürüm ve doğrulama

Launcher paket sürümü `0.1.2` olarak korunur. PATCH39 geliştirme paketidir; GitHub Release, Stable `0.1.3`, Supabase veya Vercel deploy'u bu çalışma sırasında yapılmamıştır. Kaynak ve skin-network test komutlarının sonuçları `docs/TEST_STATUS_TR.md` dosyasında tutulur.
