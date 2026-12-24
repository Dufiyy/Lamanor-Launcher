# PATCH41 — Lamanor giriş oturumu ve e-posta doğrulama düzeltmesi

## Özet

PATCH41, PATCH40 ile raporlanan iki sorunu birlikte ele alır:

1. `Lamanor API geçerli oturum jetonları döndürmedi` hatası.
2. Supabase doğrulama e-postasındaki bağlantının GitHub sayfasına gitmesi.

Ayrıca kullanıcıya özel doğrulama e-postası metni, konu satırı, gönderen adı ve gönderen adresinin nereden yönetileceği ayrıştırılmıştır.

## 1. Oturum jetonu hatasının nedeni ve düzeltme

Supabase Auth `signUp` yanıtı, e-posta doğrulaması zorunluysa her zaman oturum döndürmez. Kullanıcı kaydı oluşturulup doğrulama e-postası gönderilmiş olabilir; bu durumda `session` alanının boş olması beklenen davranıştır. Bu yanıt, giriş yapılmış geçerli bir oturum gibi saklanmamalıdır.

Ayrıca Supabase yanıtları `access_token` / `refresh_token` (snake_case), uygulama katmanı ise `accessToken` / `refreshToken` (camelCase) biçiminde taşıyabilir. PATCH41:

- Supabase ve Lamanor yanıtlarının snake_case/camelCase token alanlarını tek biçimde normalize eder.
- `session`, `data.session` ve token alanlarının doğrudan yanıtlandığı biçimleri kontrol eder.
- E-posta doğrulaması bekleyen kaydı oturum dosyasına yazmaz.
- Normal girişte hem access hem refresh token bulunmasını zorunlu tutar.
- Eksik alan adını açıklayıcı biçimde bildirir; jeton değerini loglamaz veya kullanıcıya göstermez.
- Bozuk/eksik yerel oturum dosyasını geçerli oturum gibi kullanmaz.
- Doğrulama e-postasını yeniden gönderme (`auth.resend`) API/IPC/UI akışını ekler.

Bu nedenle beklenen kullanım şöyledir: kayıt → e-posta doğrulama → launcher'da e-posta/parola ile giriş. Kayıt yanıtında oturum gelmemesi tek başına hata değildir.

## 2. GitHub'a yönlendirme sorununun nedeni ve düzeltme

Önceki signup isteği Supabase'e özel `redirect_to` adresini vermiyordu. Böyle durumlarda Supabase, Site URL değerine geri dönebilir. Site URL yanlışlıkla GitHub'daki HTML/blob adresiyse e-posta bağlantısı oraya gidebilir.

PATCH41:

- `auth.signup` ve `auth.resend` isteklerinde `redirect_to` parametresi gönderir.
- Redirect adresini Vercel'de tanımlanan `LAMANOR_PUBLIC_URL` değerinden üretir.
- Adresin HTTPS origin olmasını şart koşar; path/query/hash içeren hatalı değerleri reddeder.
- `verify-email.html` isimli Lamanor markalı, statik doğrulama sayfası ekler.
- Supabase doğrulama dönüşünde URL fragment'ında gelebilecek geçici tokenları saklamaz; adres çubuğundan `history.replaceState` ile temizler.
- Başarı, süresi dolmuş bağlantı ve geçersiz bağlantı durumlarını ayrı gösterir.
- Vercel'de sayfa için `no-store`, `no-referrer`, `nosniff` ve frame engelleme başlıkları tanımlar.

Önemli: Sayfanın tek başına açılması e-posta adresini doğrulamaz. Doğrulama işlemini Supabase'in e-postadaki `{{ .ConfirmationURL }}` bağlantısı tamamlar; sayfa yalnızca sonucu kullanıcıya gösterir.

## 3. Değişen/eklenen önemli dosyalar

- `src/lamanor-skin-network.js`: oturum normalizasyonu, doğrulama bekleyen kayıt ve yeniden gönderme.
- `api/skin-network.js`: tam token çifti kontrolü, signup/resend redirect'i, güvenli hata kodları ve e-posta redirect yapılandırması.
- `main.js`, `preload.js`: doğrulama e-postasını yeniden gönderme IPC köprüsü.
- `index.html`: yeniden gönder düğmesi ve doğrulama sonrası durum mesajı.
- `verify-email.html`: Lamanor doğrulama karşılama sayfası.
- `vercel.json`: doğrulama sayfası güvenlik/cache başlıkları.
- `docs/email-templates/CONFIRM_SIGNUP_TR.html`: Türkçe Lamanor HTML e-posta şablonu.
- `docs/email-templates/CONFIRM_SIGNUP_SUBJECT_TR.txt`: e-posta konu satırı.
- `docs/email-templates/CONFIRM_SIGNUP_PLAIN_TEXT_TR.txt`: düz metin alternatifi.
- `tools/test-auth-email-flow.js`, `tools/test-email-redirect-contract.js`: yeni testler.

