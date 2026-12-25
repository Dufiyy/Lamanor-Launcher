> **ÖNEMLİ — Bu belge tarihsel PATCH47 sürümünü anlatır.** PATCH47'de UUID tabanlı kod akışı eklenmiş olsa da eski Lamanor hesap manager/IPC/preload/API parçaları pakette kalmıştı. “Lamanor hesabı gerekli” hatasını kökten kaldıran güncel paket **PATCH48**'dir. Yeni kurulum için bu dosyadaki eski paket bağlantılarını ve komutları değil, `PATCH48_NO_LAMANOR_ACCOUNT_ROOT_FIX_TR.md` ve `docs/UUID_ONLY_SKIN_NETWORK_TR.md` belgelerini izleyin.

# Lamanor Launcher PATCH47 — Hesapsız Minecraft UUID Skin Network

## Özet

PATCH47, Görünümler bölümünde oyuncudan Lamanor e-posta/parola hesabı istemez. Oyuncunun kimliği Minecraft Java UUID'sidir. Fakat UUID bir kullanıcı adı gibi yazılarak doğrulanamaz: UUID'yi bilen herkes başka bir oyuncuyu taklit etmeye çalışabilir. Bu nedenle sahiplik, **online-mode Paper sunucusunda tek kullanımlık kod** ile doğrulanır.

Oyuncu Lamanor'da kod üretir, kendi Minecraft Java hesabıyla LamanorSkinBridge kurulu Paper sunucusuna girer ve `/lamanorskin link KOD` komutunu yazar. Eklenti UUID'yi oyuncunun doğrulanmış Paper oturumundan alır; kullanıcının yazdığı UUID'ye güvenmez. Kod sunucuda bir kez tüketilir ve cihaz anahtarı o UUID'ye bağlanır.

Bu yöntem:

- Oyuncu başına Lamanor kaydı, e-posta doğrulaması veya Lamanor parolası istemez.
- Skin paylaşımı için Microsoft OAuth / Minecraft Services skin-upload API'sini kullanmaz.
- Microsoft Client ID'yi skin yayınlama yolundan çıkarır.
- Cihaz anahtarını Electron `safeStorage` ile şifreli saklar; sunucuda anahtarın kendisi değil SHA-256 özeti tutulur.
- Skin PNG'sini sunucuda doğrular ve MineSkin ile imzalı texture üretir.
- LamanorSkinBridge kurulu aynı online-mode Paper sunucusuna giren Vanilla, Fabric, Forge, Prism, Lamanor veya başka launcher istemcilerine imzalı skin'i iletir. İstemcilerin Lamanor modu kurması gerekmez.
- Skin işlemi sırasında Minecraft sürümünü, loader'ı veya aktif profili değiştirmez.

## Önemli sınırlar

1. **Sadece UUID yazmak güvenli değildir.** UUID gizli parola değildir ve başkasının UUID'si bilinebilir. Kodla eşleştirme, oyuncunun o UUID'nin sahibi olduğunu gerçek çevrimiçi oyun oturumuyla kanıtlar.
2. Oyuncu Lamanor hesabı açmaz; ancak Minecraft sunucusuna girmek için kendi geçerli Minecraft Java oyun oturumunu kullanır. Bu, normal Minecraft girişidir, Lamanor giriş sayfası değildir.
3. Farklı launcher kullanan oyuncular, **LamanorSkinBridge kurulu aynı Paper sunucusunda** birbirlerinin özel skinlerini görür. Lamanor, eklentisiz/başka bir sunucunun oyuncu profilini uzaktan değiştiremez.
4. Skin'in Lamanor eklentisi olmayan bütün sunucularda da görünmesi istenirse Minecraft hesabının resmî profil skin'i ayrıca değiştirilmelidir. PATCH47'nin merkezi UUID ağı bu küresel profil güncellemesinin yerine geçmez.
5. Oyuncular Lamanor hesabı açmaz; ancak ağın sahibi bir kez Supabase, Vercel ve imzalı texture üreticisi ayarlarını yapmalıdır. Vanilla istemcilere kabul edilen imzalı texture üretmek için `MINESKIN_API_KEY` Vercel'de sunucu tarafında tutulur. Bu anahtar oyunculara verilmez.

## Mimari ve güvenlik

