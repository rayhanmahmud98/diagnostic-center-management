<#
.SYNOPSIS
    Registers or updates the Windows Task Scheduler job for nightly Meridian DCMS backups.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\register-backup-task.ps1 -BackupTime "02:00" -RetentionDays 30
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$TaskName = "MeridianDCMS-NightlyBackup",

    [Parameter(Mandatory = $false)]
    [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')]
    [string]$BackupTime = "02:00",

    [Parameter(Mandatory = $false)]
    [ValidateRange(1, 3650)]
    [int]$RetentionDays = 30,

    [Parameter(Mandatory = $false)]
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),

    [Parameter(Mandatory = $false)]
    [string]$RunAsUser = "SYSTEM"
)

$ErrorActionPreference = "Stop"

$currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($currentIdentity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Please run PowerShell as Administrator to register a Windows Task Scheduler job."
}

$resolvedProjectDir = (Resolve-Path -LiteralPath $ProjectDir).Path
$backupScript = Join-Path $resolvedProjectDir "scripts\windows\backup-dcms.ps1"
if (-not (Test-Path -LiteralPath $backupScript)) {
    throw "Backup script not found at '$backupScript'."
}

$psExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$backupScript`" -ProjectDir `"$resolvedProjectDir`" -RetentionDays $RetentionDays"

$action = New-ScheduledTaskAction -Execute $psExe -Argument $arguments -WorkingDirectory $resolvedProjectDir
$trigger = New-ScheduledTaskTrigger -Daily -At $BackupTime
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
    -MultipleInstances IgnoreNew

if ($RunAsUser -eq "SYSTEM") {
    $taskPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
} else {
    $taskPrincipal = New-ScheduledTaskPrincipal -UserId $RunAsUser -LogonType S4U -RunLevel Highest
}

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $taskPrincipal `
    -Description "Automated nightly PostgreSQL backup and retention pruning for Meridian DCMS." `
    -Force | Out-Null

Write-Output "Scheduled task '$TaskName' registered successfully:"
Write-Output "  Schedule      : Daily at $BackupTime"
Write-Output "  Retention     : $RetentionDays days (always preserves newest valid dump)"
Write-Output "  Run As        : $RunAsUser (no interactive logon required)"
Write-Output "  Project Dir   : $resolvedProjectDir"
Write-Output "Test immediately with: Start-ScheduledTask -TaskName '$TaskName'"
