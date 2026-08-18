[CmdletBinding()]
param(
  [string]$PublicServerUrl,
  [string]$OutputDirectory = "release"
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$environmentFile = Join-Path $projectRoot "deploy/.env.home"
$tauriConfigFile = Join-Path $projectRoot "apps/web/src-tauri/tauri.conf.json"

function Get-EnvironmentValue([string]$Path, [string]$Name) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
  $line = Get-Content -LiteralPath $Path |
    Where-Object { $_ -match "^$([Regex]::Escape($Name))=" } |
    Select-Object -First 1
  if (-not $line) { return $null }
  return $line.Split("=", 2)[1].Trim()
}

if ([string]::IsNullOrWhiteSpace($PublicServerUrl)) {
  $hostname = Get-EnvironmentValue $environmentFile "TAILSCALE_HOSTNAME"
  if ([string]::IsNullOrWhiteSpace($hostname)) {
    throw "No public server was found. Start the home server first or pass -PublicServerUrl."
  }
  $PublicServerUrl = "https://$hostname"
}

$PublicServerUrl = $PublicServerUrl.TrimEnd("/")
$parsedUrl = $null
if (-not [Uri]::TryCreate($PublicServerUrl, [UriKind]::Absolute, [ref]$parsedUrl) -or
    $parsedUrl.Scheme -ne "https") {
  throw "Public server URL must be an absolute https:// URL."
}

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  throw "pnpm is not installed. Install the development dependencies before building."
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  throw "Rust/Cargo is not installed. Install the Tauri Windows prerequisites before building."
}

$health = Invoke-RestMethod -Uri "$PublicServerUrl/health/ready" -TimeoutSec 20
if ($health.status -ne "ready") {
  throw "Public server is not ready: $PublicServerUrl"
}

$tauriConfigJson = [IO.File]::ReadAllText($tauriConfigFile, [Text.Encoding]::UTF8)
$tauriConfig = $tauriConfigJson | ConvertFrom-Json
$version = [string]$tauriConfig.version
$outputPath = Join-Path $projectRoot $OutputDirectory
New-Item -ItemType Directory -Force -Path $outputPath | Out-Null

$previousServerUrl = $env:VITE_SERVER_URL
Push-Location $projectRoot
try {
  $env:VITE_SERVER_URL = $PublicServerUrl
  & pnpm desktop:build
  if ($LASTEXITCODE -ne 0) { throw "Desktop build failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
  if ($null -eq $previousServerUrl) {
    Remove-Item Env:VITE_SERVER_URL -ErrorAction SilentlyContinue
  } else {
    $env:VITE_SERVER_URL = $previousServerUrl
  }
}

$bundleDirectory = Join-Path $projectRoot "apps/web/src-tauri/target/release/bundle/nsis"
$sourceInstaller = Get-ChildItem -LiteralPath $bundleDirectory -Filter "*.exe" |
  Sort-Object LastWriteTimeUtc -Descending |
  Select-Object -First 1
if (-not $sourceInstaller) { throw "Tauri did not produce an NSIS installer." }

$installerName = "LoL-Auction-Client-$version-x64-Setup.exe"
$installerPath = Join-Path $outputPath $installerName
Copy-Item -LiteralPath $sourceInstaller.FullName -Destination $installerPath -Force
$hash = Get-FileHash -LiteralPath $installerPath -Algorithm SHA256
$utf8 = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText(
  (Join-Path $outputPath "SHA256.txt"),
  "$($hash.Hash)  $installerName$([Environment]::NewLine)",
  $utf8
)
[IO.File]::WriteAllText(
  (Join-Path $outputPath "release-info.txt"),
  (@(
    "Product: $($tauriConfig.productName)"
    "Version: $version"
    "Server: $PublicServerUrl"
    "Built: $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'))"
  ) -join [Environment]::NewLine) + [Environment]::NewLine,
  $utf8
)
Copy-Item `
  -LiteralPath (Join-Path $projectRoot "docs/captain-client.md") `
  -Destination (Join-Path $outputPath "Captain-Guide.zh-CN.md") `
  -Force

Write-Host "Windows client package is ready."
Write-Host "Installer: $installerPath"
Write-Host "Server:    $PublicServerUrl"
Write-Host "SHA-256:   $($hash.Hash)"