1. Launcher 256-bit rastgele cihaz tokenı oluşturur. Token, Windows/Electron işletim sistemi güvenli depolamasıyla şifrelenerek `lamanor-uuid-skin-device.enc` dosyasında saklanır.
2. Launcher 10 dakika geçerli, tek kullanımlık bir kod ister. Sunucuda yalnızca kodun SHA-256 özeti saklanır. Aynı cihaz için yeni kod üretildiğinde önceki bekleyen kod geçersiz kılınır; kod üretimi en az 10 saniyelik sınıra tabidir.
3. Oyuncu kendi orijinal/online Minecraft oturumuyla Paper sunucusuna girdiğinde eklenti `Player#getUniqueId()` ve `Player#getName()` değerlerini alır. UUID kullanıcı tarafından komuta yazılmaz.
4. Eklenti `LAMANOR_BRIDGE_SHARED_SECRET` ile API'ye doğrulama isteği gönderir. API `onlineMode: true`, doğru sunucu anahtarı ve kullanılmamış kodu kontrol eder. Supabase RPC kodu atomik olarak tüketir.
5. Cihaz tokenı ile eşleştirilmiş UUID, her skin yayınlama isteğinin kapsamıdır. Bir cihaz tokenı başka UUID'ye geçirilemez. Kullanıcı cihazı kaldırırsa token iptal edilir.
6. API PNG boyutunu/formatını doğrular, MineSkin imza işi oluşturur, imzalı `textures` değerini saklar ve bu UUID için etkinleştirir.
7. Paper eklentisi her oyuncunun UUID'si için `skin.resolve` yapar; dönen UUID'nin çevrimiçi oyuncunun UUID'si ile aynı olduğunu kontrol eder. İmzalı `textures` özelliğini Paper profilinde uygular.

## Dosyalar

- `src/uuid-skin-network.js`: istemcide cihaz tokenı, şifreli saklama, kod oluşturma, durum ve skin yayınlama.
- `main.js`: yeni UUID Skin Network IPC işlemleri.
- `preload.js`: renderer'a sınırlı `uuidSkinNetwork` arayüzü.
- `index.html`: Lamanor e-posta/parola formu kaldırılmış Görünümler paneli, tek kullanımlık UUID eşleştirme UI'si.
- `api/skin-network.js`: hesapsız `guest.*` API rotaları, UUID skin çözümleme ve eski hesap akışlarıyla geriye dönük uyumluluk.
- `vercel-skin-network/lib/core.js`: UUID, kod, PNG, cihaz tokenı ve imzalı texture doğrulaması.
- `supabase/patch47_uuid_only_skin_network.sql`: PATCH46 şemasına eklenecek hesapsız UUID tabloları ve RPC'leri.
- `supabase/lamanor-skin-network-schema.sql`: yeni kurulumlar için temel şema + PATCH47 nesneleri.
- `server-plugin/lamanor-skin-bridge/`: Paper sunucu eklentisi.

## Kurulum — bir kez sunucu sahibi/yayıncı tarafından yapılır

### 1. Supabase

**PATCH46 altyapısı zaten canlıdaysa:** Supabase Dashboard → SQL Editor'de yalnızca `supabase/patch47_uuid_only_skin_network.sql` dosyasını bir kez çalıştır.

**Yeni Supabase projesiyse:** `supabase/lamanor-skin-network-schema.sql` dosyasının tamamını bir kez çalıştır. Bu dosya temel PATCH46 tablolarını ve PATCH47 hesap gerektirmeyen UUID tablolarını içerir.

İki dosyayı arka arkaya çalıştırmak zorunda değilsin. Mevcut PATCH46 projesinde tam temel şemayı yeniden uygulamak yerine PATCH47 migration'ını çalıştır.

### 2. Vercel

Projede şu dosyaların deploy edildiğinden emin ol:

- `api/skin-network.js`
- `vercel-skin-network/lib/core.js`

Vercel → Project → Settings → Environment Variables bölümünde aşağıdaki değerleri tanımla:

| Değişken | Gerekli mi? | Açıklama |
|---|---:|---|
| `SUPABASE_URL` | Evet | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Evet | Yalnızca sunucu tarafında; asla Launcher/GitHub public kaynak koduna konmaz |
| `MINESKIN_API_KEY` | Evet | İmzalı texture üretimi; yalnızca Vercel'de tutulur |
| `LAMANOR_BRIDGE_SHARED_SECRET` | Evet | Paper ve Vercel arasında ortak rastgele anahtar |
| `SUPABASE_ANON_KEY` | PATCH47 akışı için hayır | Yalnızca eski Lamanor e-posta/parola uç noktaları tutulacaksa opsiyonel |
| `LAMANOR_PUBLIC_URL` | PATCH47 akışı için hayır | Yalnızca eski e-posta doğrulama akışı için opsiyonel |

