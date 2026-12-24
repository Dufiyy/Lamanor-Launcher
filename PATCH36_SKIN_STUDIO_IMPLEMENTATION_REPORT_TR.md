# Lamanor Launcher PATCH36 — Skin Studio uygulama ve denetim raporu

**Paket taban sürümü:** `0.1.2`  
**Çalışma kimliği:** `0.1.2-patch36-skin-studio-public-api-yggdrasil`  
**Hedef:** Windows 10/11 x64 · Electron · Node.js 22.12+  
**Durum:** Kaynak kodu ve birim testlerinin önemli bölümü tamamlandı; gerçek Microsoft/alternatif sağlayıcı/Minecraft Windows kabul testi bekliyor.

> PATCH36, `0.1.2` paket sürümünü değiştirmez. Bu, geliştirme ve doğrulama paketi olarak hazırlanmıştır; `0.1.3` Stable yayını değildir. GitHub Release/tag geçmişine veya uzak manifestlere işlem yapılmamıştır.

## 1. Kullanıcı tarafından bildirilen sorunlar

1. Skin arama/önizleme mevcut olsa da kullanıcı adıyla arama eski Mojang uç noktasına bağımlıydı ve kalıcı cache davranışı yetersizdi.
2. Launcher içinde seçilen yerel skin, kullanıcının Minecraft hesabındaki resmî skin'i değiştirmediği için standart çevrimiçi sunucularda eski profil skin'i görünmeye devam edebiliyordu.
3. Microsoft hesabı skin upload altyapısı bulunmasına karşın hesap profilindeki aktif skin'i yeniden okuyup arayüzde gösteren ve upload sonrasında sonucu doğrulayan akış eksikti.
4. Alternatif Yggdrasil sağlayıcıları için hesap seçimi, token saklama ve oyunun bu kimlikle başlatılması tek bir tamamlanmış akış değildi.
5. Yerel skin motorunun çevrimiçi hesap görünümünü ezmesi riski vardı.

## 2. Yeni mimari — hesap türleri birbirinden ayrıldı

Skin Studio artık üç ayrı hesap/uygulama yolunu yönetir:

| Mod | Ne yapar? | Görünürlük sınırı |
|---|---|---|
| Public Mojang skin lookup | Kullanıcı adıyla mevcut Java profilinin skin PNG'sini bulur ve önizleme/kütüphaneye verir. | Başka oyuncunun skin'ini okur; giriş veya skin değiştirme yapmaz. |
| Microsoft / Minecraft | OAuth ile kullanıcının kendi hesabını bağlar, aktif skin'i okur ve seçilen PNG'yi resmî Minecraft profil endpoint'ine yüklemeyi dener. | Standart çevrimiçi sunucularda resmî profile göre görünür; özel sunucu skin sistemi farklı davranabilir. |
| Ely.by / LittleSkin Yggdrasil | Seçilen alternatif sağlayıcı hesabına giriş yapar, Minecraft profilini seçer ve authlib-injector ile oyunu o sağlayıcının oturumuyla açar. | Sağlayıcıyı destekleyen istemci/sunucu ortamlarıyla sınırlıdır; Mojang/Microsoft profilini değiştirmez. |
| Offline / LocalSkin | Mevcut yerel CustomSkinLoader yolunu kullanır. | Yerel istemci görünümüdür; dosya sunucuya otomatik yüklenmez. |

Resource pack yöntemi ana skin motoru yapılmadı. Resource pack, varsayılan Steve/Alex doku dosyalarını etkileyebilir; çevrimiçi profilin UUID'sine bağlı kişisel skin'ini genel olarak değiştirmez.

## 3. Public Mojang skin lookup

Yeni modül: `src/public-skin-service.js`

Akış:

