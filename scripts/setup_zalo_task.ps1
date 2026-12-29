param(
    [string]$TaskName = "LGITV4-Zalo-Daily-Sync",
    [string]$GroupName = "LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)",
    [string[]]$Times = @("08:00", "08:30", "09:00", "10:00")
)

$ErrorActionPreference = "Stop"
$AppDir = (Resolve-Path "$PSScriptRoot\..").Path
$PythonExe = (Get-Command python).Source
$Script = Join-Path $AppDir "scripts\zalo_watcher.py"
$Args = "`"$Script`" --once --headless --push --group `"$GroupName`""

$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument $Args -WorkingDirectory $AppDir
$Triggers = $Times | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Triggers -Settings $Settings -Force | Out-Null
Write-Host "Registered task '$TaskName' at: $($Times -join ', ')"
Write-Host "Command: $PythonExe $Args"
