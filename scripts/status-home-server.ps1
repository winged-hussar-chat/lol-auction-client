[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $projectRoot "deploy/docker-compose.home.yml"
$environmentFile = Join-Path $projectRoot "deploy/.env.home"
. (Join-Path $PSScriptRoot "home-server-common.ps1")

Assert-Administrator
$tailscaleExecutable = Get-TailscaleExecutable

if (-not (Test-Path -LiteralPath $environmentFile -PathType Leaf)) {
  throw "Home server has not been configured. Run scripts/start-home-server.ps1 first."
}

Push-Location $projectRoot
try {
  & docker compose --env-file $environmentFile -f $composeFile ps
  if ($LASTEXITCODE -ne 0) { throw "Docker Compose status check failed." }

  $expectedServices = @("postgres", "server", "web", "gateway")
  $runningServices = @(& docker compose --env-file $environmentFile -f $composeFile ps --status running --services)
  $missingServices = @($expectedServices | Where-Object { $_ -notin $runningServices })
  if ($missingServices.Count -gt 0) {
    throw "Some services are not running: $($missingServices -join ', ')"
  }

  & $tailscaleExecutable funnel status
  if ($LASTEXITCODE -ne 0) { throw "Tailscale Funnel status check failed." }

  $gatewayPortLine = Get-Content -LiteralPath $environmentFile |
    Where-Object { $_ -match '^HOME_GATEWAY_PORT=' } |
    Select-Object -First 1
  $gatewayPort = if ($gatewayPortLine) { $gatewayPortLine.Split("=", 2)[1] } else { "8080" }
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:$gatewayPort/health/ready" -TimeoutSec 5
  Write-Host "Local health: $($health.status)"

  $hostnameLine = Get-Content -LiteralPath $environmentFile |
    Where-Object { $_ -match '^TAILSCALE_HOSTNAME=' } |
    Select-Object -First 1
  if ($hostnameLine) {
    $hostname = $hostnameLine.Split("=", 2)[1]
    try {
      $publicHealth = Invoke-RestMethod -Uri "https://$hostname/health/ready" -TimeoutSec 10
      Write-Host "Public health: $($publicHealth.status)"
      Write-Host "Public URL: https://$hostname"
    } catch {
      throw "Public URL is not ready. Funnel DNS can take up to 10 minutes: https://$hostname"
    }
  }
  Write-Host "MATCH SERVER READY" -ForegroundColor Green
} finally {
  Pop-Location
}
