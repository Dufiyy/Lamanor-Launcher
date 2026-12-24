# PATCH40 — Lamanor Skin Network hesap ve giriş deneyimi

## Neden Lamanor hesabı gerekiyor?

Mevcut PATCH39 merkezi mimarisinde skin profilleri doğrulanmış Minecraft UUID'si ile birlikte bir Lamanor hesabının sahibine bağlanır. Vercel API, `account.me`, `minecraft.link` ve `skin.publish` işlemlerinde Lamanor access token'ını doğrular. Bu, farklı cihazlarda bulut skin koleksiyonunu korumak, UUID sahipliğini sınırlamak ve bir kullanıcının başka bir kullanıcının skin kaydını yönetmesini engellemek için gereklidir. Lamanor hesabını tamamen kaldırmak için API/DB sahiplik modelini Microsoft kimlik doğrulaması tabanlı yeniden tasarlamak gerekir; yalnızca formu gizlemek güvenli olmaz.

## PATCH40 değişiklikleri

1. Hesap paneli Görünümler başlığının hemen altına taşındı. Skin kütüphanesinin ve 3D önizlemenin altında kalmıyor.
2. Tek hesap formu eklendi. `Giriş yap` ve `Hesap oluştur` sekmeleri aynı e-posta/parola alanlarını kullanıyor.
3. Görünen ad ve parola doğrulama alanları yalnızca kayıt modunda gösteriliyor.
4. Parola göster/gizle düğmesi, doğru autocomplete değerleri, e-posta doğrulama bilgilendirmesi ve Supabase hata mesajlarının Türkçe açıklamaları eklendi.
5. Kullanıcı giriş yapmadan `Bu Görünümü Kullan` düğmesine basarsa seçilen skin kimliği (ad + SHA-256) beklemeye alınır, hesap paneli kaydırılarak açılır ve e-posta alanına odaklanır.
6. Giriş başarılı olduğunda bulut koleksiyonu yenilenir ve bekleyen görünüm aynı SHA-256 üzerinden yeniden bulunarak otomatik uygulanır. İndeks değişse bile başka skin seçilmez.
7. Microsoft/Minecraft hesabı bağlama, Lamanor hesabından ayrı adım olarak yalnızca Lamanor oturumu açıldıktan sonra gösterilir. Minecraft parolası Lamanor'a gönderilmez.
8. Hesap oturumu var olan `safeStorage` mekanizmasıyla şifrelenmiş saklanır; parola hiçbir zaman diske yazılmaz.
9. `src/remote-config.json` içindeki kullanıcının gerçek Vercel endpoint'i korunur. Eski testlerin boş endpoint varsayımı, güvenli HTTPS `/api/skin-network` URL biçimini doğrulayacak şekilde güncellendi.
10. Internal build ID `patch40-skin-account-ux` olarak değiştirildi; paket sürümü `0.1.2` olarak korundu.

## Kullanıcı akışı

- Mevcut hesabı olan kullanıcı: Görünümler > Giriş yap > e-posta/parola.
- İlk kez kullanan kullanıcı: Görünümler > Hesap oluştur > e-posta, parola ve parola doğrulama. Görünen ad isteğe bağlıdır. Supabase Email Confirmation açıksa gelen doğrulama bağlantısını onaylar; ardından aynı panelden giriş yapar.
- Kullanıcı giriş yapmadan skin uygulamaya çalışırsa panel kendiliğinden açılır. Girişten sonra bekleyen skin otomatik uygulanmaya devam eder.
- Lamanor girişi bir kez yapılır. Oturum Windows güvenli depolamasında saklandığı için her skin seçiminde tekrar parola sorulmaz.

## Testler

- `npm run check`: başarılı.
- Kaynak/HTML/JavaScript sözleşmesi geçti.
- Lamanor Skin Network manager, API entegrasyonu, UUID sahipliği ve imzalı texture testleri geçti.
- Yeni hesap UI sözleşmesi: form, sekme, kayıt doğrulama alanı, parola göster/gizle, panelin üstte olması ve oturum sonrası bekleyen skin'in otomatik sürdürülmesi kontrol edildi.
- Gerçek Supabase e-posta doğrulama/SMTP akışı ve Windows Electron görsel kabul testi bu çalışma ortamında yapılmadı; kullanıcı bilgisayarında kabul testi gerekir.

## Bilinen dış yapılandırma

- Supabase Email Confirmation açıksa kayıt sonrasında e-posta gönderilir. SMTP/redirect yapılandırması Supabase projesinde hazır olmalıdır.
- Microsoft Client ID ve Minecraft hesabı bağlantısı, Lamanor hesabından sonraki ayrı tek seferlik adımdır.
- Vercel service-role anahtarı yalnızca Vercel Environment Variables içinde kalmalıdır.
