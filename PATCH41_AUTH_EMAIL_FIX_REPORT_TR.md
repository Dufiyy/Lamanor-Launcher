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
