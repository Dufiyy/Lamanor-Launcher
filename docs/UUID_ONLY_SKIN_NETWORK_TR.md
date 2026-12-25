# PATCH49 — UUID Skin Network ve güvenilir skin yayınlama

Bu sürümde Lamanor e-posta/parola hesabı, signup, login, e-posta doğrulaması ve kullanıcı oturum tokenı skin paylaşım yolundan tamamen çıkarılmıştır. Skin kimliği Minecraft Java UUID'sidir. UUID sahipliği, aynı cihazda oluşturulan 10 dakikalık tek kullanımlık kodun online-mode Paper sunucusunda tüketilmesiyle kanıtlanır.

## 1. PATCH46/PATCH47 kurulumundan yükseltme

1. Önce mevcut Vercel projesini ve Supabase veritabanını yedekle.
2. `supabase/patch47_uuid_only_skin_network.sql` zaten uygulanmışsa tekrar çalıştırma. Yeni UUID tablo/RPC nesneleri mevcut olmalıdır.
3. Vercel'e PATCH49 deposunu deploy et. Ana API dosyası `api/uuid-skin-network.js` dosyasıdır. Eski `/api/skin-network` URL'si yalnızca UUID-only API'ye yönlendiren geriye uyumluluk alias'ıdır.
4. Vercel Environment Variables içinde yalnızca şu değerleri tut:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `MINESKIN_API_KEY`
   - `LAMANOR_BRIDGE_SHARED_SECRET`
5. `SUPABASE_ANON_KEY` ve `LAMANOR_PUBLIC_URL` bu akış için gerekmez. Artık kullanılmıyorlarsa Vercel'den kaldırabilirsin. Önce Vercel loglarında başka bir uygulamanın bunlara bağlı olmadığını kontrol et.
6. Deploy tamamlandıktan sonra `https://<vercel-domain>/api/uuid-skin-network` adresini aç. JSON'da `version:7`, `accountRegistrationRequired:false` ve `supabaseAuthRequired:false` görmelisin.
7. Paper eklentisini yeni route ile yeniden derle/kur. `config.yml` içindeki `apiEndpoint` `/api/uuid-skin-network` ile bitmeli.
8. Launcher PATCH49'i kaynak kodundan yeniden derle ve kur. Eski EXE'yi çalıştırmaya devam edersen eski e-posta/parola ekranını görebilirsin.

## 1A. Çalışan Production API'yi doğrula

Bağımlılıkları yükledikten ve internet bağlantısı varken Windows CMD'de `npm run check:skin-network-production` komutunu çalıştır. Bu komut hem yeni `/api/uuid-skin-network` hem eski `/api/skin-network` adresinin API v7 ve `accountRegistrationRequired:false` döndürdüğünü denetler. Eski yanıt görürsen Vercel Production henüz PATCH49 değildir.

## 2. Yeni Supabase projesi

Yeni proje için `supabase/lamanor-skin-network-schema.sql` dosyasının tamamını bir kez çalıştır. Var olan PATCH47 projesinde temel şemayı tekrar çalıştırma; mevcut UUID tabloları korunmalıdır. Supabase Auth veya anon key gerekmez. API yazma işlemlerini yalnızca sunucu tarafında Service Role anahtarıyla yapar.

## 3. Vercel ayarları

`.env.skin-network.example` yalnızca dört sunucu değişkenini listeler. `SUPABASE_SERVICE_ROLE_KEY`, `MINESKIN_API_KEY` ve `LAMANOR_BRIDGE_SHARED_SECRET` kaynak koda, Launcher ayarına veya kullanıcı bilgisayarına konmaz.

Paper ve Vercel için tek bir ortak secret üret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Aynı değeri Vercel `LAMANOR_BRIDGE_SHARED_SECRET` ve Paper `bridgeSecret` alanlarında kullan.

## 4. Paper eklentisi

- Paper 1.21.4
- Java 21
- Gradle 8.10.2 veya uyumlu daha yeni Gradle 8.x
- `online-mode=true`

`server-plugin/lamanor-skin-bridge` altında Windows'ta `build.bat`, Linux/macOS'ta `./build.sh` çalıştır. Oluşan `build/libs/lamanor-skin-bridge-1.0.0.jar` dosyasını `plugins/` altına kopyala. `plugins/LamanorSkinBridge/config.yml` içinde:

```yaml
apiEndpoint: 'https://<vercel-domain>/api/uuid-skin-network'
bridgeSecret: '<VERCEL ile aynı ortak secret>'
requestTimeoutMillis: 8000
cacheSeconds: 10
syncOnlinePlayersSeconds: 10
```

Sunucuyu yeniden başlat. Offline-mode sunucular kimlik doğrulama için desteklenmez.

## 5. Oyuncu kullanımı

1. Launcher Görünümler ekranında tek kullanımlık UUID kodu oluşturur.
2. Oyuncu kendi Minecraft Java hesabıyla online-mode Paper sunucusuna girer.
3. Oyunda `/lamanorskin link KOD` yazar.
4. Sunucu gerçek `Player#getUniqueId()` ve `Player#getName()` değerlerini ortak anahtarla API'ye iletir.
5. Launcher eşleştirme durumunu algılar; oyuncu görünümü seçip UUID ağına yayınlar.

Oyuncunun Lamanor hesabı, e-posta adresi, parolası veya Supabase oturumu yoktur. Yalnızca Minecraft hesabıyla hedef sunucuya normal giriş yapması gerekir.

## 6. Cross-launcher sınırı

Aynı LamanorSkinBridge kurulu Paper sunucusundaki Vanilla, Lamanor, Prism, Fabric ve Forge istemcileri imzalı `textures` profiliyle görünümü görür; istemcilerde mod gerekmez. Bridge bulunmayan başka sunucularda otomatik cross-launcher görüntüleme garanti edilemez. Oralar için Minecraft hesabının resmî profil skin'ini değiştirmek gerekir.

## 7. PATCH49 doğrulaması

`npm run check:uuid-skin-network`, `npm run check:skin-network`, `npm run check:source` çalıştır. Vercel health JSON'ında `accountRegistrationRequired:false` olmalı. Ağda eski signup/login action'ları 404 ve `accountRequired:false` döndürür; eski e-posta/parola sistemine düşmez.

## 8. Görünüm yayınlama ön kontrolü ve hata teşhisi (PATCH49)

Skin yayınlama başlamadan önce API Supabase `guest_skin_profiles` tablosunun alanlarını, `lamanor-skins` Storage bucket'ının public olmasını, 512 KB dosya sınırını, `image/png` MIME türünü ve MineSkin `/v2/queue` erişimini kontrol eder. Hata çıktısı `[Object: Object]` yerine `code`, HTTP durumu ve `stage` alanlarıyla açıklanır. Başarısız veya daha önce pasif olan aynı UUID + PNG hash + model kaydı yeni bir unique INSERT ile çakışmaz; mevcut satır güvenli şekilde yeniden kullanılır.

Güncel dağıtım/ortam kontrolü için `docs/PATCH49_SKIN_PUBLISH_SETUP_TR.md` dosyasını izle.
