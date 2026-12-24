> **Tarihsel belge:** PATCH38 Ely.by skin denemesidir. PATCH39 ile Lamanor hesabı ve kendi merkezi Skin Network'ü getirildi; Lamanor Görünümler için Ely.by hesabı/skin API'si kullanılmaz.

# PATCH38 – Ely.by Skin Studio kurulum ve kullanım

## 1. Skin arama

Görünümler ekranındaki oyuncu aramasında kaynak olarak Ely.by seçilir.

Lamanor şu akışı yürütür:

1. `skinsystem.ely.by/profile/{nickname}?unsigned=false` ile oyuncunun imzalı texture profilini arar.
2. Ely.by'nin kendi skin'i varsa onu getirir.
3. Ely.by profilinde skin yoksa Ely.by'nin Mojang proxy/fallback verisini kullanır; gerekirse Mojang UUID + Session Server sorgusu yapar.
4. 64×64 PNG'yi doğrular, SHA-256 hesaplar ve kaynak bazlı cache'e kaydeder.

## 2. Görünüm seçme

Görünüm seçildiğinde Lamanor:

- aktif Ely.by hesabı kullanıcı adıyla eşleşiyorsa o Ely UUID'sini kullanır;
- değilse Ely.by UUID lookup endpoint'i ile aynı kullanıcı adına ait Ely profilini arar;
- kaydı `ely.by + UUID` anahtarıyla saklar;
- seçilen Classic/Slim varyantını doğru PNG ile korur;
- seçili Minecraft loader'ını kendiliğinden Fabric'e çevirmez.

Ely.by üzerinde bu ada ait hesap yoksa uygulama gerçek bir Ely UUID uydurmaz. Önce aynı kullanıcı adına ait Ely.by profilinin oluşturulması ve uygun durumlarda premium isim sahipliğinin destek üzerinden çözülmesi gerekir.

## 3. Ely.by hesabında görünümü etkinleştirme

Lamanor yerel PNG'yi kaydeder ve Ely.by skin kataloğu sayfasını açabilir. Ely.by'nin herkese açık belgelerinde hesap skin'ini doğrudan değiştiren bir API tanımlanmadığından Lamanor bunu otomatik yapmış gibi göstermez.

1. Ely.by hesabına giriş yap.
2. Skin yükleme/katalog sayfasında seçtiğin PNG'yi yükle.
3. Ely.by hesap/skin arayüzünde hesabının aktif skin'i olarak seçilebildiğini doğrula.
4. Oyunu tamamen kapatıp yeniden aç; Ely skin cache'i kısa süre eski veriyi gösterebilir.

Not: Ely.by kurallarına göre yüklenen skin'ler ortak katalogda herkese açık olabilir. Yüklemeden önce bunu kabul ettiğinden emin ol.

## 4. Oyun giriş türü

- Microsoft Client ID, Ely.by public skin araması için gerekli değildir.
- Sunucunun normal premium `online-mode=true` girişini kullanmaya devam etmesi mümkün olabilir; bu durumda Ely skin eklentisi oyuncu adından skin çözer.
- Ely.by authlib-injector hesabıyla giriş yapmak istersen oyun oturumu Ely.by sağlayıcısından gelir. Sunucunun kimlik doğrulama düzeni bununla uyumlu olmalıdır.
- Lamanor skin seçimi, tek başına oyun hesabının giriş sağlayıcısını değiştirmez.

## 5. Yerel ve çevrimiçi görünürlük

- CustomSkinLoader LocalSkin: yalnızca bu bilgisayardaki modlu istemcide görünür.
- Offline Vanilla resource pack: yalnızca varsayılan Steve/Alex dokularını değiştirir; çevrimiçi gerçek oyuncu skin'ini değiştirmez.
- Ely.by profil skin'i: Ely sağlayıcı oturumunda profil görünümü olarak yüklenebilir.
- Sunucu genelinde herkesin farklı skin görmesi: sunucuda Ely.by Server Skins System gibi sunucu tarafı entegrasyon gerekir.
