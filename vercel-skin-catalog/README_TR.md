# Lamanor Skin Catalog — Vercel üzerinde statik görünüm kataloğu

Bu proje, Lamanor Launcher'ın **Görünüm İndir** ekranına katalog verisi ve PNG dosyaları sunar. Moonweel örneğindeki gibi launcher bir web kaynağından `catalog.json` ve görsel dosyalarını çeker. Fark şudur: Lamanor kataloğu kendi GitHub deposunda yönetilir ve Vercel üzerinde salt-okunur statik site olarak yayınlanır.

> Önemli ayrım: Bu web sitesi skin'in Minecraft'ta görünmesini tek başına sağlamaz. Site yalnızca skin dosyasını ve metadata'yı dağıtır. Premium/Microsoft hesabında skin'i oyun hesabına uygulayan ayrı hesap entegrasyonu gerekir. Offline hesapta Vanilla istemciye modsuz skin enjekte etmek mümkün değildir; bunun için istemci veya sunucu tarafında uyumlu bir skin sistemi gerekir.

## 1. İçerik yapısı

```text
vercel-skin-catalog/
  index.html
  vercel.json
  skins/
    catalog.json
    raw/
      cyber-knight-01.png
    thumb/
      cyber-knight-01.png
```

- `skins/catalog.json`: katalog metadata'sı. Her skin için benzersiz ID, ad, model, kategori, lisans, kaynak ve SHA-256 içerir.
- `skins/raw/<id>.png`: Minecraft'a aktarılacak gerçek 64×64 skin dokusu.
- `skins/thumb/<id>.png`: web sayfası ve launcher listesinde gösterilecek küçük önizleme. İstersen daha sonra render edilmiş karakter görseli koyabilirsin.
- `index.html`: yayınlanan kataloğu tarayıcıdan kontrol etmek için küçük yönetim/durum sayfası. Katalog düzenlemez; yalnızca okur.

Katalog `schemaVersion: 1` kullanır. Launcher, uzaktaki JSON'u boyut ve şema kontrollerinden geçirir; ID'den dosya yolunu kendisi oluşturur; ham PNG'yi indirdikten sonra 64×64 ölçüsünü ve SHA-256 değerini doğrular. JSON içindeki bir skin kaydı başka bir hosta yönlendiremez.

## 2. GitHub deposunda tutma

Ayrı bir GitHub deposu açmak zorunda değilsin. Bu klasör, mevcut `Dufiyy/Lamanor-Launcher` deposunun içindedir. Vercel yalnızca bu alt klasörü proje kökü olarak kullanacak.

Önce PATCH33 klasörünün tamamını kendi Lamanor GitHub deposuna gönder. Vercel bağlantısını kurmadan önce `vercel-skin-catalog/` klasörünün `main` dalında bulunduğunu doğrula.

## 3. Vercel'de ilk yayın

