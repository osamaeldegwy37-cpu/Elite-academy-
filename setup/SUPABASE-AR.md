# تشغيل الحساب الموحّد على كل الأجهزة (Supabase مجاني) ☁️

بعد الخطوات دي هيبقى عندك:
- **حساب واحد (إيميل + باسورد)** تدخل بيه من الموبايل واللاب وأي جهاز.
- **المهام وبيانات البراند متزامنة**، فأي حاجة تضيفها من الموبايل تظهر على اللاب في نفس اللحظة.
- **حسابات لموظفينك**: إنت اللي بتعملهم، ومحدش يقدر يسجّل لوحده.

الخطة المجانية في Supabase كفاية جداً للاستخدام ده. هتاخد حوالي ١٠ دقايق، واعملها من **اللاب**.

> ملحوظة: أسماء الأزرار في موقع Supabase ممكن تختلف شوية عن المكتوب هنا لو الموقع اتحدّث.

---

## ١) اعمل حساب ومشروع
1. افتح **https://supabase.com/dashboard** ودوس **Continue with GitHub** (بنفس حساب GitHub بتاعك).
2. دوس **New project**:
   - **Name:** `elite-company`
   - **Database Password:** دوس **Generate a password** واحفظه في مكان آمن.
   - **Region:** اختار **Central EU (Frankfurt)**، لأنه الأقرب لمصر.
   - **Plan:** Free
3. دوس **Create new project** واستنى دقيقتين لحد ما يجهز.

## ٢) اعمل الجداول (نسخ ولزق)
1. من القايمة اللي على الشمال دوس **SQL Editor**، وبعدها **New query**.
2. افتح الرابط ده، وحدّد كل الكلام (Ctrl+A)، وانسخه (Ctrl+C):
   **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/claude/charming-thompson-peggsc/setup/supabase.sql**
3. الزقه في SQL Editor ودوس **Run**. لازم تظهر رسالة **Success**.

## ٣) اقفل التسجيل العام (مهم للأمان)
1. من الشمال: **Authentication** ← **Sign In / Providers**.
2. اقفل **Allow new users to sign up** ودوس **Save**.
   كده محدش يقدر يعمل حساب غيرك.

## ٤) اعمل حسابك وحسابات الموظفين
1. **Authentication** ← **Users** ← **Add user** ← **Create new user**.
2. اكتب **الإيميل** و**الباسورد** اللي عايزهم، وعلّم على **Auto Confirm User**، ودوس **Create user**.
3. كرّر الخطوة دي لكل موظف عايز تدّيله دخول.
   (لو موظف نسي الباسورد: من نفس الصفحة افتح حسابه وغيّر الباسورد.)

## ٥) ابعتلي مفتاحين (آمنين)
1. دوس زرار **Connect** اللي فوق (أو **Project Settings** ← **API Keys**).
2. انسخ:
   - **Project URL** وشكله: `https://xxxxxxxx.supabase.co`
   - **Publishable key** وبيبدأ بـ `sb_publishable_` (ولو مش لاقيه، خد الـ **anon public** key)
3. ابعتهملي في الشات، وأنا هحطهم في التطبيق. المفتاحين دول معمولين أصلاً إنهم يبقوا في الصفحة، والحماية جاية من الخطوة ٣ وقواعد الجداول.

> ⚠️ **ما تبعتش أبداً** الـ **secret key** أو **service_role** أو باسورد قاعدة البيانات، لا ليا ولا لأي حد.

### أو حطهم بنفسك
افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/edit/claude/charming-thompson-peggsc/js/config.js** وحط القيمتين بين علامات `''`:
```js
export const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_xxxxxxxx';
```
ودوس **Commit changes**. بعد دقيقتين التطبيق هيبقى أونلاين.

## ٦) جرّب
- افتح التطبيق: **https://osamaeldegwy37-cpu.github.io/Elite-academy-/**
- هتلاقي شاشة **تسجيل الدخول** بالإيميل. ادخل بالحساب اللي عملته في خطوة ٤.
- ضيف مهمة من الموبايل، وهتلاقيها ظهرت على اللاب.
- في صفحة **البراند** ← **حسابي** هتلاقي مكتوب "متزامن أونلاين".

> المهام اللي كنت ضايفها قبل كده على جهاز واحد (الوضع المحلي) مش بتتنقل للأونلاين. الأونلاين بيبدأ فاضي.
