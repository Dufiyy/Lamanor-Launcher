# Lamanor Launcher PATCH49 — Skin yayınlama hatası ve `[Object: Object]` düzeltmesi

**Launcher sürümü:** `0.1.7`  
**UUID Skin Network API sürümü:** `7`  
**Hedef:** Skin yayınlama başarısız olduğunda gerçek hatayı göstermeye ve yayınlama hattını ön kontrolden geçirerek güvenilir hâle getirmeye yönelik düzeltme.

## 1. Önceki hatanın anlamı

`Görünüm yayınlanamadı [Object: Object]` ifadesi tek başına Supabase, MineSkin veya PNG kaynaklı hatayı göstermez. Bu ifade, hata olarak dönen JavaScript nesnesinin metin gibi ekrana yazdırıldığını gösterir. Bu nedenle kullanıcı hangi aşamanın başarısız olduğunu göremiyordu.

PATCH49, nesne biçimindeki hata yanıtlarını güvenli şekilde ayrıştırır. Hata metni bulunmuyorsa kod, HTTP durumu, aşama ve JSON ayrıntısı kullanılır. `[object Object]` veya `[Object: Object]` hata metni kullanıcıya gösterilmez.

## 2. Gerçek yayınlama hattında yapılan düzeltmeler

### 2.1 Ön yayın kontrolü

`POST guest.skin.preflight` şu kontrolleri yapar:

1. `guest_skin_profiles` tablosu ve yayınlama sırasında kullanılan sütunlar erişilebilir mi?
2. `lamanor-skins` Storage bucket mevcut mu?
3. Bucket public mi?
4. Bucket en az 512 KB PNG yüklemeye izin veriyor mu?
5. `image/png` MIME türü izinli mi?
6. Vercel'de `MINESKIN_API_KEY` var mı ve MineSkin V2 queue API'si bu anahtarı kabul ediyor mu?

Ön kontrol başarısızsa yayınlama başlatılmaz. API, başarısız kontrolün `id`, `code`, `status`, `message` ve düzeltme önerisini döndürür.

### 2.2 Tekrarlanan skin yayınlama

Veritabanında `(minecraft_uuid, skin_hash, model)` benzersiz indeksi bulunur. Önceki denemede aynı skin için `failed`, `processing` veya pasif `ready` kayıt varsa yeniden INSERT yapmak benzersiz indeks hatasına neden olabilirdi.

PATCH49:

- Aynı skin zaten `ready` ise yeni kayıt oluşturmaz; mevcut skin'i tekrar etkinleştirir.
- Aynı skin `processing` ve geçerli MineSkin iş kimliğine sahipse yeni kuyruk işi oluşturmaz; mevcut işlemi döndürür.
- Aynı skin önceki denemede `failed` kaldıysa yeni MineSkin işi oluşturur ve aynı UUID/hash/model satırını PATCH eder.
- Yeni skin için yalnızca yeni satır oluşturur.

Bu sayede kullanıcı aynı görünümü tekrar yayınladığında gereksiz duplicate-row hatası almaz.

### 2.3 Hata ayrıntısı

Her hata `code`, `status` ve `stage` ile döndürülür. Örnek aşamalar:

- `device-authentication`
- `png-validation`
- `existing-skin-lookup`
- `rate-limit`
- `configuration`
- `storage-upload`
- `mineskin-config`
- `mineskin-submit`
- `mineskin-signing`
- `database-save`
- `activate-skin`

Renderer ve Electron main process aynı hata biçimini korur. Nesne doğrudan `toast()` içine gönderilmez.

## 3. Değiştirilen dosyalar

| Dosya | İşlem |
|---|---|
| `src/error-message.js` | Hata nesnelerini güvenli metne dönüştüren ortak yardımcı; `[Object: Object]` filtreleme |
| `src/uuid-skin-network.js` | API hata ayrıştırması, ağ hatası kodu/aşaması ve preflight çağrısı |
| `api/uuid-skin-network.js` | Supabase / Storage / MineSkin hata ayrıntısı, ön kontrol, retry-safe skin yayınlama |
| `main.js` | IPC hata sonuçlarında code/status/stage değerlerini koruma |
| `preload.js` | UUID Skin Network preflight/publish/job status köprüleri |
| `index.html` | Skin Studio yayınlama akışında anlaşılır hata ve aşama gösterimi |
| `tools/test-uuid-only-skin-network-api.js` | Tam publish akışı, Storage hatası, MineSkin hatası, failed-row retry ve duplicate testleri |
| `tools/test-uuid-only-skin-network.js` | Hata nesnesi filtreleme, cihaz eşleştirme ve preflight regresyon testleri |
| `tools/test-skin-network-contract.js` | Hata/preflight/endpoint sözleşmesi |
| `tools/check-project.js` | `0.1.7` ve PATCH49 kaynak denetimi |
| `tools/check-skin-network-production.js` | API v7 ve dağıtım bayraklarını kontrol etme |

## 4. Vercel Production ortam değişkenleri

Vercel → Project → Settings → Environment Variables → **Production** bölümünde:

