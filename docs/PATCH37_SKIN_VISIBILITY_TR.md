> **Tarihsel belge:** PATCH37 yerel Vanilla resource-pack ve fallback-JAR ara düzeltmesini anlatır. PATCH39 ana görünüm akışında bu yerel fallback'ler kullanılmaz; resmî Minecraft Java skin profili + Lamanor Skin Network kullanılır. Güncel belgeler: `LAMANOR_SKIN_NETWORK_PATCH39_TR.md`, `LAMANOR_SKIN_NETWORK_DEPLOY_TR.md`.

# Lamanor PATCH37 — Görünüm seçimi, Vanilla ve çok oyunculu görünürlük

**Paket tabanı:** `0.1.2`  
**Çalışma kimliği:** `0.1.2-patch37-vanilla-resourcepack-and-account-skin-routing`  
**Hedef:** Windows 10/11 x64 · Electron · Minecraft Java Edition

Bu belge PATCH36'dan sonra bildirilen şu davranışları ele alır:

- Görünümler bölümünden seçilen skin tek oyunculuda görünmüyor.
- Kullanıcı Vanilla seçtiği hâlde skin uygularken launcher Fabric profiline geçiyor.
- Kendi sunucusunda ve diğer çok oyunculu sunucularda önceki skin görünmeye devam ediyor.

## 1. Kök neden ve doğru teknik ayrım

Minecraft Java'da aynı PNG'yi üç farklı yolla kullanmak mümkündür; fakat bunlar aynı sonucu vermez:

| Yol | Tek oyunculu | Çok oyunculu | Diğer oyuncular görür mü? | Vanilla desteği |
|---|---|---|---|---|
| Microsoft/Minecraft Java profil skin'i | Evet | Standart online-mode sunucularda genellikle evet | Evet, sunucu kendi skin sistemini zorlamıyorsa | Evet |
| CustomSkinLoader LocalSkin | Evet | Bu istemcide, modun doku önceliğine göre | Hayır; PNG sunucuya yüklenmez | Hayır, mod gerekir |
| Lamanor Vanilla fallback resource pack + JAR | Offline istemcide varsayılan Steve/Alex fallback dokuları | Sunucunun gönderdiği özel skin'i ezmez | Hayır | Evet, sınırlı |
| Ely.by/LittleSkin Yggdrasil profili | Evet, o kimlikle | Sağlayıcıyı destekleyen sunucularda | Sunucu/sağlayıcı uyumuna bağlı | authlib-injector ile |

Önceki akışta iki hata vardı:

1. Renderer'daki skin uygulama fonksiyonu Vanilla seçilince `selectOrInstallLoaderProfile(..., 'fabric')` çağırıyordu. Bu nedenle kullanıcının seçtiği Vanilla profil değişebiliyordu.
2. Yerel `active_skin.json` kaydının bulunması gerçek oyuncu skin'inin değiştiği anlamına gelmiyordu. Vanilla çevrimiçi Microsoft oturumunda texture, hesap profilinden gelir. Yerel fallback JAR bu resmî skin'i değiştiremez. Sunucu tarafındaki SkinRestorer benzeri bir plugin de eski görünümü ayrıca zorlayabilir.

## 2. PATCH37 ile yapılan düzeltmeler

### 2.1 Vanilla profili artık korunur

- `window.applySkinToMinecraft()` içinden otomatik Fabric profili oluşturma/seçme çağrısı kaldırıldı.
- Uygulama isteği seçili Minecraft sürümü ve loader ile ana sürece gönderilir.
- Ana süreç `getModsProfile(version, loader)` ile gerçek profili çözümler.
- `apply-skin-from-data` IPC'si yalnızca `offline` auth modunda yerel skin uygular.
- `profile.loader === 'vanilla'` olduğunda CustomSkinLoader kurmaya çalışılmaz.
- Vanilla kullanıcıya yalnızca sınırlı fallback seçeneği sunulur; arayüz bu seçeneğin standart çevrimiçi hesap skin'ini veya sunucu skin'ini ezmediğini açıkça belirtir.

### 2.2 Vanilla çevrimdışı fallback JAR güvenli ve eşleşmeli hâle getirildi

- Classic/Slim 64×64 PNG varyantları doğrulanır.
- JAR, seçilen Minecraft sürümünün player texture asset yolları üzerinden hazırlanır.
- Manifest içine `Lamanor-Local-Skin-Runtime: true` yazılır.
- Arşivdeki PNG'ler, boyut ve SHA-256 üzerinden doğrulanır.
- `active_skin.json` içine loader, sürüm, oyuncu adı, engine ve JAR SHA-256 kaydedilir.
- Oyun başlatılırken JAR yalnızca şu koşullarda classpath'e eklenir: loader Vanilla, auth offline, engine beklenen değer, kullanıcı adı eşleşmesi, Minecraft sürümü eşleşmesi, JAR normal dosya ve SHA-256 doğrulaması başarılı.
- Microsoft veya Yggdrasil oturumlarında ve modlu loader'larda bu fallback JAR inject edilmez.

