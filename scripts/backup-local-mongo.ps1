param(
    [string]$DbName = "",
    [string]$OutputFile = ""
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RootEnvPath = Join-Path $ProjectRoot ".env"
$BackupsDir = Join-Path $ProjectRoot "backups"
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

if (-not (Test-Path $BackupsDir)) {
    New-Item -ItemType Directory -Path $BackupsDir | Out-Null
}

if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    $Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $OutputFile = Join-Path $BackupsDir "local-backup-$Timestamp.archive.gz"
}

$ContainerArchive = "/tmp/local-backup.archive.gz"
Write-Host "Backing up local Docker MongoDB database '$DbName'..." -ForegroundColor Cyan

& docker exec $ContainerName mongodump `
    --host=127.0.0.1 --port=27017 `
    "--username=$RootUser" "--password=$RootPass" --authenticationDatabase=admin `
    "--db=$DbName" "--archive=$ContainerArchive" --gzip

if ($LASTEXITCODE -ne 0) {
    Write-Error "Local mongodump failed with exit code $LASTEXITCODE."
    exit $LASTEXITCODE
}

& docker cp "${ContainerName}:${ContainerArchive}" $OutputFile
& docker exec $ContainerName rm -f $ContainerArchive | Out-Null

if (-not (Test-Path $OutputFile) -or (Get-Item $OutputFile).Length -eq 0) {
    Write-Error "Local backup file missing or empty: $OutputFile"
    exit 1
}

$SizeKB = [math]::Round((Get-Item $OutputFile).Length / 1KB, 2)
Write-Host "Local backup completed: $OutputFile ($SizeKB KB)" -ForegroundColor Green
