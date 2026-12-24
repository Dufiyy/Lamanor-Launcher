> **Tarihsel belge:** PATCH33/34 hesap ve yerel skin oturumu tasarımıdır. PATCH39'dan itibaren Görünümler kimliği Lamanor hesabı + doğrulanmış Minecraft Java UUID'sidir. Bu eski belge yeni Skin Network kurulumunun yerine geçmez.

# Lamanor PATCH33/34 — Minecraft hesap ve oyun oturumu motoru

## Hedef ve temel karar

Lamanor'da skin dosyasını Minecraft klasörüne kopyalamakla gerçek skin uygulamasını birbirinden ayırıyoruz. Bir PNG'nin `skins/` klasöründe bulunması, saf Vanilla Minecraft'ın onu oyuncunun skin'i olarak kullanacağı anlamına gelmez.

PATCH33'te öncelikli yol, kullanıcının **kendi Microsoft hesabıyla** kimlik doğrulaması yapması ve o hesaba ait Minecraft Java profilinin skin bilgisini Minecraft Services üzerinden değiştirmesidir. Bu yöntem Minecraft loader profiline bağlı değildir: kullanıcı Vanilla, Fabric, Forge, NeoForge veya Quilt seçebilir; Lamanor skin uygulamak için yeni Minecraft sürümü ya da loader kurmaz.

Bu yol, Microsoft hesabının gerçekten Minecraft Java profiline sahip olması ve Minecraft Services'in uygulama kimliğine/isteğe izin vermesi koşuluna bağlıdır. Kodun bulunması veya Microsoft girişinin tamamlanması, servis erişiminin garanti edildiği anlamına gelmez.

## Hesap bağlantısının teknik akışı

1. Launcher, ayarlı `microsoftClientId` değerini kontrol eder. Değer GUID değilse giriş düğmesi devre dışıdır.
2. Electron ana süreci rastgele `state` ve PKCE `code_verifier` üretir.
3. Kullanıcının sistem tarayıcısı Microsoft `consumers` OAuth oturumuna açılır. Launcher parolayı görmez ve parola renderer'a aktarılmaz.
4. Electron, yalnızca `localhost` üzerinde dinamik portlu geçici callback sunucusu açar. `state` eşleşmesi olmadan authorization code kabul edilmez.
5. Authorization code, PKCE verifier ile Microsoft token endpoint'ine gönderilir.
6. Microsoft access token → Xbox Live token → XSTS token → Minecraft Services token değişim zinciri izlenir.
7. `GET /minecraft/profile` ile Minecraft Java profili ve UUID alınır.
8. Refresh token, Electron `safeStorage` üzerinden işletim sistemi korumalı biçimde şifrelenerek `microsoft-account.json` dosyasına yazılır. Renderer'a refresh token verilmez.
9. Skin uygulanırken PNG 64×64 kontrolünden geçer; `variant` (`classic`/`slim`) ve PNG dosyası multipart form olarak `/minecraft/profile/skins` adresine gönderilir.
10. İstek başarılı dönse bile akış tamamlanmış sayılmaz: profil tekrar okunur, UUID'nin bağlı hesapla aynı olduğu ve `ACTIVE` skin modelinin beklendiği doğrulanır.
11. Son uygulanan görünüm adı/modeli yerel şifreli hesap kaydında saklanır; launcher yeniden açıldığında “Son yüklenen” ve aktif seçili görünüm durumu geri yüklenebilir.


### PATCH34 — aynı hesabı oyun başlatmada kullanma

PATCH34, hesap skin motorunu oyun oturumundan bağımsız bırakmamak için bağlantıyı tamamlar: Lamanor'da bağlı ve güvenli kaydı okunabilen Microsoft hesabı varsa oyun başlatılmadan önce Minecraft oturumu yenilenir. Minecraft profil adı/UUID, access token, `userType=msa`, Xbox XUID ve Lamanor Client ID `buildLaunchPlan()` içindeki oyun değişkenlerine aktarılır. Yenileme veya doğrulama başarısızsa launcher çevrimdışı kimliğe sessizce geçmez; açık hata döndürür. Hesap bağlı değilse mevcut offline/legacy akışı korunur.

