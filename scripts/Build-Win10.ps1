param(
    [string]$CopyTo = (Join-Path $env:USERPROFILE 'Desktop\DeskShare\互通\ResidentView Setup')
)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Push-Location $taskRoot
try {
    $taskPackage = Get-Content -LiteralPath package.json -Raw -Encoding UTF8 | ConvertFrom-Json
    $taskVersion = $taskPackage.version
    # Stage only release inputs. Root-local installers, logs, patient caches and
    # irregular temporary folders must not be traversed by dependency collection.
    $taskStage = Join-Path $taskRoot ('work\win10-stage-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $taskStage | Out-Null
    $taskFiles = @('electron-main.js','emr-preload.js','pet-preload.js','preload.js','server.js','compat-fetch.js','legacy-migration.js','.env.example','.env.release.example')
    foreach ($taskFile in $taskFiles) { Copy-Item -LiteralPath $taskFile -Destination $taskStage }
    foreach ($taskDirectory in @('public','remote','shared')) { Copy-Item -LiteralPath $taskDirectory -Destination $taskStage -Recurse }
    $taskPackage.PSObject.Properties.Remove('build')
    $taskJson = $taskPackage | ConvertTo-Json -Depth 40
    [IO.File]::WriteAllText((Join-Path $taskStage 'package.json'), $taskJson, (New-Object Text.UTF8Encoding($false)))
    # Empty staging node_modules lets builder collect installed production deps
    # from the project root. Do not use a junction to root node_modules.
    New-Item -ItemType Directory -Path (Join-Path $taskStage 'node_modules') | Out-Null
    $taskBuilder = Join-Path $taskRoot 'node_modules\electron-builder\cli.js'
    $taskElectron = Join-Path $taskRoot 'node_modules\electron\dist'
    if (!(Test-Path -LiteralPath $taskBuilder) -or !(Test-Path -LiteralPath $taskElectron)) { throw 'Run npm ci before building.' }
    & node $taskBuilder --win nsis --x64 --publish never '--config.directories.output=outputs/win10' "--config.directories.app=$taskStage" "--config.electronDist=$taskElectron"
    if ($LASTEXITCODE -ne 0) { throw 'electron-builder failed.' }
    $taskInstaller = Join-Path $taskRoot "outputs\win10\ResidentView 住院患者看板 Setup $taskVersion.exe"
    if (!(Test-Path -LiteralPath $taskInstaller)) { throw 'Installer not found.' }
    New-Item -ItemType Directory -Force -Path $CopyTo | Out-Null
    $taskCopied = Join-Path $CopyTo (Split-Path $taskInstaller -Leaf)
    Copy-Item -LiteralPath $taskInstaller -Destination $taskCopied -Force
    $taskHash = (Get-FileHash -LiteralPath $taskInstaller -Algorithm SHA256).Hash
    if ((Get-FileHash -LiteralPath $taskCopied -Algorithm SHA256).Hash -ne $taskHash) { throw 'Copied installer checksum mismatch.' }
    [IO.File]::WriteAllText(($taskCopied + '.sha256'), $taskHash + '  ' + (Split-Path $taskCopied -Leaf) + "`n")
    Write-Output "Installer: $taskCopied"
    Write-Output "SHA256: $taskHash"
} finally { Pop-Location }
