[CmdletBinding()]
param(
  [string]$EnvironmentFile = "deploy/.env.production",
  [string]$ComposeFile = "deploy/docker-compose.production.yml",
  [string]$OutputDirectory = "backups"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf)) {
  throw "Environment file not found: $EnvironmentFile"
}

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$fileName = "lol-auction-$timestamp.dump"
$targetPath = Join-Path $OutputDirectory $fileName
$containerPath = "/tmp/$fileName"
$composeArgs = @("compose", "--env-file", $EnvironmentFile, "-f", $ComposeFile)
$dumpCommand = 'pg_dump --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --format=custom --file="{0}"' -f $containerPath

try {
  & docker @composeArgs exec -T postgres sh -c $dumpCommand
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

  & docker @composeArgs cp "postgres:$containerPath" $targetPath
  if ($LASTEXITCODE -ne 0) { throw "docker compose cp failed with exit code $LASTEXITCODE" }
} finally {
  & docker @composeArgs exec -T postgres rm -f $containerPath 2>$null
}

Write-Host "Database backup created: $targetPath"
