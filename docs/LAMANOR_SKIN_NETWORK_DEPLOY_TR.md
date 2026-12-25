# PATCH49 UUID Skin Network — Vercel ve Supabase dağıtımı

Bu belge yalnızca UUID tabanlı, Lamanor hesabı gerektirmeyen Skin Network içindir. Eski e-posta/parola Lamanor hesap sistemi kaldırılmıştır.

## 1. Supabase

- Mevcut PATCH47 projesinde `guest_skin_devices`, `guest_skin_pair_codes`, `guest_skin_profiles` tabloları ve bunların RPC fonksiyonları kurulu olmalıdır.
- Yeni proje için `supabase/lamanor-skin-network-schema.sql` dosyasının tamamını çalıştır.
- Mevcut PATCH47 için tam şemayı tekrar çalıştırma; yedek al ve yalnız eksik PATCH47 UUID migration'ını uygula.
- Supabase Auth e-posta sağlayıcısı ve `SUPABASE_ANON_KEY` bu uygulama yolunda kullanılmaz.

## 2. Vercel

Vercel projesinin Root Directory alanı repository root olmalı. Ana Function:

```text
api/uuid-skin-network.js
```

Geriye uyumluluk dosyası `api/skin-network.js` aynı UUID-only handler'ı çağırır; eski signup/login API'si değildir.

Vercel Production Environment Variables:

```text
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
MINESKIN_API_KEY=<mineskin-api-key>
LAMANOR_BRIDGE_SHARED_SECRET=<64-hex-random-secret>
```

`SUPABASE_ANON_KEY`, `LAMANOR_PUBLIC_URL`, Supabase email SMTP veya `verify-email.html` gerekli değildir. Eski değişkenler başka bir projede de kullanılmıyorsa kaldırılabilir; kaldırmadan önce Vercel'de bağlı diğer fonksiyonları kontrol et.

Ortak secret üret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Bu değeri hem Vercel hem Paper Bridge'e gir. Secret'ı GitHub'a veya Launcher ZIP'ine koyma.

## 3. Deploy sonrası health kontrolü

Şu adresi aç:

```text
https://<vercel-domain>/api/uuid-skin-network
```

Şu alanları doğrula:

```json
{
  "ok": true,
  "service": "Lamanor UUID Skin Network",
  "version": 7,
  "accountRegistrationRequired": false,
  "supabaseAuthRequired": false
}
```

`supabaseConfigured:true`, `mineSkinSigningConfigured:true` ve `paperBridgeConfigured:true` beklenir. Bu değerlerden biri false ise ilgili Vercel environment variable eksiktir. Değişken ekledikten sonra Production redeploy gerekir.

Eski API URL'sindeki `auth.signup` ve `auth.login` istekleri artık 404 döndürür; hiçbir e-posta/parola oturumu açılmaz.

## 4. Launcher yapılandırması

`src/remote-config.json` içindeki herkese açık URL şu biçimde olmalı:

```json
"skinNetworkApiUrl": "https://<vercel-domain>/api/uuid-skin-network"
```

Launcher API URL doğrulaması yalnızca `/api/uuid-skin-network` yolunu kabul eder. Service Role, MineSkin veya Bridge secret'ı buraya yazma.

## 5. Yayınlama notu

ZIP'i yerel bilgisayara indirmek Vercel'i veya GitHub deposunu kendiliğinden güncellemez. PATCH49 kaynak kodunu bağlı GitHub branch'ine gönderip Vercel Production deploy etmelisin. Deploy tamamlanmadan çalışan eski API eski hesap akışını sunmaya devam edebilir.

## 6. PATCH49 skin yayınlama ön kontrolü

Launcher yayınlamadan önce Supabase tablosu, public `lamanor-skins` bucket, `image/png` / 512 KB ayarları ve MineSkin API key erişimini kontrol eder. Bu kontrollerden biri geçmezse skin yükleme başlamaz; hangi kontrolün başarısız olduğu ve düzeltme yolu ekranda gösterilir. Tam komut ve canlı API kontrolü: `docs/PATCH49_SKIN_PUBLISH_SETUP_TR.md`.
