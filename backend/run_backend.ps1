# Chay Backend (cong 5000) kem cau hinh MQTT tu backend\.env.mqtt. Chay tu bat ky thu muc nao:
#   powershell -File backend\run_backend.ps1
# (Noi dung file de ASCII de Windows PowerShell 5.1 doc dung.)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$envFile = Join-Path $here '.env.mqtt'
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile -Encoding UTF8) {
    $t = $line.Trim()
    if ($t -eq '' -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    $key = $t.Substring(0, $i).Trim(); $val = $t.Substring($i + 1).Trim().Trim('"').Trim("'")
    if ($val -ne '') { Set-Item -Path "Env:$key" -Value $val }
  }
  if (-not $env:AEGIS_MQTT_BROKER) { Write-Warning "AEGIS_MQTT_BROKER chua dien trong ${envFile}: MQTT se khong ket noi." }
} else {
  Write-Warning "Khong thay ${envFile}: Backend chay nhung KHONG nhan du lieu MQTT. Sao chep mqtt.env.example thanh .env.mqtt roi dien."
}
Set-Location (Split-Path $here -Parent)
& (Join-Path $here '.venv\Scripts\python.exe') backend\run.py
