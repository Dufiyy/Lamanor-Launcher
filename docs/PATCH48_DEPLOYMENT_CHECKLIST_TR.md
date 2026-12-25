# PATCH48 — Eski Lamanor hesabı ekranını kesin olarak kaldırma ve canlıya geçiş kontrol listesi

Bu belge, kaynak koddaki düzeltmenin kullanıcının bilgisayarına ve Vercel Production servisine gerçekten ulaşmasını doğrular. **ZIP indirmek, eski EXE'yi veya Vercel API'yi kendiliğinden güncellemez.** Üç ayrı bileşen güncel olmalıdır: GitHub kaynak deposu, Vercel Production API ve Windows Launcher kurulumu.

## 1. PATCH48 doğru dosya mı? (Windows üzerinde)

1. PATCH48 ZIP dosyasını yeni bir klasöre çıkar: `C:\Lamanor\PATCH48`.
2. Eski Launcher'ı kapat; Görev Yöneticisi'nde `Lamanor Launcher.exe` süreci kalmadığını doğrula.
3. CMD aç ve `cd /d C:\Lamanor\PATCH48` komutunu çalıştır.
4. `node --version` en az `v22.12.0` göstermeli.
5. `npm ci --include=dev --no-audit --no-fund` ile bağımlılıkları kur.
6. `npm run check:uuid-skin-network`, `npm run check:skin-network` ve `npm run check:source` çalıştır.
7. `npm start` ile bu klasördeki uygulamayı aç.
8. Görünümler başlığında `PATCH48`, Ayarlar altındaki sürüm numarasında `0.1.6` görülmeli. Bu iki işaret yoksa doğru yeni kaynak/uygulama çalışmıyor.

## 2. Canlı Vercel API'yi tarayıcıdan doğrula

Yeni endpoint:

`https://lamanor-skin-network.vercel.app/api/uuid-skin-network`

Beklenen JSON'da şu değerler olmalı:

```json
{
  "ok": true,
  "service": "Lamanor UUID Skin Network",
  "version": 6,
  "accountRegistrationRequired": false,
  "supabaseAuthRequired": false
}
```

Aynı origin'deki eski yol da:

`https://lamanor-skin-network.vercel.app/api/skin-network`

aynı servisi ve aynı API sürümünü döndürmelidir. Bu URL hâlâ signup/login veya `emailConfirmationConfigured` gibi eski auth alanları döndürüyorsa Vercel Production henüz PATCH48 kodunu çalıştırmıyordur.

## 3. Canlı API kontrolünü bilgisayardan çalıştır

PATCH48 klasöründe:

```bat
npm run check:skin-network-production
```

Bu komut yeni UUID endpoint'ini ve eski URL takma adını internet üzerinden sorgular. İkisi de API v6 ve `accountRegistrationRequired:false` / `supabaseAuthRequired:false` döndürmelidir. Çıktıda Supabase, MineSkin veya Paper Bridge ayarları uyarı verirse Vercel Environment Variables eksiktir.

## 4. GitHub deposunu güncelleme

1. GitHub bağlantısını kullanarak doğru `Dufiyy/Lamanor-Launcher` deposunu aç.
2. PATCH48 kaynak paketinin tamamını repository root'a yerleştir; yalnızca `index.html` dosyasını yükleme.
3. `main.js`, `preload.js`, `index.html`, `src/uuid-skin-network.js`, `api/uuid-skin-network.js`, `api/skin-network.js`, `vercel-skin-network/lib/core.js` ve SQL dosyaları aynı commit içinde olmalı.
4. `.env`, `release-config.json`, PFX/P12 sertifikaları, Service Role Key, MineSkin key veya Bridge secret'ı GitHub'a asla yükleme.
5. `main` dalına commit/push yap. CI'da `npm ci` ve `npm run check` başarılı olmalı.

## 5. Vercel Production ayarları

Vercel Project → Settings → General alanında Root Directory repository root (`.`) olmalı; `vercel-skin-network` alt klasörünü root seçme. Fonksiyonlar repository kökündeki `api/` dizininden bulunmalıdır.

