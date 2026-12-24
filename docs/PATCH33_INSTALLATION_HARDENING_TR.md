# Lamanor PATCH33 — Kurulum motoru: mevcut güçlendirmeler ve hedef mimari

## Tasarım hedefi

Kurulum motoru yalnızca “indir ve klasöre çıkar” işlemi değildir. Bir Minecraft profilinin gerekli Java runtime, version JSON, libraries, natives, assets, loader profili ve oyun argümanlarıyla birlikte tutarlı bir duruma gelmesini sağlamalıdır. Kurulum yarıda kalırsa yarım veriyi aktif profile çevirmemelidir.

PATCH33'te `src/loader-install.js` yardımcı modülü ve `main.js` içindeki loader kurulum akışları sertleştirildi. Bunlar yerel testlerle kontrol edilmiştir; her Forge/NeoForge sürümünün gerçek installer davranışı henüz Windows VM üzerinde doğrulanmış değildir.

## PATCH33 içinde yapılanlar

- Fabric/Quilt loader version JSON dosyaları atomik yazma yardımcı fonksiyonundan geçirilir.
- Loader profile JSON'unun parse edilebilmesi, `id` alanının beklenen loader ID'si olması ve `inheritsFrom` değerinin beklenen Minecraft sürümüne eşleşmesi kontrol edilir.
- Forge ve NeoForge kurulumunda mevcut uyumlu profil aranır; zaten kuruluysa aynı profile ikinci kez yazmak yerine mevcut kurulum döndürülür.
- Forge ve NeoForge ayırımı yapılırken `forge` eşleşmesinin `neoforge` adını yanlışlıkla kabul etmemesi sağlanır.
- Installer JAR boyutu ve ZIP/JAR `PK` imzası kontrol edilir.
- Installer dosyası `.part` benzeri geçici adla indirilir; doğrulama sonrası son dosyaya taşınır.
- Installer işlemi tamamlanınca sürüm dizini tekrar taranır; beklenen loader profili bulunmadan kurulum başarılı gösterilmez.
- Geçici installer dosyaları `finally` bloğunda temizlenir.
- Aynı Minecraft sürümü + loader için aynı anda birden fazla kurulum başlatılmasını önleyen kuyruk vardır.

## Önerilen nihai kurulum katmanları

### 1. Sürüm manifesti ve metadata

- Resmî Minecraft version manifesti alınır ve cache'lenir.
- Her sürümün kendi version JSON'u indirilir ve schema kontrolü yapılır.
- `javaVersion` metadata'sı öncelikli kullanılır; yalnızca Minecraft sürüm numarasına bakarak Java seçilmez.
- Manifestteki dosya boyutu, SHA-1 ve URL alanları zorunlu kontrollerden geçirilir.
- Manifest sürümü ve indirme URL'si loga yazılabilir; token veya gizli kimlik bilgisi loglanmaz.

### 2. İndirme yöneticisi

- Her dosya hedef dizinin yanında benzersiz `.part` dosyasına iner.
- Server destekliyorsa Range ile kaldığı yerden devam edilir; sunucu Range desteklemiyorsa dosya güvenli biçimde baştan alınır.
- İndirme tamamlanınca beklenen boyut ve hash kontrol edilir.
- Hash veya boyut uyuşmazsa `.part` silinir; bozuk dosya cache'e taşınmaz.
- 429, 5xx ve geçici ağ hatalarında sınırlı retry + exponential backoff uygulanır.
- 404/410 gibi kalıcı hatalarda gereksiz sonsuz retry yapılmaz.
- Eşzamanlı indirme sayısı sınırlandırılır (başlangıç için 4–6); kullanıcı ağını veya diskini aşırı yüklememeli.
- İndirme iptal edilince ilgili `AbortController`, temp dosyası ve UI işi temizlenir.
- CDN/host redirect'lerinde HTTPS düşüşü kabul edilmez.

### 3. Dosya yerleşimi ve profil izolasyonu

Önerilen yapı:

```text
LamanorData/
  assets/                 # ortak, hash kontrollü
  libraries/              # ortak, hash kontrollü
  runtimes/               # ortak Java çalışma ortamları
  instances/
    survival-1-21-4/
      profile.json
      versions/
      mods/
      config/
      resourcepacks/
      shaderpacks/
      saves/
      screenshots/
      options.txt
    forge-1-20-1/
      profile.json
      versions/
      mods/
      config/
      saves/
```

Ortak immutable dosyalar tekrar kullanılabilir; `mods`, `config`, `options.txt`, `saves` gibi profil kullanımıyla değişen veriler profil başına ayrılmalıdır. Kullanıcının dünyaları tek bir instance silme/onarım işleminde silinmemelidir.

