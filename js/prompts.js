// تعبئة الأوامر الجاهزة ببيانات البراند
const FALLBACK = { brand: 'البراند بتاعي', niche: 'مجالي', audience: 'جمهوري', platform: 'إنستجرام وتيك توك' };
const PROFILE_KEY = 'ai-company:profile';

export function fillPrompt(template, profile) {
  const p = profile || {};
  return String(template).replace(/\{(brand|niche|audience|platform)\}/g, (_, k) => (String(p[k] ?? '').trim() || FALLBACK[k]));
}

export function loadProfile(storage) {
  try { const p = JSON.parse(storage?.getItem(PROFILE_KEY) ?? '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; }
}

export function saveProfile(storage, profile) {
  storage.setItem(PROFILE_KEY, JSON.stringify(profile));
}
