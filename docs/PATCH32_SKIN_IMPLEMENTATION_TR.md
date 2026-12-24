> **Tarihsel belge:** Bu PATCH32 yerel görünüm motoru raporudur. PATCH39 ile ana skin akışı Lamanor hesabı, doğrulanmış Minecraft UUID ve merkezi imzalı Skin Network olarak değiştirildi. Buradaki global/yerel skin yöntemi güncel Görünümler kurulum talimatı değildir. Güncel rehber: `LAMANOR_SKIN_NETWORK_PATCH39_TR.md`.

# PATCH32 — Görünüm motoru iyileştirmesi

## Yapılan kaynak değişiklikleri

1. `src/skin-runtime-policy.js` eklendi. Loader desteği ve Vanilla sınırı tek bir politika modülünde tanımlandı.
2. Görünüm uygulama akışı artık CustomSkinLoader'ın kullanıcı tarafından önceden kurulmuş olmasını şart koşmuyor. Desteklenen modlu profilde eksikse Modrinth `customskinloader` projesinden seçili Minecraft sürümü/loader için otomatik kurulum deniyor.
3. Oyun başlatma öncesinde de skin bileşeni kontrol ediliyor ve eksikse aynı otomatik kurulum yolu deneniyor.
4. Vanilla profil Fabric'e dönüştürülmüyor, oyun JAR'ı yamalanmıyor. Vanilla'da özel PNG'nin resmi hesap skin entegrasyonu olmadan teknik olarak uygulanamayacağı açık hata olarak bildiriliyor.
5. `tools/test-skin-runtime-policy.js` eklendi ve `npm run check` zincirine dahil edildi.
6. `docs/LOCAL_SKIN_RUNTIME_TR.md` yeniden düzenlenerek modlu istemci, Vanilla, çok oyunculu görünürlük ve gerçek test gereksinimleri ayrıştırıldı.

## Bilinen ve dürüstçe belirtilen sınırlar

- Bu değişiklik diğer oyunculara PNG göndermez. Başka oyuncuların skin'i görmesi için onların istemcilerinde aynı skin kaynağı/uyumlu mod veya sunucuda skin servisi/plugin/mod gerekir.
- Bu değişiklik Microsoft hesabının resmi skin'ini değiştirmez.
- Vanilla istemcide yerel PNG görünümü sağlamaz. Bunun güvenilir yolu resmi hesap skin'i entegrasyonudur; Lamanor'un kendi Minecraft Services erişimi doğrulanmadan etkinleştirilmeyecektir.
- Modrinth'te seçili sürüm/loader için uyumlu CustomSkinLoader sürümü bulunamazsa otomatik kurulum hata verir; bu durumda oyun normal skin ile açılabilir.

## Kontrol sonuçları

- `node --check main.js`: başarılı.
- `node tools/test-local-skin-engine.js`: başarılı.
- `node tools/test-skin-runtime-policy.js`: başarılı.
- Tam `npm run check` ve Windows Minecraft runtime testi bu ortamda tamamlanmadı; `node_modules` kurulumu ve gerçek Windows/Minecraft ortamı gerekir.
