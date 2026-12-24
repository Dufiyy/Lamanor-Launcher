> **Tarihsel rehber:** Bu belge PATCH36 içindir ve güncel Görünümler akışını anlatmaz. PATCH39 ile Ely.by/LittleSkin skin yükleme akışı kaldırıldı; Lamanor hesabı + doğrulanmış Microsoft Minecraft UUID + Lamanor Skin Network kullanılır. Güncel kurulum için `docs/LAMANOR_SKIN_NETWORK_PATCH39_TR.md` ve `docs/LAMANOR_SKIN_NETWORK_DEPLOY_TR.md` belgelerini izleyin.

# Lamanor Skin Studio — PATCH36 kullanım ve kabul testi rehberi

> **PATCH37 güncellemesi:** Bu rehber PATCH36'nın tarihsel hesap/skin özelliklerini açıklar. Vanilla profili seçiliyken skin uygulama davranışı artık `docs/PATCH37_SKIN_VISIBILITY_TR.md` belgesinde anlatıldığı gibidir: launcher Fabric'e otomatik geçmez; tek oyunculu ve standart çok oyunculu için resmî Microsoft profil skin'i gerekir.

Bu belge PATCH36 geliştirme paketinin Skin Studio özelliklerini nasıl test edeceğini açıklar. PATCH36, `0.1.2` kaynak tabanını kullanır; bu paket `0.1.3` Stable yayını değildir.

## 1. Yeni sürümü ayrı klasöre çıkar

Eski Lamanor klasörünü silme. PATCH36 ZIP'ini örneğin şu konuma çıkar:

```text
C:\Users\<kullanıcı>\Desktop\Lamanor PATCH36
```

CMD/PowerShell'i bu klasörde aç ve şu komutları sırayla çalıştır:

```cmd
npm ci --include=dev --no-audit --no-fund
npm run check
```

Testler bitmeden `npm start` veya `build.bat` aşamasına geçme. `npm run check` hata verirse en alttaki ilk hata bloğuyla birlikte çıktıyı sakla.

## 2. Skin Studio'daki dört farklı yolu tanı

### A. Oyuncu kullanıcı adıyla skin arama

1. Skin / Görünüm bölümündeki oyuncu arama alanını aç.
2. Java Edition kullanıcı adını yaz.
3. Aramayı başlat.
4. Dönen kullanıcı adı ve UUID'nin doğru olduğunu kontrol et.
5. Skin önizlemesinin ve Slim/Classic model bilgisinin geldiğini kontrol et.
6. Aynı kullanıcı adını tekrar ara; cache kullanıldığında sorgu daha hızlı dönmelidir. Uygulama iki dakikalık pencerede 180 yeni isim sorgusuyla yerel sınır koyar; bu, dış servislerin yaklaşık 200/2 dakika sınırı için pay bırakır.
7. Yenileme seçeneğini kullanırsan ağ sorgusu yeniden yapılır.

Bu özellik herkese açık mevcut profili okur. Arama sonucu bir skin'i senin hesabına yüklemez.

### B. Microsoft / resmî Minecraft hesabı

Microsoft girişi ancak Lamanor'un kendi `microsoftClientId` değeri yapılandırıldığında açılabilir.

- `src/remote-config.json` dosyasında `microsoftClientId` alanı boş bırakılmıştır.
- Kendi Lamanor uygulama kaydının Application (client) ID değerini bu alana ekle veya Windows ortam değişkeni `LAMANOR_MICROSOFT_CLIENT_ID` kullan.
- Client secret üretip Electron uygulamasına koyma. Native desktop public-client + PKCE akışı kullanılır.
- Client ID'yi sohbet mesajına veya herkese açık depoya ekleme zorunluluğu yoktur; geliştirici yapılandırma dosyasına yerel olarak girilir.

Test akışı:

1. Skin Studio → Microsoft / Minecraft bölümünde hesap bağlama düğmesine bas.
2. Sistem tarayıcısında kendi Microsoft hesabınla giriş yap.
3. Xbox Live / Minecraft doğrulaması başarılı olmalı.
4. Hesap kartında Minecraft Java kullanıcı adın ve UUID görünmeli.
5. Aktif skin önizlemesi Minecraft profilinden okunmalı.
6. Skin kütüphanesinden bir PNG seçip resmî hesaba yükleme komutunu başlat.
7. İşlemden sonra profil yeniden okunmalı ve `ACTIVE` skin modeli doğrulanmalı.

