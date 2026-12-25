# Lamanor Launcher PATCH48 — Lamanor hesabı zorunluluğunun kökten kaldırılması

**Build:** `0.1.6-patch48-uuid-only-no-lamanor-account`  
**Hedef:** Görünümler / Skin Network işlemlerinde Lamanor e-posta-parola hesabını tamamen kaldırmak.

## 1. PATCH47'de neden hâlâ Lamanor hesabı isteniyordu?

PATCH47'de hesap gerektirmeyen UUID tabanlı bir ekran ve UUID API eklenmişti; fakat uygulamanın eski hesabı kullanan ikinci yolu paket içinde kalmıştı. Sorun yalnızca ekrandaki metin değildi:

1. `main.js` eski `createLamanorSkinNetworkManager` modülünü yüklüyor ve bazı eski IPC işlemlerinde `Önce Lamanor hesabına giriş yap.` kontrolü yapıyordu.
2. `preload.js` eski `skinNetwork` nesnesini renderer'a açıyordu. UI'nin bazı alanları yeni `uuidSkinNetwork` yerine bu eski nesnenin `status()` çağrısını kullanabiliyordu.
3. `index.html` içinde eski hesap/kayıt durumuna bağlı görünür veya gizli UI ve eski durum sorgusu kalmıştı.
4. Eski `src/lamanor-skin-network.js` e-posta/parola hesabına dayalı publish/link akışını içeriyordu.
5. `api/skin-network.js` aynı URL altında hem eski Supabase Auth hem de yeni UUID işlemlerini barındırıyordu. Eski istemci veya eski UI bu rotaya gittiğinde hesap gereksinimi geri gelebiliyordu.
6. Önceki paket sürümü ve build işareti, kullanıcının eski EXE çalıştırıp çalıştırmadığını teşhis etmeyi zorlaştırıyordu.

PATCH48 düzeltmesi metin saklamakla yetinmez; eski runtime bağımlılıklarını kaldırır ve UUID-only akışı tek resmî yol yapar.

## 2. PATCH48'de kaldırılan eski parçalar

- Eski `createLamanorSkinNetworkManager` ana süreç entegrasyonu kaldırıldı.
- Eski `lamanor-skin-network-*` login, signup, resend, account status ve publish IPC kanalları kaldırıldı.
- `preload.js` içindeki eski `skinNetwork` API'si kaldırıldı. Renderer yalnızca `uuidSkinNetwork` API'sini görür.
- `index.html` içindeki eski e-posta/parola kayıt/giriş kartı ve eski `skinNetwork.status()` çağrısı kaldırıldı.
- Eski `src/lamanor-skin-network.js` dosyası silindi.
- Eski `verify-email.html` doğrulama sayfası silindi.
- Eski Supabase Auth kullanan `api/skin-network.js` uygulaması kaldırıldı.
- Eski email auth testleri ve artık kullanılmayan verify-email yönlendirme testi, PATCH48 çalışma zincirinden çıkarıldı.

**Silinmeyen hesap:** Minecraft Java hesabının normal Microsoft oyun oturumu. Minecraft'ı online-mode sunucuda oynayabilmek için geçerli Minecraft oturumu hâlâ gerekir. Kaldırılan şey Lamanor'a özel e-posta/parola hesabıdır.

## 3. Tek geçerli yeni akış

1. Launcher `safeStorage` ile korunan rastgele cihaz anahtarı üretir.
2. Oyuncu Launcher'da tek kullanımlık bağlantı kodu üretir.
3. Oyuncu kendi Minecraft Java hesabıyla `online-mode=true` Paper sunucusuna girer.
4. Oyuncu `/lamanorskin link KOD` komutunu girer.
5. Eklenti UUID'yi oyuncunun gerçek Bukkit oturumundan alır; komuttan girilen kullanıcı adı veya UUID'ye güvenmez.
6. Vercel API kodu tek kullanımlık şekilde tüketir ve cihaz anahtarını doğrulanan UUID ile ilişkilendirir.
7. Launcher skin yayınlarken cihaz anahtarını kullanır. Skin profili UUID'ye bağlanır.
8. LamanorSkinBridge diğer bağlı istemcilere güncel imzalı Minecraft profilini iletir.

Bu nedenle Lamanor kayıt, e-posta, parola, Supabase Auth kullanıcı oturumu veya `SUPABASE_ANON_KEY` gerekmez.

