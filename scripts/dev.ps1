$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot

$port = if ($env:NOTES_PORT) { $env:NOTES_PORT } else { "9777" }
$backendUrl = if ($env:NOTES_BACKEND_URL) { $env:NOTES_BACKEND_URL } else { "http://127.0.0.1:$port" }
$env:NOTES_BACKEND_URL = $backendUrl

$backend = Start-Process `
  -FilePath "pnpm.cmd" `
  -ArgumentList @("--filter", "@local-notes/server", "dev") `
  -WorkingDirectory $root `
  -PassThru `
  -NoNewWindow

try {
  Push-Location $root
  pnpm run dev
}
finally {
  Pop-Location
  if ($backend -and -not $backend.HasExited) {
    Stop-Process -Id $backend.Id -Force
  }
}
