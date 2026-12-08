@echo off
set "BILINOTES_STOP_TARGET=%~dp0server.cjs"
powershell -NoProfile -Command "$target=$env:BILINOTES_STOP_TARGET; Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -and $_.CommandLine.Contains($target) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
