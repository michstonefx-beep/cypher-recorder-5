$ErrorActionPreference = "Stop"

Write-Host "=== Cypher Recorder Windows Build ==="

# 1. Fetch bundled FFmpeg sidecar
& (Join-Path $PSScriptRoot "fetch-ffmpeg.ps1")

# 2. Install frontend dependencies & build Vite assets
Push-Location (Join-Path $PSScriptRoot "..")
try {
    npm install
    npm run build

    # 3. Build Tauri Windows NSIS & MSI installers
    npx --yes @tauri-apps/cli@2 build
}
finally {
    Pop-Location
}

Write-Host ""
Write-Host "Build complete! Installers are located under:"
Write-Host "  src-tauri\target\release\bundle\nsis\"
Write-Host "  src-tauri\target\release\bundle\msi\"
