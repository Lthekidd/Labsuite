[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$source = Join-Path $root "native\LabDisplayHelper\Program.cs"
$outDir = Join-Path $root "bin"
$outExe = Join-Path $outDir "LabDisplayHelper.exe"

if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
  throw "Source file not found: $source"
}

$cscCandidates = @(
  "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
  "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)
$csc = $cscCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $csc) {
  throw ".NET Framework csc.exe was not found on this machine."
}

New-Item -ItemType Directory -Path $outDir -Force | Out-Null

& $csc /nologo /optimize+ /platform:anycpu /target:exe `
  /reference:System.dll `
  /reference:System.Core.dll `
  /reference:System.Drawing.dll `
  /reference:System.Management.dll `
  /reference:System.Web.Extensions.dll `
  /out:$outExe $source

if ($LASTEXITCODE -ne 0) {
  throw "csc.exe compilation failed with exit code $LASTEXITCODE"
}

Write-Output "Built $outExe ($( (Get-Item $outExe).Length ) bytes)"
