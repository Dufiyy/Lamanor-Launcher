# PATCH41 — Lamanor hesap oturumu ve e-posta doğrulama kurulumu

Bu sürüm iki sorunu birlikte düzeltir:

1. Supabase Auth yanıtı `access_token` / `refresh_token` (snake_case) veya Lamanor API'nin `accessToken` / `refreshToken` (camelCase) biçiminde geldiğinde launcher oturumu normalize eder. Eksik token varsa artık genel bir hata yerine hangi alanın eksik olduğu, token değeri gösterilmeden raporlanır.
2. Kayıt ve doğrulama e-postasını yeniden gönderme isteği Supabase'e `redirect_to=https://<LAMANOR_PUBLIC_URL>/verify-email.html` gönderir. Doğrulama başarılı olunca GitHub sayfası yerine Vercel üzerinde Lamanor doğrulama ekranı açılır.

## A. Patch41 dosyalarını Vercel'in bağlandığı GitHub deposuna aktar

Vercel projesi GitHub deposundan deploy ediliyorsa yeni kaynakların o depoda olması gerekir. En az şu dosyalar güncellenmiş olmalı:

- `api/skin-network.js`
- `src/lamanor-skin-network.js`
- `verify-email.html`
- `vercel.json`
- `.env.skin-network.example`

`api/skin-network.js` ve `verify-email.html` aynı Vercel projesinin kökünden deploy edilmelidir. Sadece ZIP'i bilgisayarda çıkarmak Vercel'deki deployment'ı değiştirmez.

## B. Vercel Environment Variable

Vercel → `lamanor-skin-network` projesi → Settings → Environment Variables bölümünde şu değişkeni ekle:

| Key | Value |
|---|---|
| `LAMANOR_PUBLIC_URL` | `https://lamanor-skin-network.vercel.app` |

Kendi Vercel Production domain'in farklıysa kendi gerçek domain'ini kullan. Sadece origin yaz; `/verify-email.html` ekleme. Örnek değer HTTPS olmalı, path/query/hash içermemeli.

Environment olarak Production seç. Preview kullanıyorsan Preview'a da yalnızca Supabase Redirect URL allowlist'ine eklediğin doğrulanmış preview domain'i için ekle. Değeri kaydettikten sonra **Redeploy** yap; eski deployment yeni environment variable'ı kendiliğinden almaz.

API şu adresi kendisi üretir:

`https://lamanor-skin-network.vercel.app/verify-email.html`

## C. Supabase Auth URL Configuration

Supabase Dashboard → Authentication → URL Configuration:

- Site URL: `https://lamanor-skin-network.vercel.app`
- Redirect URLs listesine tam şu adresi ekle: `https://lamanor-skin-network.vercel.app/verify-email.html`

Gerçek production domain'in farklıysa iki yerde de aynı gerçek domain kullanılmalı. GitHub repository/blob URL'sini Site URL veya Redirect URL olarak kullanma.

Redirect allowlist'te tam adres bulunmazsa Supabase `redirect_to` değerini reddedebilir ve Site URL fallback'ine dönebilir. GitHub'a gitme sorununun başlıca nedeni bu yanlış/fallback Site URL idi.

## D. Vercel doğrulama sayfasını test et

Yeni deployment `Ready` olduktan sonra şu adresi tarayıcıda aç:

`https://lamanor-skin-network.vercel.app/verify-email.html`

Token olmadan açıldığında sayfa “Doğrulama tamamlanamadı / yeni bağlantı gerekli” durumunu göstermeli. Bu beklenen davranıştır; sayfa ziyaret edilince hesabı kendiliğinden doğrulamaz.

Yeni bir test hesabı kaydında e-postadaki bağlantıya tıklandığında Supabase doğrulamayı tamamlar ve aynı Vercel sayfasına döndürür. Başarılı dönüşte sayfa yeşil “E-posta adresin doğrulandı” mesajını gösterir. Supabase URL fragment'ına eklenmiş geçici `access_token` / `refresh_token` değerlerini saklamaz; `history.replaceState` ile adres çubuğundan temizler. Ardından Lamanor Launcher'a dönüp e-posta/parola ile giriş yapılır.

## E. E-posta şablonunu düzenleme

Supabase Dashboard → Authentication → Email Templates → Confirm signup.

- Subject için `docs/email-templates/CONFIRM_SIGNUP_SUBJECT_TR.txt` dosyasındaki metni kullan.
- Body/HTML için `docs/email-templates/CONFIRM_SIGNUP_TR.html` dosyasının tamamını kullan.
- Bağlantı mutlaka `{{ .ConfirmationURL }}` değişkenini kullanmalı. Bu URL, API'nin kayıt isteğinde verdiği `redirect_to` değerini içerir. Linki elle GitHub adresine veya düz `.SiteURL` değerine yönlendirme.