```text
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
MINESKIN_API_KEY=<mineskin-api-key>
LAMANOR_BRIDGE_SHARED_SECRET=<64-hex-random-secret>
```

Bu değerler yalnızca Vercel sunucusunda bulunur. `SUPABASE_SERVICE_ROLE_KEY`, `MINESKIN_API_KEY` ve Bridge secret GitHub'a, Launcher kaynak koduna, `remote-config.json` içine veya oyuncunun bilgisayarına konmaz.

MineSkin V2 queue API, `POST https://api.mineskin.org/v2/queue` adresini, `multipart/form-data` içindeki `file` PNG alanını, `variant` değerini, Bearer API anahtarını ve özel `User-Agent` başlığını kullanır. PATCH49 bu sunucu tarafı sözleşmeyi korur. Kaynak: https://docs.mineskin.org/docs/mineskin-api/queue-skin-generation/ ve https://docs.mineskin.org/docs/mineskin-api/list-queue-jobs/.

## 5. Supabase

Mevcut PATCH47/48 UUID Skin Network tabloları zaten kuruluysa PATCH49 için yeni bir tablo migration'ı gerekmez. PATCH49 yayınlama kodu var olan `guest_skin_profiles` satırlarını tekrar kullanır.

Mevcut projede aşağıdakilerin varlığını doğrula:

- `guest_skin_devices`
- `guest_skin_pair_codes`
- `guest_skin_profiles`
- `create_guest_skin_pair_code`
- `consume_guest_skin_pair_code`
- `activate_guest_lamanor_skin`
- Storage bucket: `lamanor-skins`

`lamanor-skins` bucket ayarları:

- Public: `true`
- File size limit: en az `524288` byte
- Allowed MIME types: `image/png`

PATCH47 migration'ı hiç uygulanmadıysa önce `supabase/patch47_uuid_only_skin_network.sql` dosyasını bir kez çalıştır. Çalışmış bir migration'ı tekrar tekrar uygulama.

## 6. Güncelleme / deploy sırası

1. Bu PATCH49 kaynak ZIP'ini indir ve yeni bir klasöre çıkar.
2. `npm ci --include=dev --no-audit --no-fund` çalıştır.
3. `npm run check:skin-network` çalıştır.
4. `npm run check:source` çalıştır.
5. PATCH49 kaynaklarını GitHub deposunun `main` branch'ine aktar.
6. Vercel Root Directory'nin repo kökü olduğunu doğrula; `api/uuid-skin-network.js` dosyası deploy paketine dahil olmalı.
7. Vercel Production Environment Variables değerlerini ekle/doğrula.
8. Vercel'de yeni Production deployment'ı başlat ve `Ready` olmasını bekle.
9. Aşağıdaki health adresini aç ve `version: 7` olduğunu doğrula.
10. Yeni Windows Setup'ı `build.bat` ile üretip kur.
11. Görünümler başlığında `PATCH49`, Ayarlar sürümünde `0.1.7` olduğunu kontrol et.

Health endpoint:

```text
https://lamanor-skin-network.vercel.app/api/uuid-skin-network
```

Beklenen önemli alanlar:

```json
{
  "ok": true,
  "service": "Lamanor UUID Skin Network",
  "version": 7,
  "accountRegistrationRequired": false,
  "supabaseAuthRequired": false
}
```

Production kontrolü:

```bat
npm run check:skin-network-production
```

## 7. Oyuncunun son kullanımı

1. PATCH49 Launcher'ı aç.
2. Görünümler bölümünde UUID eşleştirme durumunun bağlı olduğunu doğrula.
3. İstediğin görünümü seç.
4. `UUID ağına yayınla` düğmesine bas.
5. Ön kontrol otomatik çalışır.
6. Ön kontrol hazırsa PNG Supabase Storage'a yazılır, MineSkin'e imzalama isteği gönderilir, imzalı texture UUID kaydına yazılır ve aktif edilir.
7. Aynı Paper Bridge kurulu online-mode sunucusundaki diğer launcher istemcileri skin'i görür.

## 8. Testler ve doğrulanmamış alanlar

PATCH49 kaynak paketinde çalıştırılan hedefli testler:

```bat
node tools/test-skin-network-core.js
node tools/test-skin-network-contract.js
node tools/test-uuid-only-skin-network.js
node tools/test-uuid-only-skin-network-api.js
npm run check:skin-network
npm run check:source
```

Bu testler yerel/mocked Supabase, MineSkin ve Paper API yanıtlarıyla çalışır. Gerçek Vercel, Supabase, MineSkin anahtarı ve Paper sunucusuna canlı publish testi değildir.

Bu çalışma ortamında Production Vercel'e deploy yapılmadı, kullanıcının Supabase/MineSkin anahtarları bulunmuyor ve Windows Setup `.exe` oluşturulmadı. Bu nedenle Production'da yayınlamanın başarılı olduğu iddia edilmez. PATCH49 kodu ve yerel regresyon testleri hazırdır; canlı servis ayarları ve deployment adımları proje sahibince tamamlanmalıdır.
