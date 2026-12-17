# Start persistent local MongoDB Community Server on port 27017
$ErrorActionPreference = "Stop"

$mongoBase = "C:\Users\Prabhu Kiran\mongodb"
$dataDir = Join-Path $mongoBase "data\db"
$logFile = Join-Path $mongoBase "logs\mongod.log"

$mongod = Get-ChildItem -Path $mongoBase -Recurse -Filter "mongod.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $mongod) {
    $progMongod = Get-ChildItem -Path "C:\Program Files\MongoDB" -Recurse -Filter "mongod.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    $mongod = $progMongod
}

if (-not $mongod) {
    Write-Error "mongod.exe not found in '$mongoBase' or 'C:\Program Files\MongoDB'. Install MongoDB Community Server first."
    exit 1
}

New-Item -ItemType Directory -Force -Path $dataDir, (Split-Path $logFile) | Out-Null
Write-Output "Starting persistent MongoDB from: $($mongod.FullName)"
Write-Output "Data directory: $dataDir"
& $mongod.FullName --dbpath $dataDir --bind_ip 127.0.0.1 --port 27017 --logpath $logFile --logappend
