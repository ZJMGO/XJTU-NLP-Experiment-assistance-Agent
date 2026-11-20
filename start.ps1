param([switch]$Restart)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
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

$existing = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($existing) {
    if (-not $Restart) {
        Write-Host "Server is already running: http://127.0.0.1:8000"
        Write-Host "After backend code changes, run: powershell -ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`" -Restart"
        exit 0
    }
    $serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing.OwningProcess)"
    if (-not $serverProcess -or $serverProcess.CommandLine -notmatch '(?i)-m\s+lab\.server(?:\s|$)') {
        throw "Port 8000 is occupied by another process; refusing to stop it."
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

Start-Sleep -Milliseconds 900
if (-not (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
    $details = if (Test-Path -LiteralPath $stderrLog) { Get-Content -LiteralPath $stderrLog -Raw } else { "No error log was generated." }
    throw "Server failed to start: $details"
}

Write-Host "Server started: http://127.0.0.1:8000"
Write-Host "Process ID: $($process.Id)"
