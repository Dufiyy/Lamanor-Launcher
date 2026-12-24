# Lamanor Launcher — arayüz ve işlev onarım raporu

## Yapılan değişiklikler

### Ana sayfa ve kurulumlar
- Lamanor marka yazısı büyütüldü; ana arayüzde görünen BETA rozeti kaldırıldı.
- Oyna alanındaki hazır durum göstergesi yuvarlak yerine kare yapıldı.
- Kurulum taraması, yalnızca sürüm JSON'u yanında sürüm JAR'ı bulunan veya `inheritsFrom` ana sürümünün JAR'ı bulunan yerel sürümleri listeliyor.
- Başlangıçta örnek/sahte bir Minecraft sürümü gösterilmiyor. İlk açılışta liste boşsa kullanıcıya yerel kurulum olmadığı açıklanıyor.
- Sürümler, Snapshotlar ve Modlu filtrelerinin pasif durumları gri ve parıltısız.

### Görünümler
- Görünüm ekranı, referans görseldeki gibi solda büyük 3B aktif görünüm, sağda kart ızgarası olacak şekilde düzenlendi.
- `+` kutucuğu iki akış sunuyor: **Görünüm Yükle** ve **Görünüm İndir**.
- Yerel yükleme; PNG dosyasını okuyor, Minecraft görünüm biçimine dönüştürüyor, seçilen kol modelini saklıyor ve diskteki görünüm kütüphanesine kaydediyor.
- Görünüm kataloğu tam ekran açılıyor; arama, tek filtre düğmesi, ortalanmış filtre penceresi ve sayfalama mevcut.
- Katalog sonuçları Mosaicary'nin herkese açık katalog API'sinden geliyor. İndirme sırasında gerçek PNG ana süreçte alınıyor, 64×64 Minecraft dokusu olarak doğrulanıyor ve yerel kütüphaneye kaydediliyor.
- Görünüm uygulama işlemi launcher'ın skin uygulama IPC hattını kullanıyor. Uygulama sonrasında Minecraft açıksa kapatılıp yeniden başlatılması gerektiği kullanıcıya bildiriliyor.

### Modlar ve Mod İndir
- Yüklü modlar `.minecraft/mods` klasöründen okunuyor; aç/kapat işlemi gerçek `.jar` / `.jar.disabled` dosyasını yeniden adlandırıyor.
- Mod İndir ekranı Modrinth API'sine gerçek arama gönderiyor; sorgu, oyun sürümü, yükleyici, kategori ve sıralama bilgileri API isteğine aktarılıyor.
- İndirme öncesi seçili Minecraft sürümü ve Fabric/Forge/NeoForge/Quilt yükleyicisi kontrol ediliyor.
- Modrinth sürüm dosyaları doğrulanıyor; gerekli bağımlılıklar da uyumlu sürüm üzerinden çözülüp staging klasörüne indiriliyor. İşlem başarısız olursa kısmi kurulum dosyaları geri alınıyor.
- Mod kurulumu tamamlandığında yerel mod listesi diskten yeniden okunuyor.

### Geri bildirim güvenliği
- PATCH 19 ile masaüstü istemcisi Discord webhook'una doğrudan bağlanmaz; yalnızca Vercel Function API'sine HTTPS JSON POST gönderir.
- Discord webhook'u Vercel Project → Settings → Environment Variables içinde `DISCORD_WEBHOOK_URL` olarak saklanmalıdır. Webhook değeri EXE'ye, GitHub kaynaklarına veya renderer'a eklenmez.
- `src/remote-config.json` içindeki `feedbackApiUrl` alanı şu anda kullanıcı tarafından başarılı metin/görsel POST testi yapılmış `git-main` branch deployment'ını gösterir. Genel dağıtım öncesinde Vercel'de Production domain doğrulanıp bu alan değiştirilmelidir.
- PNG/JPEG/WEBP görseller 2 MB sınırına tabidir. Renderer gerçek dosyayı okur; ana süreç gönderimden önce tür ve boyutu yeniden doğrular.
- Vercel Firewall hız sınırı açık tutulmalıdır. Rate limit kötüye kullanımı azaltır, ancak public API'yi tam kullanıcı kimlik doğrulamasıyla korumaz.

## Kontroller

- `npm run check:source` başarılı.
- `npm run check` başarılı.
- Ana süreç, preload, UI bridge, araç JavaScript dosyaları ve HTML içindeki JavaScript blokları sözdizimi kontrolünden geçti.
- Proje kontrol betiğinin eski/başka bir arayüz dalını arayan Modrinth/skin testleri, mevcut gerçek IPC ve DOM akışını kontrol edecek şekilde güncellendi.

## Henüz bu ortamda doğrulanamayanlar

- Windows üzerinde gerçek Electron penceresinde tıklama/drag-drop, Minecraft başlatma ve skin uygulama uçtan uca testi çalıştırılmadı.
- Windows NSIS Setup EXE üretilmedi. Electron Builder paketleme aşamasına başladı ancak bu ortamda `github.com` DNS/ağ erişimi olmadığı için Windows paket bileşenini indiremedi. Kaynak paketinin regresyon denetimi geçti; ağ erişimi olan Windows makinesinde `npm ci` ve `npm run build:win` çalıştırılmalı.
- Modrinth/Mosaicary servislerine canlı istek ve GitHub webhook belgesi yayını bu kaynak onarımının parçası olarak bu ortamda tamamlanmış sayılmaz. Ağ, kota, servis politikası ve Cloudflare hesabı/erişimi yayın ortamında ayrıca doğrulanmalıdır.
- Görünüm sistemi yalnızca yerel/çevrimdışı skin çalışma zamanını kullanır. Microsoft hesabı bağlama ve çevrimiçi profil skin yükleme akışı kaldırılmıştır. `AktifGorunum` / `LamanorSkin` modları veya resource pack dosyaları oluşturulmaz.

## PATCH 18 ekleri
- Modrinth simgesi için proje ID'si ile arama yanıtındaki `icon_url` birlikte kullanılır; proje detay uç noktası başarısız olursa arama sonucundaki CDN adresi yedeklenir. Görselin MIME başlığı hatalı olsa bile yalnızca gerçek PNG/JPEG/GIF/WebP imzası kabul edilir.
- Mod resmi yüklenemezse kartın kategori görseli görünür kalır; kırık `<img>` kartı örtmez.
- Mod toplu işlemi tek düğmedir: herhangi bir mod açıksa tümünü kapatır, tümü kapalıysa tümünü açar.
- Görünüm kartları ve önizleme panelleri launcher kart diliyle eşleştirilip kart boyları artırılmıştır.
- Donanım analizi her açılışta yeniden çalışır. Analiz başarısız olursa kayıtlı RAM miktarı korunur; otomatik mod sessizce 2 GB'a düşmez. Manuel RAM seçimi korunur.
