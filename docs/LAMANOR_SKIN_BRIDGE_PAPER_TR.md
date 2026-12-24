# Lamanor Skin Bridge — Paper sunucu kurulumu

## Gereksinimler

- Paper 1.21.4 (bu kaynak hedefi)
- Java 21
- PATCH39 Lamanor Skin Network Vercel API'si deploy edilmiş ve Supabase şeması kurulmuş olmalı
- Sunucu `online-mode=true` kullanmalı

Offline-mode UUID'leri Mojang Java UUID'si değildir. Güvenli doğrulanmış kimlik için eklenti username-only fallback yapmaz; bu nedenle offline-mode sunucuda Lamanor skin çözümleme devre dışı kalır. AuthMe benzeri bir eklentiyle entegre olmak ayrıca güvenilir post-auth doğrulaması gerektirir ve bu sürümde desteklenmez.

## JAR üretimi

Windows:

1. JDK 21 kur.
2. Gradle 8.10.2 veya yeni bir sürüm kur.
3. `server-plugin/lamanor-skin-bridge` klasörüne gir.
4. `build.bat` çalıştır.

Linux/macOS:

```sh
cd server-plugin/lamanor-skin-bridge
./build.sh
```

Başarılı build sonrası:

`build/libs/lamanor-skin-bridge-1.0.0.jar`

## Paper'a kurulum

1. Sunucuyu tamamen kapat ve yedeğini al.
2. JAR dosyasını `plugins/` klasörüne kopyala.
3. `plugins/LamanorSkinBridge/config.yml` oluşması için sunucuyu bir kez açıp kapat.
4. `apiEndpoint` alanına gerçek API adresini yaz:

```yaml
apiEndpoint: 'https://<senin-vercel-projen>.vercel.app/api/skin-network'
requestTimeoutMillis: 8000
cacheSeconds: 10
syncOnlinePlayersSeconds: 10
```

5. Sunucuyu yeniden başlat.
6. Konsolda `Lamanor Skin Bridge enabled` mesajını doğrula.
7. `/lamanorskin refresh <oyuncu>` komutuyla bir oyuncunun skin'ini yenile.

## Çalışma şekli

- Oyuncu girişinde UUID ile API sorgulanır.
- Skin bulunursa imzalı `textures` özelliği Paper PlayerProfile'a eklenir.
- `Player#setPlayerProfile` ile yeni profil izleyen istemcilere gönderilir.
- Çevrimiçi oyuncular varsayılan olarak 10 saniyede bir senkronlanır; API ve eklenti önbelleği de 10 saniyedir.
- Skin bulunmazsa oyuncunun mevcut Mojang skin'i silinmez. API yalnızca doğrulanmış online-mode UUID ile arama yapar; Ely.by veya MineSkin hesabı gerekmez.

## Test

İlk önce ayrı test sunucusunda iki online-mode Java hesabıyla doğrula. Birinci ve ikinci hesap Lamanor'da ayrı ayrı skin bağlamalıdır. İki oyuncu da sunucuda birbirinin doğru görünümünü görmelidir. Üçüncü taraf launcher kullanan ama aynı online-mode Java hesabıyla gelen oyuncu da sunucu köprüsünün uyguladığı görünümü görür.
