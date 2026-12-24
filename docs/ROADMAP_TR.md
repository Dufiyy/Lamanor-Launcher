# Lamanor Launcher — Aşamalı Yol Haritası

Sürüm artırmak hedef değil; her aşamada bir özelliği doğrulayıp güvenilir taban oluşturmak hedef.

## Aşama 0 — Temiz kaynak temeli (`0.0.1`)

- [x] Eski arşiv incelendi; eski UI kimliği ve işlevsel kaynaklar korundu.
- [x] package.json ve package-lock kök sürümü `0.0.1` yapıldı.
- [x] Legacy app.asar manifestleri ve eski yayınlama yardımcıları temiz başlangıç paketinden çıkarıldı.
- [x] Release config örneği gerçek depoya sabitlendi; gizli/yerel config dışarıda tutuldu.
- [x] Kaynak regresyon kontrolleri eklendi/güncellendi.
- [ ] ZIP Windows geliştirici makinesinde `npm ci` ile kurulmalı.
- [ ] Launcher temiz Windows 10/11 x64 sanal makinesinde başlatılmalı.
- [ ] Ana ekran, kurulumlar, skin, mod, ayarlar, duyurular ve pencere kontrolleri manuel test edilmeli.

## Aşama 1 — Mevcut launcher özelliklerini doğrula

- Minecraft vanilla sürüm kurma/başlatma ve oyun klasörü bütünlüğü
- Java algılama/indirme ve sürüme göre Java seçimi
- Forge/Fabric ve modlu profiller
- Modrinth arama/indirme ve mod etkinleştirme
- Skin listeleme/içe aktarma/uygulama
- RAM, grafik, çözünürlük, dil ve başlangıç ayarları
- Onarım/önbellek/sistem klasörü işlevleri
- Haber/yenilik feed'inin boş, hatalı, çevrimdışı ve dolu durumları
- OpenGL 65542 tanı bilgisi ve geri bildirim akışı

Her modül için olumlu test, olumsuz test, log ve ekran görüntüsü kaydı tutulmalı. Hatalı test varken sürüm artırılmaz.

## Aşama 2 — Güncelleme mimarisi doğrulama

- NSIS x64 tam kurulum
- electron-updater Generic feed
- Stable ve Beta manifestleri
- SHA-512 `.yml` metadata ile SHA-256 politika manifesti eşleşmesi
- Yanlış boyut/hash, 404, ağ kesintisi ve yarım indirme
- İptal/yeniden deneme ve uygulama kapanış/yeniden başlatma
- Aynı sürümün tekrar yayınlanmasını engelleme
- Zorunlu güncelleme önbelleği ve Minecraft başlatma kilidi

Zorunlu güncelleme ilk test grubunda kapalı tutulur.

## Aşama 3 — İlk kontrollü yayın

- Kaynak `main` dalına aktarılır.
- `0.0.1` paketi gerçek Windows VM'de kurulur.
- Temiz kurulum ve üzerine kurulum test edilir.
- Manifest/asset/news dosyaları public URL'lerden geri okunur.
- Sadece tüm kabul kontrolleri geçerse `v0.0.1` Release oluşturulur.

## Aşama 4 — Stable/Beta güncelleme senaryoları

- Önce bir sonraki test numarası yalnızca VM grubunda kullanılır.
- Stable cihaz Stable güncelleme alır; Beta cihaz Beta/Stable politikasıyla davranır.
- Kanal değiştirme, downgrade engeli ve zorunlu güncelleme ayrı ayrı doğrulanır.
- Başarısız indirme/kurulumda mevcut çalışan uygulama korunur.

## Aşama 5 — Yeni özellikler ve sürüm disiplini

Yeni özellikler önce bu tasarım sistemine uygun küçük parçalar olarak geliştirilir. Her özellik için statik test, manuel regresyon ve gerekirse VM testi tamamlandıktan sonra sürüm kararı verilir.
