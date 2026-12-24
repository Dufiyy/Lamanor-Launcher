param(
  [Parameter(Mandatory=$true)][string]$AppDir,
  [Parameter(Mandatory=$true)][string]$Exe,
  [Parameter(Mandatory=$true)][string]$Cwd
)
# Electron'u tamamen ayrik baslatir: cmd'nin/gunlugun taniticilari
# cocuk surece gecmez, boylece hicbir dosya kilitlenmez ve cagirici
# beklemeksizin sonlanir.
try {
  Start-Process -FilePath $Exe -ArgumentList ('"' + $AppDir + '"') -WorkingDirectory $Cwd
  exit 0
} catch {
  try { Start-Process -FilePath $Exe -ArgumentList $AppDir -WorkingDirectory $Cwd } catch { exit 1 }
}
