# Lamanor — Microsoft hesabına resmî skin yükleme kurulumu

Bu adım, Görünümler bölümünden seçilen PNG'nin Minecraft Java profilindeki resmî skin'i değiştirebilmesi için gereklidir. Bu yapılandırma olmadan yalnızca bilgisayara özel/yerel fallback uygulanabilir; standart çevrimiçi sunuculardaki eski hesap skin'i değişmez.

## 1. Kendi uygulama kaydını oluştur

1. [Microsoft Entra yönetim merkezini](https://entra.microsoft.com/) aç.
2. **Identity → Applications → App registrations → New registration** yolunu izle.
3. Uygulama adı olarak `Lamanor Launcher` yaz.
4. Supported account types bölümünde **Personal Microsoft accounts only** seçeneğini seç. İstersen iş/okul hesaplarını da desteklemek için “Accounts in any organizational directory and personal Microsoft accounts” kullanılabilir; mevcut Lamanor kodu ise `consumers` authority kullandığından kişisel Microsoft hesapları hedeflenir.
5. İlk kayıt ekranında Redirect URI alanını boş bırak ve **Register** seç.
6. Oluşan uygulamanın Overview sayfasındaki **Application (client) ID** değerini kopyala. Bu bir uygulama kimliğidir; parola veya client secret değildir.

Microsoft'un kayıt rehberi: [Register an application](https://learn.microsoft.com/en-us/graph/auth-register-app-v2).

## 2. Masaüstü platformunu yapılandır

1. Uygulama kaydında **Authentication → Add a platform → Mobile and desktop applications** seç.
2. System browser / loopback redirect olarak tam `http://localhost` URI'sini ekle.
3. **Allow public client flows** ayarını **Yes** yap ve kaydet.

Lamanor sistem tarayıcısını kullanır, yerel bilgisayarda yalnızca `localhost` loopback adresine bağlanan geçici bir port açar. Port dinamik olur; uygulama her girişte aynı portu kullanmaz. Callback yolu `/` şeklindedir. Microsoft'un masaüstü uygulamaları için önerdiği system-browser URI'si `http://localhost` değeridir. Redirect URI'ler yol ve büyük/küçük harf bakımından eşleşmelidir; localhost portu eşleştirmede özel olarak ele alınır.

Kaynaklar:
- [Configure desktop apps that call web APIs](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-configuration)
- [Redirect URI restrictions and localhost rules](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url)

## 3. Client ID'yi yerel Lamanor kopyasına yaz

`src/remote-config.json` dosyasını aç. Şu alanı kendi Application (client) ID değerine ayarla:

```json
"microsoftClientId": "00000000-0000-0000-0000-000000000000"
```

Yukarıdaki GUID yalnızca biçim örneğidir; çalıştırma. Kendi uygulamanın gerçek Client ID değerini kullan.

Alternatif olarak Windows CMD oturumunda geçici olarak ortam değişkeni verebilirsin:

```cmd
set LAMANOR_MICROSOFT_CLIENT_ID=KENDI-CLIENT-ID-DEGERIN
npm start
```

Ortam değişkeni, `remote-config.json` alanından önceliklidir. CMD penceresi kapandığında geçici `set` değeri de biter.

## 4. Güvenli giriş ve skin yükleme

1. Lamanor'u yeniden başlat.
2. Görünümler bölümünü aç.
3. Minecraft hesabı durumunun **Yapılandırıldı** olduğunu doğrula.
4. Microsoft hesabını bağla seçeneğini kullan. Giriş Microsoft'un kendi tarayıcı sayfasında yapılır; Minecraft parolanı Lamanor metin kutusuna veya başka bir kişiye verme.
5. Hesap bağlandıktan sonra Görünümler kütüphanesinden skin seç ve **Bu Görünümü Kullan** seçeneğine bas.
6. Resmî Minecraft profil skin'ini değiştirmek için çıkan onayı kabul et.
7. Lamanor yüklemeden sonra Minecraft Java profilini yeniden okuyarak ACTIVE skin ve model değerini doğrular.
8. Oyun başlatılırken hesap türü Microsoft olmalı. Vanilla/Fabric/Forge profili otomatik değiştirilmez.

Bu işlem Minecraft hesabının resmî skin'ini değiştirir. Başarıdan sonra tek oyunculuda ve kendi skin sistemini zorlamayan standart çevrimiçi sunucularda yeni skin görünmelidir.

## 5. Bilinen sınırlar

- Çevrimdışı Vanilla fallback yalnızca istemcideki varsayılan Steve/Alex dokularını değiştirir; hesabın veya sunucunun özel skin'ini ezmez.
- Ely.by/LittleSkin gibi Yggdrasil hesaplarının skin'i ilgili sağlayıcının kendi profil panelinden değiştirilir.
- Sunucu tarafında SkinRestorer benzeri bir eklenti eski skin'i önbellekten veya özel profilden uyguluyorsa, Minecraft hesabının resmî skin'ini değiştirmek tek başına o sunucu eklentisini değiştirmez. Sunucunun sahibi, kullandığı eklentinin kendi yönetim paneli/dokümantasyonu üzerinden kontrol etmelidir.
- Bu doküman sunucu eklentisinin veritabanına veya önbelleğine müdahale etmez.
- `client secret`, Microsoft parolası, refresh token veya access token oluşturma ya da paylaşma. Native desktop uygulaması public client olarak Authorization Code + PKCE kullanır; client secret pakete konmaz.
