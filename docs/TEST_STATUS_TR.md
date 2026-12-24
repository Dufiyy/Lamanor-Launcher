# PATCH39 — test durumu

## Bu çalışma alanında başarıyla çalıştırılanlar

- `npm run check:source` — JavaScript, HTML inline script, JSON, IPC ve proje kaynak sözleşmesi.
- `npm run check:skin-network` — Lamanor hesabı yöneticisi, API sözleşmesi, UUID doğrulama, Session Server imzası ve API uçtan uca mock testi.
- `node tools/test-skin-visibility-contract.js` — Görünüm seçim akışı, Lamanor hesabı, Microsoft UUID ve Paper Bridge bağlantısı.
- `node tools/test-skin-apply-policy.js` — Vanilla profili Fabric'e çevirmeme ve sürüm/kimlik/hash korumaları.
- `node tools/test-skin-profile-store.js` — Sağlayıcı/UUID izolasyonu ve bütünlük kontrolleri.
- `node tools/test-public-skin-service.js` — Yalnızca Mojang/Minecraft Services kullanıcı adı → UUID → Session Server → PNG araması, cache, rate limit ve HTTP 429. Ely skin sağlayıcısı bulunmaz.
- `node tools/test-yggdrasil-account.js` — Eski/isteğe bağlı alternatif oyun oturumu kodunun geriye uyumluluk testi; Lamanor Skin Network için gerekli değildir.
- `node tools/test-auth-selection.js` — Varsayılan/kalıcı oyun oturum seçimi.
- Skin Network kontrat/API testleri ayrıca Paper imzalı profil UUID kontrolünü ve başka cihazda bulut skin PNG'sinin listelenmesini doğrular.

Skin Network API mock testi, Minecraft Services tokenıyla aynı UUID'nin doğrulanmasını, aktif skin URL/model eşleşmesini, o URL'den gelen canonical PNG'nin redirect olmadan indirilip 64×64 doğrulanmasını, Session Server `unsigned=false` imzasını, UUID ve Base64 `profileId` eşleşmesini, tek aktif skin kuralını ve hesap bazlı bulut galeri image URL'sini test eder.

## Henüz yapılmayan gerçek dağıtım ve uçtan uca testler

- Supabase projesi ve SQL şeması kullanıcı altyapısında kurulmadı.
- Vercel `api/skin-network.js` Production'a deploy edilmedi; `skinNetworkApiUrl` bilerek boştur.
- Lamanor Microsoft public-client Client ID henüz `src/remote-config.json` içine eklenmedi.
- Gerçek Microsoft hesabıyla skin upload yapılmadı.
- Paper Bridge kaynak kodu vardır fakat bu ortamda Gradle binary/DNS erişimi olmadığı için JAR derlenmedi.
- İki gerçek online-mode Minecraft hesabıyla Paper sunucuda Dufiy1/Dufiy2 görünürlük testi yapılmadı.
- Tam `npm run check` bu çalışma alanında tamamlanmadı; `adm-zip` bağımlılığı mevcut yerel node_modules önbelleğinde bulunmadığından `tools/test-authlib-injector.js` testi engellenebilir. Windows bilgisayarında temiz `npm ci` sonrasında tam komut çalıştırılmalıdır.

## Windows kabul testi

```cmd
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

Daha sonra `docs/LAMANOR_SKIN_NETWORK_DEPLOY_TR.md` adımlarını uygula. Gerçek Supabase/Vercel/Microsoft yapılandırması ve Paper JAR kurulumu tamamlanmadan Skin Network canlı çalışıyor kabul edilmemelidir.

Paket sürümü `0.1.2`; PATCH39 geliştirme paketi, Stable `0.1.3` yayını değildir.


## PATCH40 — Lamanor hesabı arayüzü

- `npm run check`: başarılı.
- Skin Network hesap formu, giriş/kayıt sekmeleri, parola doğrulama ve göster/gizle sözleşmesi geçti.
- Giriş yapmadan skin seçildiğinde hesap panelinin görünür hâle gelmesi ve başarılı girişten sonra bekleyen skin'in otomatik devam etmesi test edildi.
- Gerçek Supabase e-posta doğrulama/SMTP akışı ve Windows Electron görsel kabul testi kullanıcı ortamında yapılmalıdır.
