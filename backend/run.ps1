$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Test-Path '.\.venv\Scripts\python.exe')) {
  Write-Host "[!] .venv introuvable. Crée-le d’abord: python -m venv .venv" -ForegroundColor Yellow
  exit 1
}

.\.venv\Scripts\python.exe app.py
