$ErrorActionPreference = 'Stop'
$safeProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $safeProjectRoot
$safePort = if ($env:PORT) { [int]$env:PORT } else { 5001 }
if ($safePort -lt 1024 -or $safePort -gt 65535) { throw 'PORT must be between 1024 and 65535.' }

# Do not run two bots sharing the same SQLite/auth directories.
foreach ($safeCheckPort in (@(5000,5001,$safePort) | Select-Object -Unique)) {
    try {
        $safeExisting = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$safeCheckPort/health" -TimeoutSec 2
        if ($safeExisting.StatusCode -eq 200) {
            throw "SAFE_PORT_BUSY:$safeCheckPort"
        }
    } catch {
        if ($_.Exception.Message -like 'SAFE_PORT_BUSY:*') {
            throw "A server is already running on port $safeCheckPort. Stop your existing Project Safe server/bot windows with Ctrl+C, then run npm.cmd run public again."
        }
    }
}

$safeBinary = Join-Path $PSScriptRoot 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $safeBinary)) {
    Write-Host 'Downloading cloudflared from the official Cloudflare release (first run only)...'
    $safeDownload = "$safeBinary.download"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $safeDownload -TimeoutSec 120
        Move-Item -LiteralPath $safeDownload -Destination $safeBinary
    } catch {
        if (Test-Path -LiteralPath $safeDownload) { Remove-Item -LiteralPath $safeDownload }
        throw 'Download failed. Download cloudflared-windows-amd64.exe from https://github.com/cloudflare/cloudflared/releases/latest and save it as tools/cloudflared.exe, then retry.'
    }
}

$safeDataDirectory = Join-Path $safeProjectRoot 'data'
New-Item -ItemType Directory -Force -Path $safeDataDirectory | Out-Null
$safeLogId = [guid]::NewGuid().ToString('N')
$safeTunnelOutput = Join-Path $safeDataDirectory "tunnel-$safeLogId.out.log"
$safeTunnelErrors = Join-Path $safeDataDirectory "tunnel-$safeLogId.err.log"
$safeTunnel = $null
try {
    $safeTunnel = Start-Process -FilePath $safeBinary -ArgumentList @('tunnel','--no-autoupdate','--protocol','http2','--url',"http://127.0.0.1:$safePort") -WindowStyle Hidden -PassThru -RedirectStandardOutput $safeTunnelOutput -RedirectStandardError $safeTunnelErrors
    Write-Host 'Creating a free temporary HTTPS address...'
    $safeDeadline = [DateTime]::UtcNow.AddSeconds(60)
    $safePublicUrl = $null
    while ([DateTime]::UtcNow -lt $safeDeadline) {
        $safeTunnel.Refresh()
        $safeLogs = ''
        foreach ($safeLogFile in @($safeTunnelOutput,$safeTunnelErrors)) {
            if (Test-Path -LiteralPath $safeLogFile) { $safeLogs += Get-Content -LiteralPath $safeLogFile -Raw }
        }
        $safeMatch = [regex]::Match($safeLogs,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($safeMatch.Success) { $safePublicUrl = $safeMatch.Value; break }
        if ($safeTunnel.HasExited) { throw "Tunnel stopped. Check $safeTunnelErrors" }
        Start-Sleep -Milliseconds 400
    }
    if (-not $safePublicUrl) { throw "No public address was received. Check your internet connection and $safeTunnelErrors" }
    $env:PORT = [string]$safePort
    $env:PUBLIC_BASE_URL = $safePublicUrl
    Write-Host "Public viewer: $safePublicUrl"
    Write-Host "Private login QR: http://127.0.0.1:$safePort/qr"
    Write-Host 'Keep this window open. New orders will use this public address. Existing localhost links must be replaced by a new order or FT lookup.'
    & node src/bot.js
    if ($LASTEXITCODE -ne 0) { throw "Bot exited with code $LASTEXITCODE" }
} finally {
    if ($safeTunnel) {
        $safeTunnel.Refresh()
        if (-not $safeTunnel.HasExited) { Stop-Process -Id $safeTunnel.Id }
    }
}
