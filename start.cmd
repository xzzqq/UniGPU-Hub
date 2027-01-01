@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "HUB_NODE="
if exist ".runtime\win\node.exe" call :probe ".runtime\win\node.exe"
if not defined HUB_NODE for /f "delims=" %%i in ('where.exe node.exe 2^>nul') do if not defined HUB_NODE call :probe "%%i"
if not defined HUB_NODE for /f "usebackq delims=" %%i in (`powershell.exe -NoProfile -Command "Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | ForEach-Object {Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe'} | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1"`) do if not defined HUB_NODE call :probe "%%i"
if defined HUB_NODE goto run
echo Node.js 24+ required. Downloading the verified Node.js runtime from nodejs.org into .runtime ...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $arch=$env:PROCESSOR_ARCHITECTURE; if($env:PROCESSOR_ARCHITEW6432){$arch=$env:PROCESSOR_ARCHITEW6432}; if($arch -eq 'AMD64'){$a='x64';$hash='97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'}elseif($arch -eq 'ARM64'){$a='arm64';$hash='e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'}else{throw 'Unsupported Windows architecture'}; $name='node-v24.24.0-win-'+$a; $root=Join-Path (Get-Location) '.runtime'; $dest=Join-Path $root 'win'; [IO.Directory]::CreateDirectory($dest) | Out-Null; $zip=Join-Path $root ($name+'.zip'); if(!(Test-Path -LiteralPath $zip)){ $tmp=Join-Path $root ([Guid]::NewGuid().ToString()+'.tmp'); $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/v24.24.0/'+$name+'.zip') -OutFile $tmp; if((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $hash){throw 'Download checksum mismatch'}; Move-Item -LiteralPath $tmp -Destination $zip }; if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash){throw 'Node.js ZIP checksum mismatch'}; Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead($zip); try{foreach($file in 'LICENSE','node.exe'){ [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($name+'/'+$file),(Join-Path $dest $file),$true) }}finally{$z.Dispose()}"
if errorlevel 1 goto missing
call :probe ".runtime\win\node.exe"
if not defined HUB_NODE goto missing
:run
"%HUB_NODE%" launch.mjs %*
set "HUB_EXIT=%errorlevel%"
if not "%HUB_EXIT%"=="0" if not defined UNIGPU_NO_PAUSE pause
exit /b %HUB_EXIT%
:probe
"%~1" -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1);require('node:sqlite')" >nul 2>&1
if not errorlevel 1 set "HUB_NODE=%~1"
exit /b 0
:missing
echo Install Node.js 24 with SQLite or put node.exe under .runtime\win and retry.
if not defined UNIGPU_NO_PAUSE pause
exit /b 1