Bu, kaynak kodundaki entegrasyon durumudur; gerçek kullanım onayı değildir. `src/remote-config.json` içindeki `microsoftClientId` boş olduğundan kendi uygulama kaydı ayarlanmalı, gerçek Minecraft Java hesabıyla skin ve oyun açılışı birlikte test edilmelidir.

## Microsoft uygulama kaydı — geliştirici kurulumu

Bu işlem Lamanor geliştiricisinin kendi Microsoft Entra uygulama kaydını oluşturmasını gerektirir. Başka bir launcher'ın Client ID'si kullanılmamalıdır.

1. Microsoft Entra admin center içinden **App registrations → New registration** aç.
2. Uygulama adı olarak `Lamanor Launcher` kullan.
3. `Supported account types` için kişisel Microsoft hesaplarını kapsayan seçeneği tercih et. Mevcut kod `consumers` authority kullanır; bu nedenle kurumsal/iş-okul hesapları otomatik olarak kapsanmaz.
4. Register tamamlandığında **Application (client) ID** değerini kopyala. Bu bir public-client kimliğidir; parola/client secret değildir.
5. **Authentication → Add a platform → Mobile and desktop applications** bölümüne gir.
6. Redirect URI olarak `http://localhost` ekle. Kod her girişte dinamik localhost portu seçer ve kök callback (`/`) kullanır.
7. Authentication → Advanced settings altında **Allow public client flows** ayarını Microsoft'un güncel istemci kayıt yönergelerine göre etkinleştir.
8. Web app için client secret üretip Electron uygulamasına gömme. Native desktop public client + PKCE kullanılmalıdır.
9. Client ID'yi `src/remote-config.json` içindeki `microsoftClientId` alanına yaz. JSON'da tırnakları koru.
10. `npm run check` ve Windows test paketi oluştur. Gerçek Microsoft hesabıyla kontrollü test yap.

Microsoft'un masaüstü uygulama kaydı yönergesi “Mobile and desktop applications” platformunu, sistem tarayıcısı ve localhost redirect seçeneğini açıklar. Localhost URI'lerinde dinamik port kullanılabilir; yönlendirme yolunun kayıtla eşleşmesi gerekir.

## Servis erişimiyle ilgili önemli belirsizlik

Minecraft Java profili ve skin endpoint'leri `api.minecraftservices.com` altında çalışır. Kullanılan profil okuma ve skin yükleme uçları toplulukça belgelenmiş Minecraft Services API uçlarıdır. Skin yüklemesi `POST /minecraft/profile/skins` üzerinden `variant` ve `file` alanlarını multipart form olarak gönderir.

Ancak bu endpoint'ler için her üçüncü taraf launcher Client ID'sine genel erişim, değişmez bir SLA veya Microsoft tarafından garanti edilen üçüncü taraf SDK desteği varsayılmamalıdır. Bu nedenle PATCH33 kodu:

- Microsoft OAuth girişini Minecraft Java profil sahipliğinden ayrı doğrular.
- Minecraft Services 403 hatasını “skin başarıyla yüklendi” diye yorumlamaz.
- 401, 403 ve 429 durumlarını ayrı kullanıcı hatası olarak gösterir.
- Başarılı upload yanıtından sonra profili tekrar okuyarak doğrular.
- Başka launcher Client ID'sine fallback yapmaz.

**Üretime çıkış kapısı:** Kendi Client ID'nle gerçek sahip olunan Minecraft Java hesabında OAuth → Xbox/XSTS → Minecraft profile → skin upload → profile re-read akışının tamamı test edilmeden bu özellik bütün kullanıcılara hazır ilan edilmemelidir. Eğer Minecraft Services 403 döndürürse bu yalnızca kod hatası olarak ele alınmamalı; uygulama kimliği/servis izinleri ve güncel platform politikası araştırılmalıdır.

## Vanilla, loader ve multiplayer davranışı

### Premium/online Microsoft hesabı

