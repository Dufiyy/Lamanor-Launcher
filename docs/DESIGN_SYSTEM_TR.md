# Lamanor Launcher — Görsel Dil ve UI İlkeleri

## Tasarım kararı

Mevcut launcher arayüzü ürünün görsel kimliğidir. Yeni özellik eklerken tasarımı baştan kurmayın, ana navigasyonu değiştirmeyin ve mevcut ekranların yerleşimini gereksiz yere bozmayın. Yeni alanlar mevcut komponent, ölçü ve durum stillerini kullanmalıdır.

## Görsel imza

- **Ana zemin:** çok koyu orman/füme (`#080d0c`).
- **Ana vurgu:** amber-altın (`#f2b632`), parlak vurgu (`#ffd96b`), koyu altın (`#a86f0a`).
- **Metin:** sıcak kırık beyaz; ikincil metin için gri-yeşil tonlar.
- **Yüzeyler:** koyu, yarı saydam, katmanlı/cam hissi veren paneller; ince açık sınırlar.
- **Köşe dili:** çoğunlukla 2px gibi keskin/kareye yakın köşeler; aşırı yuvarlak kart sistemi getirmeyin.
- **Tipografi:** başlık/display için Bricolage Grotesque; gövde için Instrument Sans. Kod/teknik değerlerde monospace kullanımı.
- **Hareket:** mevcut arka plan derinlik, glow ve küçük durum animasyonlarını ölçülü kullanın; düşük grafik tercihini dikkate alın.

## Mevcut ekranlar ve navigasyon

- Ana ekran (`v-home`)
- Kurulumlar (`v-inst`)
- Görünümler/skin (`v-skins`)
- Modlar (`v-mods`)
- Mod mağazası, yenilikler, ayarlar ve skin yönetimi tam ekran overlay'leri
- Özel pencere başlığı, küçült/büyüt/kapat denetimleri

## Yeni özellik ekleme kuralları

1. Önce mevcut ekranlardan hangisine ait olduğunu belirleyin; yeni üst-seviye navigasyon düğmesi ancak gerçekten gerekliyse eklenir.
2. Var olan `.card`, `.field`, `.mini`, `.gbtn`, `.chip`, `.sw`, `.sel2`, `.inp` gibi bileşen kalıplarını yeniden kullanın.
3. Altın rengi birincil eylem ve önemli duruma saklayın; her öğeyi altın yapmayın.
4. Hata/uyarı/başarı durumlarında yalnızca renge güvenmeyin; metin ve erişilebilir durum bilgisi verin.
5. Klavye odağı için mevcut `:focus-visible` davranışını koruyun.
6. Pencere boyutu 900×600 altına düşmeden okunabilir kalmalı; uzun metinler taşmamalı.
7. Yeni renderer işlevleri gerekiyorsa IPC'yi `preload.js` üzerinden açıkça tanımlayın; `nodeIntegration` açmayın.
8. Bir görsel değişiklik yapılırsa `tools/check-project.js` görsel regresyon kontrolleri güncellenmeli ve Windows ekran görüntüsüyle manuel kontrol yapılmalı.

## Koruma ilkesi

Bu ilk temel sürümde `index.html` içindeki ana CSS/yerleşim özellikle korunmuştur. Yalnızca eski sürüm numarası metinleri `0.0.1` başlangıcına uyarlanmıştır. Bu bir yeniden tasarım değildir.