MineSkin API anahtarı: <https://account.mineskin.org/keys>. Oyuncuların MineSkin hesabı açması gerekmez; anahtar Lamanor servisinin sunucu ayarıdır.

Vercel deploy tamamlandıktan sonra şu adres tarayıcıda JSON readiness yanıtı vermelidir:

`https://lamanor-skin-network.vercel.app/api/skin-network?action=network.status`

Yanıtta `mineSkinSigningConfigured: true` ve `paperBridgeConfigured: true` görülmeli. Değer `false` ise Vercel env değerini kontrol edip yeniden deploy et.

### 3. Ortak Paper/Vercel anahtarını üret

Windows CMD/PowerShell veya Node.js bulunan bir makinede:

```bat
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

64 karakterlik hexadecimal değer üretir. Aynı değeri:

- Vercel `LAMANOR_BRIDGE_SHARED_SECRET` değişkenine,
- Paper `plugins/LamanorSkinBridge/config.yml` içindeki `bridgeSecret` alanına

yaz. Bu değeri Launcher'a, GitHub'a, Discord'a veya kullanıcılara koyma. Gerçek anahtarı örnek dosyaya yazma.

### 4. Paper sunucusu

Gerekenler:

- Paper 1.21.4 (eklenti `paper-api:1.21.4-R0.1-SNAPSHOT` ile derlenir).
- Java/JDK 21.
- Gradle 8.10.2 veya daha yeni 8.x sürümü.
- `server.properties` içinde `online-mode=true`.

Eklentiyi şu klasörde derle:

```text
server-plugin/lamanor-skin-bridge
```

Windows CMD:

```bat
build.bat
```

Linux/macOS:

```bash
./build.sh
```

Başarılı derleme çıktısı:

```text
build/libs/lamanor-skin-bridge-1.0.0.jar
```

Bu JAR'ı Paper sunucusunun `plugins/` klasörüne kopyala. Sunucuyu bir kez başlatıp kapat. Oluşan `plugins/LamanorSkinBridge/config.yml` dosyasını aç:

```yaml
apiEndpoint: 'https://lamanor-skin-network.vercel.app/api/skin-network'
bridgeSecret: 'Vercel LAMANOR_BRIDGE_SHARED_SECRET ile aynı 64 karakter'
requestTimeoutMillis: 8000
cacheSeconds: 10
syncOnlinePlayersSeconds: 10
```

Sunucuyu yeniden başlat. Konsolda `Lamanor Skin Bridge enabled` mesajını görmelisin. Pair komutu `online-mode=false` sunucuda çalışmaz; güvenlik için kasıtlı olarak kapalıdır.

## Kurulum — Launcher geliştirici/test bilgisayarında

Node.js 22.12.0 veya üzeri gereklidir.

```bat
cd /d C:\Lamanor\PATCH47
npm ci --include=dev --no-audit --no-fund
npm run check:uuid-skin-network
npm run check:skin-network
npm run check:source
npm start
```

`src/remote-config.json` içinde `skinNetworkApiUrl` alanı canlı HTTPS endpoint'i göstermelidir. Varsayılan proje URL'si zaten `https://lamanor-skin-network.vercel.app/api/skin-network` olarak yapılandırılmıştır. Gerçek üretim alan adın farklıysa bu değeri değiştir.

Windows kurulum paketi üretmek için:

```bat
npm run build:win
```

Çıktı `dist/` klasöründe oluşur. Bu kaynak paketi kendi başına hazır bir EXE değildir.

## Oyuncunun kullanımı — Lamanor hesabı olmadan

1. Lamanor Launcher → **Görünümler** sekmesine gir.
2. Skin listesinden istediğin PNG görünümü seç.
3. **Tek kullanımlık UUID kodu oluştur** düğmesine bas. Kod 10 dakika geçerlidir.
4. Minecraft'ı normal Minecraft Java hesabınla aç. İstediğin launcher kullanılabilir.
5. `LamanorSkinBridge` kurulu online-mode Paper sunucusuna bağlan.
6. Minecraft sohbetine Launcher'ın verdiği gerçek kodla şu komutu yaz:

```text
/lamanorskin link ABCDE-FG234
```

