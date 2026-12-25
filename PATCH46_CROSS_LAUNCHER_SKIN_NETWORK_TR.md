# Lamanor Launcher PATCH46 — Merkezi Skin Ağı ve Cross-Launcher Paper Bridge

**Temel:** PATCH45 kaynak ağacı + kullanıcının verdiği `index-normal (14)(1).html` yeni görünüm tasarımı + PATCH36 Skin Studio/yerel skin özelliklerinin korunması  
**Paket sürümü:** `0.1.3` (ürün sürümü değiştirilmedi)  
**Geliştirme kimliği:** `0.1.3-patch46-cross-launcher-skin-network`  
**Hedef:** Windows 10/11 x64 · Electron · Node.js 22.12+ · Paper 1.21.4 API/JDK 21  
**Durum:** Kaynak kodu, SQL, API, launcher UI ve Paper eklenti kaynak kodu entegre edildi. Gerçek Vercel/Supabase deploy'u ve derlenmiş Paper `.jar` dosyası bu geliştirme ortamında yayımlanmadı.

## 1. PATCH36 ile ilgili önemli ayrım

PATCH36 ZIP'i incelendi. O pakette Skin Studio, oyuncu adıyla genel skin araması, Microsoft hesabı ile resmî skin değiştirme, Ely.by/LittleSkin Yggdrasil hesapları ve yerel/offline skin motoru bulunuyor. PATCH36 raporu yerel skin dosyalarının diğer oyunculara otomatik aktarılmadığını açıkça belirtiyor. ZIP'in kendisinde merkezi Lamanor Skin Network API'si, Supabase skin tabloları ve Paper Bridge eklentisi bulunmuyor.

PATCH46, PATCH36'daki Skin Studio deneyimini ve yerel özellikleri koruyup bunların üzerine yeni bir merkezi hesap/skin ağı ekler. Böylece skin bir Lamanor hesabına ve doğrulanmış Minecraft Java UUID'sine bağlanır; imzalı texture merkezi API üzerinden saklanır; Paper eklentisi bu görünümü aynı sunucudaki oyunculara iletir.

## 2. Görünürlük tam olarak nasıl çalışır?

### Desteklenen senaryo: başka launcher kullanan oyuncular da aynı Paper sunucusunda

- Lamanor kullanıcısı skin'i merkezi ağa yayınlar.
- Minecraft kimliği, kullanıcının online-mode Paper sunucusunda üretilmiş tek kullanımlık bağlantı koduyla doğrulanır.
- Paper sunucusunda `LamanorSkinBridge` eklentisi kurulu olur.
- Eklenti oyuncunun gerçek online-mode UUID'si için merkezi API'den imzalı `textures` özelliğini alır.
- Paper `Player#setPlayerProfile(...)` ile oyuncu profilini günceller. Paper API açıklamasına göre bu oyuncuyu o anda görebilen istemcilere yeniden kaydeder.
- Aynı sunucuya Vanilla, Fabric, Forge, NeoForge veya başka bir launcher üzerinden bağlanan istemciler özel istemci modu kurmadan güncellenmiş profili görür.

### Desteklenmeyen senaryo: hiçbir eklenti kurulmayan rastgele sunucuların tümünde değiştirmek

Lamanor, başka bir kişinin yönettiği ve Paper Bridge kurulmayan sunucunun oyuncu profilini uzaktan değiştiremez. Bu sunucular için skin'in Minecraft Java resmî hesabına yüklenmiş olması gerekir. PATCH46 arayüzündeki **Diğer tüm sunucular için resmî skin** seçeneği PNG'yi hazırlayıp resmî Minecraft profil sayfasını açar; son Upload işlemini kullanıcı sayfada kendisi yapar. Minecraft Services Client ID erişimi/403 engeli çözülmeden bu son adımı Launcher'ın arka planda otomatik yapması mümkün kabul edilmez.

## 3. Yeni akışın adımları

