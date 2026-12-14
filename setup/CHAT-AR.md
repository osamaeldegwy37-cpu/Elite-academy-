# تشغيل الشات: الفريق يشتغل من الموبايل في أي وقت 💬

بعد الخطوات دي:
- تكتب طلبك في **💬 الشات** من الموبايل، زي "عايز ٣ بوستات وريل لعرض رمضان".
- **المدير** بيقسّم الطلب ويوزّعه على المختصين، وكل واحد ينفذ جزءه.
- الردود والصور والفيديوهات بتوصلك في الشات.
- **اللاب ممكن يكون مقفول**، لأن الشغل بيتعمل على سيرفرات GitHub المجانية باشتراك Claude بتاعك.

كل الخطوات دي بتتعمل **مرة واحدة بس**. الخطوة ٣ بس هي اللي محتاجة اللاب، وبعد كده مش هتحتاجه تاني.

---

## ١) ضيف جداول الشات في Supabase
1. افتح الملف ده، وحدّد كل الكلام (**Ctrl+A**)، وانسخه (**Ctrl+C**):
   **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup/supabase-chat.sql**
2. افتح **https://supabase.com/dashboard/project/_/sql/new**، والزق، ودوس **Run**، ولازم تظهر **Success**.

## ٢) اعمل حساب للفريق الآلي
1. افتح **https://supabase.com/dashboard/project/_/auth/users**، ودوس **Add user**، وبعدها **Create new user**.
2. اكتب:
   - **Email:** `team@elite.app` (أي إيميل، مش لازم يكون حقيقي)
   - **Password:** باسورد قوي، واحفظه عندك
   - علّم على **Auto Confirm User**، ودوس **Create user**.

## ٣) هات مفتاح Claude (على اللاب، مرة واحدة)
1. افتح PowerShell واكتب:
   ```
   claude setup-token
   ```
2. هيفتح المتصفح، وافق بحساب Claude بتاعك.
3. هيظهر في PowerShell مفتاح طويل بيبدأ بـ `sk-ant-oat`. **انسخه**، ودي خطوة ٤.
   (المفتاح ده بيخلّي السيرفر يستخدم اشتراكك. ما تبعتهوش لحد ولا تحطه في الشات.)

## ٤) حط ٣ أسرار في GitHub
افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/settings/secrets/actions/new**، وضيف كل سر لوحده: اكتب الاسم، والزق القيمة، ودوس **Add secret**، وبعدها ارجع لنفس اللينك للسر اللي بعده.

| Name (الاسم بالظبط) | Secret (القيمة) |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | المفتاح اللي بيبدأ بـ `sk-ant-oat` من خطوة ٣ |
| `WORKER_EMAIL` | `team@elite.app` (نفس إيميل خطوة ٢) |
| `WORKER_PASSWORD` | باسورد خطوة ٢ |

الأسرار دي محدش بيشوفها، ولا حتى أنا.

## ٥) جرّب
1. افتح التطبيق من الموبايل: **https://osamaeldegwy37-cpu.github.io/Elite-academy-/**
2. ادخل، وافتح **💬 الشات**، واكتب: `هات ٥ أفكار محتوى للأسبوع ده`
3. خلال **٥ لـ ١٥ دقيقة** الفريق هيبدأ ويرد عليك. (عشان يرد في ثواني بدل كده، شوف خطوة ٦.)
4. تقدر تتابع الشغل من هنا: **https://github.com/osamaeldegwy37-cpu/Elite-academy-/actions**

---

## ٦) (اختياري) رد فوري بدل ٥ دقايق
1. اعمل مفتاح GitHub من **https://github.com/settings/personal-access-tokens/new**:
   - **Token name:** `elite-chat`
   - **Expiration:** 1 year
   - **Repository access:** Only select repositories ← اختار `Elite-academy-`
   - **Permissions** ← **Repository permissions** ← **Contents: Read and write**
   - دوس **Generate token** وانسخه (بيبدأ بـ `github_pat_`).
2. افتح **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup/supabase-instant.sql** وانسخه كله.
3. افتح **https://supabase.com/dashboard/project/_/sql/new** والزقه، **وبعدها** غيّر `PASTE_GITHUB_TOKEN_HERE` في أول سطر بالمفتاح بتاعك، ودوس **Run**.
   المفتاح بيتخزن مشفّر جوه Supabase.

---

## حاجات لازم تعرفها
- **مجاني:** سيرفرات GitHub مجانية للمشاريع العامة، والشغل بيتحسب من اشتراك Claude بتاعك (Max)، ومفيش أي فلوس زيادة.
- **السرعة:** كل طلب بياخد من دقايق لحد نص ساعة حسب حجمه. والطلبات بتتنفذ ورا بعض، مش مع بعض.
- **الخصوصية:** المشروع عام على GitHub، فأي حد يقدر يشوف إن في شغل اتعمل، بس **مش بيشوف طلباتك ولا الردود**، لأن الكلام ده محفوظ في Supabase بس.
- **حدود:** السيرفر مفيهوش Blender ولا GIMP، فشغل الـ 3D وتعديل الصور ببرامج سطح المكتب محتاج اللاب. أما التصميم بـ HTML وصور PNG، والمونتاج بـ ffmpeg، والبحث، والكتابة، كلهم شغالين.
- **لو حاجة وقفت:** افتح صفحة Actions وابعتلي صورة من آخر تشغيل فيه علامة ❌.

---
**الخطوة الجاية:** خلي الفريق يمسك صفحاتك على فيسبوك وانستجرام وتيك توك، من [دليل ربط الصفحات](SOCIAL-AR.md).
