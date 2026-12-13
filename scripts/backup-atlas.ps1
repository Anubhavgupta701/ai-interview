param(
    [string]$DbName = "",
    [string]$OutputFile = ""
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RootEnvPath = Join-Path $ProjectRoot ".env"
$BackendEnvPath = Join-Path $ProjectRoot "backend\.env"
$BackupsDir = Join-Path $ProjectRoot "backups"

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

$AtlasUri = $env:ATLAS_URI
if ([string]::IsNullOrWhiteSpace($AtlasUri)) {
    $AtlasUri = Get-EnvValue -FilePath $RootEnvPath -Key "ATLAS_URI"
}
if ([string]::IsNullOrWhiteSpace($AtlasUri)) {
    $Candidate = Get-EnvValue -FilePath $BackendEnvPath -Key "MONGO_URL"
    if ($Candidate -and ($Candidate -match "mongodb\+srv://" -or $Candidate -match "mongodb\.net")) {
        $AtlasUri = $Candidate
    }
}

if ([string]::IsNullOrWhiteSpace($AtlasUri)) {
    Write-Error "ATLAS_URI is not set. Add ATLAS_URI to your root .env file or set `$env:ATLAS_URI before running this script."
    exit 1
}

if ([string]::IsNullOrWhiteSpace($DbName)) {
    $DbName = Get-EnvValue -FilePath $RootEnvPath -Key "MONGO_DB_NAME"
}
if ([string]::IsNullOrWhiteSpace($DbName)) {
    if ($AtlasUri -match "mongodb(?:\+srv)?://[^/]+/([^?]+)") {
        $DbName = $Matches[1]
    } else {
        $DbName = "interviewer_rk"
    }
}

if (-not (Test-Path $BackupsDir)) {
    New-Item -ItemType Directory -Path $BackupsDir | Out-Null
}

if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    $OutputFile = Join-Path $BackupsDir "atlas-backup.archive.gz"
} else {
    $OutputFile = [System.IO.Path]::GetFullPath($OutputFile)
}

$ArchiveName = Split-Path -Leaf $OutputFile
$ArchiveDir = Split-Path -Parent $OutputFile

Write-Host "Starting read-only Atlas backup for database '$DbName'..." -ForegroundColor Cyan

$NativeDump = Get-Command mongodump -ErrorAction SilentlyContinue
if ($NativeDump) {
    & mongodump "--uri=$AtlasUri" "--db=$DbName" "--archive=$OutputFile" "--gzip"
    $ExitCode = $LASTEXITCODE
} else {
    Write-Host "Native mongodump not found; using mongo:7 Docker container..." -ForegroundColor Yellow
    & docker run --rm -e "ATLAS_URI=$AtlasUri" -v "${ArchiveDir}:/backup" mongo:7 `
        sh -c "mongodump --uri=`"`$ATLAS_URI`" --db=`"$DbName`" --archive=`"/backup/$ArchiveName`" --gzip"
    $ExitCode = $LASTEXITCODE
}

if ($ExitCode -ne 0) {
    Write-Error "Atlas backup failed with exit code $ExitCode."
    exit $ExitCode
}

if (-not (Test-Path $OutputFile) -or (Get-Item $OutputFile).Length -eq 0) {
    Write-Error "Backup file was not created or is empty: $OutputFile"
    exit 1
}

$SizeKB = [math]::Round((Get-Item $OutputFile).Length / 1KB, 2)
Write-Host "Backup completed successfully: $OutputFile ($SizeKB KB)" -ForegroundColor Green
