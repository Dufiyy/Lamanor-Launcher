# Lamanor Skin Bridge — PATCH48 Paper kurulumu

## Gereksinimler

- Paper 1.21.4 (bu kaynak hedefi)
- Java 21
- Gradle 8.10.2+ (Gradle 8.x)
- Vercel `api/uuid-skin-network.js` Production deploy edilmiş olmalı
- Supabase UUID Skin Network şeması kurulmuş olmalı
- Sunucu `online-mode=true` kullanmalı

Lamanor e-posta/parola hesabı veya Supabase Auth gerekmez. Offline-mode UUID'leri Mojang Java UUID'si olmadığından desteklenmez.

## JAR üretimi

Windows'ta `server-plugin/lamanor-skin-bridge` klasöründe `build.bat`; Linux/macOS'ta `./build.sh` çalıştır. Oluşan JAR:

`build/libs/lamanor-skin-bridge-1.0.0.jar`

## Paper'a kurulum

1. Sunucuyu kapat ve yedeğini al.
2. JAR'ı `plugins/` içine kopyala.
3. Sunucuyu bir kez açıp kapat; `plugins/LamanorSkinBridge/config.yml` oluşur.
4. Aşağıdaki ayarları yap:

```yaml
apiEndpoint: 'https://<vercel-domain>/api/uuid-skin-network'
bridgeSecret: '<Vercel LAMANOR_BRIDGE_SHARED_SECRET ile aynı değer>'
requestTimeoutMillis: 8000
cacheSeconds: 10
syncOnlinePlayersSeconds: 10
```

5. Sunucuyu yeniden başlat.
6. Konsolda `Lamanor Skin Bridge enabled` mesajını kontrol et.
7. Oyuncu UUID eşleştirmesi için `/lamanorskin link KOD` kullanır.

## Çalışma şekli

- Oyuncu online-mode sunucuya girdiğinde UUID `Player#getUniqueId()` ile alınır.
- Bridge, imzalı texture verisini UUID-only API'den sorgular.
- `textures` imzalı profil özelliği Paper PlayerProfile'a eklenir.
- `Player#setPlayerProfile` profil değişikliğini bağlı izleyicilere gönderir.
- HTTP istekleri Bukkit ana thread dışında yapılır.
- Skin bulunmazsa mevcut Mojang görünümü korunur.

## Test

Önce yedekli bir test sunucusunda iki online-mode Java hesabı kullan. Bir oyuncu yeni skin yayınlayınca diğer oyuncunun, farklı launcher kullansa da, görünümü gördüğünü doğrula. Bu davranış yalnızca aynı Paper Bridge sunucusu için geçerlidir.
