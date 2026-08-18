[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile,
  [switch]$ConfirmRestore,
  [string]$EnvironmentFile = "deploy/.env.production",
  [string]$ComposeFile = "deploy/docker-compose.production.yml"
)

$ErrorActionPreference = "Stop"

if (-not $ConfirmRestore) {
  throw "Restore replaces the current database contents. Run again with -ConfirmRestore."
}
if (-not (Test-Path -LiteralPath $BackupFile -PathType Leaf)) {
  throw "Backup file not found: $BackupFile"
}
if (-not (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf)) {
  throw "Environment file not found: $EnvironmentFile"
}

$resolvedBackup = (Resolve-Path -LiteralPath $BackupFile).Path
$fileName = "lol-auction-restore-$([guid]::NewGuid().ToString('N')).dump"
$containerPath = "/tmp/$fileName"
$composeArgs = @("compose", "--env-file", $EnvironmentFile, "-f", $ComposeFile)
$restoreCommand = 'pg_restore --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges --exit-on-error "{0}"' -f $containerPath

try {
  & docker @composeArgs cp $resolvedBackup "postgres:$containerPath"
  if ($LASTEXITCODE -ne 0) { throw "docker compose cp failed with exit code $LASTEXITCODE" }

  & docker @composeArgs exec -T postgres sh -c $restoreCommand
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }
} finally {
  & docker @composeArgs exec -T postgres rm -f $containerPath 2>$null
}

Write-Host "Database restored from: $resolvedBackup"