1. Java kullanıcı adı 3–16 karakter kurallarıyla doğrulanır.
2. Önce `api.minecraftservices.com/minecraft/profile/lookup/name/{username}` sorgulanır; gerektiğinde `api.mojang.com/minecraft/profile/lookup/name/{username}` alternatifine geçilir.
3. Dönen UUID ve kanonik kullanıcı adı doğrulanır.
4. Session Server `sessionserver.mojang.com/session/minecraft/profile/{uuid}?unsigned=false` sorgulanır.
5. `textures` özelliğinin imzalı olması beklenir; Base64 JSON çözülür.
6. Skin URL'si yalnızca HTTPS `textures.minecraft.net` alan adına izin verecek şekilde doğrulanır.
7. PNG boyutu ve 64×64 IHDR bilgisi kontrol edilir.
8. SHA-256 alınır; UUID bazlı PNG ve schema kontrollü index cache'e atomik olarak yazılır.

Cache varsayılan olarak 15 dakika, üst sınırı 500 kayıt. Aynı kullanıcı adı için eşzamanlı sorgular birleştirilir. Zorla yenileme seçeneği vardır. İki dakikalık pencerede uygulama başına 180 isim-lookup çağrısıyla (yaklaşık 200 sınırının altında güvenlik payı) ayrıca yerel limit uygulanır. HTTP 429 ve `Retry-After` bilgisi kullanıcıya yeniden deneme süresi olarak yansıtılır. Dış URL'den gelen doku adresleri keyfî hostlara yönlendirilemez.

Renderer yalnızca IPC ile `skin-lookup-username` çağırır; ağ ve dosya/cache erişimi ana süreçte kalır.

## 4. Microsoft hesabının resmî skin akışı

Mevcut `src/minecraft-account.js` PKCE + sistem tarayıcısı OAuth akışı korundu ve genişletildi.

- Refresh token yalnızca Electron `safeStorage` ile şifreli olarak saklanır.
- Parola renderer tarafından istenmez; Microsoft'un kendi tarayıcı girişinde kalır.
- `getProfile()` Minecraft Services `GET /minecraft/profile` çağrısını yapar; bağlı UUID ile dönen UUID'yi eşleştirir ve `ACTIVE` skin kaydını seçer.
- Renderer aktif skin dokusunu yalnızca `textures.minecraft.net` URL'si doğrulandıktan sonra gösterir.
- `applySkin()` PNG'yi `POST /minecraft/profile/skins` multipart `variant` + `file` olarak gönderir.
- Upload yanıtı tek başına başarı sayılmaz: profil tekrar okunur; UUID, `ACTIVE` durumu, model ve skin kimliği kontrol edilir.
- 401, 403 ve 429 durumları ayrı açıklanır. Servis reddi başarılı yükleme olarak gösterilmez.
- `minecraft-account-apply-skin` IPC yalnızca Microsoft hesap modu seçiliyken çalışır.

**Yapılandırma engeli:** `src/remote-config.json` içindeki `microsoftClientId` boş bırakılmıştır. Uygulamanın kendi Microsoft Entra public-client Application (client) ID değeri yapılandırılmadan gerçek OAuth/skin upload testi yapılamaz. Client ID gizli anahtar değildir; client secret uygulamaya eklenmemelidir. Başka bir launcher'ın Client ID'si kullanılmaz. Alternatif environment variable: `LAMANOR_MICROSOFT_CLIENT_ID`.

## 5. Ely.by ve LittleSkin Yggdrasil hesapları

Yeni modül: `src/yggdrasil-account.js`

Yalnızca aşağıdaki sabit HTTPS API kökleri kabul edilir:

- Ely.by: `https://authserver.ely.by/api/authlib-injector`
- LittleSkin: `https://littleskin.cn/api/yggdrasil`

Kullanıcının özel API adresi girmesine izin verilmez. Sağlayıcı metadata'sı ve `skinDomains` listesi doğrulanır. Standart Yggdrasil `authenticate`, `refresh`, `invalidate` ve çoklu profil seçimi işlemleri kullanılır.

Güvenlik ve hesap işleme:

