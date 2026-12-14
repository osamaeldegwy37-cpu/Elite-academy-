# ربط صفحاتك: الفريق يمسك فيسبوك وانستجرام وتيك توك 📣

بعد الخطوات دي:
- **تربط صفحاتك من تبويب 📣 صفحاتي** في التطبيق، من الموبايل أو اللاب.
- **تحدد القواعد بنفسك:** المواعيد، وعدد البوستات، والمواضيع، والممنوعات، والكومنتات.
- **الفريق يشتغل لوحده كل ساعتين:** يرد على الكومنتات ويجهّز بوستات صور وكاروسيل. الفيديوهات بيعملها بس لما تطلبها في الشات.
- **أي حاجة خارج قواعدك بتوصلك كارت توافق عليه أو ترفضه**، وزرار **"وقّف الفريق"** بيوقف كل حاجة في ثانية.

كل ده **ببلاش**، والخطوات دي بتتعمل **مرة واحدة**. الشات لازم يكون شغال الأول ([دليل الشات](CHAT-AR.md)).

> **ملحوظة:** شاشات Meta وTikTok بتتغير كل فترة. لو زرار مش في مكانه بالظبط، دوّر على نفس الاسم في الصفحة.

---

## ٠) خلي الموقع يتنشر من الفرع الرئيسي
1. افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/settings/pages**
2. تحت **Branch** اختار **main** والفولدر **/ (root)**، ودوس **Save**.

## ١) ضيف جداول الصفحات في Supabase
1. افتح الملف ده، وحدّد كل الكلام (**Ctrl+A**)، وانسخه:
   **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/main/setup/supabase-social.sql**
2. لو إيميل الفريق الآلي مش `team@elite.app`، غيّره في السطر اللي فيه `'team@elite.app'` (تحت `private.config`) قبل ما تشغّل.
3. افتح **https://supabase.com/dashboard/project/_/sql/new**، والزق، ودوس **Run**، ولازم تظهر **Success**.

## ٢) اعمل "دالة الربط" في Supabase
دي اللي بتستلم الموافقة من فيسبوك وتيك توك وتخزن المفاتيح في مكان آمن.
1. افتح **https://supabase.com/dashboard/project/_/functions**، ودوس **Deploy a new function**، وبعدها **Via Editor**.
2. سمّيها بالظبط: `social-auth`
3. امسح الكود اللي في `index.ts` والزق مكانه الكود ده:
   **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/main/supabase/functions/social-auth/index.ts**
4. ضيف ملف جديد (زرار **+** جنب الملفات) اسمه `logic.js`، والزق فيه:
   **https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/main/supabase/functions/social-auth/logic.js**
5. دوس **Deploy**.
6. من صفحة الدالة، افتح **Details** أو **Settings**، واقفل **Enforce JWT verification** (أو Verify JWT)، ودوس **Save**.
   ده لازم، لأن فيسبوك وتيك توك بيكلموا الدالة من غير تسجيل دخول.

## ٣) حوّل انستجرام لحساب احترافي واربطه بالصفحة
1. من تطبيق انستجرام افتح **الإعدادات**، وبعدها **نوع الحساب والأدوات**، واختار **التحويل لحساب احترافي** (Business أو Creator).
2. اربطه بصفحة الفيسبوك. الطريقة: من **Meta Business Suite** على **https://business.facebook.com/latest/settings/instagram_account** اختار **Connect account**.

## ٤) اعمل تطبيق Meta (لفيسبوك وانستجرام)
1. افتح **https://developers.facebook.com/apps/creation/**، وسجّل دخول بحساب الفيسبوك اللي بيدير الصفحة.
2. اكتب اسم للتطبيق، مثلاً "Elite Office".
3. في **Use cases** اختار **Manage everything on your Page**. ولو موجود، ضيف كمان **Manage messaging & content on Instagram** واختار فيه **API setup with Facebook login**.
4. افتح كل Use case، ودوس **Customize** أو **Permissions**، وضيف الصلاحيات دي:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`, `pages_read_user_content`, `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `business_management`
5. افتح **Facebook Login** (أو **Facebook Login for Business**)، وبعدها **Settings**، وفي **Valid OAuth Redirect URIs** حط بالظبط:
   `https://drwysikocnkvxohlygfd.supabase.co/functions/v1/social-auth/meta`
   - لو الصفحة طلبت منك تعمل **Configuration**، اعمل واحدة فيها الصلاحيات اللي فوق، وانسخ الـ **Configuration ID** (هتحتاجه في الخطوة ٦).
6. افتح **App settings**، وبعدها **Basic**:
   - في **Privacy Policy URL** حط: `https://osamaeldegwy37-cpu.github.io/Elite-academy-/privacy.html`
   - اختار **Category**، واحفظ.
   - انسخ **App ID** و**App Secret** (دوس Show). **الـ Secret ماتبعتوش لحد ولا تحطه في الشات.**
