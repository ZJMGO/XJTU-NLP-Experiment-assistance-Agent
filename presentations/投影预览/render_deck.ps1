$ErrorActionPreference = 'Stop'
$deck = (Get-Item -LiteralPath (Join-Path (Split-Path -Parent $PSScriptRoot) 'NLP_WhyLab_课程大作业展示.pptx')).FullName
$previewDir = Join-Path $PSScriptRoot '.preview'
New-Item -ItemType Directory -Path $previewDir -Force | Out-Null
$app = New-Object -ComObject PowerPoint.Application
try {
    $presentation = $app.Presentations.Open($deck, $true, $false, $false)
    try {
        foreach ($slide in $presentation.Slides) {
            $png = Join-Path $previewDir ('Slide{0}.png' -f $slide.SlideIndex)
            $slide.Export($png, 'PNG', 1600, 900)
        }
        $pdf = Join-Path $PSScriptRoot ([IO.Path]::GetFileNameWithoutExtension($deck) + '.pdf')
        $presentation.SaveAs($pdf, 32)
        Write-Output "Exported $($presentation.Slides.Count) slides: $pdf"
    } finally {
        $presentation.Close()
    }
} finally {
    if ($app.Presentations.Count -eq 0) { $app.Quit() }
}
