> **Tarihsel rehber:** Bu Ely.by sunucu kurulumu PATCH39 ile değiştirilmiştir. Güncel sunucu görünüm dağıtımı için `docs/LAMANOR_SKIN_BRIDGE_PAPER_TR.md` kullanın; oyuncuların Ely.by hesabı açması gerekmez.

# PATCH38 – Sunucu tarafında Dufiy1 / Dufiy2 skin eşlemesi

## Neden sunucu eklentisi gerekiyor?

Launcher kendi bilgisayarındaki dosyayı ve yerel CustomSkinLoader davranışını yönetebilir. Başka launcher kullanan oyuncunun istemcisine dosya yazamaz. Sunucunun her oyuncunun skin bilgisini diğer istemcilere göndermesi gerekir.

Ely.by Server Skins System bunu sunucu tarafında yapar. Resmi sayfaya göre Bukkit forkları (Spigot/Paper), BungeeCord/Waterfall, Vanilla ve modlu projeler desteklenir; istemci modu gerekmez. Ely kataloğunda oyuncu adına skin varsa onu, yoksa Mojang API skin'ini kullanır.

## Paper / Purpur sunucusunda genel kurulum

1. Sunucu klasörünün ve dünyalarının yedeğini al.
2. Resmi Ely.by Server Skins System sayfasından sunucu sürümüne uygun eklentiyi indir.
3. Eklenti JAR'ını sunucunun `plugins` klasörüne koy.
4. Sunucuyu yeniden başlat.
5. Konsol/log üzerinde eklentinin başarıyla yüklendiğini kontrol et.
6. Önce Dufiy1 ile, sonra Dufiy2 ile ayrı ayrı giriş yap; skin'lerin oyuncu adlarına göre çözüldüğünü doğrula.

Eklentinin yayınlanan sürümü beta olabileceğinden önce kopya/test sunucusunda dene. Sunucunun `online-mode` ayarını sırf skin için kapatma. Skin eklentisi ile kimlik doğrulama düzeni farklı konulardır.

## Dufiy1 / Dufiy2 beklenen davranış

| Oyuncu | Giriş | Ely skin kataloğu | Sunucunun uygulaması |
|---|---|---|---|
| Dufiy1 | Başka launcher / Mojang | Dufiy1 için Ely özel skin yok | Mojang resmi skin fallback |
| Dufiy2 | Lamanor / Mojang veya uyumlu Ely hesabı | Dufiy2 için Ely özel skin etkin | Dufiy2'nin Ely skin'i |

Dufiy1 için de özel Ely skin'i isteniyorsa aynı kullanıcı adı adına doğru Ely profilinin bulunması ve skin'in Ely hesabında etkinleştirilmesi gerekir. Premium kullanıcı adı başka bir hesaba ait görünüyorsa bu isim sahipliği Ely destek kanalıyla çözülmelidir.

## Çok önemli kimlik ayrımı

Sunucu `online-mode=true` ile Mojang/Microsoft kimlik doğrulaması yapıyorsa yalnızca Ely skin eklentisi kurmak giriş kimliğini Ely'ye dönüştürmez; eklenti görünüm çözümünü yapar. Dufiy2'yi Ely authlib-injector ile giriş yaptırmak istiyorsan sunucu/proxy kimlik doğrulaması da Ely ile uyumlu şekilde yapılandırılmalıdır. Bunu basitçe `online-mode=false` yaparak geçiştirme; kimlik doğrulama güvenliği zayıflar.
