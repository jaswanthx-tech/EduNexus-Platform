param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $ProjectRoot "backend"
$PidFile = Join-Path $ProjectRoot ".eduagent.pid"
$LogFile = Join-Path $ProjectRoot ".eduagent.log"
$Url = "http://127.0.0.1:8002/"
$HealthUrl = "http://127.0.0.1:8002/api/health"
$HealthTimeoutSec = 30

function Pause-IfInteractive {
    if ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
        Write-Host ""
        Write-Host "Press any key to close this window..." -ForegroundColor Yellow
        try {
            $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
        } catch {
            Read-Host "Press Enter to close this window" | Out-Null
        }
    }
}

function Fail-Startup {
    param(
        [string]$Message,
        [string]$Details = ""
    )
    Write-Host ""
    Write-Host "ERROR: $Message" -ForegroundColor Red
    if ($Details) {
        Write-Host "--- Startup Error Details ---" -ForegroundColor DarkRed
        Write-Host $Details -ForegroundColor Red
        Write-Host "-----------------------------" -ForegroundColor DarkRed
    }
    Pause-IfInteractive
    exit 1
}

Write-Host "=== EduAgent UHV Development Launcher ===" -ForegroundColor Cyan

if (-not (Test-Path (Join-Path $BackendDir "app\main.py"))) {
    Fail-Startup "Backend entrypoint not found at $BackendDir\app\main.py"
}

if (-not (Test-Path (Join-Path $BackendDir ".env"))) {
    Write-Host "WARNING: backend\.env is missing. Copy backend\.env.example to backend\.env if needed." -ForegroundColor Yellow
}

# Prefer local venv if present, else system python
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
if (Test-Path $VenvPython) {
    $PythonExe = $VenvPython
} else {
    $PythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $PythonCmd) {
        Fail-Startup "Python is not installed or not on PATH."
    }
    $PythonExe = $PythonCmd.Source
}

# Verify core Python dependencies
$DepCheck = & $PythonExe -c "import fastapi, uvicorn, sqlalchemy, pydantic, httpx, multipart; print('OK')" 2>&1
if ($LASTEXITCODE -ne 0) {
    Fail-Startup "Missing Python dependencies. Run: cd `"$BackendDir`"; `"$PythonExe`" -m pip install -r requirements.txt" ($DepCheck | Out-String)
}

# 1. Check if EduAgent UHV is already responding on port 8002
try {
    $resp = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
    if ($resp.status -eq "ok") {
        Write-Host "EduAgent UHV is already running on $Url (reusing existing server)." -ForegroundColor Green
        if (-not $NoBrowser) {
            Start-Process $Url
        }
        exit 0
    }
} catch {
    # Not responding as EduAgent; check if another process is holding port 8002
}

# 2. Check for port conflict without requiring CIM/admin permissions
$tcp = New-Object System.Net.Sockets.TcpClient
try {
    $iar = $tcp.BeginConnect("127.0.0.1", 8002, $null, $null)
    $connected = $iar.AsyncWaitHandle.WaitOne(400, $false)
    if ($connected -and $tcp.Connected) {
        $tcp.EndConnect($iar)
        Fail-Startup "Port 8002 is already in use by another process that is not EduAgent UHV. Free port 8002 and run again."
    }
} catch {
    # Port is free
} finally {
    $tcp.Close()
}

# Clear previous startup log
if (Test-Path $LogFile) {
    Remove-Item -Path $LogFile -Force -ErrorAction SilentlyContinue
}

# 3. Start Uvicorn in a separate persistent terminal window (cmd /k) independently of this launcher
Write-Host "Starting FastAPI backend in a separate persistent window on $Url ..." -ForegroundColor Cyan

$EscapedPython = $PythonExe.Replace("'", "''")
$EscapedLog = $LogFile.Replace("'", "''")
$PsServerCmd = "& { & '$EscapedPython' -m uvicorn app.main:app --host 127.0.0.1 --port 8002 2>&1 | Tee-Object -FilePath '$EscapedLog' }"
$EncodedServerCmd = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($PsServerCmd))
$CmdLine = "title EduAgent UHV Backend && cd /d `"$BackendDir`" && powershell -NoProfile -EncodedCommand $EncodedServerCmd"

try {
    $WindowProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/k", $CmdLine `
        -WorkingDirectory $BackendDir `
        -WindowStyle Normal `
        -PassThru
} catch {
    Fail-Startup "Failed to launch backend terminal window." $_.Exception.Message
}

Set-Content -Path $PidFile -Value $WindowProc.Id -Encoding Ascii

# 4. Poll health endpoint for up to 30 seconds without waiting on the server process to exit
$Ready = $false
$LastError = ""
$Stopwatch = [System.Diagnostics.Stopwatch]::StartNew()

while ($Stopwatch.Elapsed.TotalSeconds -lt $HealthTimeoutSec) {
    try {
        $resp = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
        if ($resp.status -eq "ok") {
            $Ready = $true
            break
        }
    } catch {
        $LastError = $_.Exception.Message
    }

    if ($WindowProc.HasExited) {
        $LastError = "Backend terminal window exited prematurely (exit code $($WindowProc.ExitCode))."
        break
    }

    Start-Sleep -Milliseconds 500
}
$Stopwatch.Stop()

if (-not $Ready) {
    $LogContent = ""
    if (Test-Path $LogFile) {
        $LogContent = (Get-Content -Path $LogFile -Raw -ErrorAction SilentlyContinue)
    }
    $Details = if ($LogContent -and $LogContent.Trim()) { $LogContent.Trim() } else { $LastError }
    Fail-Startup "Backend did not respond at $HealthUrl within $HealthTimeoutSec seconds." $Details
}

Write-Host "EduAgent UHV is running persistently at $Url (Backend Window PID $($WindowProc.Id))." -ForegroundColor Green
if (-not $NoBrowser) {
    Start-Process $Url
}
exit 0