Başarılı upload cevabı tek başına yeterli sayılmaz; Lamanor yeniden profil okuyarak doğrulama yapar. HTTP 403 hatası gelirse skin yüklendi varsayma. Servis/client erişimini ve Client ID yapılandırmasını incele.

### C. Ely.by / LittleSkin alternatif hesapları

Bu iki seçenek Microsoft hesabından ayrıdır. Sağlayıcı hesabını ilgili web sitesinde kendin oluşturur ve sağlayıcının kendi panelinde skin/profil ayarlarını yaparsın.

1. Skin Studio → Alternatif hesaplar bölümünde Ely.by veya LittleSkin seç.
2. Sağlayıcıyı kontrol et düğmesiyle HTTPS metadata doğrulamasını çalıştır.
3. Sağlayıcı kullanıcı adını/e-postanı ve parolanı yalnızca Lamanor içindeki giriş alanına gir.
4. Ely.by iki aşamalı doğrulama kullanıyorsa tek kullanımlık kod alanını doldur.
5. Birden çok profil sunulursa kullanacağın Minecraft profilini seç.
6. Hesap bağlandıktan sonra `Bu hesabı oyun için etkinleştir` seçeneğini kullan.
7. Minecraft başlatırken hesap türü `Ely.by / LittleSkin` olmalı.

Parola diske yazılmaz. Oturum tokenı Windows `safeStorage` ile şifrelenir. Güvenli depolama kullanılamazsa hesap kaydı oluşturulmaz. Parolanı hiçbir sohbete veya destek mesajına gönderme.

Alternatif sağlayıcıyla giriş, Microsoft hesabının skin'ini değiştirmez. Skin görünürlüğü sağlayıcının ve bağlanılan sunucunun Yggdrasil desteğine bağlıdır. Standart Mojang/Microsoft online sunucularında alternatif profilin skin'inin otomatik görünmesi garanti edilmez.

### D. Offline / Yerel skin

Çevrimdışı hesap seçildiğinde mevcut CustomSkinLoader LocalSkin yolu kullanılır. Modlu profilde seçili Minecraft sürümü/loader için uygun CustomSkinLoader bulunmalıdır. Yerel PNG başka oyunculara otomatik gönderilmez; bu nedenle standart online sunucularda diğer oyuncuların aynı skin'i görmesi beklenmemelidir.

## 3. Resource pack neden ana çözüm değil?

Resource pack, oyundaki varsayılan oyuncu dokularını/Steve-Alex varlıklarını değiştirebilir. UUID'ye bağlı her oyuncu profilinin özel skin'ini yönetmek için genel bir çözüm değildir. PATCH36 resource pack'i Microsoft, Yggdrasil veya LocalSkin hesap motorunun yerine kullanmaz.

## 4. Gerçek kabul testi sırası

1. `npm run check` tamamen başarılı olmalı.
2. `npm start` ile launcher açılmalı.
3. Public skin lookup ile bilinen bir Java kullanıcı adı aranmalı.
4. İkinci aramada cache kullanımı doğrulanmalı.
5. Microsoft Client ID hazırsa Microsoft hesabı bağlanmalı ve aktif skin okunmalı.
6. Bir test PNG'si yüklenmeli ve profil tekrar okunarak ACTIVE variant doğrulanmalı.
7. Ely.by veya LittleSkin hesabı test edilecekse kendi sağlayıcı hesabıyla bağlanmalı; profil seçilmeli ve gerçek oyun başlatılmalı.
8. Çevrimdışı moda geri dönülüp LocalSkin davranışı ayrı test edilmeli.
9. Standart online ve özel/offline sunucu davranışları birbirinden ayrı not edilmeli.

## 5. Hata raporu için gereken bilgiler

Hata olursa şu bilgileri paylaş:

- `npm run check` çıktısındaki ilk hata bloğu.
- Hangi hesap modu seçiliydi: Microsoft, Ely.by, LittleSkin veya Offline.
- Minecraft sürümü ve yükleyicisi.
- Hatanın hangi adımda olduğu (lookup, login, profile selection, launch, upload).
- Kişisel bilgileri, hesap adını, e-posta adresini, access/refresh tokenı, parolayı, OTP kodunu ve hassas UUID/kimlik bilgilerini ekran görüntüsünden kapat.

Hiçbir zaman parolanı veya tokenını destek için paylaşma.


Microsoft Client ID yapılandırma adımları: `docs/MICROSOFT_SKIN_UPLOAD_SETUP_TR.md`.