1. Kullanıcı Görünümler bölümünde Lamanor hesabı oluşturur veya giriş yapar.
2. Launcher, 10 karakterli ve 10 dakika geçerli tek kullanımlık Minecraft bağlantı kodu üretir. Supabase'e kodun kendisi değil SHA-256 hash'i yazılır.
3. Kullanıcı, Minecraft Java hesabıyla giriş yaptığı `online-mode=true` Paper sunucusuna katılır.
4. Oyuncu sohbetine `/lamanorskin link ABCDE-FG234` biçimindeki kendi kodunu yazar.
5. Paper eklentisi kodu, oyuncunun canlı Paper oturumundan aldığı UUID/kullanıcı adıyla birlikte yalnızca Vercel'deki API'ye gönderir. API ayrıca sunucuya özel 32+ karakterlik paylaşılan gizli anahtarı kontrol eder.
6. Supabase RPC kodu `FOR UPDATE` ile atomik olarak tüketir; süre dolmuş, kullanılmış veya başka Lamanor hesabına ait Minecraft UUID'si reddedilir.
7. Kullanıcı Launcher'a geri döner, skin seçer ve **Lamanor ağına yayınla** düğmesine basar.
8. API 64×64 PNG'yi doğrular; önce MineSkin anahtarının mevcut olduğunu kontrol eder; sonra imzalı texture üretimini MineSkin V2 kuyruk API'sine gönderir.
9. İş tamamlanınca `texture_value` ve `texture_signature` Supabase'e yazılır ve hesap için tek aktif skin atomik olarak seçilir.
10. Paper eklentisi çevrimiçi oyuncuların UUID'leri için `skin.resolve` sorgusunu yapar; imzalı texture'ı oyuncu profiline ekler.
11. Aynı Paper sunucusundaki diğer launcher/istemci türleri de yeni profili görür.

## 4. Güvenlik tasarımı

- Microsoft Client ID ile Minecraft Services skin upload çağrısı bu yeni paylaşım akışında kullanılmaz.
- Minecraft UUID kullanıcı adı girerek veya Launcher'dan serbestçe göndererek doğrulanmaz; yalnızca online-mode Paper oyuncu oturumundan alınır.
- Link kodu kısa ömürlü, tek kullanımlık, yüksek entropili ve veritabanında hash olarak saklanır.
- Link doğrulama endpoint'i yalnızca Vercel ortamındaki `LAMANOR_BRIDGE_SHARED_SECRET` ile eşleşen Paper sunucularını kabul eder.
- `SUPABASE_SERVICE_ROLE_KEY`, `MINESKIN_API_KEY` ve `LAMANOR_BRIDGE_SHARED_SECRET` Launcher'a, `src/remote-config.json` dosyasına veya halka açık istemci koduna konmaz.
- Lamanor oturum jetonları Electron `safeStorage` ile şifrelenir.
- Skin yayınlama isteği doğrulanmış Lamanor hesabı ve o hesaba ait Minecraft UUID'siyle sınırlandırılır.
- Public Paper çözümleme endpoint'i kullanıcı adına göre değil UUID'ye göre arar.
- Skin yüklemeden önce MineSkin API anahtarı kontrol edilir; anahtar eksikse Supabase Storage'a yetim PNG bırakılmadan açıklayıcı hata döner.
- MineSkin V2 kuyruk kimliği UUID olmak zorunda olmadığından yalnızca `[A-Za-z0-9_-]` ve 1–128 karakter güvenli karakter kümesi kabul edilir.

## 5. Entegre edilen dosyalar

### Launcher / yeni tasarım

- `index.html`: Kullanıcının gönderdiği yeni tasarım entegre edildi; Lamanor hesap kartları, Minecraft bağlantı kodu paneli, Skin Network durumu, skin stüdyosu ve resmi skin dışa aktarma düğmesi yeni tasarıma uyarlandı.
- `main.js`: Skin Network IPC işlemleri, bağlantı kodu üretimi ve yayın akışı eklendi; `PATCH46` build kimliği eklendi.
- `preload.js`: Renderer'a daraltılmış `createLinkCode`, `publish`, `jobStatus`, hesap/skin ağ çağrıları tanımlandı.
- `src/lamanor-skin-network.js`: Lamanor hesabı, şifreli oturum, tek kullanımlık Minecraft kodu, skin yayınlama ve iş durumu yöneticisi.
- `src/remote-config.json`: Var olan API adresi kullanılıyor; servis anahtarı eklenmiyor.
- `src/official-skin-upload.js`: Eklentisiz standart sunucular için ayrı manuel resmî skin PNG hazırlama seçeneği korunuyor.
- PATCH45 shader yardımcı profil koruması: yardımcı Fabric/Iris profili kurulsa bile aktif Vanilla profili otomatik değiştirilmez; skin yayınlama loader kurulum çağrısı yapmaz.

### Merkezi API / veritabanı

- `api/skin-network.js`: Lamanor kayıt/giriş, doğrulama e-postası, bağlantı kodu, sunucu doğrulaması, imzalı skin kuyruğu, skin durumu ve UUID tabanlı çözümleme.
- `vercel-skin-network/lib/core.js`: UUID, kullanıcı adı, PNG, MineSkin imzalı texture, link code ve hash yardımcıları.
- `supabase/lamanor-skin-network-schema.sql`: `minecraft_accounts`, `skin_profiles`, `minecraft_link_codes`, aktif skin RPC'si ve atomik kod tüketme RPC'si.
- `.env.skin-network.example`: Vercel için gizli değişken örneği.

