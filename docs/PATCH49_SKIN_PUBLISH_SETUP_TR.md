# PATCH49 — Skin yayınlama kurulum ve canlı hata teşhis rehberi

Bu belge `[Object: Object]` hatasını gidermek için Launcher, Vercel ve Supabase sürümlerini aynı PATCH49 seviyesine getirir.

## A. Doğru sürüm kontrolü

- Launcher Skin Studio etiketi: `PATCH49`
- Launcher Ayarlar sürümü: `0.1.7`
- API Health sürümü: `7`
- API URL: `https://lamanor-skin-network.vercel.app/api/uuid-skin-network`

Bu üç sürüm işareti uyuşmuyorsa aynı PATCH kullanılmıyor demektir. ZIP indirmek eski Windows EXE'yi veya Vercel Production'ı otomatik güncellemez.

## B. Windows kaynak kurulumu

1. Eski Launcher'ı tamamen kapat. Minecraft dünyalarını ve `%APPDATA%\Lamanor Launcher` klasörünü silme.
2. PATCH49 ZIP'i `C:\Lamanor\PATCH49` klasörüne çıkar.
3. CMD aç:

```bat
cd /d C:\Lamanor\PATCH49
node --version
```

Node.js en az `v22.12.0` olmalı.

4. Bağımlılıkları yükle:

```bat
npm ci --include=dev --no-audit --no-fund
```

5. Skin testlerini çalıştır:

```bat
npm run check:skin-network
npm run check:source
```

6. Vercel Production sürümünü kontrol et:

```bat
npm run check:skin-network-production
```

Bu komut internet erişimi ister. İki endpoint'i denetler: yeni `/api/uuid-skin-network` ve eski URL alias'ı `/api/skin-network`.

7. Launcher'ı kaynak klasöründen başlat:

```bat
npm start
```

8. Windows Setup oluştur:

```bat
build.bat
```

Kurulum paketi `dist\Lamanor-Launcher-0.1.7-Setup.exe` olarak oluşturulmalıdır. Eski uygulamayı kaldırıp yeni Setup'ı kur. `%APPDATA%\Lamanor Launcher` veya Minecraft oyun klasörünü silme.

## C. GitHub ve Vercel dağıtımı

1. PATCH49 projesinin tamamını `Dufiyy/Lamanor-Launcher` deposunun `main` branch'ine aktar. Tek başına `index.html` veya tek bir API dosyası yükleme.
2. Gizli `.env` dosyalarını, Service Role key, MineSkin key, Bridge secret veya sertifika dosyalarını GitHub'a ekleme.
3. Vercel projesinin Root Directory alanı repo kökü olmalı.
4. Vercel'de `api/uuid-skin-network.js`, `api/skin-network.js`, `src/error-message.js` ve `vercel-skin-network/lib/core.js` deploy'a dahil olmalı.
5. Production Environment Variables:

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
MINESKIN_API_KEY
LAMANOR_BRIDGE_SHARED_SECRET
```

6. Değişken ekledikten sonra mutlaka yeni Production deployment / Redeploy yap.
7. Deployment `Ready` olunca health adresini aç:

```text
https://lamanor-skin-network.vercel.app/api/uuid-skin-network
```

Beklenen değer: `version: 7`, `accountRegistrationRequired: false`, `supabaseAuthRequired: false`.

## D. Supabase kontrolleri

Mevcut PATCH47/48 UUID ağı kuruluysa PATCH49 için yeni SQL migration gerekmez. Şunlar var olmalı:

- `guest_skin_devices`
- `guest_skin_pair_codes`
- `guest_skin_profiles`
- `create_guest_skin_pair_code`
- `consume_guest_skin_pair_code`
- `activate_guest_lamanor_skin`

Storage → Buckets → `lamanor-skins`:

- Public bucket açık olmalı.
- File size limit `524288` veya daha yüksek olmalı.
- Allowed MIME types listesinde `image/png` bulunmalı.

PATCH47 tabloları yoksa `supabase/patch47_uuid_only_skin_network.sql` dosyasını Supabase SQL Editor'de bir kez çalıştır. Zaten kuruluysa gereksiz yere tekrar çalıştırma.

## E. Vercel env değişkenlerini nerede bulacaksın?

- `SUPABASE_URL`: Supabase Project Settings → API → Project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase Project Settings → API → service_role secret. Yalnız Vercel'e koy; paylaşma.
- `MINESKIN_API_KEY`: MineSkin hesap panelinde oluşturulur: https://account.mineskin.org/keys. Yalnız Vercel'e koy; Launcher'a koyma.
- `LAMANOR_BRIDGE_SHARED_SECRET`: Senin oluşturduğun 32-byte rastgele hex değer. Hem Vercel hem Paper `config.yml` içinde aynı olmalı.

Ortak secret oluşturma:

```bat
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## F. Skin yayınlama işlemi

