<#
.SYNOPSIS
  Publishes ArcadeVerse to GitHub: creates the repository, pushes the code,
  turns on GitHub Pages for the website, and tags a release so the Windows
  installer is built and attached automatically.

.EXAMPLE
  pwsh tools/publish.ps1
  pwsh tools/publish.ps1 -RepoName arcadeverse -Tag v1.0.0
#>

[CmdletBinding()]
param(
  [string]$RepoName = 'arcadeverse',
  [string]$Tag = 'v1.0.0',
  [ValidateSet('public', 'private')]
  [string]$Visibility = 'public'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
Set-Location $repoRoot

function Find-Gh {
  $cmd = Get-Command gh -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe'
  if (Test-Path $fallback) { return $fallback }
  throw "GitHub CLI not found. Install it with:  winget install GitHub.cli"
}

$gh = Find-Gh
Write-Host "Using $gh" -ForegroundColor DarkGray

# --- 1. Authentication -------------------------------------------------------
& $gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "`nYou are not signed in to GitHub. Starting login…" -ForegroundColor Yellow
  Write-Host "Choose: GitHub.com -> HTTPS -> Yes (authenticate git) -> Login with a web browser`n"
  & $gh auth login
  if ($LASTEXITCODE -ne 0) { throw 'GitHub login did not complete.' }
}

$owner = (& $gh api user --jq .login).Trim()
$slug = "$owner/$RepoName"
Write-Host "`nSigned in as $owner" -ForegroundColor Green

# --- 2. Repository -----------------------------------------------------------
& $gh repo view $slug 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Creating $Visibility repository $slug…" -ForegroundColor Cyan
  & $gh repo create $slug "--$Visibility" --source=. --remote=origin --push `
    --description "Thirty original arcade games in one neon cabinet. Free, offline, no accounts."
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the repository.' }
} else {
  Write-Host "Repository $slug already exists — pushing to it." -ForegroundColor Cyan
  if (-not (git remote | Select-String -Quiet '^origin$')) {
    git remote add origin "https://github.com/$slug.git"
  }
  git push -u origin main
}

# --- 3. Repository metadata --------------------------------------------------
& $gh repo edit $slug `
  --homepage "https://$owner.github.io/$RepoName/" `
  --add-topic electron --add-topic games --add-topic arcade `
  --add-topic javascript --add-topic canvas --add-topic windows 2>&1 | Out-Null

# --- 4. GitHub Pages ---------------------------------------------------------
Write-Host 'Enabling GitHub Pages (source: GitHub Actions)…' -ForegroundColor Cyan
$pagesBody = '{"build_type":"workflow"}'
$pagesBody | & $gh api -X POST "repos/$slug/pages" -H 'Accept: application/vnd.github+json' --input - 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  # Already enabled — switch the existing site over to the Actions build type.
  $pagesBody | & $gh api -X PUT "repos/$slug/pages" -H 'Accept: application/vnd.github+json' --input - 2>&1 | Out-Null
}

# --- 5. Release --------------------------------------------------------------
$existing = git tag --list $Tag
if ($existing) {
  Write-Host "Tag $Tag already exists locally — pushing it." -ForegroundColor Cyan
} else {
  git tag -a $Tag -m "ArcadeVerse $Tag"
}
git push origin $Tag

Write-Host "`nDone." -ForegroundColor Green
Write-Host "  Repository : https://github.com/$slug"
Write-Host "  Actions    : https://github.com/$slug/actions"
Write-Host "  Website    : https://$owner.github.io/$RepoName/"
Write-Host "  Releases   : https://github.com/$slug/releases"
Write-Host "`nThe Release workflow is now building the Windows installer (about 5 minutes)."
Write-Host "The website goes live once the Deploy website workflow finishes."
