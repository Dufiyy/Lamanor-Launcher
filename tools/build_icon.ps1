param(
  [Parameter(Mandatory=$true)][string]$Png,
  [Parameter(Mandatory=$true)][string]$Ico
)
# icon.png -> cok boyutlu .ico (PNG sikistirmali kareler; Vista+ uyumlu)
Add-Type -AssemblyName System.Drawing

$pngPath = (Resolve-Path -LiteralPath $Png).Path
$icoPath = [System.IO.Path]::GetFullPath($Ico)

$src = [System.Drawing.Image]::FromFile($pngPath)
$sizes = @(256,128,64,48,32,16)
$frames = New-Object System.Collections.Generic.List[byte[]]

foreach ($s in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode   = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.DrawImage($src, 0, 0, $s, $s)
  $g.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $frames.Add($ms.ToArray())
  $ms.Dispose()
}
$src.Dispose()

$out = New-Object System.IO.MemoryStream
$bw  = New-Object System.IO.BinaryWriter($out)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$frames.Count)
$offset = 6 + 16 * $frames.Count
for ($i = 0; $i -lt $frames.Count; $i++) {
  $s = $sizes[$i]; $b = $frames[$i]
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim)
  $bw.Write([byte]0);    $bw.Write([byte]0)
  $bw.Write([uint16]1);  $bw.Write([uint16]32)
  $bw.Write([uint32]$b.Length); $bw.Write([uint32]$offset)
  $offset += $b.Length
}
foreach ($b in $frames) { $bw.Write($b) }
$bw.Flush()

$icoDir = Split-Path -Parent $icoPath
New-Item -ItemType Directory -Force -Path $icoDir | Out-Null
[System.IO.File]::WriteAllBytes($icoPath, $out.ToArray())
$bw.Dispose()
Write-Output ("ICO yazildi: " + $icoPath)
