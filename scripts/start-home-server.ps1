[CmdletBinding()]
param(
  [int]$GatewayPort = 8080
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $projectRoot "deploy/docker-compose.home.yml"
$environmentFile = Join-Path $projectRoot "deploy/.env.home"
. (Join-Path $PSScriptRoot "home-server-common.ps1")

function Assert-Command([string]$Name, [string]$InstallMessage) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "$Name is not installed. $InstallMessage"
  }
}

function New-DatabasePassword {
  $bytes = New-Object byte[] 32
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  } finally {
    $generator.Dispose()
  }
  return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

function Get-TailscaleHostname([string]$TailscaleExecutable) {
  $status = Get-TailscaleStatus $TailscaleExecutable
  if ($status.BackendState -ne "Running") {
    throw "Tailscale is not connected. Open Tailscale, sign in, and run this script again."
  }
  $dnsName = [string]$status.Self.DNSName
  if ([string]::IsNullOrWhiteSpace($dnsName)) {
    throw "Tailscale did not return a MagicDNS hostname. Enable MagicDNS and try again."
  }
  return $dnsName.TrimEnd(".")
}

function Read-ExistingPassword {
  if (-not (Test-Path -LiteralPath $environmentFile -PathType Leaf)) { return $null }
  $line = Get-Content -LiteralPath $environmentFile |
    Where-Object { $_ -match '^POSTGRES_PASSWORD=' } |
    Select-Object -First 1
  if (-not $line) { return $null }
  return $line.Substring("POSTGRES_PASSWORD=".Length)
}

Assert-Command "docker" "Install Docker Desktop and start it first."
Assert-Administrator
$tailscaleExecutable = Get-TailscaleExecutable

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker Desktop is installed but not running. Start Docker Desktop and try again."
}

$hostname = Get-TailscaleHostname $tailscaleExecutable
$databasePassword = Read-ExistingPassword
if ([string]::IsNullOrWhiteSpace($databasePassword)) {
  $databasePassword = New-DatabasePassword
}

$environment = @(
  "TAILSCALE_HOSTNAME=$hostname"
  "HOME_GATEWAY_PORT=$GatewayPort"
  "POSTGRES_DB=lol_auction"
  "POSTGRES_USER=lol_auction"
  "POSTGRES_PASSWORD=$databasePassword"
) -join [Environment]::NewLine
[IO.File]::WriteAllText($environmentFile, "$environment$([Environment]::NewLine)")

Push-Location $projectRoot
try {
  & docker compose --env-file $environmentFile -f $composeFile up -d --build
  if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed with exit code $LASTEXITCODE" }

  $localHealth = "http://127.0.0.1:$GatewayPort/health/ready"
  $ready = $false
  for ($attempt = 1; $attempt -le 20; $attempt++) {
    try {
      $response = Invoke-RestMethod -Uri $localHealth -TimeoutSec 3
      if ($response.status -eq "ready") { $ready = $true; break }
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  if (-not $ready) { throw "Local server did not become ready: $localHealth" }

  & $tailscaleExecutable funnel --bg --https=443 "http://127.0.0.1:$GatewayPort"
  if ($LASTEXITCODE -ne 0) {
    throw "Tailscale Funnel could not be enabled. Approve Funnel in the browser and retry."
  }
} finally {
  Pop-Location
}

Write-Host "Home server is running."
Write-Host "Public URL: https://$hostname"
Write-Host "Local URL:  http://127.0.0.1:$GatewayPort"
Write-Host "Keep this computer awake and keep Docker Desktop and Tailscale running during matches."
