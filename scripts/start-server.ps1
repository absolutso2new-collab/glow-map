# Glow: запуск сервера на этом ПК + публичный адрес через Cloudflare Tunnel
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$server = Join-Path $root 'server'
$client = Join-Path $root 'client'
$port = 3000
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = 'Glow Server'

function Step($text) { Write-Host "  > $text" -ForegroundColor Magenta }

Write-Host ''
Write-Host '  GLOW — сервер для друзей' -ForegroundColor White
Write-Host ''

if (-not (Test-Path (Join-Path $server 'node_modules'))) { Step 'Ставлю зависимости сервера...'; Push-Location $server; npm install --no-audit --no-fund | Out-Null; Pop-Location }
if (-not (Test-Path (Join-Path $client 'node_modules'))) { Step 'Ставлю зависимости приложения...'; Push-Location $client; npm install --no-audit --no-fund | Out-Null; Pop-Location }

Step 'Собираю сервер...'
Push-Location $server; npm run build | Out-Null; Pop-Location

if (-not (Test-Path (Join-Path $client 'dist\index.html')) -or $args -contains '--rebuild') {
  Step 'Собираю веб-версию...'
  Push-Location $client; npm run build | Out-Null; Pop-Location
}

# Освобождаем порт, если там висит старый сервер
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  try { Stop-Process -Id $_.OwningProcess -Force -ErrorAction Stop } catch {}
}

Step 'Запускаю сервер...'
$env:PORT = "$port"
$serverProc = Start-Process node -ArgumentList 'dist/index.js' -WorkingDirectory $server -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $server 'server.log') -RedirectStandardError (Join-Path $server 'server-error.log')

$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Milliseconds 500
  try { $ok = (Invoke-RestMethod "http://localhost:$port/api/health" -TimeoutSec 2).ok } catch {}
}
if (-not $ok) { Write-Host '  Сервер не запустился. Смотри server\server-error.log' -ForegroundColor Red; Read-Host 'Enter — выход'; exit 1 }

# Только адреса домашней сети (192.168.x, 10.x, 172.16–31.x) — без VPN вроде Tailscale/Radmin (100.x, 26.x)
$lan = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.InterfaceAlias -notmatch 'vEthernet|Loopback|Virtual|WSL|VMware|Hamachi|Radmin|Tailscale|ZeroTier' -and
  ($_.IPAddress -like '192.168.*' -or $_.IPAddress -like '10.*' -or $_.IPAddress -match '^172\.(1[6-9]|2\d|3[01])\.')
} | Sort-Object { if ($_.IPAddress -like '192.168.*') { 0 } else { 1 } } | Select-Object -First 1).IPAddress

$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf -and (Test-Path 'C:\Program Files (x86)\cloudflared\cloudflared.exe')) { $cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe' }

$public = $null
$tunnelProc = $null
if ($cf) {
  Step 'Открываю доступ из интернета (Cloudflare)...'
  $log = Join-Path $server 'tunnel.log'
  if (Test-Path $log) { Remove-Item $log -Force }
  $tunnelProc = Start-Process $cf -ArgumentList "tunnel --no-autoupdate --url http://localhost:$port" -PassThru -WindowStyle Hidden -RedirectStandardError $log
  for ($i = 0; $i -lt 60 -and -not $public; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Path $log) {
      $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
      if ($m) { $public = $m.Matches[0].Value }
    }
  }
}

Write-Host ''
Write-Host '  ================================================================' -ForegroundColor DarkMagenta
Write-Host '   Сервер работает. Пока это окно открыто — Glow онлайн.' -ForegroundColor Green
Write-Host ''
if ($public) {
  Write-Host '   Адрес сервера для приложений (ПК и телефон):' -ForegroundColor White
  Write-Host "     $public" -ForegroundColor Yellow
  Write-Host '   (уже скопирован в буфер обмена)' -ForegroundColor DarkGray
  Set-Clipboard -Value $public
  Set-Content -Path (Join-Path $root 'server-address.txt') -Value $public -Encoding UTF8
  Write-Host ''
  Write-Host '   Веб-версия в браузере: тот же адрес.' -ForegroundColor DarkGray
} else {
  Write-Host '   Cloudflare не найден — работает только в домашней Wi-Fi сети.' -ForegroundColor Yellow
}
if ($lan) { Write-Host "   В домашней Wi-Fi можно и так: http://${lan}:$port" -ForegroundColor DarkGray }
Write-Host ''
Write-Host '   Адрес из интернета меняется при каждом запуске — новый адрес' -ForegroundColor DarkGray
Write-Host '   нужно вписать в приложении: Профиль -> Сервер.' -ForegroundColor DarkGray
Write-Host '  ================================================================' -ForegroundColor DarkMagenta
Write-Host ''

try {
  Read-Host '  Enter — остановить сервер'
} finally {
  if ($tunnelProc -and -not $tunnelProc.HasExited) { Stop-Process -Id $tunnelProc.Id -Force -ErrorAction SilentlyContinue }
  if ($serverProc -and -not $serverProc.HasExited) { Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue }
}
