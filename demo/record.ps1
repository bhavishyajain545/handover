# Runs one step of the demo video with the demo settings.
#   .\demo\record.ps1 narrate | record | build | all
#   .\demo\record.ps1 record 'issue,rovo'     (only those scenes; quote the list)
#
# Put the URL of the Confluence page published from the app in demo\report-url.txt
# (one line; the file is not committed). Without it the Confluence scene is a pause.
param([string]$Step = "all", [string]$Scenes = "")

$env:PYTHONIOENCODING = "utf-8"
$reportFile = Join-Path $PSScriptRoot "report-url.txt"
if (Test-Path $reportFile) { $env:DEMO_REPORT_URL = (Get-Content $reportFile -TotalCount 1).Trim() }
$env:DEMO_SCENES = $Scenes
python "$PSScriptRoot\make_video.py" $Step