- Parola yalnızca seçilen sağlayıcının HTTPS giriş çağrısında kullanılır; diske yazılmaz.
- Ely.by için isteğe bağlı 6–8 haneli OTP alanı bulunur ve sağlayıcının desteklediği parola/OTP biçimi uygulanır.
- Bir hesapta birden fazla Minecraft profili bulunursa token yalnızca kısa süreli bellekte tutulur; kullanıcı profil seçince oturum tamamlanır.
- Access/client tokenları Electron `safeStorage` ile şifrelenir. Güvenli depolama yoksa hesap kaydı oluşturulmaz.
- Status IPC token veya parola döndürmez.
- Hesap silme işleminde sağlayıcı invalidate çağrısı denenir ve yerel kayıt silinir.
- Microsoft, Ely.by, LittleSkin ve offline hesap seçimleri kalıcı olarak ayrılır. Bağlantı/refresh hatasında başka hesaba sessiz geçiş yapılmaz.

## 6. Authlib-injector ve gerçek oyun başlatma

Yeni modül: `src/authlib-injector.js`

- Authlib-injector `1.2.8` / build `56` sürümüne sabitlenmiştir.
- SHA-256 sabiti: `9c7f4343e6c82034958ffb48c14a2cb0c85928be7283103ce17da00c6d5a7b10`.
- Yalnızca sabit release metadata ve izin verilen HTTPS indirme hostları kabul edilir.
- İndirme yönlendirmeleri host allowlist'iyle sınırlıdır.
- JAR boyutu, ZIP imzası, `Premain-Class` bildirimi ve SHA-256 kontrol edilmeden Java agent çalıştırılmaz.
- Sağlayıcı metadata'sı ile authlib-injector artifact release metadata'sı ayrı JSON şemaları olarak ele alınır. `-Dauthlibinjector.yggdrasil.prefetched` içine sağlayıcının metadata JSON'u Base64 olarak yazılır; indirme release JSON'u yazılmaz.
- Sağlayıcı metadata'sı 15 dakika bellekte cache edilir.
- Doğrulanmış JAR diskteyse release metadata sunucusuna tekrar erişmeden yeniden kullanılır; seçili sağlayıcının metadata'sı yine ayrı doğrulanır.
- Java agent yalnızca Yggdrasil modu seçildiğinde eklenir. Çevrimdışı ve Microsoft oturumlarına uygulanmaz.
- `-Dauthlibinjector.*` reserved parametreleri kullanıcı ek JVM argümanlarından ve sürüm metadata'sından filtrelenir.

## 7. Skin çakışması ve oyun başlatma

`main.js` başlatma hattında:

- Microsoft modunda Minecraft Services'ten yenilenen oturum kimliği kullanılır.
- Yggdrasil modunda seçilen sağlayıcı tokenı yenilenir, profil UUID/ismi kontrol edilir, metadata ve doğrulanmış authlib-injector hazırlanır.
- Offline modunda mevcut legacy kimlik kullanılır.
- Herhangi bir çevrimiçi oturum yenilemesi başarısızsa başka hesap moduna sessiz geçiş yapılmaz.
- Microsoft veya Yggdrasil oturumu varken eski `active_skin.json` yerel görünümü çevrimiçi profil skin'inin üzerine yazılmaz.
- Offline modunda mevcut CustomSkinLoader LocalSkin akışı devam eder.

## 8. Değişen / eklenen ana dosyalar

| Dosya | İşlev |
|---|---|
| `src/public-skin-service.js` | Public profil/texture sorgusu, PNG doğrulama ve cache |
| `src/yggdrasil-account.js` | Ely.by/LittleSkin login, token saklama, profil seçme ve refresh |
| `src/authlib-injector.js` | Sabit sürüm/SHA, JAR doğrulama, provider metadata prefetch |
| `src/auth-selection.js` | Offline/Microsoft/Yggdrasil mod seçimi |
| `src/minecraft-launch-auth.js` | Microsoft ve Yggdrasil kimliklerini launch argümanlarına dönüştürme |
| `src/minecraft-account.js` | Microsoft profilini okuma ve skin upload sonrası ACTIVE doğrulaması |
| `main.js` | IPC, hesap modu ve oyun başlatma entegrasyonu |
| `preload.js` | Sınırlı renderer IPC API |
| `index.html` | Skin Studio hesap kartları, public lookup, aktif hesap modu ve sağlayıcı girişi |
| `tools/test-*.js` | Public skin, Yggdrasil, auth selection, authlib ve Microsoft testleri |
| `package.json` | PATCH36 regresyon testleri `npm run check` içine eklendi |

