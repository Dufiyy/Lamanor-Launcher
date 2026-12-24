# Lamanor Differential Updater — PATCH 30

## Tasarım

Windows x64 NSIS tam kurulum paketi kurtarma/fallback dağıtımı olarak kalır. `electron-updater` Generic provider, `latest.yml` metadata'sını GitHub Raw üzerinden okur. Kurulum paketi aynı adla GitHub Release'e ve yanında `${Setup.exe}.blockmap` asset'iyle yüklenir. Eski/yeni Blockmap karşılaştırması uygun olduğunda değişmeyen aralıklar tekrar indirilmez.

## Build yapılandırması

- NSIS: `differentialPackage: "store-asar"`.
- ASAR içeriği: `contentAlignment: 512`.
- `app.asar` uncompressed block ranges ile paket içindeki değişimlerin daha küçük diferansiyel alanlara bölünmesi hedeflenir.
- `electron-builder` sürümü lockfile'da sabitlenir; CI'da `npm ci` kullanılır.

## Yayın sırası

1. Release Studio sürüm semver'ini yükseltir ve kilitli testleri çalıştırır.
2. Windows NSIS build üretir.
3. `Setup.exe` ve aynı setup'ın `.blockmap` dosyası varlık/ölçü olarak doğrulanır.
4. İki asset de GitHub Release'e ayrı ayrı yüklenir ve indirilerek SHA-256 ile tekrar doğrulanır.
5. `latest.yml` yalnızca Setup dosyasını işaret eder. electron-updater Blockmap eşini aynı URL'ye `.blockmap` ekleyerek arar.
6. `latest.json` içine Setup SHA-256/SHA-512/boyut ve Blockmap adı/URL/SHA-256/boyut konur.
7. GitHub Raw'dan manifest geri okunur ve beklenen değerler doğrulanır.

## Geriye uyumluluk

Önceki v2 manifestlerinde Blockmap alanları bulunmayabilir. İstemci bu manifestleri kabul etmeye devam eder; eski kurulumun ilk geçişinde tam Setup indirmesi gerekebilir. PATCH 30 ile üretilen tüm yeni yayınların Blockmap alanları zorunludur. En iyi diferansiyel sonuç için 0.1.2 geçiş tabanının de bu yapılandırmayla üretilmesi gerekir.

## GitHub ve yayın

Kaynak depo Public kalır. Kullanıcı güncellemeleri için kaynak kodunu klonlamaz; herkese açık Release asset ve Raw manifest indirme adreslerini kullanır. Release Studio yayın akışının yayın token'ı yerel, gitignore içindeki ayar dosyasında tutulur ve uygulama paketine eklenmez.

GitHub Actions `.github/workflows/ci.yml` ile kaynak kontrolleri ve Windows x64 build smoke testini yapar; Setup ve Blockmap artifact'lerini 14 gün saklar. Canlı manifest/yayın işlemi mevcut Release Studio tarafından yapılır; CI çalışması tek başına kullanıcı güncellemesini yayınlamış sayılmaz.

## Güvenlik ve geri dönüş

- Setup SHA-512, politika manifesti ve electron-updater metadata'sıyla çapraz doğrulanır.
- Manifest SHA-256 ve dosya boyutları doğrulanır.
- Blockmap dosya adı URL ve hash alanları tutarlı olmalıdır.
- İndirme/patch bozulursa electron-updater tam Setup indirmesine geri dönebilir; uygulama kurulmadan önce tam artifact doğrulaması tamamlanmalıdır.
- Minecraft saves/mods/config ve user data uygulama kurulum dizininin dışında kalır, updater bunları güncellemez.

## PATCH 30 GitHub Actions yayın akışı

`.github/workflows/ci.yml` her `main` push/PR olayında Ubuntu üzerinde kaynak regresyonlarını, Windows üzerinde NSIS x64 paketlemeyi çalıştırır ve Setup + `.blockmap` dosyalarını test artifact'i olarak 14 gün tutar.

`.github/workflows/publish-release.yml` elle başlatılan (workflow_dispatch), `main` dalına sınırlı yayın akışıdır. Windows runner üzerinde Node/npm kurar, `npm ci` ve `npm run check` çalıştırır, geçici Release Studio `release-config.json` dosyasını üretir ve Release Studio API'sini localhost'ta başlatır. `secrets.GITHUB_TOKEN`, runner adımına `GH_TOKEN` olarak aktarılır; Release Studio bu kimliği GitHub CLI/REST akışı için kullanır. Token kaynak koduna, launcher'a veya release-config dosyasına yazılmaz.

Yayın başlatma:

1. PATCH 30 kaynaklarını Public GitHub deposunun `main` dalına gönderin.
2. Depo ayarlarında Actions iş akışına Contents yazma izni verildiğini kontrol edin; YAML `permissions: contents: write` tanımlar.
3. GitHub Actions sayfasından **Lamanor Launcher Release Publisher** akışını açın ve `main` dalından **Run workflow** seçin.
4. Benzersiz SemVer girin. Stable örneği `0.1.3`, Beta örneği `0.1.3-beta.1` şeklindedir. Aynı sürüm numarası ikinci bir ikili dosya için tekrar kullanılmaz.
5. Akış; GitHub'daki main kaynaklarının yerel Windows runner kopyasıyla eşleşmesini, tam NSIS Setup üretimini, Blockmap varlığını, GitHub Release asset boyutu/özeti, Raw updater metadata ve politika manifestlerinin geri okunmasını doğrular. Duyuru en son yayınlanır.

Bu işlem için sürekli açık bir kullanıcı sunucusu gerekmez. Runner yalnızca yayın işi sürerken çalışır; Release ve statik manifestler GitHub tarafından dağıtılır. Workflow henüz GitHub üzerinde yürütülmedi; kaynak commit edildikten sonra ilk gerçek workflow run ve sanal makine güncelleme testi zorunludur.
