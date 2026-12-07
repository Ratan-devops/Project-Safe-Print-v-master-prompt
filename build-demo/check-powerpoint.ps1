$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$deckPath = Join-Path $taskRoot 'deliverables\Project-Safe-Features.pptx'
$renderPath = Join-Path $PSScriptRoot 'slides'
New-Item -ItemType Directory -Force $renderPath | Out-Null
$powerpoint = New-Object -ComObject PowerPoint.Application
try {
  $presentation = $powerpoint.Presentations.Open($deckPath, $true, $false, $false)
  try {
    Write-Output ('PowerPoint opened ' + $presentation.Slides.Count + ' slides')
    $presentation.Export($renderPath, 'PNG', 1280, 720)
    Write-Output 'Rendered every slide using PowerPoint'
  } finally { $presentation.Close() }
} finally { $powerpoint.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($powerpoint) }
