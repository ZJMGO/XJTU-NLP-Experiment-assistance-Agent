param([switch]$Restart)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $MyInvocation.MyCommand.Path)).ProviderPath
Set-Location -LiteralPath $projectRoot

$configPath = Join-Path $projectRoot "config.local.ps1"
if (-not (Test-Path -LiteralPath $configPath)) {
    throw "Missing config.local.ps1. Copy config.example.ps1 and fill in the local settings first."
}

. $configPath
$env:NLP_PORT = "8000"
if (-not $env:NLP_INVITE_CODE) {
    throw "NLP_INVITE_CODE is empty in config.local.ps1."
}

$fingerprint = [System.Security.Cryptography.SHA256]::Create()
try {
    $projectInstance = ([BitConverter]::ToString($fingerprint.ComputeHash(
        [Text.Encoding]::UTF8.GetBytes($projectRoot.ToLowerInvariant())))).Replace("-", "").ToLowerInvariant().Substring(0, 16)
} finally { $fingerprint.Dispose() }

function Get-ServiceHealth {
    try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2 -MaximumRedirection 0 }
    catch { return $null }
}
function Test-ProjectService($Health, $ListenerId) {
    return ($null -ne $Health -and $Health.service -eq "nlp-whylab" -and
        $Health.status -eq "ok" -and $Health.instance -eq $projectInstance -and
        $Health.port -eq 8000 -and $Health.pid -eq $ListenerId)
}

function Get-ProcessSnapshot {
    $records = @{}
    Get-CimInstance Win32_Process | ForEach-Object { $records[[int]$_.ProcessId] = $_ }
    return $records
}

function Get-LauncherDepth($CandidateId, $Records, $LauncherId, $LauncherStartedAt) {
    $visited = @{}
    $depth = 0
    $childCreatedAt = $null
    $currentId = [int]$CandidateId
    while ($Records.ContainsKey($currentId) -and -not $visited.ContainsKey($currentId)) {
        $visited[$currentId] = $true
        $record = $Records[$currentId]
        if (-not $record.CreationDate) { return -1 }
        $createdAt = $record.CreationDate.ToUniversalTime()
        # Creation times prevent a recycled PID from joining this launcher's tree.
        if ($createdAt -lt $LauncherStartedAt.AddMilliseconds(-1)) { return -1 }
        if ($childCreatedAt -and $createdAt -gt $childCreatedAt.AddMilliseconds(1)) { return -1 }
        if ($currentId -eq $LauncherId) {
            if ([Math]::Abs(($createdAt - $LauncherStartedAt).TotalMilliseconds) -le 1) { return $depth }
            return -1
        }
        $parentId = [int]$record.ParentProcessId
        # Windows launchers may exit after creating the actual interpreter.
        # Its child's recorded parent and start time still identify this launch.
        if ($parentId -eq $LauncherId -and -not $Records.ContainsKey($parentId)) { return ($depth + 1) }
        $childCreatedAt = $createdAt
        $currentId = $parentId
        $depth++
    }
    return -1
}

function Stop-LauncherTree($LauncherId, $LauncherStartedAt) {
    $records = Get-ProcessSnapshot
    $owned = foreach ($record in $records.Values) {
        $depth = Get-LauncherDepth $record.ProcessId $records $LauncherId $LauncherStartedAt
        if ($depth -ge 0) { [PSCustomObject]@{ Id = $record.ProcessId; CreatedAt = $record.CreationDate; Depth = $depth } }
    }
    foreach ($record in ($owned | Sort-Object Depth -Descending)) {
        $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($record.Id)" -ErrorAction SilentlyContinue
        if ($current -and $current.CreationDate -eq $record.CreatedAt) {
            Stop-Process -Id $record.Id -ErrorAction SilentlyContinue
        }
    }
}

$existing = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($existing) {
    $health = Get-ServiceHealth
    if (-not (Test-ProjectService $health $existing.OwningProcess)) {
        throw "Port 8000 is occupied by an unverified or unhealthy service. No process was stopped. Check its owner before restarting."
    }
    if (-not $Restart) {
        Write-Host "Server is healthy: http://127.0.0.1:8000 (PID $($existing.OwningProcess))"
        Write-Host "Open experiments: http://127.0.0.1:8000/experiments.html"
        Write-Host "After backend code changes, run this script with -Restart."
        exit 0
    }
    $serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing.OwningProcess)"
    if (-not $serverProcess -or $serverProcess.CommandLine -notmatch '(?i)-m\s+lab\.server(?:\s|$)') {
        throw "The verified port owner is not a lab.server process; refusing to stop it."
    }
    Stop-Process -Id $existing.OwningProcess -ErrorAction Stop
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if (-not (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue)) { break }
        Start-Sleep -Milliseconds 150
    }
    if (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue) {
        throw "The previous server is still using port 8000."
    }
}

$logDirectory = Join-Path $projectRoot "artifacts"
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$stdoutLog = Join-Path $logDirectory "server.stdout.log"
$stderrLog = Join-Path $logDirectory "server.stderr.log"
$venvPython = Join-Path $projectRoot ".venv\Scripts\python.exe"
$pythonPath = if (Test-Path -LiteralPath $venvPython) { $venvPython } else { (Get-Command python -ErrorAction Stop).Source }
# Keep local inference modest on classroom laptops; explicit settings take precedence.
if (-not $env:OMP_NUM_THREADS) { $env:OMP_NUM_THREADS = "2" }
if (-not $env:MKL_NUM_THREADS) { $env:MKL_NUM_THREADS = "2" }

$process = Start-Process -FilePath $pythonPath -ArgumentList "-X", "utf8", "-m", "lab.server" `
    -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog
$launcherStartedAt = $process.StartTime.ToUniversalTime()

$deadline = (Get-Date).AddSeconds(30)
$ready = $false
$serviceProcessId = $null
do {
    $listener = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
        $records = Get-ProcessSnapshot
        if ((Get-LauncherDepth $listener.OwningProcess $records $process.Id $launcherStartedAt) -ge 0) {
            if (Test-ProjectService (Get-ServiceHealth) $listener.OwningProcess) {
                $serviceProcessId = $listener.OwningProcess
                $ready = $true
                break
            }
        }
    }
    Start-Sleep -Milliseconds 250
} while ((Get-Date) -lt $deadline)

if (-not $ready) {
    Stop-LauncherTree $process.Id $launcherStartedAt
    throw "Server did not pass its identity/health check on port 8000. See artifacts/server.stderr.log."
}

Write-Host "Server is healthy: http://127.0.0.1:8000"
Write-Host "Open experiments: http://127.0.0.1:8000/experiments.html"
Write-Host "Process ID: $serviceProcessId"