### 4. Loader kurulumları

- Vanilla: Mojang version JSON ve kütüphane manifestine göre kurulur.
- Fabric: Fabric Meta API'den Minecraft sürümüyle eşleşen loader profili alınır.
- Quilt: Quilt Meta API ve ilgili profil doğrulanır.
- Forge/NeoForge: resmi installer kaynağı, version id ve `inheritsFrom` kontrolü yapılır.
- Loader profili sadece başarılı doğrulamadan sonra kullanılabilir hâle gelir.
- Var olan kullanıcı profili aynı ID ile sessizce ezilmemeli; yedekli/atomik değişim uygulanmalıdır.
- Installer bir profil dosyası oluşturduktan sonra installer exit code tek başına yeterli değildir; gerçek JSON ve gerekli libraries kontrol edilmelidir.

### 5. Java yönetimi

- Gerekli Java ana sürümü version metadata'sından belirlenir.
- Mevcut kullanıcı Java'sı varsa sürüm/architecture kontrol edilir.
- Yoksa bilinen güvenilir dağıtımın sabitlenmiş metadata/checksum kaynağından uygun runtime indirilir.
- x64/arm64 ayrımı yapılır; yanlış mimarili `javaw.exe` seçilmez.
- Runtime klasörüne kurulum atomik yapılır; yarım runtime seçilebilir duruma gelmez.
- Kullanıcı isterse gelişmiş ayarlardan özel Java yolu belirleyebilir; seçilen executable `-version` çalıştırılarak doğrulanır.

### 6. Oyun başlatma

- Asset index ve natives hazırlığı tamamlanmadan process başlatılmaz.
- OS-specific library rules uygulanır.
- Game/JVM argümanları ayrı listelerde oluşturulur; tek bir shell command string'i üzerinden çalıştırılmaz.
- Working directory her instance için açıkça atanır.
- Kullanıcı adı, UUID ve access token gibi değerler hassas kabul edilir; logda token maskelenir.
- Aynı profil için ikinci launch isteği kilit veya kullanıcı onayıyla yönetilir.
- Oyun process PID, stdout/stderr ve exit code kaydı tutulur.
- Oyun çökünce mod kurulumlarını otomatik silmek yerine log ve crash report konumu gösterilir.

### 7. Onarım / doğrulama

Profil onarımı şunları ayrı ayrı sunmalı:

- Sadece manifest/metadata yenile.
- Eksik veya hash'i bozuk client library dosyalarını indir.
- Eksik/bozuk assetleri indir.
- Java runtime doğrula/onar.
- Loader profilini doğrula.
- Modları koruyarak oyun dosyalarını onar.
- Gerekirse tam profil kopyası alarak temiz kurulum oluştur.

“Tam onarım” dünyaları, resource pack'leri, shader'ları ve kullanıcı ayarlarını silmemelidir. Kullanıcı verileri ayrı klasörlerde tutulmalı ve silme ekranında korunacak klasörler açıkça gösterilmelidir.

## Kurulum kabul testi

| Test | Beklenen |
|---|---|
| Temiz Vanilla ilk kurulum | Sürüm manifestine göre açılır |
| Aynı sürümü tekrar kur | Var olan doğrulanmış dosyaları tekrar kullanır |
| İndirme ortasında bağlantı kes | Temp dosya güvenli kalır; devam/yeniden deneme olur |
| Bozuk hash | Dosya reddedilir ve yeniden indirilir |
| Java eksik | Uygun runtime yüklenir veya açık hata verilir |
| Yanlış Java mimarisi | Runtime seçilmez |
| Fabric / Quilt | JSON ve gerekli library doğrulanır |
| Forge / NeoForge | Installer exit code + oluşan JSON + libraries kontrol edilir |
| Aynı loader kurulumunu çift tıkla | İşler seri hâle gelir; yarış koşulu oluşmaz |
| İptal | İlgili temp dosya/iş temizlenir; başka profile dokunulmaz |
| Onarım | saves/options/config korunur |
| Profil silme | Kullanıcıya veri koruma seçenekleri gösterilir |
| Windows 10 ve 11 | Temiz kullanıcı hesabında kurulum ve ilk açılış |

## Gerçek ortamda hâlâ doğrulanması gerekenler

PATCH33 birim testleri loader profile yazımı, installer JAR imzası ve kuyruk mantığını kontrol eder. Bununla birlikte Forge/NeoForge installer'larının gerçek sürüm JSON'ları ve bağımlılık graph'ları sürüme göre değişebilir. Bu nedenle gerçek Minecraft ve temiz Windows VM testleri olmadan “her loader her sürümde tamamlandı” denmemelidir.
