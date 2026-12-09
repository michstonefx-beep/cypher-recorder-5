$ErrorActionPreference = "Stop"

$TargetDir = Join-Path $PSScriptRoot "..\src-tauri\binaries"
$TargetBin = Join-Path $TargetDir "ffmpeg-x86_64-pc-windows-msvc.exe"

if (Test-Path $TargetBin) {
    Write-Host "FFmpeg sidecar already exists at $TargetBin"
    exit 0
}

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

$ZipUrl = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
$TempZip = Join-Path $env:TEMP "ffmpeg-release-essentials.zip"
$TempExtract = Join-Path $env:TEMP "ffmpeg-extract"

Write-Host "Downloading Windows x64 FFmpeg essentials..."
Invoke-WebRequest -Uri $ZipUrl -OutFile $TempZip -UseBasicParsing

if (Test-Path $TempExtract) {
    Remove-Item -Recurse -Force $TempExtract
}

Expand-Archive -Path $TempZip -DestinationPath $TempExtract -Force

$Found = Get-ChildItem -Path $TempExtract -Filter "ffmpeg.exe" -Recurse | Select-Object -First 1
if (-not $Found) {
    throw "Could not locate ffmpeg.exe inside downloaded archive."
}

Copy-Item -Path $Found.FullName -Destination $TargetBin -Force
Remove-Item -Force $TempZip -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $TempExtract -ErrorAction SilentlyContinue

Write-Host "Bundled FFmpeg ready at $TargetBin"
