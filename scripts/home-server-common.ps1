function Assert-Administrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  $administrator = [Security.Principal.WindowsBuiltInRole]::Administrator
  if (-not $principal.IsInRole($administrator)) {
    throw "Administrator permission is required for Tailscale Funnel. Use the matching .cmd launcher and approve the Windows prompt."
  }
}

function Get-TailscaleExecutable {
  $command = Get-Command "tailscale.exe" -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }

  $candidates = @()
  if ($env:ProgramFiles) {
    $candidates += Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
  }
  if (${env:ProgramFiles(x86)}) {
    $candidates += Join-Path ${env:ProgramFiles(x86)} "Tailscale\tailscale.exe"
  }

  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
  }

  throw "Tailscale is not installed. Install and sign in to the Tailscale Windows client first."
}

function Get-TailscaleStatus([string]$TailscaleExecutable) {
  # Windows PowerShell 5.1 decodes native-process output with the legacy console
  # code page. Reading stdout explicitly as UTF-8 prevents non-ASCII profile
  # names from corrupting Tailscale's JSON response.
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $TailscaleExecutable
  $startInfo.Arguments = "status --json"
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  $startInfo.StandardOutputEncoding = $utf8
  $startInfo.StandardErrorEncoding = $utf8

  $process = New-Object System.Diagnostics.Process
  $process.StartInfo = $startInfo
  try {
    if (-not $process.Start()) { throw "Tailscale status process could not be started." }
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
      throw "Tailscale status failed: $($stderr.Trim())"
    }
  } finally {
    $process.Dispose()
  }

  try {
    return $stdout | ConvertFrom-Json
  } catch {
    throw "Tailscale returned invalid UTF-8 JSON: $($_.Exception.Message)"
  }
}
