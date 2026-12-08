param([switch]$SkipLocalTranscription)
$ErrorActionPreference='Stop'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$project=Split-Path -Parent $MyInvocation.MyCommand.Path
$toolDir=Join-Path $project 'tools'
Set-Location -LiteralPath $project
if(-not (Get-Command node.exe -ErrorAction SilentlyContinue)){throw 'Install Node.js 22+ first, then run setup again.'}
$major=[int]((& node.exe --version).TrimStart('v').Split('.')[0])
if($major -lt 22){throw 'Node.js 22+ is required.'}
[void](New-Item -ItemType Directory -Force -Path $toolDir)
& npm.cmd ci --no-audit --no-fund
if($LASTEXITCODE -ne 0){throw 'npm dependency installation failed.'}
Write-Host 'Downloading yt-dlp...'
$downloader=Join-Path $toolDir 'yt-dlp.exe'
Invoke-WebRequest 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile $downloader -UseBasicParsing
$checksums=(Invoke-WebRequest 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS' -UseBasicParsing).Content
if($checksums -is [byte[]]){$checksums=[Text.Encoding]::UTF8.GetString($checksums)}
$checksumLine=($checksums -split "`n" | Where-Object {$_ -match '^([a-fA-F0-9]{64})\s+\*?yt-dlp\.exe\s*$'} | Select-Object -First 1)
if(-not $checksumLine){throw 'Could not find the yt-dlp checksum.'}
$expected=($checksumLine.Trim() -split '\s+')[0]
if((Get-FileHash -LiteralPath $downloader -Algorithm SHA256).Hash -ne $expected){throw 'yt-dlp checksum mismatch.'}
if(-not (Test-Path -LiteralPath (Join-Path $toolDir 'ffmpeg.exe'))){
    Write-Host 'Downloading FFmpeg...'
    $zip=Join-Path $toolDir 'ffmpeg-download.zip'
    $unpack=Join-Path $toolDir ('.setup-'+[guid]::NewGuid().ToString())
    Invoke-WebRequest 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile $zip -UseBasicParsing
    Expand-Archive -LiteralPath $zip -DestinationPath $unpack
    $binary=Get-ChildItem -LiteralPath $unpack -Filter ffmpeg.exe -Recurse | Select-Object -First 1
    if(-not $binary){throw 'The FFmpeg archive did not contain ffmpeg.exe.'}
    Copy-Item -LiteralPath $binary.FullName -Destination (Join-Path $toolDir 'ffmpeg.exe')
    $probe=Join-Path $binary.DirectoryName 'ffprobe.exe'
    if(Test-Path -LiteralPath $probe){Copy-Item -LiteralPath $probe -Destination (Join-Path $toolDir 'ffprobe.exe')}
    Remove-Item -LiteralPath $zip
    $checked=[IO.Path]::GetFullPath($unpack)
    if($checked.StartsWith([IO.Path]::GetFullPath($toolDir)+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $checked) -match '^\.setup-[a-f0-9-]{36}$'){
        Remove-Item -LiteralPath $checked -Recurse -Force
    }
}
if(-not $SkipLocalTranscription){
    $whisper=Join-Path $toolDir 'whisper'
    if(-not (Test-Path -LiteralPath (Join-Path $whisper 'Release/whisper-cli.exe'))){
        Write-Host 'Downloading local Whisper...'
        $zip=Join-Path $toolDir 'whisper-download.zip'
        Invoke-WebRequest 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' -OutFile $zip -UseBasicParsing
        Expand-Archive -LiteralPath $zip -DestinationPath $whisper -Force
        Remove-Item -LiteralPath $zip
    }
    $model=Join-Path $toolDir 'ggml-base.bin'
    if(-not (Test-Path -LiteralPath $model)){
        Write-Host 'Downloading multilingual Whisper base model...'
        Invoke-WebRequest 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin?download=true' -OutFile $model -UseBasicParsing
    }
}
Write-Host 'Setup complete. Open the launcher and choose your own Codex login or DeepSeek key.'