7. من أعلى الصفحة حوّل التطبيق لـ **Live** (أو **Publish**).
   - انت صاحب التطبيق وبتربط صفحاتك انت، فمش محتاج مراجعة من Meta.

## ٥) اعمل تطبيق TikTok
1. افتح **https://developers.tiktok.com/apps/**، وسجّل دخول، ودوس **Connect an app** أو **Create app**.
2. ضيف المنتجات دي: **Login Kit** و**Content Posting API**. في Content Posting شغّل **Upload** بس، مش Direct Post.
3. في **Login Kit**، وتحت **Redirect URI**، حط بالظبط:
   `https://drwysikocnkvxohlygfd.supabase.co/functions/v1/social-auth/tiktok`
4. الصلاحيات (Scopes) اللي محتاجها: `user.info.basic` و`video.upload`.
5. افتح **Sandbox**، واعمل واحد جديد، وضيف حساب التيك توك بتاعك في **Target users**.
6. انسخ **Client key** و**Client secret**. **الـ Secret ماتبعتوش لحد.**
   > الفيديوهات هتوصلك **مسودة** في صندوق تيك توك، وانت اللي بتدوس نشر. النشر المباشر محتاج موافقة تيك توك على التطبيق.

## ٦) حط المفاتيح في أماكنها
**أ) أسرار دالة الربط (Supabase):**
افتح **https://supabase.com/dashboard/project/_/functions/secrets** وضيف كل واحد لوحده:
| الاسم | القيمة |
|---|---|
| `META_APP_ID` | الـ App ID من الخطوة ٤ |
| `META_APP_SECRET` | الـ App Secret من الخطوة ٤ |
| `TIKTOK_CLIENT_KEY` | الـ Client key من الخطوة ٥ |
| `TIKTOK_CLIENT_SECRET` | الـ Client secret من الخطوة ٥ |
| `APP_URL` | `https://osamaeldegwy37-cpu.github.io/Elite-academy-/` |

**ب) أسرار الفريق (GitHub):**
افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/settings/secrets/actions/new** وضيف:
- `TIKTOK_CLIENT_KEY`: نفس الـ Client key
- `TIKTOK_CLIENT_SECRET`: نفس الـ Client secret

**ج) القيم العامة في التطبيق (مش سرية):**
1. افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/edit/main/js/config.js**
2. اكتب القيم بين علامتي `''` في السطور دي:
   ```js
   export const META_APP_ID = 'الـ App ID هنا';
   export const META_CONFIG_ID = '';          // بس لو عملت Configuration في الخطوة ٤
   export const TIKTOK_CLIENT_KEY = 'الـ Client key هنا';
   ```
3. دوس **Commit changes**.
   **أوعى تحط أي Secret في الملف ده.** الملف ده الناس كلها تقدر تشوفه.

## ٧) (مستحسن) التشغيل الفوري
لو عملت التشغيل الفوري قبل كده، شغّل الملف ده تاني بعد الخطوة ١ عشان موافقتك على البوستات تشغّل الفريق على طول:
**https://raw.githubusercontent.com/osamaeldegwy37-cpu/Elite-academy-/main/setup/supabase-instant.sql**
(حط مفتاح GitHub مكان `PASTE_GITHUB_TOKEN_HERE` زي المرة اللي فاتت، أو سيبه زي ما هو لو المفتاح متحط قبل كده.)

## ٨) اربط وجرّب
1. افتح التطبيق، وروح على **📣 صفحاتي**، ودوس **اربط فيسبوك وانستجرام**، ووافق على كل الصفحات والصلاحيات.
2. هترجع للتطبيق وهتلاقي **اتربطت ✓**. بعدها اربط تيك توك بنفس الطريقة.
3. دوس **القواعد** على كل صفحة وظبطها. الفريق بيبدأ على **"يستأذنوني الأول"**، يعني مفيش حاجة هتنزل من غير موافقتك.
4. **أهم تجربة:** اكتب في الشات "انزل بوست تجربة على فيسبوك"، ووافق على الكارت.
   - افتح البوست من **حساب تاني** أو وانت مش مسجّل دخول، واتأكد إنه ظاهر للناس.
   - **لو مش ظاهر، قولّي قبل أي حاجة تانية.**
5. لما تثق في الفريق، غيّر طريقة الشغل لـ **"ينزّلوا لوحدهم"**.

## لو حاجة ما اشتغلتش
- **"الربط فشل: ..."**: الرسالة بتقول السبب. أغلب الوقت بيبقى الـ Redirect URI مش مكتوب بالظبط، أو أسرار الدالة ناقصة.
- **الصفحة مكتوب عليها "الربط اتقطع"**: دوس **اربط تاني**.
- **مفيش حاجة بتنزل**: افتح **https://github.com/osamaeldegwy37-cpu/Elite-academy-/actions** وشوف آخر تشغيلة.