1. Launcher'da UUID eşleşmesinin `Bağlı` olduğunu doğrula.
2. Skin seç ve `UUID ağına yayınla` düğmesine bas.
3. Launcher önce Supabase tablolarını, Storage bucket'ı ve MineSkin erişimini kontrol eder.
4. Ön kontrol tamamsa skin PNG Supabase Storage'a yüklenir.
5. MineSkin'e multipart/form-data ile imzalama işi gönderilir.
6. İşlem tamamlandığında imzalı texture verisi UUID kaydına yazılır ve aktif edilir.
7. Aynı LamanorSkinBridge kurulu online-mode Paper sunucusundaki istemciler skin'i görür.

MineSkin V2 queue API, POST `/v2/queue`, `file`, `variant`, Bearer API key ve User-Agent kullanır. Job ID UUID biçiminde olmak zorunda değildir. Belgeler: https://docs.mineskin.org/docs/mineskin-api/queue-skin-generation/ ve https://docs.mineskin.org/docs/mineskin-api/list-queue-jobs/.

## G. PATCH49 hata kodlarını yorumlama

| Ekrandaki stage / code | Anlamı | Yapılacak işlem |
|---|---|---|
| `device-authentication` / `UUID_DEVICE_NOT_PAIRED` | Bu cihaz Minecraft UUID ile eşleştirilmemiş | Yeni tek kullanımlık kod oluştur; online-mode Paper sunucusunda `/lamanorskin link KOD` yaz. |
| `png-validation` | PNG geçersiz, 64×64 değil veya 512 KB üzerinde | 64×64 PNG seç; Skin Studio modelini doğru seç. |
| `existing-skin-lookup` / `database` | Supabase tablo/alan erişimi başarısız | `guest_skin_profiles` şemasını, service role key'i ve deployment loglarını kontrol et. |
| `rate-limit` / `SKIN_PUBLISH_RATE_LIMITED` | Yayın aralığı çok kısa | Birkaç saniye bekleyip tekrar dene. |
| `storage-upload` / `SKIN_STORAGE_UPLOAD_FAILED` | PNG Storage'a yazılamadı | `lamanor-skins` bucket var mı, public mi, 512 KB ve `image/png` izni var mı kontrol et. |
| `mineskin-config` / `MINESKIN_NOT_CONFIGURED` | MineSkin anahtarı Vercel'de yok | `MINESKIN_API_KEY` ekle ve Production redeploy yap. |
| `mineskin-signing` / `MINESKIN_API_KEY_REJECTED` | MineSkin API anahtarı kabul edilmedi | Anahtarı MineSkin panelinden yenile, Vercel'e kaydet ve redeploy yap. |
| `mineskin-signing` / `MINESKIN_RATE_LIMITED` | MineSkin hız sınırı | `Retry-After` süresini bekle ve tekrar dene. |
| `database-save` | İmzalama işi açıldı ama UUID skin satırı yazılamadı | Supabase `guest_skin_profiles` alanlarını ve service role erişimini kontrol et. |
| `activate-skin` / `activate-existing-skin` | İmzalı kayıt var ama aktif edilemedi | `activate_guest_lamanor_skin` RPC fonksiyonunu ve SQL migration'ını kontrol et. |
| `network-request` / `SKIN_NETWORK_REQUEST_FAILED` | Launcher API'ye erişemedi | İnternet, DNS, Vercel domain ve güvenlik duvarını kontrol et. |

## H. Log ve ekran çıktısı paylaşma

Bir hata hâlâ olursa şu üç bilgiyi gönder:

1. Launcher'da gösterilen tam hata metni. Artık kod/aşama/HTTP durumu görünmelidir.
2. `npm run check:skin-network-production` komutunun çıktısı.
3. Vercel → Project → Logs bölümündeki aynı dakikaya ait kırmızı Function hatası.

**Gizli değerleri maskele:** Service Role key, MineSkin key, Bridge secret, device token, e-posta veya kişisel erişim tokenı göndermemelisin.

## I. Bu paketle doğrulanan ve henüz doğrulanmayanlar

Yerel testlerle doğrulananlar: API publish akışı, Supabase Storage mock upload, MineSkin imzalı yanıt parse etme, UUID satırı yazma/aktif etme, başarısız satırı tekrar kullanma, nested object hata biçimlendirme, preflight ve kaynak sözleşmesi.

Henüz bu ortamda doğrulanmayanlar: gerçek Vercel Production deployment, gerçek Supabase anahtarlarıyla Storage upload, gerçek MineSkin API key ile skin üretimi, Paper üzerinde gerçek oyuncu bağlantısı, iki farklı launcher arasında canlı skin görüntüleme ve Windows Setup `.exe` üretimi.