**Sınır:** Bu JAR Vanilla'nın varsayılan Steve/Alex player texture kaynaklarını değiştiren yerel bir fallback'tir. Minecraft Services hesabından veya sunucunun özel skin servisi/plugin'inden gelen dinamik oyuncu texture'ını değiştirdiği iddia edilmez.

### 2.3 Microsoft hesabına resmî skin yükleme ana yol hâline getirildi

Vanilla tek oyunculu ve standart çok oyunculu sunucularda aynı skin'in kullanılabilmesi için resmî hesap profilinin skin'i değiştirilmelidir.

- Görünüm seçildiğinde Microsoft hesabı bağlı ve Client ID hazırsa kullanıcıdan mevcut profil skin'ini değiştirmek için açık onay istenir.
- Client ID hazır fakat hesap bağlı değilse Lamanor güvenli Microsoft tarayıcı girişini teklif eder.
- Giriş başarılı olursa hesap modu Microsoft olarak etkinleşir; Minecraft loader profili değiştirilmez.
- Skin `minecraft-account-apply-skin` ile Minecraft Services'e gönderilir.
- Upload tamamlandıktan sonra profil tekrar okunur ve ACTIVE skin/model doğrulaması yapılır.
- Doğrulanmış seçim `active_skin.json` içine `MicrosoftAccountSkin` engine'iyle yazılır. Böylece önceki yerel fallback kaydı daha sonra yanlışlıkla yeniden etkinleşmez.
- Yerel kaydın yazılması başarısız olursa eski local-only kayıt temizlenmeye çalışılır ve UI uyarı verir; gerçek profil yükleme sonucu yanlış biçimde başarısız gösterilmez.

### 2.4 Yerel fallback artık sessizce başarı gibi sunulmaz

Microsoft Client ID yoksa veya hesap bağlı değilse kullanıcıya sınırlı local-only fallback için ayrı onay gösterilir. Açıklama şunu söyler:

- Bu seçim Microsoft hesabının resmî skin'ini değiştirmez.
- Vanilla çok oyunculuda sunucunun/hesabın eski skin'ini ezemez.
- Modlu profilde CustomSkinLoader yalnızca bu istemcinin görünümünü değiştirir.

Kullanıcı onaylamazsa işlem iptal edilir. Skin yalnızca kütüphanede kayıtlı kalabilir.

## 3. Gerçekten istenen sonucu almak için gerekli yapılandırma

`src/remote-config.json` içinde şu alan mevcut ancak bu geliştirme paketinde boştur:

```json
"microsoftClientId": ""
```

Lamanor'un kendi Microsoft Entra public-client Application (client) ID değeri girilmelidir. Alternatif olarak `LAMANOR_MICROSOFT_CLIENT_ID` ortam değişkeni kullanılabilir. Client secret Electron uygulamasına gömülmemelidir. Başka bir launcher'ın Client ID'si kullanılmamalıdır.

Client ID boşken Lamanor gerçek Microsoft OAuth ve Minecraft Services skin upload işlemini gerçekleştiremez. Bu paket Client ID uydurmaz ve başka uygulamanın kimliğini kullanmaz.

## 4. Windows üzerinde adım adım test

Önce PATCH37 ZIP'ini eski klasörün üzerine yazmadan ayrı bir klasöre çıkar.

