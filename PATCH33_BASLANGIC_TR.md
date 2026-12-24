# Lamanor PATCH33 — Başlangıç sırası

Bu klasör PATCH33 kaynak paketidir. Henüz Vercel'e deploy edilmemiştir ve gerçek Microsoft Client ID içermez. Önce aşağıdaki sırayı izle.

## 1. Yedek ve yerel kontrol

1. PATCH31/önceki Lamanor klasörünü silme; ayrı yedekle.
2. Bu ZIP'i yeni bir klasöre çıkar.
3. PowerShell'i o klasörde aç.
4. Çalıştır:

```powershell
npm ci --include=dev --no-audit --no-fund
npm run check
```

Bu çalışma alanında `npm run check` geçti. Bu, kaynak/birim testleridir; Windows Minecraft gerçek oyun testi değildir.

## 2. Önce Vercel Skin Catalog'u yayınla

Ayrıntılı adımlar `vercel-skin-catalog/README_TR.md` dosyasında. Özet:

1. PATCH33'ün tamamını mevcut `Dufiyy/Lamanor-Launcher` GitHub deposuna gönder.
2. Vercel'de aynı repodan yeni Project oluştur.
3. Root Directory = `vercel-skin-catalog`.
4. Framework = Other; Build Command boş; Output Directory `.`.
5. `main` production branch olarak ayarlı olsun.
6. Deploy sonrası sana verilen gerçek `https://....vercel.app` domainini kopyala.
7. `https://DOMAIN/skins/catalog.json` adresinin JSON döndürdüğünü kontrol et.
8. `src/remote-config.json` içindeki `skinCatalogBaseUrl` alanına gerçek domaini yaz.

## 3. Test skin ekle

Lisansı/dağıtım hakkı bulunan 64×64 PNG kullan:

```powershell
node tools/add-skin-catalog-entry.js `
  --id first-skin-001 `
  --name "İlk Lamanor Görünümü" `
  --file "C:\Skins\first-skin.png" `
  --model classic `
  --category classic `
  --categoryLabel "Klasik" `
  --author "Lamanor" `
  --license "CC0-1.0"
```

Oluşan `catalog.json`, `raw/` ve `thumb/` dosyalarını GitHub `main` dalına gönder. Vercel deployment `Ready` olunca katalog URL'sini kontrol et. Bu dosyalar eklendikten sonra katalog güncellemesi için launcher'ı yeniden build etmek gerekmez.

## 4. Microsoft hesabı skin özelliğini yapılandır

Ayrıntılı yönerge `docs/SKIN_ACCOUNT_ENGINE_TR.md` içindedir. Kendi Microsoft Entra App Registration kaydını oluştur; personal Microsoft account desteği, Mobile and desktop applications platformu ve `http://localhost` redirect path'i ayarla. Kendi Application (client) ID değerini `src/remote-config.json` içindeki `microsoftClientId` alanına yaz.

Client secret oluşturup Electron'a gömme. Gerçek Microsoft/Xbox/Minecraft Services akışı ve skin upload test edilmeden kullanıcıya tamamlandı deme. HTTP 403 alırsan uygulama/servis erişimi çözülmeden Stable dağıtımı yapma.

## 5. Sonra Windows test paketi oluştur

```powershell
npm run check
npm run build:win
```

Temiz Windows 10/11 sanal makinede:
- Launcher kurulumu ve kaldırma.
- Katalog arama/indirme.
- Microsoft hesabı bağlama.
- Classic ve Slim skin yükleme ve profil API ile doğrulama.
- Vanilla/Fabric/Forge/NeoForge/Quilt profillerinde yeni sürüm/mod indirmeden hesap skininin kullanılması.
- Online-mode ve offline-mode multiplayer farkları.
- Minecraft kurulum/onarım ve launcher GitHub güncellemesi.

testleri yapılmalıdır.

## 6. Kritik sınırlar

- Vercel web sitesi katalog/PNG dağıtır; tek başına skin'i Minecraft'a uygulamaz.
- Microsoft hesap skin'i Minecraft profilinde değişir; normal online-mode sunucuların çoğu bu hesap skinini kullanır. Sunucu/proxy override edebilir.
- Offline Vanilla'da modsuz özel skin desteklenmez. Offline multiplayer görünürlüğü için sunucu/proxy skin entegrasyonu gerekir.
- Bu çalışma alanında Vercel deploy, gerçek Microsoft OAuth, gerçek Minecraft skin upload, Windows VM oyun testi veya GitHub Release yayını yapılmadı.