7. Oyunda UUID eşleştirildi mesajını bekle. Launcher'daki durum `Minecraft UUID doğrulandı` olmalı.
8. Lamanor'a dön, skinini seç ve **Lamanor ağına yayınla** düğmesine bas.
9. MineSkin imzası tamamlandığında skin etkinleşir. Aynı sunucudaki diğer launcher kullanıcıları görünümü alır.

Bu adımlar sırasında Lamanor e-posta/parola hesabı açılmaz; Microsoft OAuth penceresi veya Minecraft Services skin upload çağrısı çalışmaz. Minecraft'a bağlanmak için kullandığın normal oyun oturumu yine gereklidir.

## Sorun giderme

| Belirti | Kontrol |
|---|---|
| `API adresi yapılandırılmamış` | `src/remote-config.json` içindeki `skinNetworkApiUrl` ve Vercel deployment URL'sini kontrol et. |
| `Paper Bridge doğrulama anahtarı yapılandırılmamış` | Vercel `LAMANOR_BRIDGE_SHARED_SECRET` eksik veya 32 karakterden kısa. |
| `Paper Bridge sunucu anahtarı geçersiz` | Vercel env ile Paper `config.yml` içindeki `bridgeSecret` birebir aynı olmalı. |
| `online-mode=false` | `server.properties` içinde `online-mode=true` yap; Paper'ı yeniden başlat. Offline UUID'ler güvenilir kimlik değildir. |
| Kod geçersiz/süresi dolmuş/kullanılmış | Launcher'dan yeni kod oluştur; eski kodu tekrar kullanma. |
| `MINESKIN_API_KEY` eksik | Vercel env'e anahtarı ekle ve deployment'ı yeniden yap. |
| Skin imza işi uzun sürüyor | Launcher durum kontrolünü sürdürür; MineSkin API durumu ve Vercel loglarını kontrol et. |
| Başka launcher skin'i görmüyor | O oyuncu aynı Paper sunucusuna mı girdi? Sunucuda plugin etkin mi? Sunucu `online-mode=true` mi? `skin.resolve` API endpoint'i `found:true` ve imzalı texture döndürüyor mu? |
| Skin sadece yeni girenlerde görünüyor | Eklenti güncelleme zamanlayıcısını ve Paper `setPlayerProfile` API uyumluluğunu kontrol et; oyuncu için `/lamanorskin refresh <oyuncu>` kullan. |
| PC değişti veya cihaz dosyası kayboldu | Yeni bilgisayarda yeni kod oluşturup Minecraft UUID'yi yeniden eşleştir. Eski cihaz tokenını launcher'daki cihazı unut işlemiyle iptal et. |

## Güvenlik notları

- Supabase service-role anahtarını ve MineSkin anahtarını asla Launcher'a ekleme.
- `bridgeSecret` yalnızca Paper sunucusu ve Vercel ortamında bulunmalı.
- `lamanor-uuid-skin-device.enc` dosyası bir erişim anahtarı içerir; Windows kullanıcı hesabı dışına kopyalama veya herkese gönderme.
- UUID ve imzalı skin profili oyuncu görünürlüğü için public çözümleme endpoint'inde sunulur; cihaz tokenı public endpoint'te verilmez.
- `online-mode=false` sunucuda UUID bağlama yapılmaz.
- GitHub hesabının parolasını, kişisel erişim tokenını veya MineSkin/Supabase gizli anahtarlarını sohbet içinde paylaşma. Bu kaynak paketi hazırlamak için GitHub hesabına erişim gerekmiyor.

## PATCH47 test kapsamı ve sınırlar

Çalıştırılan başarılı komutlar:

- `npm run check:uuid-skin-network`
- `npm run check:skin-network`
- `npm run check:source`

`npm run check` genel projenin daha geniş test zincirinde `tools/test-authlib-injector.js` aşamasında `adm-zip` eksik olduğundan durdu. `package-lock.json` içinde paket bulunur; temiz bilgisayarda `npm ci` tamamlandığında tekrar çalıştırılmalıdır.

Bu geliştirme ortamında Gradle komutu bulunmadığından Paper JAR derlenmedi. Vercel deploy, Supabase SQL çalıştırılması, MineSkin anahtarı, gerçek Paper sunucusu ve iki farklı launcher ile canlı uçtan uca test de bu aşamada yapılmadı. Dolayısıyla kaynak/test sözleşmeleri başarılı olsa da canlı sunucu görünürlüğü ancak kurulumdan sonra doğrulanabilir.