Skin hesaba bağlıdır; Minecraft launcher profilinin loader seçimine bağlı değildir. Hesap skinini standart çevrimiçi doğrulama kullanan sunuculara bağlanan istemciler normalde profilin skin bilgisini kullanabilir. Sunucu/proxy kendi skin sistemini uyguluyorsa veya offline-mode çalışıyorsa görünüm farklılaşabilir.

### Offline hesap

Offline kullanıcı adı tek başına Minecraft Services profil tokeni sağlamaz. Dolayısıyla offline hesapta bu Microsoft API akışı kullanılamaz.

- Offline + saf Vanilla singleplayer: özel PNG'yi modsuz olarak oyuncu modeline uygulamak için desteklenen bir mekanizma yoktur.
- Offline + modlu istemci: mevcut/önceden yüklenmiş yerel skin modu varsa bu ayrı, isteğe bağlı yerel yol kullanılabilir. PATCH33 otomatik Fabric/Forge veya yeni sürüm kurmaz.
- Offline + multiplayer: diğer oyuncuların skin görmesi için sunucu/proxy tarafında skin sağlayıcısı (ör. sunucu eklentisi veya proxy entegrasyonu) ve oyuncuların bağlandığı doğrulanabilir profil bilgisinin sunulması gerekir. Bu Lamanor'un statik Vercel kataloğu ile tek başına yapılamaz.

Kullanıcıya “offline Vanilla'da her sürümde modsuz skin” vaadi verilmemelidir; bu teknik olarak doğru olmaz.

## Token ve gizlilik politikası

- Client ID gizli değildir; binary içinden çıkarılabilir. Client secret kesinlikle pakete konmamalıdır.
- Refresh token renderer/localStorage'a aktarılmaz; yalnızca Electron main process tarafında işlenir.
- Token `safeStorage` ile şifrelenir. Güvenli depolama yoksa hesap kaydı oluşturulmaz.
- Loglara access token, refresh token, XSTS veya authorization code yazılmaz.
- Hesap bağlantısını kaldırmak Lamanor'daki şifrelenmiş oturumu siler; Minecraft hesabındaki aktif skin'i silmez veya geri almaz.
- Microsoft hesabı kullanıcının kendi hesabı olmalıdır; hesap parolası Lamanor UI'sında istenmez.

## Gerçek test matrisi

| Test | Beklenen sonuç |
|---|---|
| Client ID boş | Giriş düğmesi kapalı, açık açıklama |
| Microsoft OAuth cancel | Hesap bağlanmamalı |
| Yanlış state | Callback reddedilmeli |
| Java profili olmayan hesap | Açık sahiplik/profil hatası |
| Token yenileme | Yeni access token; refresh token güvenli saklanır |
| Classic PNG | Profile ACTIVE classic olarak görünür |
| Slim PNG | Profile ACTIVE slim olarak görünür |
| Profil UUID farklı | Uygulama doğrulanmamalı |
| HTTP 401 | Yeniden oturum açma yönlendirmesi |
| HTTP 403 | Servis/client erişimi reddi; başarı gösterilmez |
| HTTP 429 | Rate-limit mesajı ve yeniden deneme önerisi |
| Launcher yeniden açma | Hesap ve son uygulanan görünüm gösterilir |
| Bağlı Microsoft hesabıyla Vanilla / Fabric / Forge / NeoForge / Quilt başlatma | Gerçek Client ID ve Windows JVM testinde aynı profil hesabıyla online oturum açılmalı |
| Bağlı hesap refresh başarısız | Açık hata; offline/legacy kimliğe sessiz geçiş yapılmamalı |
| Microsoft hesabı bağlı değil | Mevcut offline/legacy başlatma davranışı korunmalı |
| Online-mode sunucu | Normal skin servis davranışı; sunucuya göre doğrulanır |
| Offline-mode sunucu | Sunucu skin entegrasyonu yoksa diğer oyuncular için garanti verilmez |

Birim testleri bu gerçek testlerin yerine geçmez. Uçtan uca kabul testi, kendi uygulama kaydı ve gerçek Minecraft Java hesabı ile Windows 10/11 üzerinde yapılmalıdır.


Ayrıntılı güncel kurulum adımları: `docs/MICROSOFT_SKIN_UPLOAD_SETUP_TR.md`.