## 4. API rotaları

Yeni istemci rotası:

```text
https://lamanor-skin-network.vercel.app/api/uuid-skin-network
```

`src/remote-config.json` artık bu rotayı kullanır.

Eski URL:

```text
/api/skin-network
```

Geriye dönük uyumluluk için aynı UUID-only uygulamasına yönlendirilmiştir. Eski `auth.signup`, `auth.login` ve `account.me` işlemleri artık 404 ve `accountRequired:false` ile reddedilir; Supabase Auth endpoint'ine istek gönderilmez.

Yeni API health kontrolü:

```text
GET /api/uuid-skin-network
```

Beklenen temel JSON alanları:

```json
{
  "ok": true,
  "service": "Lamanor UUID Skin Network",
  "version": 6,
  "accountRegistrationRequired": false,
  "supabaseAuthRequired": false
}
```

`supabaseConfigured` alanı, yalnızca sunucu tarafındaki `SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` değişkenlerinin tanımlı olup olmadığını söyler; gizli değerleri döndürmez.

## 5. Vercel ortam değişkenleri

PATCH48 UUID-only yayın akışının kullandığı sunucu değişkenleri:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MINESKIN_API_KEY`
- `LAMANOR_BRIDGE_SHARED_SECRET`

Yeni UUID-only skin yolu `SUPABASE_ANON_KEY`, Supabase Auth e-posta sağlayıcısı, SMTP veya Lamanor e-posta/parola hesabı kullanmaz.

Eski değişkenleri Vercel'den hemen silmek zorunda değilsin. Aynı Vercel projesinde başka API'ler kullanıyor olabilir. Önce Vercel'in tüm fonksiyonlarını ve Environment Variables referanslarını kontrol et; yalnızca hiçbir aktif işlev kullanmıyorsa kaldır.

`MINESKIN_API_KEY` ve `SUPABASE_SERVICE_ROLE_KEY` sadece Vercel sunucu ortamında kalmalıdır. Launcher ZIP'ine, `remote-config.json` dosyasına veya Paper config'e bu anahtarlar konmamalıdır. `LAMANOR_BRIDGE_SHARED_SECRET` yalnızca Vercel ile kendi Paper eklentisi arasında paylaşılmalıdır.

## 6. Mevcut Vercel projesini güncelleme

1. PATCH48 kaynak kodunu GitHub `main` dalına yayınla.
2. Vercel'in `lamanor-skin-network` projesinin bu repository/branch'i deploy ettiğini doğrula.
3. Production deployment'ın içinde `api/uuid-skin-network.js` dosyasının bulunduğunu kontrol et.
4. Production deployment Ready olduktan sonra `GET https://lamanor-skin-network.vercel.app/api/uuid-skin-network` isteğini çalıştır.
5. `accountRegistrationRequired:false`, `supabaseAuthRequired:false`, `version:6` alanlarını doğrula.
6. Yeni launcher kurulumunu tamamladıktan sonra UUID kodu üret ve Paper köprüsüyle test et.

Bu kaynak paketinin hazırlanması tek başına GitHub'a push veya Vercel production deploy yapmaz. GitHub bağlantısı kurulup repository/branch yetkisi onaylanmadan canlı dağıtım değişmez.

## 7. Supabase migration

Daha önce PATCH47 UUID tabloları ve fonksiyonları uygulanmışsa PATCH47 migration'ını tekrar çalıştırma; yalnızca PATCH48 rehberindeki gerekli güncelleme/migration adımlarını izle. Sıfırdan yeni proje kurulumunda tam şema dosyasını bir kez uygula.

Eski email/password tabloları veritabanında kalmış olabilir. PATCH48 uygulaması bunları çağırmaz. Veri kaybı riski nedeniyle otomatik DROP TABLE yapılmaz. Kullanılmayan eski tabloları kaldırmak istersen önce yedek al ve Supabase bağımlılıklarını kontrol et.

## 8. Yerel Windows kurulumu ve eski EXE'den kurtulma

ZIP kaynak kod paketidir, hazır EXE değildir. Windows'ta:

```bat
cd /d C:\Lamanor\PATCH48
node --version
npm ci --include=dev --no-audit --no-fund
npm run check:skin-network
npm run check:source
npm start
```

