[CmdletBinding()]
param(
  [string]$OutputDirectory = "backups"
)

$projectRoot = Split-Path -Parent $PSScriptRoot
$backupScript = Join-Path $PSScriptRoot "backup-database.ps1"

& $backupScript `
  -EnvironmentFile (Join-Path $projectRoot "deploy/.env.home") `
  -ComposeFile (Join-Path $projectRoot "deploy/docker-compose.home.yml") `
  -OutputDirectory (Join-Path $projectRoot $OutputDirectory)

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
