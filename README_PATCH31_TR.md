# Lamanor Launcher — PATCH 31

PATCH 31; Mod İndir ilerleme yüzdesi, manuel JAR ekleme, CustomSkinLoader LocalSkin ve Skin Studio arayüzü iyileştirmelerini içerir.

## CMD ile hızlı başlangıç

Proje klasöründe Dosya Gezgini adres çubuğuna `cmd` yazıp Enter'a basın. Ardından:

```bat
node -v
npm -v
npm ci --include=dev --no-audit --no-fund
npm run check
npm start
```

Node.js 22.12.0 veya üzeri gereklidir. Visual Studio Code zorunlu değildir.

## Önemli özellikler

- Mod İndir ilerleme görevleri `taskId` ile izlenir ve tamamlandığında UI yüzdesi temizlenir.
- Modlar sayfasında `+ Mod Ekle` butonu vardır; `.jar` dosyaları seçilebilir veya sürüklenip bırakılabilir.
- Manuel JAR bağımlılıkları otomatik kurulmaz.
- Skin Engine, seçili Minecraft instance'ında CustomSkinLoader LocalSkin dosyasını ve config'ini hazırlar.
- Görünümler ekranında 3D sıfırlama, 90° döndürme ve yakınlaştırma kontrolleri vardır.

## Detaylı belgeler

- `PATCH31_KULLANIM_REHBERI_TR.md` — CMD, mod ve skin testleri, GitHub web yüklemesi, Setup oluşturma.
- `PATCH31_DEGISIKLIK_RAPORU_TR.md` — teknik değişiklikler, test sonucu ve kalan gerçek ortam testleri.

## Önemli skin sınırı

CustomSkinLoader LocalSkin bu bilgisayardaki istemcide görünüm sağlar. Diğer oyunculara skin göndermez ve Microsoft/Mojang profilini değiştirmez. Oyun içi test zorunludur.

## Yayın durumu

Bu paket kaynak kodu sürümüdür. Gerçek Windows kurulum testi ve Minecraft oyun testleri tamamlanmadan GitHub Release/Stable yayınlamayın. `package.json` uygulama sürümü şimdilik `0.0.1` olarak tutulmuştur.

---

# PATCH33 notları

PATCH33 kaynak değişiklikleri ve test sınırları için `PATCH33_IMPLEMENTATION_REPORT_TR.md` dosyasını oku.

- Vercel skin kataloğu: `vercel-skin-catalog/README_TR.md`
- Microsoft hesap tabanlı skin akışı: `docs/SKIN_ACCOUNT_ENGINE_TR.md`
- Kurulum motoru ve kabul testleri: `docs/PATCH33_INSTALLATION_HARDENING_TR.md`

PATCH33'te katalog domaini ve Microsoft Client ID özellikle boş bırakılmıştır. Önce kendi Vercel domainini ve Microsoft uygulama kaydını yapılandır; gerçek servis/Windows VM testi yapmadan Stable sürüm yayınlama.
