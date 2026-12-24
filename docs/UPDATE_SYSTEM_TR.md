# Lamanor Launcher — Güncelleme Sistemi Taslağı ve Kabul Kuralları

## Mimari

- Windows hedefi: NSIS x64 tam kurulum paketi.
- İstemci: `electron-updater`.
- Yayın sunucusu: Generic HTTP(S) feed; herkese açık dosyalar aynı GitHub deposunun `main` dalında tutulur.
- Release Studio, GitHub Release asset yüklemesi ile repo içindeki metadata/politika JSON dosyalarını yönetir.

Generic provider'da hedef dosyalar ve metadata sunucuya uygulama tarafından ayrıca yüklenmelidir. Windows tarafında NSIS, electron-builder'ın otomatik güncelleme desteklediği hedeftir. Kaynak: [electron-builder v26 Auto Update](https://www.electron.build/v26/docs/features/auto-update/).

## Yetkili yayın kaynağı

- Duyuru ve politika JSON dosyalarında yalnızca `raw.githubusercontent.com` kullanılır.
- jsDelivr/CDN yedeği kullanılmaz; depo veya dal sıfırlandığında CDN eski dosya içeriğini bir süre sunabilir. Bu, eski sürüm duyurularının yeniden görünmesine yol açabilir.
- Yerel duyuru önbelleği şema 2 kullanır. Önceki sürümlerin şema 1 önbelleği bilerek reddedilir.
- `updates/news.json` boş başlangıç dosyası kurulum paketine dahil edilir. Uzak feed henüz yayınlanmadıysa arayüz boş yenilik listesi gösterir.

## Sabit yol sözleşmesi

| Amaç | Repo yolu |
|---|---|
| Stable policy | `updates/v2/latest.json` |
| Beta policy | `updates/v2/latest-beta.json` |
| Stable updater metadata | `updates/v2/autoupdate/latest.yml` |
| Beta updater metadata | `updates/v2/autoupdate/beta.yml` |
| News | `updates/news.json` |

Bu kök sürümde `updates/news.json` boş bir schemaVersion 1 feed'dir. Policy ve updater manifestleri ilk geçerli uygulama yayını sırasında oluşturulur. Eski `updates/latest.json` ve `updates/latest-beta.json` app.asar feeds bu temiz projede bulunmaz.

## Beklenen yayın sırası

1. Yerel `package.json` ve `package-lock.json` sürüm/bağımlılık tutarlılığı kontrol edilir.
2. Yerel app kaynakları GitHub `main` ile birebir karşılaştırılır.
3. Windows NSIS x64 Setup üretilir.
4. Setup boyutu, SHA-256 ve SHA-512 hesaplanır.
5. GitHub Release/asset oluşturulur veya idempotent şekilde uzlaştırılır.
6. Release asset'i public URL üzerinden geri okunup boyut/hash doğrulanır.
7. Stable/Beta `.yml` metadata ve JSON politika dosyası oluşturulur.
8. Public feed içerikleri tekrar okunup sürüm, kanal, URL, checksum ve byte boyutu karşılaştırılır.
9. Ancak bunlar geçerse `updates/news.json` güncellenir.

## Güvenlik ilkeleri

- `GH_TOKEN` kaynak koduna veya paketlenmiş uygulamaya konmaz. `app-update.yml` içindeki publish ayarları herkese açık okunabilir; token orada tutulmamalıdır. Resmî rehber: [electron-builder Security](https://www.electron.build/docs/features/security/).
- Generic feed'de `.yml` checksum SHA-512 base64 formatında olmalı; metadata aynı Setup dosyasından üretilmelidir. Kaynak: [electron-builder troubleshooting](https://www.electron.build/v26/docs/troubleshooting/).
- İndirme dosyasının boyut/hash doğrulaması geçmeden kurulum başlatılmaz.
- Eski app.asar staging/değiştirme yöntemi kullanılmaz.
- Mandatory flag ilk sürümde false kalır. Zorunlu güncelleme gerçek Windows VM senaryoları tamamlanmadan açılmaz.
- Release/tag geçmişi sürüm high-water kontrolünde kullanılır; aynı SemVer farklı paket için tekrar kullanılmaz.

## Henüz doğrulanmamış alanlar

Bu kaynak tabanı statik olarak test edilmiştir; gerçek NSIS build, public release upload, GitHub Raw yayını, kurulu uygulamanın update indirmesi, Windows installer handoff ve yeniden başlatma VM'de test edilmemiştir. Bu sebeple sistem şu anda “yayına hazır” sayılmaz.
