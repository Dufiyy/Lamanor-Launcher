# Mod ve Instance sistemi — PATCH 30

## Profil anahtarı

Her kurulum `versionId + loader` ikilisiyle tanımlanır. Örnek: `fabric-loader-0.18.3-1.21.4__fabric`, `1.21.4__vanilla`. Bu sayede aynı Minecraft taban sürümünün farklı loader kurulumları mod/config paylaşmaz.

## Veri yerleşimi

- Instance başına: `mods/`, `config/`, `options.txt`, `servers.dat`, `instance.json`. Grafik ve çözünürlük ayarları da son seçili `versionId + loader` instance'ının `options.txt` dosyasına yazılır; eski ortak `options.txt` dosyası profil ayarlarının hedefi olarak kullanılmaz.
- `.minecraft/saves`, `screenshots`, `resourcepacks`, `shaderpacks`, `server-resource-packs`, `crash-reports` ve `logs`: tüm instance'lar tarafından paylaşılan bağlanmış klasörler.
- Java, libraries, assets ve version jar: ortak oyun kökünde kalır.

## Eski veri geçişi

İlk instance oluşturulurken `.minecraft/mods` ve `.minecraft/config` içeriği yeni profile kopyalanır; kaynak klasörler silinmez. Geçiş işareti Lamanor data dizininde tutulur ve tekrar kopyalama yapmaz. Var olan instance'ın shared dizininde veri varsa, ortak köke çakışma oluşturmadan birleştirilir ve ardından bağlantı kurulur.

## Mod kayıt modeli

Modrinth üzerinden kurulan modlar `.lamanor-modrinth-installed.json` içinde proje, sürüm, root file, dependency files ve icon URL ile saklanır. JAR metadata cache'i dosya boyutu ve `mtime` üzerinden geçerlilik kontrolü yapar. Fabric, Quilt, Forge, NeoForge ve eski Forge `mcmod.info` metadata'sı okunur. El ile yerleştirilen JAR'lar SHA-1 ile Modrinth `version_file` hash endpoint'inde eşleştirilir; bulunan proje adı ve icon URL yerel cache'e kaydedilir.

## Dosya eylemleri

- Aç/kapat: `.jar` ve `.jar.disabled` atomik yeniden adlandırma davranışı.
- Kaldır: yalnızca seçili profildeki dosya silinir; Modrinth tarafından kurulan dependency, başka bir proje tarafından referans ediliyorsa korunur.
- Klasörü aç: seçili instance'ın `mods` dizinini açar, ekran görüntüleri ortak kökte kalır.

## Bilinen sınırlar

- Modrinth'te bulunmayan manuel modların resimleri JAR metadata'sında gömülü ikon bulunmadıkça genel simgeyle kalabilir.
- Mod metadata'sı olmayan/obfuscate edilmiş modlar dosya adıyla listelenebilir.
- Minecraft'ın loader uyumluluğu gerçek oyun başlatma testiyle de doğrulanmalıdır; dosya uzantısı uyumluluğu garanti etmez.
- İlk legacy geçişi yalnızca ilk açılan profile yapılır; sonraki profiller bilinçli olarak modları paylaşmaz.
