# PATCH49 — Güncel skin yayınlama test ve dağıtım durumu

Bu rapor yalnızca PATCH49 UUID-only skin yayınlama akışının mevcut kaynak kodundaki doğrulama sonuçlarını kaydeder. Testlerin geçmesi, Vercel/Supabase/Paper/Windows kurulumunun canlıya dağıtıldığı anlamına gelmez.

## Bu çalışma alanında başarılı olan testler

- `node tools/check-project.js --source-only` — JavaScript sözdizimi, HTML inline script, JSON, IPC ve proje kaynak sözleşmeleri.
- `npm run check:skin-network` — UUID-only Skin Network core, eski hesap yolunun kaldırıldığı kontrat, cihaz manager ve API mock testleri; tam `guest.skin.publish` akışı, Storage yükleme, MineSkin imzalı yanıt, UUID kaydı/aktivasyonu, failed-row retry ve object-shaped error normalizasyonu.
- `node tools/test-skin-apply-policy.js` — Vanilla/Fabric/Forge profil seçimi korunur; skin uygulaması loader kurulumunu tetiklemez.
- `node tools/test-official-skin-upload.js` — PNG doğrulama/dışa aktarma; bu opsiyonel yol UUID Skin Network'e karışmaz.
- `node tools/test-profile-selection-isolation.js` — Shader yardımcı profili aktif sürüm seçimini değiştirmez.
- `node tools/test-skin-profile-store.js` — sağlayıcı/UUID izolasyonu ve bütünlük kontrolleri.
- `node tools/test-skin-visibility-contract.js` — UUID eşleştirme ve Paper profile sync sözleşmesi.
- `node --check tools/check-skin-network-production.js` — kullanıcının kendi Windows bilgisayarından Production API'yi kontrol edecek tanılama script'i.
- `package.json` / `package-lock.json` sürüm tutarlılığı — `0.1.7`.

UUID Skin Network testleri şu noktaları doğrular: Lamanor signup/login yok, Supabase Auth veya `SUPABASE_ANON_KEY` çağrısı yok, tek kullanımlık kod tüketimi, online-mode gereksinimi, bridge ortak anahtar doğrulaması, UUID bağlama, imzalı texture ve diğer istemciye profil çözümleme.

## Tam test zincirinin sonucu

`npm run check` kaynak kontrollerini, lockfile kontrolünü ve birçok birim testi geçti; ancak `tools/test-authlib-injector.js` aşamasında `adm-zip` Node modülü çalışma alanında kurulu olmadığı için durdu (`MODULE_NOT_FOUND`). `node_modules` bu çalışma alanında bulunmuyordu. Windows'ta başarılı `npm ci --include=dev --no-audit --no-fund` sonrasında tekrar çalıştırılmalıdır.

## Bu çalışma alanında yapılmayan canlı testler

- Gerçek Production Vercel endpoint'i bu ağ ortamından `fetch failed` ile erişilemedi; bu nedenle Vercel'in şu anda hangi commit'i sunduğu doğrulanamadı.
- Supabase SQL migration kullanıcının projesinde uygulanmadı.
- Vercel Production Environment Variables eklenmedi veya Production redeploy yapılmadı.
- Paper eklentisi kaynak kodu var; JDK 21 mevcut olsa da Gradle kurulu olmadığı için JAR derlenmedi.
- Gerçek online-mode Paper sunucusunda iki ayrı launcher ile skin görünürlüğü testi yapılmadı.
- Windows NSIS Setup.exe bu çalışma alanında oluşturulmadı.

## Windows üzerinde çalıştırılacak komutlar

```bat
npm ci --include=dev --no-audit --no-fund
npm run check:uuid-skin-network
npm run check:skin-network
npm run check:source
npm run check:skin-network-production
```

Production endpoint kontrolü yalnızca internet erişimi olan Windows bilgisayarında çalışır. API v7, `accountRegistrationRequired:false` ve `supabaseAuthRequired:false` beklenir. Sonra `build.bat` çalıştırılarak Node bağımlılıkları, kaynak kontrolleri, ICO üretimi ve Windows NSIS Setup oluşturulur.

## Kabul sınırları

PATCH49 kaynakta Lamanor e-posta/parola skin-account manager'ını, eski IPC/preload API'sini, eski UI formunu ve eski API auth handler'ını kaldırır. Normal Minecraft Java oyun oturumu ayrı bir şeydir ve online-mode sunucuya girmek için hâlâ gerekir. Cross-launcher görünürlüğü yalnızca LamanorSkinBridge kurulu aynı online-mode Paper sunucusu için geçerlidir.

## PATCH49 skin yayınlama testleri

`npm run check:skin-network` şu hedefli testleri çalıştırır: MineSkin imzalı texture parse, Supabase Storage mock upload, UUID skin DB kaydı/etkinleştirme, object-shaped error normalization, preflight, önceki failed satırının retry edilmesi ve aynı skin için duplicate kaydın engellenmesi. Bu testler yerel/mocked ortamdır; Production deployment veya gerçek MineSkin hesabı testi değildir.