## 4. Dağıtım sırasında kullanılması gereken yapılandırma

Vercel Environment Variables:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `LAMANOR_PUBLIC_URL=https://<gerçek-vercel-domaini>`

`LAMANOR_PUBLIC_URL` yalnızca HTTPS origin olmalıdır; sonuna `/verify-email.html` eklenmez. API bu yolu kendi ekler.

Supabase Authentication → URL Configuration:

- Site URL: `https://<gerçek-vercel-domaini>`
- Redirect URL allowlist: `https://<gerçek-vercel-domaini>/verify-email.html`

Supabase Authentication → Email Templates → Confirm signup:

- Subject: `docs/email-templates/CONFIRM_SIGNUP_SUBJECT_TR.txt`
- Body: `docs/email-templates/CONFIRM_SIGNUP_TR.html`
- Bağlantı `{{ .ConfirmationURL }}` kullanmalıdır. GitHub adresine veya elle oluşturulmuş sabit URL'ye çevrilmemelidir.

Vercel Environment Variable değişikliği yeni deployment gerektirir. Yeni kaynak dosyalar da Vercel'e bağlı GitHub reposuna gönderilmelidir. Sadece yerel ZIP'i çıkarmak Production API'sini değiştirmez.

## 5. E-posta içeriği ve gönderen bilgisi

- Subject ve HTML gövdesi Supabase Auth → Email Templates → Confirm signup bölümünden düzenlenir.
- Gönderen adı ve gönderen e-posta adresi HTML'den değiştirilmez; Supabase Auth → SMTP Settings bölümündeki Custom SMTP ayarlarından yönetilir.
- Gönderen adresi, sahip olunan ve SMTP sağlayıcısında doğrulanmış alan adında olmalıdır.
- SMTP sağlayıcısının verdiği SPF, DKIM ve uygun DMARC DNS kayıtları tamamlanmalıdır.
- SMTP kullanıcı adı/parolası ve Supabase service-role anahtarı yalnızca sunucu tarafında tutulmalıdır; GitHub, launcher veya `src/remote-config.json` içine konmamalıdır.
- Supabase'in varsayılan test göndericisi üretim trafiği için uygun değildir. Gerçek kullanıcı e-postaları için doğrulanmış alan adı ve özel SMTP gerekir.
- Güncel Supabase kısıtlarına göre 3 Haziran 2026 veya sonrasında açılan Free projelerde yerleşik göndericiyle auth e-posta şablonu özelleştirme kısıtlı olabilir; bu durumda Custom SMTP, Send Email Hook veya uygun plan gerekir.

## 6. Testler

PATCH41 sonrasında `npm run check` tam olarak çalıştırılmıştır ve başarılı tamamlanmıştır.

Özellikle:

- Snake_case/camelCase Supabase oturum normalizasyonu.
- E-posta doğrulaması bekleyen signup yanıtında session olmaması.
- Eksik refresh token durumunun güvenli ve açıklayıcı raporlanması.
- Signup ve resend çağrılarında açık Vercel redirect URL'si.
- Hatalı/eksik public origin yapılandırmasının reddedilmesi.
- Doğrulama HTML sayfası ve token fragment temizliği.
- Eski shader, mod, Minecraft hesap, skin, güncelleme ve release regresyon testleri.

Gerçek Supabase projesine e-posta gönderimi, gerçek SMTP sağlayıcısı, DNS doğrulaması ve Production Vercel deployment testi bu geliştirme ortamında yapılmamıştır. Bunlar kullanıcının kendi Vercel/Supabase alanında tamamlanmalıdır.

## 7. Güvenlik

- Hiçbir gerçek Supabase anahtarı veya SMTP parolası bu kaynak paketine eklenmemiştir.
- `service_role` anahtarı yalnızca Vercel Environment Variables içinde tutulmalıdır.
- Doğrulama sayfası access/refresh tokenları kalıcı depolamaz.
- Test loglarında token değerleri bulunmaz.
