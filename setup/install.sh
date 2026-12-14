#!/usr/bin/env bash
# تسطيب شركة الذكاء الاصطناعي (ماك ولينكس) — مجاني بالكامل
set -euo pipefail

DIR="${AI_COMPANY_DIR:-$HOME/ai-company}"
RAW="https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup"
REPOS=(
  "VoltAgent/awesome-design-md"
  "kajisho5/ffmpeg-skill"
  "arjun988/blender-skills"
  "mvanhorn/last30days-skill"
  "obra/superpowers"
  "backnotprop/plannotator"
  "mksglu/context-mode"
  "HKUDS/CLI-Anything"
)

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }

say "بنتأكد من البرامج الأساسية"
command -v git >/dev/null || { warn "Git مش متسطّب. سطّبيه الأول: https://git-scm.com"; exit 1; }
if ! command -v node >/dev/null; then
  warn "Node.js مش متسطّب. نزّلي نسخة LTS من https://nodejs.org وشغّلي السكريبت تاني."; exit 1
fi

if [ "${SKIP_BRAIN:-0}" != "1" ]; then
  if [ "${AI_BRAIN:-claude}" = "gemini" ]; then
    command -v gemini >/dev/null || npm install -g @google/gemini-cli || warn "جرّبي: sudo npm install -g @google/gemini-cli"
  elif command -v claude >/dev/null; then say "Claude Code موجود ✓"
  else say "بنسطّب Claude Code (العقل؛ بيشتغل باشتراك Claude)"; curl -fsSL https://claude.ai/install.sh | bash || warn "التسطيب فشل. جرّبي: curl -fsSL https://claude.ai/install.sh | bash"
  fi
fi

say "بنجهّز فولدر الشركة: $DIR"
mkdir -p "$DIR/tools" "$DIR/work/output" "$DIR/work/photos" "$DIR/work/research"

say "بنجيب الموظفين (8 أدوات؛ المشرف والريموت برامج بتتسطّب من مواقعها)"
for r in "${REPOS[@]}"; do
  name="${r#*/}"
  if [ -d "$DIR/tools/$name/.git" ]; then echo "  ✓ $name موجود (بنحدّثه)"; git -C "$DIR/tools/$name" pull -q --ff-only || true
  else echo "  ↓ $name"; git clone -q --depth 1 "https://github.com/$r.git" "$DIR/tools/$name" || warn "مقدرناش نجيب $name، كمّلنا الباقي"
  fi
done

say "بنكتب ملف تعريف الفريق"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo .)"
if [ -f "$HERE/team-brief.md" ]; then BRIEF="$(cat "$HERE/team-brief.md")"; else BRIEF="$(curl -fsSL "$RAW/team-brief.md")"; fi
for f in GEMINI.md AGENTS.md CLAUDE.md; do printf '%s\n' "$BRIEF" > "$DIR/work/$f"; done
[ -f "$DIR/work/brand.md" ] || printf '# بيانات البراند\n- الاسم:\n- المجال:\n- الجمهور:\n- المنصات:\n- الألوان:\n' > "$DIR/work/brand.md"

command -v ffmpeg >/dev/null || warn "ffmpeg مش متسطّب (المونتير محتاجه). ماك: brew install ffmpeg — لينكس: sudo apt install ffmpeg"

say "خلصنا 🎉"
cat <<MSG
الخطوة الجاية:
  1) cd "$DIR/work"
  2) اكتبي: claude   (أول مرة سجّلي دخول بحساب Claude بتاعك - Pro أو Max)
  3) الزقي أي أمر جاهز من تطبيق "مكتب الشركة"
المشرف (Orca): https://orca.dev  —  الريموت (T3 Code): https://t3.codes/download وتطبيق الموبايل من المتجر
وكمان املي بيانات البراند في: $DIR/work/brand.md
MSG