```cmd
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

### A. Vanilla profilini koruma

1. Kurulumlar bölümünde mevcut Vanilla sürümünü seç.
2. Görünümler bölümünde bir skin seç.
3. Client ID yoksa çıkan yerel fallback açıklamasını oku; bunun çok oyunculu eski skin'i değiştirmeyeceğini bil.
4. İşlemi iptal edebilir veya sınırlı yerel fallback'i açıkça onaylayabilirsin.
5. İşlemden sonra Kurulumlar bölümüne dön; loader hâlâ Vanilla olmalıdır. Fabric kurulumu/ seçimi otomatik gerçekleşmemelidir.
6. Tek oyunculuya girip üçüncü şahıs görünümünde kontrol et. Bu test yalnızca çevrimdışı default skin fallback yolunu değerlendirir.

### B. Microsoft hesabıyla tek oyunculu + standart çok oyunculu

1. `microsoftClientId` kendi Lamanor uygulama kimliğinle yapılandırılmış olmalı.
2. Skin Studio → Microsoft hesabı bölümünden hesabını bağla. Parolanı Lamanor'un metin alanlarına yazma; sistem tarayıcısındaki Microsoft sayfasını kullan.
3. Görünümler bölümünde skin'i seç.
4. Resmî Minecraft profil skin'inin değişeceğini ve oyun kimliğinin Microsoft olacağını belirten onayı kabul et.
5. İşlem sonunda hesap kartında aktif skin önizlemesi güncellenmeli. Skin Studio'da engine `MicrosoftAccountSkin` görünmeli.
6. Kurulumlar bölümünde aynı Vanilla profilinin seçili kaldığını doğrula.
7. Launcher'dan oyunu başlat; tek oyunculuda skin'i kontrol et.
8. Normal online-mode bir sunucuya bağlan; skin'i kontrol et.

### C. Kendi sunucunda hâlâ eski skin görünürse

Resmî Minecraft hesabındaki aktif skin doğru olduğu hâlde yalnızca kendi sunucunda eski görünüm geliyorsa problem büyük olasılıkla istemci PNG'si değildir. Şunlar kontrol edilmelidir:

- Sunucu `online-mode` kullanıyor mu, yoksa offline-mode/proxy mi?
- SkinRestorer veya benzeri skin plugin'i eski oyuncu skin'ini veritabanında/cache'te tutuyor mu?
- Proxy (Velocity/BungeeCord) oyuncu kimliği ve skin forwarding ayarları doğru mu?
- Sunucu yönetim panelindeki oyuncu skin kaydı güncellenmiş mi?

Sunucu eklentisi eski skin'i zorluyorsa Lamanor'un Vanilla istemcisi bunu uzaktan silemez. Sunucu yazılımı ve kullanılan skin plugin adı öğrenilmeden sunucuya komut veya veri temizleme işlemi uygulanmamalıdır.

### D. Modlu profil

Fabric/Forge/NeoForge/Quilt kullanıyorsan CustomSkinLoader LocalSkin yolu mevcut loader profilinde hazırlanır. Bu yol da otomatik başka bir loader'a geçmez. Yerel skin yalnızca bu istemcinin görünümünü değiştirir; diğer oyuncuların görmesi için resmî profil veya sunucu tarafı skin servisi gerekir.

## 5. Hata raporunda paylaşılacak bilgiler

Sorun devam ederse şu bilgileri gönder:

- Hesap modu: Microsoft / Ely.by / LittleSkin / Offline.
- Minecraft sürümü ve loader (Vanilla/Fabric/Forge/NeoForge/Quilt).
- Skin Studio motor durumu (resmî profil / Vanilla fallback / CustomSkinLoader).
- Sorunun tek oyunculuda mı, tüm sunucularda mı, yalnızca kendi sunucunda mı çıktığı.
- Sunucu türü (Paper, Purpur, Spigot, Fabric, Forge, Velocity vb.) ve skin plugin'i varsa adı.
- Microsoft Client ID yapılandırma durumu; Client ID değerini paylaşmak zorunda değilsin.

Parola, OTP, access token, refresh token veya XSTS token paylaşma.

## 6. Yayın durumu

PATCH37 kaynak kodu değişiklik paketidir; `0.1.3` Stable yayını değildir. Kaynak denetimi ve bağımsız skin hesap testleri geçti. Bu çalışma ortamında `npm ci` ağ zaman aşımına uğradığı ve `adm-zip` modülü eksik kaldığı için authlib-injector arşiv testi ile tam `npm run check` tamamlanamadı. Gerçek Microsoft Client ID, gerçek Minecraft profili, Windows JVM ve sunucu testleri de kullanıcı Windows ortamında yapılmalıdır.


## Ek PATCH37 doğrulaması — Vanilla resource pack

Çevrimdışı Vanilla yerel görünümünde `lamanor-active-skin.zip` artık seçili profilin `options.txt` dosyasında etkinleştirilir. Resource pack her oyun açılışında dosya türü, içerik, PNG ölçüsü, SHA-256 ve gerçek `resourcePacks` listesi üzerinden doğrulanır. Doğrulama geçmezse yeniden üretilir; Microsoft/Yggdrasil çevrimiçi oturumlarında veya başka loader profillerinde otomatik etkinleştirilmez. Classpath JAR sınırlı bir yedek olarak kalır.


## 8. Vanilla fallback resource pack'in gerçek etkinleştirilmesi

Önceki sürümde bir resource pack üretilebildiği hâlde launch aşaması onu her zaman kapatıyordu. PATCH37'nin son düzeltmesinde offline Vanilla görünüm uygulanırken kaynak paketi de oluşturulur, SHA-256 ile doğrulanır ve seçili instance'ın `options.txt` dosyasında etkinleştirilir. Oyun açılışında tekrar doğrulanır; eksik/eski kayıt varsa aktif PNG'den yeniden üretilir. Classpath JAR yedeği de yalnızca aynı offline Vanilla sürüm/kullanıcı eşleşmesinde eklenir. Microsoft/Yggdrasil ve modlu profillerde Vanilla paketi etkinleştirilmez.

Bu yol hâlâ yalnızca varsayılan Steve/Alex fallback dokularını değiştirir; online hesap texture'ı veya sunucu plugin'inin gönderdiği özel skin'i değiştirmez.

Ayrıntılı Microsoft uygulama kaydı ve `Client ID` yapılandırması: `docs/MICROSOFT_SKIN_UPLOAD_SETUP_TR.md`.