### Paper eklentisi

- `server-plugin/lamanor-skin-bridge/`: Paper eklenti Gradle projesi.
- `LamanorSkinBridge.java`: online-mode UUID link doğrulaması, public UUID skin lookup, imzalı `textures` özelliği uygulama, çevrimiçi oyuncu yenilemesi.
- `config.yml`: `apiEndpoint`, `bridgeSecret`, HTTP timeout ve cache ayarları.
- `build.bat` / `build.sh`: JDK 21 + Gradle 8.10.2+ ile Shadow JAR oluşturma.

## 6. Kurulum — tam sıra

### A. Supabase

1. Supabase projesini aç.
2. **SQL Editor** sayfasına gir.
3. ZIP içindeki `supabase/lamanor-skin-network-schema.sql` dosyasının tamamını yapıştır.
4. Çalıştır.
5. `minecraft_accounts`, `skin_profiles`, `minecraft_link_codes` tablolarının ve `consume_lamanor_minecraft_link_code`, `activate_lamanor_skin` RPC'lerinin oluştuğunu kontrol et.
6. `SUPABASE_SERVICE_ROLE_KEY` değerini yalnızca sunucu tarafında tut. Bu anahtar Launcher'a veya Paper config'e konmaz.

### B. MineSkin API anahtarı

