# Lamanor Launcher PATCH43 — Profil seçimi korunumu

## Amaç

Shader için gereken yardımcı Fabric profilinin kurulması, kullanıcının hâlihazırda seçtiği Vanilla sürümünü otomatik olarak aktif seçimden çıkarmamalıdır. Skin/Görünüm uygulaması da hiçbir loader kurulum veya profil seçme fonksiyonunu çağırmamalıdır.

## Değişiklikler

- `src/ui-bridge.js`: `installModLoaderForVersion(gameVersion, loader, taskId, options)` fonksiyonuna `options.select === false` seçeneği eklendi. Bu kip helper loader profilini kurup kurulum listesine ekler, fakat `last_version`, `last_loader` ve `window.cur` alanlarını önceki seçili kurulumda bırakır.
- `index.html`: Shader runtime hazırlığı, Vanilla seçiliyken ayrı Iris/Fabric profilini seçmeden kurar ve Iris modunu bu profil kimliği üzerinden kurar. Var olan Vanilla seçimi korunur.
- Shader kurulum bildirimi, ayrı Fabric profilinin kurulduğunu ancak otomatik seçilmediğini açıkça söyler.
- `tools/test-profile-selection-isolation.js`: Shader yardımcı profil kurulumu, `last_version`/`last_loader` korunumu ve skin uygulamasının loader kurulum fonksiyonlarından bağımsızlığı için regresyon kontrolleri eklendi.
- `package.json`: Yeni regresyon testi `npm run check` zincirine eklendi.

## Beklenen davranış

- Vanilla profili seçiliyken skin seçmek/uygulamak Vanilla profilini değiştirmez.
- Vanilla profili seçiliyken shader kurulursa ayrı Fabric profili hazırlanabilir; ancak etkin seçim Vanilla kalır.
- Shader'ı çalıştırmak için kullanıcı Kurulumlar bölümünden oluşturulmuş Fabric profilini elle seçebilir.
- Fabric/Forge/NeoForge/Quilt zaten seçiliyse shader runtime o profilin loader'ını kullanır.

## Sınırlar

Bu yama, shader motorunun Fabric gerektirmesini ortadan kaldırmaz; yalnızca otomatik profil seçimini durdurur. Mod kurulumu gibi açıkça loader gerektiren işlemlerde kullanıcı başka bir loader profili kurmayı/seçmeyi hâlâ kabul etmelidir. Gerçek Windows/Electron/Minecraft oyunu ve çevrimiçi skin upload uçtan uca testi bu kaynak denetim ortamında yapılmamıştır.