## 9. Test ve doğrulama durumu

### Bu çalışma ortamında başarılı olanlar

- `node tools/check-project.js --source-only` — başarılı. JavaScript dosyaları, HTML inline scriptleri, 95 IPC sözleşmesi, sürüm, build/update sözleşmeleri ve PATCH36 Skin Studio kontrolleri geçti.
- `tools/test-public-skin-service.js` — başarılı: profile lookup, signed texture parse, UUID/URL/PNG kontrolü, cache, force refresh, HTTP 429.
- `tools/test-yggdrasil-account.js` — başarılı: sağlayıcı allowlist, metadata, parola saklamama, şifreli token, çoklu profil, token redaction, refresh, aktif oturum, logout.
- `tools/test-auth-selection.js` — başarılı.
- `tools/test-minecraft-launch-auth.js` — başarılı.
- `tools/test-minecraft-account.js` — başarılı: Microsoft profile, skin upload POST, yeniden profil okuma, ACTIVE/model/id doğrulaması.
- `tools/test-local-skin-engine.js` — başarılı.
- `tools/test-shader-runtime-policy.js` — başarılı.
- `tools/test-instance-profile.js` — başarılı.
- `tools/test-mod-metadata.js` — başarılı.
- `tools/test-skin-resource-pack.js` — başarılı.
- `tools/test-update-channel.js`, `tools/test-release-workflow.js`, `tools/test-release-history.js` — başarılı.

### Bu ortamda tamamlanamayanlar

Bu izole geliştirme ortamında `npm ci` ağ/bağımlılık indirme aşaması zaman aşımına uğradı. Bu yüzden `adm-zip` ve Electron paketleri bulunmadığından `tools/test-authlib-injector.js` ve tam `npm run check` burada çalıştırılamadı. Kaynak sözdizimi ve kontrol sözleşmesi geçti; fakat authlib JAR testi tamamlanmış kabul edilmemelidir. Kullanıcının Windows bilgisayarında `npm ci` tamamlandıktan sonra `npm run check` bu testi de çalıştıracaktır.

### Henüz gerçek ortamda test edilmemişler

- Lamanor Microsoft Client ID ile gerçek tarayıcı OAuth, Xbox/XSTS ve Java profile doğrulaması.
- Gerçek Minecraft Java hesabında skin yükleme ve sunucuda skin'in görünmesi.
- Gerçek Ely.by hesabıyla login/OTP, profil seçimi ve oyun açılışı.
- Gerçek LittleSkin hesabıyla login, profil seçimi ve oyun açılışı.
- İndirilmiş authlib-injector JAR'ın gerçek Java/Minecraft sürümünde çalışması.
- Farklı online/offline/özel skin sunucusu davranışları.
- Temiz Windows 10/11 NSIS build ve kurulum testi.

## 10. Kullanıcı için sonraki adım

Yeni ZIP ayrı bir klasöre çıkarılmalı; eski çalışma klasörü silinmemelidir. Proje klasöründe:

```cmd
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

Önce `npm run check` çıktısı doğrulanmalı. Sonra Skin Studio'da public oyuncu araması denenmeli. Microsoft Client ID yapılandırılmadan Microsoft hesabı giriş/skin upload düğmesinin çalışması beklenmemeli. Ely.by/LittleSkin hesabı test edilecekse parola yalnızca Lamanor uygulamasındaki sağlayıcı giriş alanına yazılmalı; parola veya token hiçbir sohbet mesajına gönderilmemelidir.

**Yayın kararı:** PATCH36 geliştirme ZIP'i, gerçek Windows + Minecraft + sağlayıcı kabul testleri tamamlanmadan Stable olarak yayınlanmamalıdır.
