# تسطيب شركة الذكاء الاصطناعي (ويندوز) — مجاني بالكامل
# التشغيل: افتحي PowerShell واكتبي:
#   irm https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup/install.ps1 | iex
$ErrorActionPreference = 'Continue'
$Dir = if ($env:AI_COMPANY_DIR) { $env:AI_COMPANY_DIR } else { Join-Path $HOME 'ai-company' }
$Raw = 'https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup'
$Repos = @('VoltAgent/awesome-design-md','kajisho5/ffmpeg-skill','arjun988/blender-skills','mvanhorn/last30days-skill',
  'obra/superpowers','backnotprop/plannotator','mksglu/context-mode','HKUDS/CLI-Anything')

function Say($m) { Write-Host "`n> $m" -ForegroundColor Green }
function Warn($m) { Write-Host "! $m" -ForegroundColor Yellow }
function Has($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }

Say 'بنتأكد من البرامج الأساسية'
foreach ($p in @(@{c='git';id='Git.Git'}, @{c='node';id='OpenJS.NodeJS.LTS'})) {
  if (-not (Has $p.c)) {
    if (Has 'winget') { Say "بنسطّب $($p.c)"; winget install -e --id $p.id --accept-source-agreements --accept-package-agreements; Refresh-Path }
    else { Warn "$($p.c) مش متسطّب، سطّبيه وشغّلي السكريبت تاني"; return }
  }
}
if (-not (Has 'ffmpeg') -and (Has 'winget')) { Say 'بنسطّب ffmpeg (للمونتير)'; winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements; Refresh-Path }

if ($env:SKIP_GEMINI -ne '1') {
  if (Has 'gemini') { Say 'Gemini CLI موجود ✓' } else { Say 'بنسطّب Gemini CLI (العقل المجاني)'; npm install -g '@google/gemini-cli' }
}

Say "بنجهّز فولدر الشركة: $Dir"
foreach ($d in 'tools','work\output','work\photos','work\research') { New-Item -ItemType Directory -Force -Path (Join-Path $Dir $d) | Out-Null }

Say 'بنجيب الموظفين (8 أدوات؛ المشرف والريموت برامج بتتسطّب من مواقعها)'
foreach ($r in $Repos) {
  $name = $r.Split('/')[1]; $target = Join-Path $Dir "tools\$name"
  if (Test-Path (Join-Path $target '.git')) { Write-Host "  OK $name (بنحدّثه)"; git -C $target pull -q --ff-only }
  else { Write-Host "  <- $name"; git clone -q --depth 1 "https://github.com/$r.git" $target; if ($LASTEXITCODE) { Warn "مقدرناش نجيب $name" } }
}

Say 'بنكتب ملف تعريف الفريق'
$local = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'team-brief.md' } else { '' }
$brief = if ($local -and (Test-Path $local)) { Get-Content $local -Raw -Encoding UTF8 } else { (Invoke-WebRequest "$Raw/team-brief.md" -UseBasicParsing).Content }
foreach ($f in 'GEMINI.md','AGENTS.md','CLAUDE.md') { [IO.File]::WriteAllText((Join-Path $Dir "work\$f"), $brief, [Text.UTF8Encoding]::new($false)) }
$brand = Join-Path $Dir 'work\brand.md'
if (-not (Test-Path $brand)) { [IO.File]::WriteAllText($brand, "# بيانات البراند`n- الاسم:`n- المجال:`n- الجمهور:`n- المنصات:`n- الألوان:`n", [Text.UTF8Encoding]::new($false)) }

Say 'خلصنا 🎉'
Write-Host "الخطوة الجاية:`n  1) cd `"$Dir\work`"`n  2) اكتبي: gemini  (أول مرة هيطلب تسجيل دخول بحساب جوجل - مجاني)`n  3) الزقي أي أمر جاهز من تطبيق 'مكتب الشركة'`nالمشرف (Orca): https://orca.dev  -  الريموت (T3 Code): https://t3.codes/download`nواملي بيانات البراند في: $brand"
