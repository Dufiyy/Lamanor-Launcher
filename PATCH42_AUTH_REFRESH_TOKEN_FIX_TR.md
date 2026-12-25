# PATCH42 — Supabase 12 karakterli refresh token düzeltmesi

## Kesin hata nedeni

PATCH41'de hem `access_token` hem de `refresh_token` için en az 16 karakter şartı uygulanıyordu. Supabase Auth'ın güncel refresh token biçimi 12 karakter olabilir. Supabase topluluk yanıtında 26 Ağustos 2025 itibarıyla refresh tokenların 12 karakter olduğu ve access token'ın uzun JWT olarak kaldığı açıkça belirtilmiştir. Bu nedenle Supabase'in geçerli yanıtı Lamanor API tarafından `access_token: var, refresh_token: var` şeklinde raporlanmasına rağmen reddediliyordu.

## Yapılan düzeltme

- `api/skin-network.js`: access token ve refresh token kontrolleri birbirinden ayrıldı. Access token JWT için 40–8192 karakter aralığında ve kontrol karakteri/boşluk içermeyecek şekilde denetleniyor. Refresh token opak bir metin olarak değerlendiriliyor; 16 karakter alt sınırı kaldırıldı, boş olmaması, üst sınırı aşmaması ve kontrol/boşluk karakteri içermemesi şartı korundu.
- `api/skin-network.js`: Supabase'in doğrudan, `session` içinde veya `data.session` içinde döndürebileceği token yapıları normalize ediliyor. Tokenlar string değilse sessizce `String(object)` biçimine çevrilmiyor.
- `src/lamanor-skin-network.js`: aynı eski 16 karakter alt sınırı hem oturum yazma hem de şifreli oturum dosyasını yeniden okuma kontrollerinden kaldırıldı. Böylece oturum sonraki launcher açılışlarında da geçerli kalıyor.
- Token içerikleri hiçbir hata mesajına veya loga yazılmıyor. Eksik/geçersiz alan raporlanırken yalnızca alan adı ve karakter sayısı gösteriliyor.
- API testine 12 karakter refresh token ve iç içe session cevabı senaryoları eklendi.
- Launcher oturum testinde 12 karakter refresh token şifreli depoya yazılıyor ve yeni bir manager örneğiyle yeniden okunup kabul edildiği doğrulanıyor.

## Dağıtımda önemli nokta

Bu düzeltmenin tamamen çalışması için **hem Vercel API hem de Lamanor Launcher istemcisi** güncellenmelidir:

1. Vercel'e bağlı API deposunda `api/skin-network.js` değişikliğini yayınla ve Production deployment'ın `Ready` olduğunu doğrula.
2. Launcher kaynak deposunda `src/lamanor-skin-network.js` değişikliğini içeren yeni masaüstü sürümünü derle/yayınla.

Yalnızca Vercel API'yi güncellemek eski launcher'ın yerel 16 karakter kontrolünü bırakmaz. Yalnızca launcher'ı güncellemek de eski Vercel API'nin tokenı reddetmesini engellemez.

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` veya SMTP ayarlarını değiştirmek bu hata için gerekli değildir. Gerçek kullanıcı oturumu/SMTP ile canlı Supabase testi bu geliştirme ortamından yapılamaz.

## Test sonucu

- `node --check` — değiştirilen JavaScript dosyaları sözdizimi kontrolünden geçti.
- `node tools/test-auth-email-flow.js` — 12 karakter refresh token; signup, password login ve refresh token rotation; nested session ve yanlış token tipi testleri geçti.
- `node tools/test-lamanor-skin-network.js` — 12 karakter refresh token şifreli dosyaya yazıldı, yeniden okundu ve oturum olarak kabul edildi.
- `npm run check:source` — tüm kaynak sözleşme/sözdizimi kontrolleri geçti.
- Tam `npm run check`, bağımlılık kurulumu bu ortamda zaman aşımına uğradığı için doğrulanamadı.
