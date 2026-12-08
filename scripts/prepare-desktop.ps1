param([string]$ToolSource)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$runtime=Join-Path $project 'work/runtime'
$target=Join-Path $runtime 'tools'
if(Test-Path -LiteralPath $target){
 $checked=[IO.Path]::GetFullPath($target)
 if($checked -ne [IO.Path]::GetFullPath((Join-Path $project 'work/runtime/tools'))){throw 'Unexpected staging directory.'}
 Remove-Item -LiteralPath $checked -Recurse -Force
}
[void](New-Item -ItemType Directory -Force -Path $target)
function Download($url,$file){if(-not(Test-Path -LiteralPath $file)){Invoke-WebRequest $url -OutFile $file -UseBasicParsing}}
if(-not $ToolSource){$ToolSource=Join-Path $project 'tools'}
foreach($name in @('yt-dlp.exe','ggml-base.bin')){
 $src=Join-Path $ToolSource $name
 if(-not(Test-Path -LiteralPath $src)){throw "Missing $name. Run setup.ps1 first or pass -ToolSource."}
 Copy-Item -LiteralPath $src -Destination (Join-Path $target $name)
}
$whisper=Join-Path $target 'whisper/Release'
[void](New-Item -ItemType Directory -Force -Path $whisper)
Copy-Item -LiteralPath (Join-Path $ToolSource 'whisper/Release/whisper-cli.exe') -Destination $whisper
Get-ChildItem -LiteralPath (Join-Path $ToolSource 'whisper/Release') -Filter '*.dll' | Where-Object {$_.Name -match '^(ggml.*|whisper)\.dll$'} | Copy-Item -Destination $whisper
foreach($name in @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll','vcomp140.dll')){
 Copy-Item -LiteralPath (Join-Path $env:SystemRoot "System32/$name") -Destination $whisper
}
$node=(Get-Command node.exe).Source
Copy-Item -LiteralPath $node -Destination (Join-Path $target 'node.exe')
$nodeVersion=(& $node --version).Trim()
$vendor=Join-Path $project 'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc'
if(-not(Test-Path -LiteralPath (Join-Path $vendor 'bin/codex.exe'))){throw 'Run npm ci with optional dependencies enabled.'}
[void](New-Item -ItemType Directory -Force -Path (Join-Path $target 'codex'))
Copy-Item -Path (Join-Path $vendor '*') -Destination (Join-Path $target 'codex') -Recurse -Force
$env:PLAYWRIGHT_BROWSERS_PATH=Join-Path $runtime 'chromium'
Push-Location $project
try{& npx.cmd playwright-core install chromium --only-shell;if($LASTEXITCODE -ne 0){throw 'Chromium download failed.'}}finally{Pop-Location}
$chrome=Get-ChildItem -LiteralPath $env:PLAYWRIGHT_BROWSERS_PATH -Filter 'chrome-headless-shell.exe' -Recurse | Select-Object -First 1
if(-not $chrome){throw 'Chromium executable not found.'}
[void](New-Item -ItemType Directory -Force -Path (Join-Path $target 'chromium'))
Copy-Item -Path (Join-Path $chrome.DirectoryName '*') -Destination (Join-Path $target 'chromium') -Recurse -Force
# Shared LGPL FFmpeg allows its libraries to be replaced independently.
$ffzip=Join-Path $runtime 'ffmpeg-lgpl.zip'
Download 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-win64-lgpl-shared-8.1.zip' $ffzip
$ffdir=Join-Path $runtime 'ffmpeg-lgpl'
if(-not(Test-Path -LiteralPath $ffdir)){Expand-Archive -LiteralPath $ffzip -DestinationPath $ffdir}
$ff=Get-ChildItem -LiteralPath $ffdir -Filter ffmpeg.exe -Recurse | Select-Object -First 1
Copy-Item -LiteralPath $ff.FullName -Destination $target
Copy-Item -LiteralPath (Join-Path $ff.DirectoryName 'ffprobe.exe') -Destination $target
Get-ChildItem -LiteralPath $ff.DirectoryName -Filter '*.dll' | Copy-Item -Destination $target
$notices=Join-Path $target 'licenses'
[void](New-Item -ItemType Directory -Force -Path $notices)
Copy-Item -LiteralPath (Join-Path $ff.Directory.Parent.FullName 'LICENSE.txt') -Destination (Join-Path $notices 'FFmpeg-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $project 'node_modules/electron/dist/LICENSE') -Destination (Join-Path $notices 'Electron-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $project 'node_modules/electron/dist/LICENSES.chromium.html') -Destination $notices
Download 'https://raw.githubusercontent.com/openai/codex/rust-v0.149.1/LICENSE' (Join-Path $notices 'Codex-LICENSE.txt')
Download 'https://raw.githubusercontent.com/openai/codex/rust-v0.149.1/NOTICE' (Join-Path $notices 'Codex-NOTICE.txt')
Download 'https://raw.githubusercontent.com/yt-dlp/yt-dlp/master/LICENSE' (Join-Path $notices 'yt-dlp-LICENSE.txt')
Download 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/b5907/LICENSE' (Join-Path $notices 'whisper.cpp-LICENSE.txt')
Download 'https://raw.githubusercontent.com/openai/whisper/main/LICENSE' (Join-Path $notices 'Whisper-model-LICENSE.txt')
Download "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" (Join-Path $notices 'Node-LICENSE.txt')
Download 'https://raw.githubusercontent.com/FFmpeg/FFmpeg/master/COPYING.GPLv3' (Join-Path $notices 'GPLv3.txt')
$prefix=[IO.Path]::GetFullPath($target).TrimEnd('\')+'\'
$manifest=@(Get-ChildItem -LiteralPath $target -File -Recurse | ForEach-Object {@{file=$_.FullName.Substring($prefix.Length).Replace('\','/');bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower()}})
ConvertTo-Json -InputObject $manifest -Depth 5 | Set-Content -LiteralPath (Join-Path $target 'runtime-manifest.json') -Encoding utf8
Write-Host ('Prepared '+$manifest.Count+' runtime files. No data or authentication folders were copied.')
