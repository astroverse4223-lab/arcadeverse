<#
.SYNOPSIS
  Publishes ArcadeVerse to GitHub: creates the repository, pushes the code,
  turns on GitHub Pages for the website, and tags a release so the Windows
  installer is built in CI and attached to it.

.NOTES
  Runs on Windows PowerShell 5.1 and PowerShell 7+.
  Native command stderr is redirected to files rather than merged with 2>&1,
  because 5.1 turns merged native stderr into terminating NativeCommandErrors.

.EXAMPLE
  npm run publish
  powershell -ExecutionPolicy Bypass -File tools/publish.ps1 -RepoName arcadeverse -Tag v1.0.0
#>

[CmdletBinding()]
param(
  [string]$RepoName = 'arcadeverse',
  [string]$Tag = 'v1.0.0',
  [ValidateSet('public', 'private')]
  [string]$Visibility = 'public'
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

$scratch = Join-Path $env:TEMP "arcadeverse-publish-$PID.log"

function Write-Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Write-Note($text) { Write-Host "   $text" -ForegroundColor DarkGray }

<# Run a native command quietly and return $true on exit code 0. #>
function Invoke-Quiet {
  param([string]$Exe, [string[]]$Arguments)
  # Windows PowerShell 5.1 raises a *terminating* NativeCommandError whenever a
  # native command's stderr is redirected while $ErrorActionPreference is Stop.
  # Shadowing the preference inside this function keeps the exit code as the
  # only signal, which is what we actually want.
  $ErrorActionPreference = 'Continue'
  & $Exe @Arguments > $null 2> $scratch
  return ($LASTEXITCODE -eq 0)
}

function Get-LastError {
  if (-not (Test-Path $scratch)) { return '' }
  $text = Get-Content $scratch -Raw -ErrorAction SilentlyContinue
  if ($null -eq $text) { return '' }
  return $text.Trim()
}

function Find-Gh {
  $cmd = Get-Command gh -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    if (-not $base) { continue }
    $candidate = Join-Path $base 'GitHub CLI\gh.exe'
    if (Test-Path $candidate) { return $candidate }
  }
  throw "GitHub CLI not found. Install it with:  winget install GitHub.cli"
}

try {
  $gh = Find-Gh
  Write-Note "GitHub CLI: $gh"

  # --- 1. Authentication ------------------------------------------------------
  Write-Step 'Checking GitHub sign-in'
  if (-not (Invoke-Quiet $gh @('auth', 'status'))) {
    Write-Host '   Not signed in. Opening the GitHub login flow...' -ForegroundColor Yellow
    Write-Host '   Answer: GitHub.com  ->  HTTPS  ->  Yes (authenticate Git)  ->  Login with a web browser'
    Write-Host '   Copy the one-time code it shows you, press Enter, and paste it in the browser.'
    Write-Host ''
    & $gh auth login
    if ($LASTEXITCODE -ne 0) { throw 'GitHub login did not complete.' }
  }

  $owner = (& $gh api user --jq .login)
  if ($LASTEXITCODE -ne 0 -or -not $owner) { throw 'Could not read your GitHub username.' }
  $owner = $owner.Trim()
  $slug = "$owner/$RepoName"
  Write-Host "   Signed in as $owner" -ForegroundColor Green

  # --- 2. Repository ----------------------------------------------------------
  Write-Step "Repository $slug"
  if (Invoke-Quiet $gh @('repo', 'view', $slug, '--json', 'name')) {
    Write-Note 'Already exists - pushing to it.'
    $remotes = (& git remote)
    if ($remotes -notcontains 'origin') {
      & git remote add origin "https://github.com/$slug.git"
    }
    & git push -u origin main
    if ($LASTEXITCODE -ne 0) { throw 'Push failed.' }
  }
  else {
    Write-Note "Creating a new $Visibility repository..."
    & $gh repo create $slug "--$Visibility" --source=. --remote=origin --push `
      --description 'Thirty original arcade games in one neon cabinet. Free, offline, no accounts.'
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the repository.' }
  }

  # --- 3. Metadata ------------------------------------------------------------
  Write-Step 'Setting description, homepage and topics'
  Invoke-Quiet $gh @(
    'repo', 'edit', $slug,
    '--homepage', "https://$owner.github.io/$RepoName/",
    '--add-topic', 'electron', '--add-topic', 'games', '--add-topic', 'arcade',
    '--add-topic', 'javascript', '--add-topic', 'canvas', '--add-topic', 'windows'
  ) | Out-Null

  # --- 4. GitHub Pages --------------------------------------------------------
  Write-Step 'Enabling GitHub Pages (built by Actions)'
  $body = '{"build_type":"workflow"}'
  $bodyFile = Join-Path $env:TEMP "arcadeverse-pages-$PID.json"
  Set-Content -Path $bodyFile -Value $body -Encoding ascii

  $created = Invoke-Quiet $gh @('api', '-X', 'POST', "repos/$slug/pages", '--input', $bodyFile)
  if (-not $created) {
    # Already enabled: switch the existing site to the Actions build type.
    $updated = Invoke-Quiet $gh @('api', '-X', 'PUT', "repos/$slug/pages", '--input', $bodyFile)
    if ($updated) { Write-Note 'Pages was already on - switched it to the Actions build.' }
    else { Write-Host "   Could not enable Pages automatically. Turn it on under Settings -> Pages -> Source: GitHub Actions." -ForegroundColor Yellow }
  }
  Remove-Item $bodyFile -ErrorAction SilentlyContinue

  # --- 5. Release -------------------------------------------------------------
  Write-Step "Tagging $Tag to trigger the release build"
  $existing = & git tag --list $Tag
  if (-not $existing) {
    & git tag -a $Tag -m "ArcadeVerse $Tag"
    if ($LASTEXITCODE -ne 0) { throw "Could not create tag $Tag." }
  }
  else { Write-Note "Tag $Tag already exists locally - pushing it." }

  & git push origin $Tag
  if ($LASTEXITCODE -ne 0) { throw "Could not push tag $Tag." }

  # --- Done -------------------------------------------------------------------
  Write-Host "`nPublished." -ForegroundColor Green
  Write-Host "  Repository  https://github.com/$slug"
  Write-Host "  Actions     https://github.com/$slug/actions"
  Write-Host "  Website     https://$owner.github.io/$RepoName/"
  Write-Host "  Releases    https://github.com/$slug/releases"
  Write-Host ''
  Write-Host '  The release workflow is building the Windows installer now (~5 minutes).'
  Write-Host '  The website goes live once the "Deploy website" workflow finishes.'
  Write-Host ''
  Write-Host '  Future releases:  git tag v1.1.0  &&  git push origin v1.1.0'
}
catch {
  Write-Host "`nFailed: $($_.Exception.Message)" -ForegroundColor Red
  $detail = Get-LastError
  if ($detail) { Write-Host $detail -ForegroundColor DarkRed }
  exit 1
}
finally {
  Remove-Item $scratch -ErrorAction SilentlyContinue
}
