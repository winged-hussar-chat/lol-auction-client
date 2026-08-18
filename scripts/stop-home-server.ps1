[CmdletBinding()]
param(
  [switch]$SkipBackup
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $projectRoot "deploy/docker-compose.home.yml"
$environmentFile = Join-Path $projectRoot "deploy/.env.home"
. (Join-Path $PSScriptRoot "home-server-common.ps1")

Assert-Administrator
$tailscaleExecutable = Get-TailscaleExecutable
& $tailscaleExecutable funnel --https=443 off

if (-not $SkipBackup -and
    (Get-Command docker -ErrorAction SilentlyContinue) -and
    (Test-Path -LiteralPath $environmentFile -PathType Leaf)) {
  $runningServices = @(& docker compose --env-file $environmentFile -f $composeFile ps --status running --services)
  if ($LASTEXITCODE -eq 0 -and "postgres" -in $runningServices) {
    Write-Host "Creating a final database backup before stopping containers..."
    & (Join-Path $PSScriptRoot "backup-home-server.ps1")
  } else {
    Write-Host "PostgreSQL is not running; no final backup was created."
  }
}

if ((Get-Command docker -ErrorAction SilentlyContinue) -and
    (Test-Path -LiteralPath $environmentFile -PathType Leaf)) {
  Push-Location $projectRoot
  try {
    & docker compose --env-file $environmentFile -f $composeFile stop
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose stop failed with exit code $LASTEXITCODE" }
  } finally {
    Pop-Location
  }
}

Write-Host "Home server and public Funnel are stopped. Database data is preserved."
