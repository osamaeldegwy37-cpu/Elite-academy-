// إعدادات قاعدة البيانات (Supabase).
// لو الاتنين فاضيين، التطبيق بيشتغل على الجهاز بس (حساب محلي).
// المفتاح ده "publishable" وآمن إنه يبقى في الصفحة. أوعى تحط هنا مفتاح service_role أو secret.
export const SUPABASE_URL = 'https://drwysikocnkvxohlygfd.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_5agv-HIj7OtdSg0Ck4QWig_D8_WMOaw';

// ربط صفحات السوشيال (قيم عامة مش سرية — الأسرار بتتحط في Supabase بس). شوف setup/SOCIAL-AR.md
export const META_APP_ID = '';        // App ID بتاع تطبيق Meta
export const META_CONFIG_ID = '';     // (اختياري) Configuration ID لو تطبيق Meta بيستخدم Facebook Login for Business
export const TIKTOK_CLIENT_KEY = '';  // Client key بتاع تطبيق TikTok
export const SOCIAL_AUTH_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/social-auth` : '';
