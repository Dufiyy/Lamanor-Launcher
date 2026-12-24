# PATCH39 kabul testi

| Test | Beklenen sonuç |
|---|---|
| Lamanor hesabı kaydı | Supabase Auth oturumu veya e-posta doğrulaması uyarısı |
| Oturumun yeniden açılması | Token yalnızca Electron safeStorage ile çözülebilir |
| Microsoft Minecraft hesabı bağlama | Minecraft Services UUID doğrulanır ve tek Lamanor sahibine bağlanır |
| Aynı UUID'yi başka Lamanor hesabına bağlama | HTTP 409; sahiplik değişmez |
| İki Lamanor hesabı aynı UUID'yi eşzamanlı bağlama | PostgreSQL atomik RPC yalnızca mevcut sahibin bağını korur |
| Skin PNG yükleme | Yalnızca 64×64 PNG, en fazla 512 KiB |
| Canonical PNG eşlemesi | Backend imzalı Minecraft texture URL'sinden dosyayı redirect takip etmeden indirir ve 64×64 PNG olarak doğrular |
| Bulut skin galerisi | Hesap yalnızca kendi hazır skin kayıtlarının public PNG URL'lerini alır; ikinci cihaz Görünümler'e yükleyebilir |
| Resmî profil güncellemesi | Minecraft Services aynı UUID için yeni ACTIVE URL ve Classic/Slim model döndürür |
| Session Server imzası | `unsigned=false` yanıtındaki session UUID, Base64 `profileId`, texture URL ve model tam eşleşir; signature boş olamaz |
| Skin aktivasyonu | Bir Minecraft UUID için tam bir aktif ve imzalı skin |
| Model değişimi | Classic/Slim ayrı metadata ve hash kayıtları olarak tutulur |
| Public resolve | Yalnızca aktif, hazır, imzalı skin ve UUID üzerinden döner |
| Paper join | UUID eşleşen imzalı texture Paper PlayerProfile'a uygulanır |
| Skin seçimi sonrası canlı güncelleme | Paper senkron döngüsünde yeni texture sürümü uygulanır |
| UUID bulunmaması | Orijinal Mojang skin'i korunur |
| Offline-mode | Username fallback yok; skin eşlemesi yapılmaz |
| Ely.by/MineSkin hesabı | Lamanor Skin Network için gerekmez |
| Vanilla/Fabric profili | Oyun profili otomatik Fabric'e geçirilmez; Microsoft Java UUID'si korunur |
| API CORS preflight | Supabase env henüz kurulmamış olsa bile OPTIONS 204 döndürür |
| API integration | Mock Minecraft Services + Session Server + Supabase akışı başarılı olur |

## Bu çalışma alanında doğrulananlar

- `npm run check:source`
- `npm run check:skin-network` (canonical Minecraft PNG indirme/doğrulama ve bulut galeri URL'si dahil)
- `node tools/test-skin-visibility-contract.js`
- `node tools/test-skin-apply-policy.js`
- `node tools/test-skin-profile-store.js`
- `node tools/test-public-skin-service.js`
- `node tools/test-yggdrasil-account.js`
- `node tools/test-auth-selection.js`

Tam `npm run check`, temiz `npm ci` ve Paper Gradle JAR derlemesi bu çalışma ortamında tamamlanmamıştır. NPM registry DNS erişimi yok ve Gradle binary mevcut değildir. Bu nedenle Paper JAR üretildi veya gerçek Minecraft uçtan uca testi yapıldı denmez.
