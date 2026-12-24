# Lamanor Launcher — Windows Authenticode kod imzalama

Bu dosya PATCH34 release pipeline davranışını açıklar. **Kod imzalama ancak gerçek bir Code Signing sertifikası ve doğru GitHub Actions secret'ları tanımlandığında etkindir.** Kaynak ZIP veya bu rehber tek başına sertifika sağlamaz.

## Neden gerekir?

Authenticode, Setup.exe dosyasının hangi yayıncı tarafından imzalandığını ve imzalandıktan sonra değiştirilmediğini doğrulamaya yardımcı olur. İmza Windows yayıncı kimliğini görünür kılar; SmartScreen itibarının anında oluşacağını garanti etmez. Yeni sertifikalarda yine de uyarı görülebilir.

## Sertifika edinme

1. Lamanor yayıncı kimliği adına güvenilir bir Code Signing sertifikası edin.
2. OV/EV sertifika veya güvenilir bir bulut imzalama hizmetinin kimlik doğrulaması, anahtar koruması, maliyet ve yenileme koşullarını karşılaştır.
3. PFX oluşturulacaksa özel anahtarın dışa aktarımı yalnızca yetkili ve güvenli iş istasyonunda yapılmalı.
4. PFX parolasını ve özel anahtarı kaynak depoya, ZIP'e, issue'ya veya sohbet mesajına koyma.
5. Sertifikanın geçerli tarih aralığını, özel anahtarını ve Code Signing EKU (`1.3.6.1.5.5.7.3.3`) uzantısını kontrol et.

## GitHub Actions secrets

Repository → Settings → Secrets and variables → Actions → New repository secret:

- `WINDOWS_SIGNING_PFX_BASE64`: PFX dosyasının Base64 kodlanmış içeriği.
- `WINDOWS_SIGNING_PFX_PASSWORD`: PFX parolası.

Base64 üretmek için PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\secure\lamanor-code-signing.pfx')) | Set-Clipboard
```

Clipboard içeriğini `WINDOWS_SIGNING_PFX_BASE64` secret alanına yapıştır. Parolayı ikinci secret'a ekle. Secret değerini konsola, log'a veya depoya yazdırma. GitHub secret boyut sınırı aşılırsa Base64 PFX yöntemini zorlamayıp desteklenen güvenli cloud signing yöntemini kullan.

## PATCH34 Release workflow davranışı

`.github/workflows/publish-release.yml` şu kontrolleri yapar:

1. Her iki secret'ın da mevcut olmasını zorunlu tutar.
2. Base64 değerini decode eder ve PFX'i runner'ın geçici klasörüne yazar.
3. PFX parolasını kullanarak sertifikayı açar.
4. Özel anahtar varlığını, geçerlilik tarihlerini ve Code Signing EKU değerini kontrol eder.
5. `CSC_LINK`, `CSC_KEY_PASSWORD` ve `LAMANOR_REQUIRE_VALID_SIGNATURE=1` değerlerini yalnızca runner ortamına aktarır.
6. Release Studio Windows NSIS Setup üretir.
7. `update-server.js`, `Get-AuthenticodeSignature` ile Setup imzasının `Valid` olmasını zorunlu tutar.
8. İmza geçersizse Setup/Blockmap GitHub Release'e gönderilmeden yayın durur.
9. Workflow sonunda geçici PFX dosyasını siler.

CI workflow'u imzasız test Setup'ı üretebilir. CI artifact'i iç test dışında kullanıcılara dağıtılmamalıdır.

## Yerel Windows build

Yerel build için PFX yolunu ve parolayı yalnızca geçerli PowerShell oturumuna aktar:

```powershell
$env:CSC_LINK = 'C:\secure\lamanor-code-signing.pfx'
$securePassword = Read-Host 'PFX parolası' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
    $env:CSC_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
$env:LAMANOR_REQUIRE_VALID_SIGNATURE = '1'
npm run build:win
Get-AuthenticodeSignature .\dist\Lamanor-Launcher-0.1.2-Setup.exe | Format-List Status,StatusMessage,SignerCertificate
Remove-Item Env:CSC_LINK, Env:CSC_KEY_PASSWORD, Env:LAMANOR_REQUIRE_VALID_SIGNATURE -ErrorAction SilentlyContinue
```

Build sırasında parolanın process environment içinde bulunması gerekir; bu nedenle paylaşılan bilgisayarlarda veya güvenilmeyen süreçlerle aynı kullanıcı oturumunda build yapma.

## Yayın kabul kriterleri

- Setup.exe Authenticode imzası `Valid` olmalı.
- Signer certificate beklenen Lamanor yayıncı kimliğiyle eşleşmeli.
- Sertifika Code Signing EKU taşımalı ve süresi geçmemiş olmalı.
- Zaman damgası kontrolü yapılmalı.
- İmzalı Setup SHA-256 değeri release manifestiyle eşleşmeli.
- İmza hatasında yayın workflow'u başarısız olmalı; imzasız Setup Stable/Beta feed'e sessizce yüklenmemeli.
- Sertifika süresi dolmadan yenileme planlanmalı.

## Önemli sınır

PATCH34 kodu imza akışını zorunlu kılar ancak sertifikayı satın almaz, başvuru yapmaz, yayıncı kimliğini doğrulamaz ve SmartScreen itibarını garanti etmez. Bu işler proje sahibinin/kuruluşun sorumluluğundadır.
