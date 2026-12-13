param(
    [string]$ArchivePath = "",
    [string]$DbName = "",
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RootEnvPath = Join-Path $ProjectRoot ".env"
$ContainerName = "ai-interview-mongo"

function Get-EnvValue {
    param([string]$FilePath, [string]$Key)
    if (-not (Test-Path $FilePath)) { return $null }
    foreach ($line in Get-Content $FilePath) {
        if ($line -match "^\s*#") { continue }
        if ($line -match "^\s*$([regex]::Escape($Key))\s*=\s*(.+)$") {
            return $Matches[1].Trim().Trim('"').Trim("'")
        }
    }
    return $null
}

if ([string]::IsNullOrWhiteSpace($ArchivePath)) {
    $ArchivePath = Join-Path $ProjectRoot "backups\atlas-backup.archive.gz"
}
if (-not (Test-Path $ArchivePath) -or (Get-Item $ArchivePath).Length -eq 0) {
    Write-Error "Archive file not found or empty: $ArchivePath"
    exit 1
}

$RootUser = if ($env:MONGO_ROOT_USER) { $env:MONGO_ROOT_USER } else { Get-EnvValue -FilePath $RootEnvPath -Key "MONGO_ROOT_USER" }
$RootPass = if ($env:MONGO_ROOT_PASSWORD) { $env:MONGO_ROOT_PASSWORD } else { Get-EnvValue -FilePath $RootEnvPath -Key "MONGO_ROOT_PASSWORD" }
if ([string]::IsNullOrWhiteSpace($DbName)) {
    $DbName = if ($env:MONGO_DB_NAME) { $env:MONGO_DB_NAME } else { Get-EnvValue -FilePath $RootEnvPath -Key "MONGO_DB_NAME" }
}
if ([string]::IsNullOrWhiteSpace($DbName)) { $DbName = "interviewer_rk" }

if ([string]::IsNullOrWhiteSpace($RootUser) -or [string]::IsNullOrWhiteSpace($RootPass)) {
    Write-Error "MONGO_ROOT_USER and MONGO_ROOT_PASSWORD must be set in root .env."
    exit 1
}

$Running = & docker inspect -f "{{.State.Running}}" $ContainerName 2>$null
if ($LASTEXITCODE -ne 0 -or $Running -ne "true") {
    Write-Error "Local MongoDB container '$ContainerName' is not running. Start it with: docker compose up -d mongo"
    exit 1
}

$ExistingCollections = & docker exec $ContainerName mongosh `
    -u $RootUser -p $RootPass --authenticationDatabase admin --quiet `
    --eval "db.getSiblingDB('$DbName').getCollectionNames().length"

if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to query local MongoDB container '$ContainerName'."
    exit 1
}

$CollCount = [int]($ExistingCollections.Trim())
if ($CollCount -gt 0 -and -not $Force) {
    Write-Warning "Local database '$DbName' already contains $CollCount collection(s). Re-running mongorestore without --drop can create duplicate documents."
    $Confirm = Read-Host "Type 'YES' to continue restoring into '$DbName' (or re-run with -Force)"
    if ($Confirm -ne "YES") {
        Write-Host "Restore cancelled. No changes were made." -ForegroundColor Yellow
        exit 0
    }
}

Write-Host "Restoring '$ArchivePath' into local Docker container '$ContainerName' (database: '$DbName')..." -ForegroundColor Cyan

$ContainerArchive = "/tmp/restore-archive.gz"
& docker cp $ArchivePath "${ContainerName}:${ContainerArchive}"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

try {
    & docker exec $ContainerName mongorestore `
        --host=127.0.0.1 --port=27017 `
        "--username=$RootUser" "--password=$RootPass" --authenticationDatabase=admin `
        --gzip "--archive=$ContainerArchive" "--nsInclude=${DbName}.*"
    if ($LASTEXITCODE -ne 0) {
        Write-Error "mongorestore failed with exit code $LASTEXITCODE."
        exit $LASTEXITCODE
    }
} finally {
    & docker exec $ContainerName rm -f $ContainerArchive | Out-Null
}

Write-Host "`nVerifying restored collections and document counts in '$DbName':" -ForegroundColor Cyan
& docker exec $ContainerName mongosh `
    -u $RootUser -p $RootPass --authenticationDatabase admin --quiet `
    --eval "const d = db.getSiblingDB('$DbName'); d.getCollectionNames().forEach(c => print(c + ': ' + d.getCollection(c).countDocuments() + ' docs, indexes: ' + d.getCollection(c).getIndexes().length));"

Write-Host "Local restore and verification complete." -ForegroundColor Green
