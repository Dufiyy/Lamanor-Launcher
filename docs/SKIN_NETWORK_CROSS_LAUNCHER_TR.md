# Lamanor Cross-Launcher Skin Network — PATCH48

Lamanor Skin Network artık Lamanor e-posta/parola hesabı kullanmaz. Minecraft Java UUID kimliktir; UUID sahibi online-mode Paper sunucusundaki tek kullanımlık kodla doğrulanır.

## Gerekli bileşenler

1. Launcher PATCH48 (`/api/uuid-skin-network` kullanır)
2. Vercel `api/uuid-skin-network.js`
3. Supabase UUID Skin Network tabloları
4. Sunucu tarafında `MINESKIN_API_KEY`
5. Vercel ve Paper'da aynı `LAMANOR_BRIDGE_SHARED_SECRET`
6. Online-mode Paper 1.21.4 + LamanorSkinBridge eklentisi

## Oyuncu akışı

- Launcher'da tek kullanımlık kod üret.
- Minecraft Java hesabınla Paper sunucusuna gir.
- `/lamanorskin link KOD` yaz.
- Launcher'da görünüm seçip UUID ağına yayınla.

## Başka launcher görünürlüğü

Aynı Paper sunucusundaki vanilla, Lamanor, Prism, Fabric ve Forge istemcileri görünümü alabilir. İstemcilere mod kurmak gerekmez. LamanorSkinBridge kurulu olmayan sunuculara otomatik aktarım yapılmaz. Bu sunucularda herkesin görmesi için resmî Minecraft profil skin'ini değiştirmek gerekir.

## Uç nokta

```text
https://<vercel-domain>/api/uuid-skin-network
```

Health cevabında `accountRegistrationRequired:false` ve `supabaseAuthRequired:false` olmalıdır.
