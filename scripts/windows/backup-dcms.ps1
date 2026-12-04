<#
.SYNOPSIS
    Non-interactive nightly PostgreSQL backup script for Meridian DCMS on Windows.
.DESCRIPTION
    Delegates backup execution, pg_dump.exe resolution, backup_runs tracking, audit logging,
    and safe retention pruning to Meridian DCMS's unified backup runner (server/database/backup.ts),
    while adding Windows disk-space preflight validation, transcript/file logging, and strict
    non-zero exit codes for Windows Task Scheduler.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),

    [Parameter(Mandatory = $false)]
    [int]$RetentionDays = -1,

    [Parameter(Mandatory = $false)]
    [long]$MinFreeBytes = -1,

    [Parameter(Mandatory = $false)]
    [string]$NodeExe = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Read-DotEnvValue {
    param(
        [string]$EnvPath,
        [string]$Key
    )
    if (-not (Test-Path -LiteralPath $EnvPath)) {
        return $null
    }
    foreach ($rawLine in Get-Content -LiteralPath $EnvPath -Encoding UTF8) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) {
            continue
        }
        $eqIndex = $line.IndexOf("=")
        if ($eqIndex -le 0) {
            continue
        }
        $name = $line.Substring(0, $eqIndex).Trim()
        if ($name -ne $Key) {
            continue
        }
        $val = $line.Substring($eqIndex + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        return $val.Trim()
    }
    return $null
}

function Write-BackupLog {
    param(
        [string]$LogFile,
        [string]$Level,
        [string]$Message
    )
    $ts = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
    $entry = "[$ts] [$Level] $Message"
    Add-Content -LiteralPath $LogFile -Value $entry -Encoding UTF8
    if ($Level -eq "ERROR") {
        [Console]::Error.WriteLine($entry)
    } else {
        Write-Output $entry
    }
}

$resolvedProjectDir = (Resolve-Path -LiteralPath $ProjectDir).Path
$envFile = Join-Path $resolvedProjectDir ".env"

$configuredDataDir = Read-DotEnvValue -EnvPath $envFile -Key "DCMS_DATA_DIR"
if ([string]::IsNullOrWhiteSpace($configuredDataDir)) {
    $configuredDataDir = ".\data"
}
if ([System.IO.Path]::IsPathRooted($configuredDataDir)) {
    $dataDir = $configuredDataDir
} else {
    $dataDir = [System.IO.Path]::GetFullPath((Join-Path $resolvedProjectDir $configuredDataDir))
}

$backupsDir = Join-Path $dataDir "backups"
$logsDir = Join-Path $dataDir "logs"
New-Item -ItemType Directory -Path $backupsDir -Force | Out-Null
New-Item -ItemType Directory -Path $logsDir -Force | Out-Null

$logFile = Join-Path $logsDir "scheduled-backup.log"

# Rotate log file above 10 MB to prevent unbounded growth
if (Test-Path -LiteralPath $logFile) {
    $logInfo = Get-Item -LiteralPath $logFile
    if ($logInfo.Length -gt 10MB) {
        $archiveLog = Join-Path $logsDir ("scheduled-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
        Move-Item -LiteralPath $logFile -Destination $archiveLog -Force
    }
}

try {
    if (-not (Test-Path -LiteralPath $envFile)) {
        throw "Missing .env configuration file at '$envFile'."
    }

    if ($RetentionDays -lt 0) {
        $envRetention = Read-DotEnvValue -EnvPath $envFile -Key "BACKUP_RETENTION_DAYS"
        if (-not [string]::IsNullOrWhiteSpace($envRetention) -and [int]::TryParse($envRetention, [ref]$RetentionDays)) {
            # Parsed from .env
        } else {
            $RetentionDays = 30
        }
    }

    if ($MinFreeBytes -lt 0) {
        $envMinFree = Read-DotEnvValue -EnvPath $envFile -Key "MIN_BACKUP_FREE_BYTES"
        if (-not [string]::IsNullOrWhiteSpace($envMinFree) -and [long]::TryParse($envMinFree, [ref]$MinFreeBytes)) {
            # Parsed from .env
        } else {
            $MinFreeBytes = 33554432
        }
    }

    Write-BackupLog -LogFile $logFile -Level "INFO" -Message "Starting scheduled Meridian DCMS backup (ProjectDir='$resolvedProjectDir', BackupsDir='$backupsDir', RetentionDays=$RetentionDays)."

    # Validate free disk space on the backup target drive
    $driveRoot = [System.IO.Path]::GetPathRoot($backupsDir)
    if (-not [string]::IsNullOrWhiteSpace($driveRoot) -and $driveRoot -notmatch "^\\\\") {
        $driveInfo = [System.IO.DriveInfo]::new($driveRoot)
        if ($driveInfo.AvailableFreeSpace -lt $MinFreeBytes) {
            throw "Insufficient disk space on drive '$driveRoot': $($driveInfo.AvailableFreeSpace) bytes free, minimum required $MinFreeBytes bytes."
        }
    }

    # Resolve node.exe cleanly even under non-interactive SYSTEM Task Scheduler sessions
    $nodePath = $NodeExe
    if ([string]::IsNullOrWhiteSpace($nodePath)) {
        $cmd = Get-Command "node.exe" -ErrorAction SilentlyContinue
        if (-not $cmd) {
            $cmd = Get-Command "node" -ErrorAction SilentlyContinue
        }
        if ($cmd) {
            $nodePath = $cmd.Source
        } elseif (Test-Path -LiteralPath "C:\Program Files\nodejs\node.exe") {
            $nodePath = "C:\Program Files\nodejs\node.exe"
        }
    }
    if ([string]::IsNullOrWhiteSpace($nodePath) -or -not (Test-Path -LiteralPath $nodePath)) {
        throw "Node.js executable (node.exe) not found. Install Node.js 22.18+ LTS or pass -NodeExe."
    }

    $tsxImportEntry = Join-Path $resolvedProjectDir "node_modules\tsx\dist\loader.mjs"
    if (-not (Test-Path -LiteralPath $tsxImportEntry)) {
        throw "Project dependencies missing ('node_modules\tsx' not found). Run 'npm install' in '$resolvedProjectDir'."
    }

    Push-Location $resolvedProjectDir
    try {
        $outputLines = & $nodePath --import tsx "server/database/backup.ts" "--trigger=scheduled" "--retain-days=$RetentionDays" 2>&1
        $exitCode = $LASTEXITCODE
        foreach ($line in $outputLines) {
            $text = [string]$line
            if (-not [string]::IsNullOrWhiteSpace($text)) {
                $level = if ($exitCode -ne 0) { "ERROR" } else { "INFO" }
                Write-BackupLog -LogFile $logFile -Level $level -Message $text
            }
        }
        if ($exitCode -ne 0) {
            throw "Backup runner exited with status code $exitCode."
        }
    } finally {
        Pop-Location
    }

    Write-BackupLog -LogFile $logFile -Level "INFO" -Message "Scheduled Meridian DCMS backup completed successfully."
    exit 0
} catch {
    $errMsg = $_.Exception.Message
    Write-BackupLog -LogFile $logFile -Level "ERROR" -Message "Scheduled backup failed: $errMsg"
    exit 1
}