Testler başarılıysa Windows kurulum paketi:

```bat
build.bat
```

`dist` klasöründe oluşturulur.

Eski EXE'yi yeni kodla değiştir. Eski uygulamayı kaldırırken `%APPDATA%` altındaki Lamanor kullanıcı verisini veya Minecraft `.minecraft` klasörünü silme. Yeni uygulama açıldığında UI/build bilgisi `0.1.6-patch48-uuid-only-no-lamanor-account` olmalıdır.

Eski EXE ile test yaparsan, eski e-posta/parola kontrolünü görmeye devam edebilirsin. Yeni kaynak ZIP'i indirmek eski kurulu EXE'yi otomatik güncellemez.

## 9. PATCH48 doğrulama testleri

Başarılı hedefli testler:

- `npm run check:skin-network`
- `npm run check:source`
- `node tools/test-skin-apply-policy.js`
- `node tools/test-official-skin-upload.js`
- `node tools/test-profile-selection-isolation.js`
- `node tools/test-skin-profile-store.js`
- `node tools/test-skin-visibility-contract.js`

API testleri signup/login/account.me çağrılarının 404 ile reddedildiğini, Supabase `/auth/v1/` çağrısı yapılmadığını, `SUPABASE_ANON_KEY` olmadan UUID akışının çalıştığını, offline-mode bağlantının reddedildiğini ve UUID ile skin eşleşmesinin korunduğunu doğrular.

Tam `npm run check` bu çalışma ortamında `tools/test-authlib-injector.js` aşamasında `adm-zip` modülü bulunamadığı için durdu. `package.json` ve lockfile'da `adm-zip` bağımlılığı bulunur; çalışma ortamında `node_modules` kurulumu tamamlanmadığından test çalışmadı. Tam test zinciri Windows'ta başarılı `npm ci` sonrasında yeniden çalıştırılmalıdır.

## 10. Bilinçli sınırlar

- Lamanor e-posta/parola hesabı yoktur.
- Microsoft/Minecraft Java normal oyun oturumu ayrı bir gereksinim olarak kalır.
- Cross-launcher skin görünürlüğü için aynı online-mode Paper sunucusunda LamanorSkinBridge gerekir.
- Eklentisiz ve bağımsız üçüncü taraf sunucuların profilini Launcher uzaktan değiştiremez.
- Vercel production deploy, Supabase migration, gerçek Paper JAR derlemesi ve iki ayrı istemciyle canlı oyun testi henüz bu kaynak paketi hazırlama ortamında gerçekleştirilmedi.

---

**Önemli teslim bilgisi:** PATCH48 kaynak ZIP'i hazırlanmış ve hedefli testleri geçmiş olabilir; fakat eski Windows EXE ve Vercel production sürümü otomatik olarak değişmez. Kullanıcının hâlâ eski EXE veya eski Production API'yi çalıştırması, ekrandaki eski “Lamanor hesabı gerekli” mesajının devam etmesine neden olur. Canlı düzeltmenin tamamlanması için PATCH48'in GitHub'a yayınlanması, Vercel Production deploy'unun doğrulanması ve yeni Windows EXE'nin kurulması gerekir.

## 11. PATCH48 canlı API tanılama komutu

`tools/check-skin-network-production.js` eklendi ve `npm run check:skin-network-production` komutuyla çalışır. İnternet erişimi olan kullanıcı bilgisayarında yeni `/api/uuid-skin-network` ve eski `/api/skin-network` uyumluluk adreslerini sorgular; API v6, `accountRegistrationRequired:false`, `supabaseAuthRequired:false` ve Supabase/MineSkin/Paper özellik bayraklarını denetler. Bu çalışma alanında DNS erişimi olmadığından Production sonucu yerel olarak doğrulanamadı.

## 12. Güncel doğrulama özeti

PATCH48 kaynağında `node tools/check-project.js --source-only`, `npm run check:skin-network`, skin uygulama politikası, resmî PNG dışa aktarma, profil izolasyonu, skin profil deposu ve görünürlük sözleşmesi testleri başarılıdır. Tam `npm run check` ise `tools/test-authlib-injector.js` aşamasında `adm-zip` modülü kurulu olmadığından durmuştur. Paper JAR, Windows Setup ve Vercel Production deploy bu çalışma alanında oluşturulmadı/yapılmadı.
