# PATCH41 — Lamanor Auth ve E-posta Doğrulama Düzeltmesi

Bu raporun ayrıntılı sürümü `docs/PATCH41_AUTH_EMAIL_FIX_REPORT_TR.md` dosyasındadır.

Özet:
- Supabase `access_token` / `refresh_token` alanları ve Lamanor camelCase biçimi normalize edildi.
- E-posta doğrulaması açıkken signup'ın session döndürmemesi beklenen durum olarak ele alındı.
- Eksik oturum jetonları için değer göstermeyen, alan adı bazlı hata eklendi.
- Signup ve doğrulama e-postasını yeniden gönderme isteklerine Vercel `verify-email.html` redirect'i eklendi.
- Lamanor markalı doğrulama sayfası ve HTML e-posta şablonu eklendi.
- SMTP sender adı/adresi için güvenli kurulum rehberi eklendi.
- Tam `npm run check` başarılıdır.

Gerçek Vercel/Supabase/SMTP yayını kullanıcı projesinde tamamlanmalıdır.


## PATCH42 düzeltme notu

PATCH41 sonrasında Supabase'in güncel 12 karakterli refresh token biçimi nedeniyle görülebilen giriş hatası PATCH42 ile giderildi. Ayrıntı: `docs/PATCH42_AUTH_REFRESH_TOKEN_FIX_TR.md`. Hem Vercel API hem de launcher istemcisi PATCH42 ile güncellenmelidir.
