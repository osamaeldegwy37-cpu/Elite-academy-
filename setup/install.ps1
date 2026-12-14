# AI Company setup for Windows - 100% free
# Run in PowerShell:
#   irm https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup/install.ps1 | iex
# Messages are in English because the Windows PowerShell console cannot show Arabic letters.
$ErrorActionPreference = 'Continue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$Dir = if ($env:AI_COMPANY_DIR) { $env:AI_COMPANY_DIR } else { Join-Path $HOME 'ai-company' }
$Raw = 'https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup'
$Repos = @('VoltAgent/awesome-design-md','kajisho5/ffmpeg-skill','arjun988/blender-skills','mvanhorn/last30days-skill',
  'obra/superpowers','backnotprop/plannotator','mksglu/context-mode','HKUDS/CLI-Anything')
$Tmp = Join-Path $env:TEMP 'ai-company-setup'

function Say($m)  { Write-Host "`n>> $m" -ForegroundColor Green }
function Warn($m) { Write-Host "!! $m" -ForegroundColor Yellow }
function Has($c)  { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  foreach ($p in "$env:ProgramFiles\nodejs", "$env:ProgramFiles\Git\cmd", "$env:APPDATA\npm") { if ((Test-Path $p) -and ($env:Path -notlike "*$p*")) { $env:Path += ";$p" } }
}

function Install-Node {
  if (Has 'winget') { winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements; return }
  Say 'Downloading Node.js LTS from nodejs.org (a Windows permission window may appear: click Yes)'
  $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1
  $arch = if ([Environment]::Is64BitOperatingSystem) { 'x64' } else { 'x86' }
  $msi = Join-Path $Tmp "node-$($lts.version)-$arch.msi"
  Invoke-WebRequest "https://nodejs.org/dist/$($lts.version)/node-$($lts.version)-$arch.msi" -OutFile $msi -UseBasicParsing
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qb" -Verb RunAs -Wait
}

function Install-Git {
  if (Has 'winget') { winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements; return }
  Say 'Downloading Git for Windows (a Windows permission window may appear: click Yes)'
  $rel = Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{ 'User-Agent' = 'ai-company-setup' }
  $pattern = if ([Environment]::Is64BitOperatingSystem) { '^Git-.*-64-bit\.exe$' } else { '^Git-.*-32-bit\.exe$' }
  $asset = $rel.assets | Where-Object { $_.name -match $pattern } | Select-Object -First 1
  $exe = Join-Path $Tmp $asset.name
  Invoke-WebRequest $asset.browser_download_url -OutFile $exe -UseBasicParsing
  Start-Process $exe -ArgumentList '/VERYSILENT /NORESTART /SP-' -Verb RunAs -Wait
}

New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
# Allow npm/claude command scripts for this user (no admin needed)
try { Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force -ErrorAction Stop } catch { }

Say 'Step 1/5: Checking required programs (Node.js, Git)'
if (-not (Has 'node')) { Install-Node; Refresh-Path }
if (-not (Has 'git'))  { Install-Git;  Refresh-Path }
if (-not (Has 'node')) { Warn 'Node.js is still missing. Install it from https://nodejs.org (green LTS button), close PowerShell, open it again and re-run this command.'; return }
if (-not (Has 'git'))  { Warn 'Git is still missing. Install it from https://git-scm.com/download/win , close PowerShell, open it again and re-run this command.'; return }
Write-Host "   Node $(node --version) OK, $(git --version) OK"

Say 'Step 2/5: Installing Claude Code (the AI brain - uses your Claude subscription)'
if ($env:SKIP_BRAIN -eq '1') { Write-Host '   skipped' }
elseif ($env:AI_BRAIN -eq 'gemini') {
  if (Has 'gemini') { Write-Host '   Gemini CLI already installed OK' }
  else { & npm.cmd install -g '@google/gemini-cli'; Refresh-Path }
}
elseif (Has 'claude') { Write-Host '   Claude Code already installed OK' }
else {
  irm https://claude.ai/install.ps1 | iex
  $env:Path += ";$HOME\.local\bin"; Refresh-Path
  if (-not (Has 'claude') -and -not (Test-Path "$HOME\.local\bin\claude.exe")) { Warn 'Claude Code did not install. Close PowerShell, open it again and run:  irm https://claude.ai/install.ps1 | iex' }
}

Say "Step 3/5: Creating company folder: $Dir"
foreach ($d in 'tools','work\output','work\photos','work\research') { New-Item -ItemType Directory -Force -Path (Join-Path $Dir $d) | Out-Null }

Say 'Step 4/5: Downloading the employees (8 tools)'
foreach ($r in $Repos) {
  $name = $r.Split('/')[1]; $target = Join-Path $Dir "tools\$name"
  if (Test-Path (Join-Path $target '.git')) { Write-Host "   OK  $name (updating)"; git -C $target pull -q --ff-only 2>$null }
  else { Write-Host "   ->  $name"; git clone -q --depth 1 "https://github.com/$r.git" $target 2>$null; if ($LASTEXITCODE) { Warn "Could not download $name, continuing" } }
}

Say 'Step 5/5: Writing the team brief'
$local = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'team-brief.md' } else { '' }
if ($local -and (Test-Path $local)) { $brief = [IO.File]::ReadAllText($local, [Text.Encoding]::UTF8) }
else { $brief = [Text.Encoding]::UTF8.GetString((Invoke-WebRequest "$Raw/team-brief.md" -UseBasicParsing).RawContentStream.ToArray()) }
$utf8 = New-Object Text.UTF8Encoding($false)
foreach ($f in 'GEMINI.md','AGENTS.md','CLAUDE.md') { [IO.File]::WriteAllText((Join-Path $Dir "work\$f"), $brief, $utf8) }
$brand = Join-Path $Dir 'work\brand.md'
if (-not (Test-Path $brand)) { [IO.File]::WriteAllText($brand, "# Brand`n- Name:`n- Field:`n- Audience:`n- Platforms:`n- Colors:`n", $utf8) }

if (-not (Has 'ffmpeg')) {
  if (Has 'winget') { Say 'Installing ffmpeg (for the video editor)'; winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements }
  else { Warn 'ffmpeg is not installed (only needed for video editing). Claude can help you install it later.' }
}

Say 'DONE! Next steps:'
Write-Host "   1) Close this window and open PowerShell again"
Write-Host "   2) Type:  cd `"$Dir\work`""
Write-Host "   3) Type:  claude      (first time: log in with your Claude account - Pro or Max)"
Write-Host "   4) Paste any ready prompt from the company app"
Write-Host "   Fill your brand details in: $brand"
