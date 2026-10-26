$ErrorActionPreference = 'Stop'
$deck = (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.pptx' | Select-Object -First 1).FullName
$previewDir = Join-Path $PSScriptRoot '.preview'
New-Item -ItemType Directory -Path $previewDir -Force | Out-Null
$app = New-Object -ComObject PowerPoint.Application
try {
    $presentation = $app.Presentations.Open($deck, $true, $false, $false)
    try {
        $presentation.Export($previewDir, 'PNG', 1600, 900)
        $presentation.SaveAs((Join-Path $previewDir 'deck.pdf'), 32)
        Write-Output "rendered $($presentation.Slides.Count) slides"
    } finally {
        $presentation.Close()
    }
} finally {
    $app.Quit()
}
