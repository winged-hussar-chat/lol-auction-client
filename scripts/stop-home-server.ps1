[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $projectRoot "deploy/docker-compose.home.yml"
$environmentFile = Join-Path $projectRoot "deploy/.env.home"
. (Join-Path $PSScriptRoot "home-server-common.ps1")

Assert-Administrator
$tailscaleExecutable = Get-TailscaleExecutable
& $tailscaleExecutable funnel --https=443 off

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
