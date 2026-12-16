$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot

$port = if ($env:NOTES_PORT) { $env:NOTES_PORT } else { "9777" }
$backendUrl = if ($env:NOTES_BACKEND_URL) { $env:NOTES_BACKEND_URL } else { "http://127.0.0.1:$port" }
$env:NOTES_BACKEND_URL = $backendUrl

$python = "python"
$venvPython = Join-Path $root "server/.venv/Scripts/python.exe"
if (Test-Path $venvPython) {
  $python = $venvPython
}

$backend = Start-Process `
  -FilePath $python `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", $port) `
  -WorkingDirectory (Join-Path $root "server") `
  -PassThru `
  -NoNewWindow

try {
  Push-Location (Join-Path $root "web")
  pnpm run dev
}
finally {
  Pop-Location
  if ($backend -and -not $backend.HasExited) {
    Stop-Process -Id $backend.Id -Force
  }
}
