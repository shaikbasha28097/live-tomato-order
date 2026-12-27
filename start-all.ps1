# One-click launcher for the entire SwiftCart Hyperlocal Delivery Ecosystem
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Start-ServiceWindow {
    param(
        [string]$Title,
        [int]$Port,
        [string]$WorkDir,
        [string]$Command
    )
    $listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($listening) {
        Write-Host "[ALREADY RUNNING] $Title on http://localhost:$Port" -ForegroundColor Green
        return
    }
    Write-Host "[STARTING] $Title on http://localhost:$Port ..." -ForegroundColor Cyan
    Start-Process powershell.exe -WorkingDirectory $WorkDir -ArgumentList @(
        "-NoExit",
        "-Command",
        "`$Host.UI.RawUI.WindowTitle = '$Title'; $Command"
    )
}

# Find Python (handles Windows Store alias safely)
$Python = "C:\Users\ganes\AppData\Local\Python\pythoncore-3.14-64\python.exe"
if (-not (Test-Path $Python)) {
    $Python = "python"
}

Start-ServiceWindow -Title "SwiftCart Backend API (8000)" -Port 8000 `
    -WorkDir (Join-Path $Root "backend") `
    -Command "& '$Python' -m uvicorn main:app --reload --host 0.0.0.0 --port 8000"

Start-ServiceWindow -Title "SwiftCart Customer (5173)" -Port 5173 `
    -WorkDir (Join-Path $Root "CUSTOMER\FrontEnd") `
    -Command "npm.cmd run dev -- --host"

Start-ServiceWindow -Title "SwiftRide Delivery Partner (5174)" -Port 5174 `
    -WorkDir (Join-Path $Root "Delivery patner\FrontEnd") `
    -Command "npm.cmd run dev -- --host"

Start-ServiceWindow -Title "SwiftSeller Restaurant (5175)" -Port 5175 `
    -WorkDir (Join-Path $Root "Seller\FrontEnd") `
    -Command "npm.cmd run dev -- --host"

Start-ServiceWindow -Title "SwiftControl Admin (5176)" -Port 5176 `
    -WorkDir (Join-Path $Root "ADMIN\FrontEnd") `
    -Command "npm.cmd run dev -- --host"

Start-Sleep -Seconds 3
Write-Host ""
Write-Host "All services launched! Open these links in your browser:" -ForegroundColor Yellow
Write-Host "  Customer App       : http://localhost:5173"
Write-Host "  Delivery Rider App : http://localhost:5174"
Write-Host "  Food Seller App    : http://localhost:5175"
Write-Host "  Admin Console      : http://localhost:5176"
Write-Host "  Backend API Docs   : http://localhost:8000/docs"
Write-Host ""
