# requires -Version 5.1
<#
  ai-devel-lab — wrapper Windows per il CLI.bash (Git Bash o WSL).
  Uso:  ai-devel-lab.ps1 [argomenti]
        ai-devel-lab.cmd [argomenti]
  Viene trovato il bash di Git for Windows, altrimenti si usa WSL.
#>
[CmdletBinding()]
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]] $MainArgs
)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'ai-devel-lab'

function Find-Bash {
  $candidates = @(
    'C:\Program Files\Git\bin\bash.exe',
    'C:\Program Files\Git\usr\bin\bash.exe',
    "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe",
    'C:\Program Files (x86)\Git\bin\bash.exe'
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  $cmd = Get-Command bash -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

$bash = Find-Bash
if ($bash) {
  & $bash $script @MainArgs
  exit $LASTEXITCODE
}

if (Get-Command wsl -ErrorAction SilentlyContinue) {
  $wslScript = (& wsl -e wslpath -a "$script" 2>$null)
  if ($LASTEXITCODE -eq 0 -and $wslScript) {
    & wsl -e bash $wslScript @MainArgs
    exit $LASTEXITCODE
  }
}

Write-Host "ai-devel-lab: serve bash per eseguire il CLI." -ForegroundColor Yellow
Write-Host "Installa Git for Windows (include Git Bash) oppure abilita WSL:"
Write-Host "  https://git-scm.com/download/win"
Write-Host "  https://learn.microsoft.com/windows/wsl/install"
exit 1
