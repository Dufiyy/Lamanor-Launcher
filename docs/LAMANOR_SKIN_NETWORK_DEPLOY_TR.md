# Lamanor Skin Network — ilk sunucu kurulumu

Bu kurulum bir kez yapılır. Gerçek Supabase/Vercel endpoint'i dağıtılmadan launcher'daki merkezi skin paneli canlıya bağlanmaz.

## 1. Supabase projesi oluştur

1. Lamanor ekibinin kontrolünde yeni bir Supabase projesi oluştur.
2. SQL Editor'ü aç.
3. `supabase/lamanor-skin-network-schema.sql` dosyasının tamamını çalıştır.
4. Authentication → Providers → Email bölümünde e-posta/parola sağlayıcısını etkin tut.
5. Üretimde e-posta doğrulamasını açık tut; Site URL ve Redirect URL alanlarına kontrolündeki gerçek web alan adını ekle.
6. Project Settings → API bölümünden Project URL, anon/public key ve service_role key değerlerini al.

Şema `lamanor-skins` adlı public-read PNG bucket'ını oluşturur. Skin görselleri herkese açık görünüm varlıklarıdır. Hesap tablolarına anon/authenticated doğrudan yazma politikası eklenmez; bütün yazma işlemleri Vercel API üzerinden yapılır.

## 2. Vercel API dağıtımı

1. Lamanor kaynak deposunu kontrolündeki Vercel hesabına bağla.
2. Root Directory olarak repository root'u seç. `api/skin-network.js` Vercel Function olarak algılanır.
3. `.env.skin-network.example` dosyasındaki üç değişkeni Vercel Project → Settings → Environment Variables alanına ekle:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Production deploy yap.
5. `https://<senin-vercel-projen>.vercel.app/api/skin-network` adresini aç. `service: Lamanor Skin Network` yanıtı beklenir.
6. `GET /api/skin-network?action=skin.resolve&uuid=<online-mode-java-uuid>` bulunmayan skin için `found:false` döndürmelidir.

**MineSkin veya Ely.by API anahtarı yoktur.** Skin imzası, oyuncunun gerçek Minecraft profiline resmî yükleme yapıldıktan sonra Mojang Session Server'dan (`unsigned=false`) okunur. Service-role key yalnızca Vercel Environment Variables içinde kalır.

## 3. Launcher endpoint ayarı

`src/remote-config.json` içinde yalnızca herkese açık endpoint adresini ayarla:

```json
"skinNetworkApiUrl": "https://<senin-vercel-projen>.vercel.app/api/skin-network"
```

Bu adres gizli anahtar değildir. Şu an kaynak dosyada boş bırakılmıştır; gerçek deploy olmadan sahte URL kullanılmaz.

## 4. Microsoft Minecraft Java bağlantısı

1. [Microsoft Entra yönetim merkezinde](https://entra.microsoft.com/) Lamanor için public-client masaüstü uygulama kaydı oluştur.
2. Mobile and desktop applications platformuna `http://localhost` redirect URI'sini ekle.
3. Public client flow ayarını etkinleştir.
4. Application (client) ID değerini `src/remote-config.json` içindeki `microsoftClientId` alanına yerel olarak yaz.
5. `client secret` oluşturup masaüstü uygulamasına veya kaynak deposuna koyma.

Microsoft parolasını, OTP'yi, access token'ı veya refresh token'ı sohbet, log ya da ekran görüntüsüyle paylaşma.

## 5. Paper Sunucu Köprüsü

1. Paper 1.21.4 ve Java 21 test sunucusunun yedeğini al.
2. `server-plugin/lamanor-skin-bridge` klasöründe Windows'ta `build.bat`, Linux/macOS'ta `./build.sh` çalıştır.
3. Oluşan `build/libs/lamanor-skin-bridge-1.0.0.jar` dosyasını Paper `plugins/` klasörüne koy.
4. Sunucuyu başlatıp kapat; oluşan `plugins/LamanorSkinBridge/config.yml` dosyasındaki `apiEndpoint` değerini gerçek Vercel URL'siyle doldur.
5. Sunucuyu yeniden başlat ve konsoldaki etkinleştirme mesajını doğrula.
6. Önce iki online-mode Java hesabıyla test et. Bir hesap skin seçtiğinde ikinci hesap ve başka launcher kullanan istemci yeni görünümü görmelidir.

Bridge yalnızca doğrulanmış online-mode UUID'leri için çözümleme yapar. Offline-mode kullanıcı adı fallback'i yoktur.

## 6. Yayın öncesi kabul testi

1. İki ayrı Lamanor hesabı oluştur.
2. Dufiy1 ve Dufiy2 adlı iki ayrı Minecraft Java hesabını bağla.
3. Her hesapta farklı skin yayınla.
4. Birbirleriyle aynı Paper test sunucusuna gir; iki tarafın da karşı oyuncunun doğru görünümünü gördüğünü kontrol et.
5. Dufiy1'i farklı launcher ile aynı Microsoft/Minecraft hesabıyla bağla ve yeniden gir; resmî profil skin'inin değiştiğini doğrula.
6. Standart başka bir online-mode sunucuda da Microsoft profil skin'ini kontrol et.
7. Bir skin seçimini değiştir; Paper köprüsünün çevrimiçi profili yenilediğini doğrula.

Gerçek Supabase/Vercel deploy, Microsoft Client ID ve Paper JAR kurulumu yapılmadan canlı skin paylaşımı çalışmaz. Bu dosyadaki adımlar kaynak paketiyle birlikte kullanıcı tarafından kendi altyapısında tamamlanmalıdır.

## PATCH41 — Lamanor e-posta doğrulama yönlendirmesi

1. Vercel Production Environment Variables'a `LAMANOR_PUBLIC_URL=https://lamanor-skin-network.vercel.app` ekle (kendi gerçek production domain'ini kullan).
2. Supabase Authentication → URL Configuration → Site URL değerini aynı domain'in kök adresi yap.
3. Redirect URLs listesine `https://lamanor-skin-network.vercel.app/verify-email.html` ekle.
4. Vercel'e `api/skin-network.js`, `verify-email.html` ve `vercel.json` içeren PATCH41 kaynaklarını deploy et.
5. Supabase Confirm signup şablonunda `{{ .ConfirmationURL }}` kullan. Örnek tasarım `docs/email-templates/CONFIRM_SIGNUP_TR.html` dosyasındadır.
6. Gönderen adı/adresi için Supabase Authentication → SMTP Settings altında kendi doğrulanmış alan adının SMTP bilgisini tanımla. Ayrıntı: `docs/PATCH41_AUTH_EMAIL_SETUP_TR.md`.
