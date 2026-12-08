# Creates a new game repository from this template and makes it ready for one agent to start.
# Usage:  .\tools\new-game.ps1 my-game  [-Exclude "anything by the sea; racers"]  [-Into C:\some\folder]
# Needs: git, and the GitHub CLI (gh) signed in. Works in Windows PowerShell 5.1 and PowerShell 7.
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9._-]+$')][string]$Name,
  [string]$Exclude = 'nothing',
  [string]$Into = ''
)

function Invoke-Step([string]$What, [scriptblock]$Do) {
  Write-Host "== $What"
  & $Do
  if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: $What (exit $LASTEXITCODE)"; exit 1 }
}

$templateDir = Split-Path -Parent $PSScriptRoot
if (-not $Into) { $Into = Split-Path -Parent $templateDir }
$target = Join-Path $Into $Name
if (Test-Path $target) { Write-Host "FAILED: $target already exists"; exit 1 }

$owner = (gh api user --jq .login)
if ($LASTEXITCODE -ne 0 -or -not $owner) { Write-Host 'FAILED: gh is not signed in (run: gh auth login)'; exit 1 }
$template = (git -C $templateDir remote get-url origin) -replace '^.*github\.com[:/]', '' -replace '\.git$', ''
if (-not $template) { Write-Host 'FAILED: this template folder has no GitHub remote named origin'; exit 1 }
Write-Host "Template $template -> new repository $owner/$Name in $target"

# Public, because GitHub Pages on a private repository needs a paid plan.
Invoke-Step 'Create the repository from the template' { gh repo create "$owner/$Name" --template $template --public }

# GitHub fills a templated repository a moment after creating it, so wait for the files.
$ready = $false
foreach ($try in 1..12) {
  Start-Sleep -Seconds 5
  gh api "repos/$owner/$Name/contents/PROMPT.md" --silent 2>$null
  if ($LASTEXITCODE -eq 0) { $ready = $true; break }
  Write-Host "   waiting for GitHub to copy the template ($try/12)"
}
if (-not $ready) { Write-Host 'FAILED: the new repository is still empty after a minute'; exit 1 }

Invoke-Step 'Clone it' { git clone --quiet "https://github.com/$owner/$Name.git" $target }
Invoke-Step 'Switch on GitHub Pages (built by the workflow)' { gh api -X POST "repos/$owner/$Name/pages" -f build_type=workflow --silent }

Write-Host '== Fill in PROMPT.md and remove the template-only files'
$promptPath = Join-Path $target 'PROMPT.md'
$text = [IO.File]::ReadAllText($promptPath)
$text = $text.Replace('{{OWNER}}', $owner).Replace('{{REPO}}', $Name).Replace('{{EXCLUSIONS}}', $Exclude)
[IO.File]::WriteAllText($promptPath, $text, (New-Object Text.UTF8Encoding($false)))
Remove-Item -Recurse -Force (Join-Path $target 'tools')
Remove-Item -Force (Join-Path $target 'README.md')

Invoke-Step 'Stage' { git -C $target add -A }
Invoke-Step 'Commit' { git -C $target commit --quiet -m 'Start: the prompt and setup for this game' }
Invoke-Step 'Push (this starts the first deploy)' { git -C $target push --quiet origin main }

Write-Host ''
Write-Host "Ready: $target"
Write-Host "Page:  https://$owner.github.io/$Name/  (a placeholder until the agent's first deploy)"
Write-Host ''
Write-Host 'Before you start the agent:'
Write-Host '  1. Open Blender with the MCP add-on connected and Poly Haven ticked. Clear the scene by'
Write-Host '     deleting objects; File > New switches the add-on''s libraries off again.'
Write-Host '  2. Read the "Tools on this machine" part of PROMPT.md and delete what you do not have.'
Write-Host "  3. Open Claude Code in $target (auto mode) and say:  Read PROMPT.md and begin."
Write-Host '  Later sessions:  continue'
