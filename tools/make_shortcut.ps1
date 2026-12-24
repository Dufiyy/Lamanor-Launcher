param(
  [Parameter(Mandatory=$true)][string]$Lnk,
  [Parameter(Mandatory=$true)][string]$TargetPath,
  [string]$Arguments = "",
  [string]$WorkingDirectory = "",
  [string]$IconFile = "",
  [string]$Description = "Lamanor Launcher",
  [int]$WindowStyle = 1
)
$ws = New-Object -ComObject WScript.Shell
$dir = Split-Path -Parent $Lnk
if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$sc = $ws.CreateShortcut($Lnk)
$sc.TargetPath = $TargetPath
if ($Arguments)        { $sc.Arguments = $Arguments }
if ($WorkingDirectory) { $sc.WorkingDirectory = $WorkingDirectory }
if ($IconFile)         { $sc.IconLocation = $IconFile }
$sc.Description = $Description
$sc.WindowStyle = $WindowStyle
$sc.Save()
Write-Output ("Kisayol olusturuldu: " + $Lnk)
