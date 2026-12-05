param(
    [switch]$Wifi
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) {
    Write-Host "Chua co backend\.venv. Hay chay Phan 1 (Cai dat lan dau) trong cachchay.md truoc!" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path (Join-Path $root 'mobile\node_modules'))) {
    Write-Host "Chua cai thu vien mobile (mobile\node_modules). Hay chay: cd mobile; npm ci" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path (Join-Path $root 'web_admin\node_modules'))) {
    Write-Host "Chua cai thu vien web_admin (web_admin\node_modules). Hay chay: cd web_admin; npm ci" -ForegroundColor Red
    exit 1
}

& $py backend\database\native_db.py start --only mysql

$backendHost = '127.0.0.1'
$apiHost = '127.0.0.1'
if ($Wifi) {
    $ip = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -First 1 -ExpandProperty IPAddress)
    if (-not $ip) {
        Write-Host "Khong tim thay IPv4 Wi-Fi cua may tinh." -ForegroundColor Red
        exit 1
    }
    $backendHost = '0.0.0.0'
    $apiHost = $ip
    Write-Host "Che do Wi-Fi: IP may tinh = $ip" -ForegroundColor Green
} elseif (Get-Command adb -ErrorAction SilentlyContinue) {
    adb reverse tcp:5000 tcp:5000 2>$null
    adb reverse tcp:8081 tcp:8081 2>$null
}

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; & '.\backend\.venv\Scripts\python.exe' -u -X utf8 -B backend\serve_mobile.py --host $backendHost --pilot-dir pilot_data\forecast-midterm"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\web_admin'; npm run dev -- --host 127.0.0.1"
Start-Sleep -Seconds 2
Start-Process "http://127.0.0.1:5173"

$env:EXPO_PUBLIC_API_URL = "http://${apiHost}:5000/api"
Set-Location (Join-Path $root 'mobile')
npm start

