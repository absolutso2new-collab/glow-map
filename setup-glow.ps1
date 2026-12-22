$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "        Glow Self-Hosted Setup Wizard        " -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan
Write-Host ""

$srvUrl = Read-Host "Enter your Glow server URL (e.g. https://my-glow.onrender.com or http://localhost:3000) [http://localhost:3000]"
if ([string]::IsNullOrWhiteSpace($srvUrl)) { $srvUrl = 'http://localhost:3000' }
$srvUrl = $srvUrl.TrimEnd('/')

$domain = ''
if ($srvUrl -match '^https?://([^/:]+)') { $domain = $Matches[1] }

# Save .env
@"
PORT=3000
ALLOWED_ORIGIN_DOMAIN=$domain
VITE_SERVER_URL=$srvUrl
"@ | Set-Content -Path (Join-Path $root '.env') -Encoding UTF8
Write-Host "[OK] Saved .env (VITE_SERVER_URL=$srvUrl)" -ForegroundColor Green

Write-Host ""
Write-Host "Choose target to build / run:" -ForegroundColor Cyan
Write-Host "  1) Install dependencies & run locally (Server + Web)"
Write-Host "  2) Build Windows PC app (.exe)"
Write-Host "  3) Build Android APK (.apk)"
Write-Host "  4) Build BOTH Windows (.exe) and Android (.apk)"
$choice = Read-Host "Select [1-4]"

$env:VITE_SERVER_URL = $srvUrl

if ($choice -eq '1') {
    Push-Location "$root\server"; npm install; Pop-Location
    Push-Location "$root\client"; npm install; Pop-Location
    Write-Host "[OK] Dependencies installed. Run start-server.bat and client 'npm run dev'." -ForegroundColor Green
    exit 0
}

Push-Location "$root\client"
if (-not (Test-Path 'node_modules')) { npm install }

if ($choice -eq '2' -or $choice -eq '4') {
    Write-Host "[*] Building Windows PC app (.exe) for $srvUrl..." -ForegroundColor Cyan
    npm run build:exe
}
if ($choice -eq '3' -or $choice -eq '4') {
    Write-Host "[*] Building Android APK for $srvUrl..." -ForegroundColor Cyan
    npm run build
    npx cap sync android
    Push-Location "$root\client\android"
    .\gradlew.bat assembleRelease
    Pop-Location
}
Pop-Location

Write-Host ""
Write-Host "[OK] Done! Check client\dist and client\android\app\build\outputs\apk\release\" -ForegroundColor Green