1. Vercel hesabına giriş yap.
2. **Add New → Project** seç.
3. GitHub hesabını bağla ve `Dufiyy/Lamanor-Launcher` deposunu içe aktar.
4. Project Name alanına `lamanor-skin-catalog` yaz (isim uygun değilse Vercel'in kabul ettiği farklı adı kullan).
5. **Root Directory** alanında `vercel-skin-catalog` klasörünü seç. `include files outside the root directory` gerekmez.
6. Framework Preset: **Other**.
7. Build Command: boş bırak / override etme; herhangi bir derleme gerekmiyor.
8. Output Directory: `.` (arayüz otomatik statik kök algılıyorsa varsayılanı koru).
9. Install Command: boş bırak / varsayılanı kullan; `package.json` veya paket bağımlılığı yok.
10. Deploy seç.

Vercel, Git deposunu projeye bağladıktan sonra production branch'e gelen commit'ler için otomatik deployment oluşturur. Varsayılan production branch genellikle `main` olur; Project Settings → Environments / Git bölümünden doğrula. Branch'i `main` olarak ayarla. Vercel Git entegrasyonu her push için Preview/Production deployment davranışı sağlar; production dalındaki push canlı alan adını günceller.

İlk deployment sonrasında Vercel sana gerçek bir `https://....vercel.app` adresi verir. Bu adresi kendin görüp kopyalamalısın. Proje adının tam olarak `lamanor-skin-catalog` olacağı veya domainin boşta olduğu garanti değildir.

## 4. Deployment kontrolü

Tarayıcıda şu iki adresi aç:

```text
https://GERCEK-VERCEL-DOMAIN/
https://GERCEK-VERCEL-DOMAIN/skins/catalog.json
```

İkinci adres JSON döndürmeli; `schemaVersion` 1 ve `skins` dizisi görünmelidir. İlk aşamada katalog boş olduğu için launcher'da sıfır sonuç görülmesi normaldir.

`vercel-skin-catalog/vercel.json`, katalog JSON'u için kısa cache ve PNG dosyaları için uzun immutable cache header'ı tanımlar. Yeni skin eklerken **benzersiz ID** kullan. Daha önce yayınlanmış aynı URL'nin içeriğini değiştirme; yeni ID ile yeni dosya yayınla. Böylece CDN cache eski PNG'yi göstermemeli.

## 5. Launcher'ı Vercel domainine bağlama

PATCH33 proje kökünde `src/remote-config.json` dosyasını aç:

```json
{
  "owner": "Dufiyy",
  "repo": "Lamanor-Launcher",
  "branch": "main",
  "newsPath": "updates/news.json",
  "manifestPath": "updates/v2/latest.json",
  "feedbackApiUrl": "https://lamanor-feedback-api.vercel.app/api/feedback",
  "skinCatalogBaseUrl": "https://GERCEK-VERCEL-DOMAIN",
  "microsoftClientId": ""
}
```

`skinCatalogBaseUrl` değerine gerçek domaini, sondaki `/` olmadan yaz. `microsoftClientId` bu web kataloğundan bağımsızdır; Microsoft skin yükleme özelliğini henüz yapılandırmadıysan boş bırak.

Ardından proje kökünde:

```powershell
npm ci --include=dev --no-audit --no-fund
npm run check
npm run build:win
```

Oluşan Windows kurulum paketini test et. Katalog domaini launcher paketine gömülü yapılandırma olduğundan domaini değiştirdiğinde yeni launcher paketi gerekir. Ancak domain bir kez yapılandırıldıktan sonra **kataloğa yeni skin eklemek için launcher'ı tekrar paketlemen gerekmez**; Vercel'de JSON ve PNG değişiklikleri yayınlanır ve launcher sonraki katalog yenilemesinde yeni içeriği çeker.

## 6. Yeni skin eklemek

Ön koşullar:
- Skin dokusu Minecraft Java uyumlu 64×64 PNG olmalı.
- Skin'i yeniden dağıtma hakkın veya lisansın olmalı.
- `classic` veya `slim` modelini doğru seçmelisin.
- Her skin için tekrar kullanılmayacak benzersiz ID seçmelisin.

PowerShell örneği (PATCH33 depo kökünde):

```powershell
node tools/add-skin-catalog-entry.js `
  --id cyber-knight-01 `
  --name "Cyber Knight" `
  --file "C:\Skins\cyber-knight.png" `
  --model slim `
  --category gaming `
  --categoryLabel "Oyun" `
  --author "Lamanor Community" `
  --license "CC-BY-4.0" `
  --source "https://kaynak-ve-lisans-sayfasi.example" `
  --featured true `
  --downloads 0 `
  --thumb "C:\Skins\cyber-knight-preview.png"
```

`--thumb` isteğe bağlıdır. Verilen görsel PNG, 16–1024 piksel aralığında ve en fazla 1 MB olmalıdır. Bu görsel katalog kartında gösterilir; 64×64 gerçek Minecraft dokusu ise `--file` ile verilen dosyadır. `--thumb` verilmezse gerçek skin PNG'si önizleme dosyası olarak kopyalanır.

Komut:
1. Kaynak PNG'nin imzasını, 64×64 ölçüsünü ve dosya boyutunu kontrol eder.
2. SHA-256 hesaplar.
3. `skins/raw/<id>.png` ve `skins/thumb/<id>.png` dosyalarını yazar.
4. `catalog.json` içine metadata ekler.
5. Aynı ID varsa işlemi reddeder.

`--featured true` ve `--downloads 0` isteğe bağlı sıralama metadata'sıdır. PATCH33 kataloğunda indirme sayısı otomatik ölçülmez; bu değer elle yönetilir. Bu nedenle `Popüler` sıralaması ilk aşamada editörün `featured`/`downloads` değerlerine göre çalışır. Gerçek indirme analitiği istersen daha sonra rate-limit, abuse kontrolü ve kalıcı sayaç veritabanı olan ayrı bir servis tasarlamak gerekir.

Komutun oluşturduğu dosyaları kontrol et. Ardından:

```powershell
git status --short
git add vercel-skin-catalog/skins/catalog.json vercel-skin-catalog/skins/raw vercel-skin-catalog/skins/thumb
git commit -m "Add skin cyber-knight-01 to catalog"
git push origin main
```

Push sonrasında Vercel deployment durumunu Dashboard → Deployments bölümünden izle. `Ready` olduktan sonra `/skins/catalog.json` adresini açıp yeni ID'nin yayınlandığını doğrula. Launcher içinde Görünüm İndir ekranını kapatıp yeniden aç veya aramayı yenile.

## 7. Yönetim ve erişim güvenliği

Bu ilk sürüm **salt-okunur** bir katalogdur. Launcher'a Vercel token'ı, GitHub PAT veya yazma anahtarı verilmez. Launcher yalnızca HTTPS GET yapar. Kataloğa skin ekleme yetkisi GitHub deposuna yazma yetkisi olan kişilerdedir.

Herkese açık bir `POST /upload` endpoint'i ekleme. Böyle bir endpoint açılırsa spam, zararlı içerik, depolama maliyeti ve yetkisiz dosya değiştirme riski doğar. İleride web panelinden yönetim istersen ayrı kimlik doğrulama, admin yetkisi, rate limit, dosya türü doğrulaması, lisans kabulü, moderasyon ve audit log tasarlamak gerekir. İlk sürümde GitHub commit/pull request modeli daha basit ve denetlenebilirdir.

Skin dosyalarını dağıtırken telif ve lisans koşullarına uy. Minecraft skin dosyaları için her sitenin verisini otomatik kopyalama; kaynak şartlarını ve yeniden dağıtım iznini kontrol et.

## 8. Arıza giderme

- **Vercel 404:** Root Directory `vercel-skin-catalog` mı? Dosya gerçekten `main` dalında mı?
- **JSON açılmıyor:** `skins/catalog.json` geçerli JSON mu? Virgül/quote hatası var mı?
- **Launcher katalog URL hatası:** `src/remote-config.json` içindeki domain HTTPS mi, kök domain mi, path/query içeriyor mu?
- **Skin listede ama indirilemiyor:** `raw/<id>.png` dosyası mevcut mu ve katalogdaki SHA-256 ile eşleşiyor mu?
- **Eski önizleme:** Aynı ID'nin dosyasını değiştirmek yerine yeni ID kullan; deployment `Ready` durumuna geldi mi?
- **Katalog boş:** `skins` dizisi henüz boş olabilir. En az bir lisanslı skin ekle.
- **İnternet yok:** Launcher son doğrulanmış katalog cache'ini sınırlı süre kullanabilir; daha önce indirilmemiş PNG dosyası çevrimdışıyken indirilemez.

## 10. Vercel plan ve ölçek sınırı

Bu tasarım ilk aşamada statik dosya kataloğu içindir; skin sayısı ve trafik büyüdükçe Vercel projesinin toplam dosya boyutunu, CDN veri transferini ve istek tüketimini izle. Vercel'in güncel limit dokümanı Hobby için statik dosya yükleme başına 100 MB ve kaynak dosyalar için 15.000 dosya sınırı bildiriyor; Hobby kullanımının kişisel/non-commercial koşulları da vardır. Launcher dağıtımı ticari veya geniş ölçekli kullanıma dönüşürse plan ve kullanım şartlarının uygunluğunu doğrulamadan ücretsiz Hobby'yi üretim altyapısı varsayma. Büyük katalogda raw skin görsellerini Cloudflare R2, S3 veya uygun object storage'a almak; metadata'yı Vercel'de tutmak daha ölçeklenebilir olabilir. Plan limitleri zaman içinde değişebilir, canlı Vercel limit sayfasını kontrol et.

## 11. Ne değildir?

Vercel kataloğu Minecraft skin servisinin kendisi değildir. PNG'yi web'den indirmek skin'i Mojang hesabına uygulamaz. Microsoft/Minecraft hesabına yükleme ayrı `Minecraft Services` hesabı entegrasyonudur. Offline-mode sunucularda diğer oyunculara skin göstermek için sunucu/proxy tarafında skin sağlayıcısı gerekir. Tam Vanilla istemcide modsuz yerel skin değiştirme desteklenmez.