Şablondaki `.Email` ve `.ConfirmationURL` Supabase Auth tarafından doldurulur. Supabase Dashboard önizlemesinde gerçek bir test kullanıcısıyla e-posta göndererek kontrol et.

Not: Supabase'in güncel dokümanına göre 3 Haziran 2026 veya sonrasında oluşturulmuş Free projelerde varsayılan e-posta göndericisi kullanılırken auth e-posta şablonları değiştirilemeyebilir. Bu durumda custom SMTP, Send Email Hook veya uygun ücretli plan gerekir. Custom SMTP kurulduğunda şablonlar düzenlenebilir.

## F. Gönderen adını ve gönderen e-posta adresini değiştirme

HTML şablonu yalnızca e-postanın içeriğini değiştirir. “From” gönderen adresi ve gönderen adı SMTP ayarlarından gelir.

Supabase Dashboard → Authentication → SMTP Settings bölümünde Custom SMTP'yi aç. SMTP sağlayıcının verdiği değerleri kullan:

- SMTP Host
- SMTP Port (sağlayıcının önerdiği TLS/STARTTLS portu; çoğunlukla 587)
- SMTP User
- SMTP Password
- Sender name: `Lamanor`
- Sender email: kendi doğruladığın alan adındaki bir adres, ör. `no-reply@auth.<kendi-alan-adin>`

Gönderen adresi için sahip olduğun alan adını SMTP sağlayıcısında doğrulaman gerekir. Sağlayıcının verdiği DNS kayıtlarını (SPF, DKIM ve öneriliyorsa DMARC) alan adı DNS yönetimine ekle. Doğrulanmamış başka bir adrese aitmiş gibi e-posta göndermeye çalışma; alıcı sunucuları bunu reddedebilir veya spam'e atabilir.

SMTP kullanıcı adı/parolası yalnızca Supabase SMTP Settings'e girilir. Bunları Vercel'e, `src/remote-config.json` dosyasına, GitHub'a veya launcher'a koyma. Service-role key ile SMTP parolası farklı bilgilerdir.

Supabase'in varsayılan test SMTP'si üretim için değildir; yeni e-posta gönderimlerinde alıcı kısıtlaması ve düşük hız sınırı vardır. Gerçek oyunculara e-posta göndermek için alan adını doğruladığın bir SMTP sağlayıcısı gerekir. Sağlayıcı hesabı veya alan adı yönetimi yaş/hesap koşulu gerektiriyorsa bunu ebeveyn/veliyle birlikte yürüt.

## G. Doğrulama e-postasını yeniden gönderme

PATCH41 ile kayıt başarılı ama e-posta bekleniyorsa Görünümler → Lamanor hesabı kartındaki `Doğrulama e-postasını yeniden gönder` düğmesi görünür. E-posta alanındaki adresi kullanarak Supabase `resend` endpoint'ine istek atar ve aynı Vercel doğrulama sayfasını redirect olarak kullanır.

Supabase/SMTP rate limit'lerine uy. Arka arkaya defalarca gönderme.

## H. Oturum jetonu hatasını ayırma

PATCH41, token değerlerini hiçbir zaman loglamadan yalnızca eksik alan adını raporlar:

- `access_token`: Supabase oturum erişim jetonu
- `refresh_token`: Supabase oturum yenileme jetonu

Yeni hesapta e-posta doğrulaması açıksa `signup` cevabında session dönmemesi normaldir; bu durumda launcher oturum dosyası yazmaz, doğrulamayı bekler. Doğrulama tamamlanıp giriş yapıldığında `token?grant_type=password` endpoint'inden iki jeton birlikte alınır.

Eğer `refresh_token` eksik hatası sürerse Vercel'de PATCH41 `api/skin-network.js` dosyasının Production deployment'a geldiğini, doğru Supabase proje URL/anon key kullanıldığını ve eski bir Preview deployment adresinin launcher config'inde kalmadığını kontrol et. Jetonların kendisini paylaşma.


## PATCH42 — 12 karakterli Supabase yenileme jetonu için ek düzeltme

PATCH41'deki eski 16 karakter alt sınırı Supabase'in 12 karakterli refresh tokenlarıyla uyumlu değildi. PATCH42 bu sınırı kaldırdı; refresh token artık boş olmama, kontrol/boşluk karakteri içermeme ve 8192 karakteri aşmama koşullarıyla denetlenir. Access token için ayrı JWT uzunluk doğrulaması korunur. Ayrıntılı rapor `docs/PATCH42_AUTH_REFRESH_TOKEN_FIX_TR.md` içindedir. Düzeltmenin tam uygulanması için Vercel `api/skin-network.js` Production deployment'ı ve launcher `src/lamanor-skin-network.js` içeren masaüstü build'i birlikte güncellenmelidir.