Production Environment Variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MINESKIN_API_KEY`
- `LAMANOR_BRIDGE_SHARED_SECRET`

Bunlar yalnızca Vercel sunucu ortamına eklenir. Launcher kaynak koduna, `src/remote-config.json` dosyasına veya Paper `config.yml` içine Service Role/MineSkin anahtarı koyma. `LAMANOR_BRIDGE_SHARED_SECRET` yalnızca Vercel ve Paper eklentisi arasında paylaşılır.

`main` dalına yeni commit geldikten sonra Vercel → Deployments bölümünden yeni Production deployment'ın `Ready` olduğunu doğrula. Environment Variable eklediysen **Redeploy** et; eski deployment'ın environment'ı kendiliğinden yenilenmez.

## 6. Supabase

PATCH47 UUID-only migration'ı zaten uygulandıysa tekrar çalıştırma. `guest_skin_devices`, `guest_skin_pair_codes`, `guest_skin_profiles` tabloları ve `consume_guest_skin_pair_code` RPC fonksiyonunun varlığını kontrol et. Yeni Supabase projesiyse `supabase/lamanor-skin-network-schema.sql` dosyasını bir kez çalıştır. Eski email auth tablolarını veri kaybı riski nedeniyle otomatik silme; PATCH48 runtime bunları çağırmaz.

## 7. Yeni Windows Setup oluşturma ve kurma

Bağımlılıklar ve testler başarılı olduğunda:

```bat
build.bat
```

`dist\Lamanor-Launcher-0.1.6-Setup.exe` dosyasını oluşturur. (Build betiği önce bağımlılıkları kurar, kaynak kontrollerini çalıştırır ve `src\icon.png` dosyasından `src\icon.ico` üretir.) Eski Launcher programını Windows Ayarlar → Uygulamalar'dan kaldırıp yeni Setup'ı çalıştır. **`%APPDATA%\Lamanor Launcher` veya Minecraft `.minecraft` klasörünü silme.** Bunlar günlükler, güvenli cihaz anahtarı ve oyun dosyalarını içerebilir.

Kurulumdan sonra Launcher'ı aç. Görünümler ekranında `PATCH48` yazmalı. Eski e-posta/parola kayıt alanı görünmemeli. Yalnızca UUID kod oluşturma, eşleştirme durumu ve skin yayınlama alanları bulunmalı.

## 8. Hata ayırma tablosu

| Belirti | Muhtemel neden | Yapılacak işlem |
|---|---|---|
| Görünümler ekranında “Lamanor hesabı gerekli” yazıyor | Eski EXE/ASAR çalışıyor | PATCH48 Setup'ı kur; Görev Yöneticisi'nden eski sürecin kapandığını doğrula. |
| Yeni Launcher'da PATCH48 görünür ama API 404 | Vercel yanlış root/branch veya deploy edilmemiş | Repository root'u düzelt, `api/uuid-skin-network.js` dosyasını kontrol et, Production redeploy yap. |
| API health `version` 6'dan küçük veya auth flag true | Vercel eski backend kodunu sunuyor | GitHub commit ve Production deployment commit SHA'sini eşleştir. |
| Health doğru ama `supabaseConfigured:false` | Vercel'de sunucu değişkenleri eksik | `SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` ekle, redeploy. |
| Health doğru ama MineSkin false | İmza anahtarı yok/yanlış | `MINESKIN_API_KEY` ekle ve redeploy. |
| Health doğru ama Paper Bridge false | Ortak gizli anahtar eksik/uyuşmuyor | Vercel ve Paper config'teki 64 hex secret aynı olmalı. |
| Kod oluşuyor ama sunucuda eşleşmiyor | Paper eklentisi eski/yanlış endpoint veya sunucu offline-mode | PATCH48 eklentisini `/api/uuid-skin-network` ile kur; `online-mode=true` kullan. |

## 9. Önemli sınır

PATCH48 Lamanor e-posta/parola hesabını kaldırır; normal Minecraft Java oyunu için Microsoft hesabı gereksinimini kaldırmaz. Kullanıcı online-mode Minecraft sunucusuna gerçek Minecraft oturumuyla bağlanmalıdır. Cross-launcher görünürlüğü aynı LamanorSkinBridge kurulu Paper sunucusunda geçerlidir.
