#requires -Version 5.1
<#
.SYNOPSIS
  Guarded delayed restart of DeepSeekRuntime (ASCII-only, boot-probe identity, WMI guard).
.DESCRIPTION
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -DryRun
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -Status
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -Cancel
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -DelaySeconds 240
  Identity = boot-probe.json .at (boot time) + .pid (host pid). If that changes before the
  guard fires, the user already restarted and the guard skips. The guard runs under
  WmiPrvSE (spawned via WMI) so it survives taskkill /T of the DSH process tree.
#>
param(
  [int]$DelaySeconds = 60,
  [int]$PostCheckSeconds = 75,
  [switch]$DryRun,
  [switch]$Status,
  [switch]$Cancel,
  [switch]$Guard,
  [string]$PlanFile = '',
  [string]$LogFile = ''
)
$ErrorActionPreference = 'Continue'   # 2026-12-15: Stop 会让 taskkill/tasklist 的非零退出码打断守卫（日志停在 restarting）
$userHome = [Environment]::GetFolderPath('UserProfile')
if ([string]::IsNullOrWhiteSpace($userHome)) { $userHome = [string]$env:USERPROFILE }
if ([string]::IsNullOrWhiteSpace($userHome)) { $userHome = [string]$HOME }
if ([string]::IsNullOrWhiteSpace($userHome)) { throw 'cannot resolve user home directory' }
$stateDir = Join-Path $userHome '.dsh\zh-unattended'
if (-not (Test-Path $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
if ([string]::IsNullOrWhiteSpace($PlanFile)) { $PlanFile = Join-Path $stateDir 'restart-plan.json' }
if ([string]::IsNullOrWhiteSpace($LogFile)) { $LogFile = Join-Path $stateDir 'restart-log.txt' }
function Log([string]$msg) {
  $line = (Get-Date).ToUniversalTime().ToString('o') + ' ' + $msg
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Output $line
}
function Get-ProbePath { return (Join-Path $userHome '.dsh\omnimem\nexus\boot-probe.json') }
function Read-Probe {
  $f = Get-ProbePath
  if (-not (Test-Path $f)) { return $null }
  try { return (Get-Content $f -Raw | ConvertFrom-Json) } catch { return $null }
}
function Get-ExePath {
  $p = Join-Path $userHome 'AppData\Local\Programs\DeepSeekRuntime\DeepSeekRuntime.exe'
  if (Test-Path $p) { return $p }
  return ''
}
if ($Status) {
  if (Test-Path $PlanFile) { Get-Content $PlanFile -Raw | Write-Output } else { Write-Output 'no plan' }
  if (Test-Path $LogFile) { Get-Content $LogFile -Tail 20 | Write-Output }
  exit 0
}
if ($Cancel) {
  if (Test-Path $PlanFile) { Remove-Item $PlanFile -Force; Log 'plan cancelled' } else { Write-Output 'no plan to cancel' }
  exit 0
}
if ($Guard) {
  if (-not (Test-Path $PlanFile)) { Log 'guard: plan missing'; exit 1 }
  $plan = Get-Content $PlanFile -Raw | ConvertFrom-Json
  if ($plan.userHome) { $userHome = [string]$plan.userHome }
  Start-Sleep -Seconds ([int]$plan.delaySeconds)
  $probe = Read-Probe
  $nowAt = ''
  if ($null -ne $probe -and $null -ne $probe.at) { $nowAt = [string]$probe.at }
  if ($nowAt -ne '' -and [string]$plan.bootAt -ne '' -and $nowAt -ne [string]$plan.bootAt) {
    $plan.state = 'skipped'; $plan.reason = 'boot-probe.at changed (user already restarted)'
    $plan.finishedAt = (Get-Date).ToUniversalTime().ToString('o')
    $plan | ConvertTo-Json -Depth 8 | Set-Content $PlanFile -Encoding UTF8
    Log ('skip: ' + $plan.reason); exit 0
  }
  Log ('restarting: taskkill /IM DeepSeekRuntime.exe /T /F (bootAt=' + [string]$plan.bootAt + ')')
  try {
    $tkOut = (& taskkill.exe /IM DeepSeekRuntime.exe /T /F 2>&1 | Out-String)
    Log ('taskkill-1 rv=' + $LASTEXITCODE + ' out=' + ($tkOut -replace '\s+', ' ').Trim().Substring(0, [Math]::Min(160, ($tkOut -replace '\s+', ' ').Trim().Length)))
  } catch { Log ('taskkill-1 threw: ' + $_.Exception.Message) }
  Start-Sleep -Seconds 3
  $raw = @()
  try { $raw = @(& tasklist.exe /FI 'IMAGENAME eq DeepSeekRuntime.exe' /FO CSV /NH 2>$null) } catch { $raw = @() }
  $still = @($raw | Where-Object { ([string]$_) -match 'DeepSeekRuntime' })
  Log ('still-after-kill=' + $still.Count)
  if ($still.Count -gt 0) {
    try { $tk2 = (& taskkill.exe /IM DeepSeekRuntime.exe /F 2>&1 | Out-String); Log ('taskkill-2 rv=' + $LASTEXITCODE) } catch { Log ('taskkill-2 threw: ' + $_.Exception.Message) }
    Start-Sleep -Seconds 2
  }
  $exe = [string]$plan.exePath
  if ([string]::IsNullOrWhiteSpace($exe) -or -not (Test-Path $exe)) { $exe = Get-ExePath }
  if ([string]::IsNullOrWhiteSpace($exe)) { Log 'cannot resolve exe path'; exit 1 }
  Log ('starting exe ' + $exe)
  try { Start-Process -FilePath $exe; Log 'start-process ok' } catch { Log ('start-process threw: ' + $_.Exception.Message) }
  Start-Sleep -Seconds ([int]$plan.postCheckSeconds)
  $settled = 'unknown'
  $markerFile = Join-Path $userHome '.dsh\storages\session_auto_resume.json'
  if (Test-Path $markerFile) { try { $m = Get-Content $markerFile -Raw | ConvertFrom-Json; $settled = [string]$m.global.settled } catch { $settled = 'unreadable' } }
  $plan.state = 'done'; $plan.finishedAt = (Get-Date).ToUniversalTime().ToString('o'); $plan.settled = $settled
  $plan | ConvertTo-Json -Depth 8 | Set-Content $PlanFile -Encoding UTF8
  Log ('restart done; auto-resume settled=' + $settled)
  exit 0
}
$probe = Read-Probe
$bootAt = ''
$bootPid = 0
if ($null -ne $probe) { if ($null -ne $probe.at) { $bootAt = [string]$probe.at }; if ($null -ne $probe.pid) { $bootPid = [int]$probe.pid } }
$exePath = ''
$plan = [ordered]@{
  version = 3
  createdAt = (Get-Date).ToUniversalTime().ToString('o')
  bootAt = $bootAt
  bootPid = $bootPid
  exePath = $exePath
  userHome = $userHome
  delaySeconds = $DelaySeconds
  postCheckSeconds = $PostCheckSeconds
  state = 'scheduled'
}
if ($DryRun) { $plan | ConvertTo-Json -Depth 8 | Write-Output; exit 0 }
$plan | ConvertTo-Json -Depth 8 | Set-Content $PlanFile -Encoding UTF8
Log ('scheduled restart in ' + $DelaySeconds + 's; bootAt=' + $bootAt + '; exe resolved in guard')
$cmd = 'powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -Guard -PlanFile "' + $PlanFile + '" -LogFile "' + $LogFile + '"'
$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
if ($res.ReturnValue -ne 0) { Log ('WMI Create failed: ' + $res.ReturnValue); exit 1 }
Log ('guard started pid=' + $res.ProcessId)
exit 0