1. [MineSkin hesap sayfasında](https://account.mineskin.org/) bir hesap oluştur/giriş yap.
2. [API key yönetimi](https://account.mineskin.org/keys) sayfasından API anahtarı oluştur.
3. Anahtarı GitHub'a, Discord'a veya Launcher dosyasına koyma. Yalnızca Vercel Environment Variables içine ekle.
4. MineSkin V2 kuyruğu `POST /v2/queue` ile skin işini alır ve `GET /v2/queue/:jobId` ile durumunu döndürür; bu kaynak kodu bu kuyruğu kullanır.

### C. Köprü gizli anahtarı üret

Kendi geliştirme bilgisayarında terminal aç ve şunu çalıştır:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Çıkan 64 hex karakterini bir parola kasasına kaydet. Aynı değeri hem Vercel ortam değişkeni hem de Paper sunucusundaki `bridgeSecret` alanı için kullan. Bu değeri bana veya herkese açık bir yere gönderme.

### D. Vercel API'yı güncelle

Mevcut `https://lamanor-skin-network.vercel.app/api/skin-network` adresini kullanan Vercel projesine bu PATCH46 kaynak ağacındaki `api/skin-network.js` ve `vercel-skin-network/lib/core.js` dosyaları deploy edilmelidir. Bu ZIP'i hazırlamak tek başına canlı Vercel servisini güncellemez.

Vercel → Project → Settings → Environment Variables bölümünde şu değerleri tanımla:

```text
SUPABASE_URL=https://<supabase-project-ref>.supabase.co
SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
LAMANOR_PUBLIC_URL=https://lamanor-skin-network.vercel.app
MINESKIN_API_KEY=<mineskin-api-key>
LAMANOR_BRIDGE_SHARED_SECRET=<64-hex-secret>
```

- Gerçek değerleri örnek dosyaya yazıp ZIP'e ekleme.
- `MINESKIN_API_KEY` ve `SUPABASE_SERVICE_ROLE_KEY` yalnızca Vercel sunucusunda kalır.
- `LAMANOR_BRIDGE_SHARED_SECRET` sadece Vercel ve kendi Paper sunucu yöneticin arasında paylaşılır.
- Environment Variables değişince Vercel'de yeniden deploy yap.
- Ardından `https://lamanor-skin-network.vercel.app/api/skin-network` adresini aç. JSON yanıtında `ok: true`, `supabaseConfigured: true`, `bridgeLinkConfigured: true`, `mineSkinSigningConfigured: true` görmelisin. `emailConfirmationConfigured` da e-posta doğrulama yapılandırmasına göre true olmalıdır.

### E. Paper sunucusu eklentisini derle

Gerekenler:

- JDK 21
- Gradle 8.10.2 veya üzeri
- Derleme sırasında Maven Central ve PaperMC Maven deposuna internet erişimi

Windows'ta ZIP içindeki şu klasöre gir:

```text
server-plugin\lamanor-skin-bridge
```

`build.bat` dosyasını çalıştır. Başarılı derleme sonunda şu dosya oluşmalıdır:

```text
build\libs\lamanor-skin-bridge-1.0.0.jar
```

Bu geliştirme oturumunda Gradle kurulu olmadığı için `.jar` derlenmedi. Bu nedenle JAR'ı ZIP'e hazır derlenmiş eklenti gibi eklemedim.

### F. Paper sunucusuna eklentiyi kur

1. Sunucuyu kapat.
2. Derlenmiş `lamanor-skin-bridge-1.0.0.jar` dosyasını sunucunun `plugins` klasörüne kopyala.
3. `server.properties` dosyasında `online-mode=true` olduğundan emin ol.
4. Sunucuyu bir kez başlat; eklentinin `plugins/LamanorSkinBridge/config.yml` dosyasını oluşturmasını bekle.
5. Sunucuyu tekrar kapat.
6. `config.yml` dosyasını şu şekilde doldur:

```yaml
apiEndpoint: 'https://lamanor-skin-network.vercel.app/api/skin-network'
bridgeSecret: '<Vercel ile aynı 64-hex-secret>'
requestTimeoutMillis: 8000
cacheSeconds: 10
syncOnlinePlayersSeconds: 10
```

7. Kaydet ve sunucuyu aç.
8. Konsolda `Lamanor Skin Bridge enabled` mesajını gör.
9. Sunucu loglarını paylaşırken `bridgeSecret` değerini mutlaka gizle.

### G. Launcher'ı çalıştır ve hesabı bağla

1. PATCH46 ZIP'ini yeni klasöre çıkar; eski Launcher klasörünü ve `saves` dünyalarını silme.
2. Node.js 22.12+ kurulu olsun.
3. CMD/PowerShell'de proje klasörüne gir:

```bat
npm ci --include=dev --no-audit --no-fund
npm run check:skin-network
npm run check:source
npm start
```

4. Görünümler sekmesinde Lamanor hesabı oluştur veya giriş yap. Supabase e-posta doğrulaması açıksa e-posta bağlantısını açıp sonra giriş yap.
5. **Tek kullanımlık bağlantı kodu oluştur** düğmesine bas.
6. Minecraft'ı aynı Microsoft hesabıyla açıp Paper Bridge eklentisinin kurulu sunucusuna gir.
7. Lamanor'un gösterdiği kodu kullan:

```text
/lamanorskin link ABCDE-FG234
```

8. Sohbette “Minecraft hesabın Lamanor hesabına bağlandı” mesajını gör.
9. Lamanor Launcher'a dön ve Skin Network durumunu yenile. Minecraft hesabın bağlı görünmeli.
10. Görünüm seç, model olarak Classic/Slim seçimini kontrol et ve **Lamanor ağına yayınla** düğmesine bas.
11. MineSkin işi tamamlanana kadar durum ekranını bekle. Skin aktifleşince Paper eklentisi en geç cache/sync aralığında oyuncu profillerine uygular; yeni bağlanan oyuncuya girişte de uygular.

## 7. Başka launcher ile kabul testi

Aynı Paper sunucusunda iki ayrı hesap kullan:

1. Oyuncu A Lamanor hesabına bağlansın ve bir skin yayınlasın.
2. Oyuncu B aynı Paper sunucusuna Vanilla launcher veya başka bir launcher ile bağlansın.
3. Oyuncu B, A'nın skin'ini görmeli.
4. Aynı testi Fabric/Forge profiliyle tekrar et. İstemcide Lamanor modu kurulması gerekmez; görünüm sunucu profili üzerinden gelir.
5. Skin değiştirildiğinde en fazla `cacheSeconds` / `syncOnlinePlayersSeconds` süresi kadar gecikme olabilir. Admin şu komutla anlık yenilemeyi deneyebilir:

```text
/lamanorskin refresh OyuncuAdi
```

`refresh` ve `reload` komutları `lamanorskin.admin` izni ister.

## 8. Sürüm ve loader güvenliği

- Skin seçmek ve yayınlamak `installLoader` çağırmaz.
- Skin akışı `setSelectedAuthMode` çağırmaz.
- Vanilla, Fabric, Forge ve NeoForge profilleri kendi seçili kurulumunda kalır.
- Shader için gerekiyorsa ayrı Iris/Fabric yardımcı profili hazırlanabilir; PATCH45/46 profil koruması bunu aktif seçim olarak zorla uygulamaz.
- Paper Bridge sunucu eklentisi Minecraft istemcisine Fabric modu yüklemez.

## 9. Hata giderme

| Belirti | Kontrol |
|---|---|
| Skin Network API hazır değil | Vercel root health JSON'u; `SUPABASE_URL`, anon key ve service-role key; güncel API deploy'u. |
| Bağlantı kodu üretilemiyor | Lamanor hesabına giriş, e-posta doğrulaması ve Supabase schema. |
| `/lamanorskin link` anahtar geçersiz | Vercel `LAMANOR_BRIDGE_SHARED_SECRET` ile Paper `bridgeSecret` karakter karakter aynı mı? İki tarafta da yeniden deploy/restart yapıldı mı? |
| Sunucu online-mode hatası | `server.properties` içindeki `online-mode=true`; offline-mode UUID güvenli kimlik değildir. |
| Kod süresi doldu veya kullanılmış | Launcher'dan yeni kod oluştur; eski kod tek sefer kullanılabilir. |
| MineSkin anahtarı eksik/reddedildi | Vercel `MINESKIN_API_KEY`; [MineSkin API key](https://account.mineskin.org/keys); Vercel redeploy. Anahtar değerini log/sohbete gönderme. |
| MineSkin 429 | API hız sınırı; birkaç saniye bekle ve tekrar dene. V2 queue endpoint'i kendi rate-limit bilgisini sağlar. |
| Skin API'de hazır ama oyuncuda görünmüyor | Paper plugin güncel mi, sunucu online-mode mu, `apiEndpoint` doğru mu, Paper console HTTP hatası veriyor mu? `/lamanorskin refresh OyuncuAdi` dene. |
| Başka launcher kullanıcıları görmüyor | İki oyuncunun da aynı Paper Bridge kurulu sunucuda olduğuna bak. Başka, eklentisiz sunucuda görünürlük garanti edilmez. |
| Skin her launcher'da / her standart sunucuda görünmeli | Resmî Minecraft Java profil skin'i değiştirilmelidir. PATCH46 manuel resmi PNG dışa aktarma yolunu sunar; Microsoft Services erişimi onaylanmadıkça otomatik resmi API upload vaat edilmez. |

## 10. Test ve doğrulama kaydı

Bu kaynak ağacında aşağıdaki kontroller çalıştırıldı:

- `node tools/test-skin-network-core.js`
- `node tools/test-lamanor-skin-network.js`
- `node tools/test-skin-network-contract.js`
- `node tools/test-skin-network-api.js`
- `node tools/test-skin-visibility-contract.js`
- `node tools/test-profile-selection-isolation.js`
- `node tools/test-skin-apply-policy.js`
- `node tools/test-skin-catalog.js`
- `node tools/test-local-skin-engine.js`
- `node tools/test-official-skin-upload.js`
- `node tools/check-project.js --source-only`

Tüm yukarıdaki hedefli testler ve source-only denetimi başarılıdır. MineSkin olmayan anahtar testi, yayınlama hatasının doğru `503 MINESKIN_NOT_CONFIGURED` hatası döndürdüğünü ve Storage'a dosya yüklemediğini de kontrol eder.

### Henüz bu ortamda tamamlanmayanlar

- `npm ci` bu paket hazırlama ortamında yapılmadı; `node_modules` yok. Dolayısıyla tam `npm run check` zinciri burada çalıştırılmadı.
- Gradle bu ortamda kurulu değil. Paper eklentisinin `.jar` dosyası derlenmedi.
- Vercel projesine deploy yapılmadı; API kaynak kodu ZIP içinde.
- Supabase SQL uzak projede çalıştırılmadı.
- Gerçek MineSkin API key ile canlı skin imzası denenmedi.
- Gerçek Paper sunucusunda iki farklı launcher ile oyuncular arası kabul testi yapılmadı.
- Windows NSIS `.exe` üretimi ve kurulum testi yapılmadı.

Bu yüzden PATCH46 bir **entegre kaynak kod / kurulum paketi**dir; backend ortam değişkenleri, Supabase migration, Vercel deploy ve Paper eklentisi kurulmadan kullanıcılar arasında canlı skin paylaşımı başlayamaz.

## 11. Teknik referanslar

- [MineSkin V2 queue skin generation](https://docs.mineskin.org/docs/mineskin-api/queue-skin-generation/)
- [MineSkin V2 queue job status](https://docs.mineskin.org/docs/mineskin-api/get-job-status/)
- [MineSkin V2 response schema changes](https://docs.mineskin.org/docs/guides/migrating-to-v2/v2-changes/)
- [MineSkin API best practices and API key handling](https://docs.mineskin.org/docs/guides/api-best-practises/)
- [Paper 1.21.4 Player#setPlayerProfile](https://jd.papermc.io/paper/1.21.4/org/bukkit/entity/Player.html)
- [Paper 1.21.4 PlayerProfile properties](https://jd.papermc.io/paper/1.21.4/com/destroystokyo/paper/profile/PlayerProfile.html)
