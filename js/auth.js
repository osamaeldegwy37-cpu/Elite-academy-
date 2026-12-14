// قفل التطبيق باسم مستخدم وباسورد خاصين (على الجهاز ده)
// الباسورد مش بيتخزن؛ بيتخزن بصمة PBKDF2 مع ملح عشوائي.
const ACC = 'ai-company:account';
const SES = 'ai-company:session';
const PREFIX = 'ai-company:';
const ITER = 150000;

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const normUser = u => String(u ?? '').trim().toLowerCase();

async function derive(user, pass, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(normUser(user) + '\u0000' + pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256));
}

function readAccount(storage) {
  try { const a = JSON.parse(storage?.getItem(ACC) ?? 'null'); return a && a.salt && a.hash ? a : null; } catch { return null; }
}

export const hasAccount = storage => !!readAccount(storage);

export async function createAccount(storage, user, pass) {
  if (hasAccount(storage) || !normUser(user) || String(pass ?? '').length < 6) return false;
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  storage.setItem(ACC, JSON.stringify({ salt, hash: await derive(user, pass, salt), name: String(user).trim() }));
  return true;
}

export async function verifyLogin(storage, user, pass) {
  const a = readAccount(storage);
  if (!a) return false;
  return (await derive(user, String(pass ?? ''), a.salt)) === a.hash;
}

export const accountName = storage => readAccount(storage)?.name || '';
export const isLoggedIn = storage => storage?.getItem(SES) === '1';
export const setLoggedIn = storage => storage.setItem(SES, '1');
export const logout = storage => storage.removeItem(SES);

export function resetAll(storage) {
  const keys = storage._s ? Object.keys(storage._s) : Object.keys(storage);
  keys.filter(k => k.startsWith(PREFIX)).forEach(k => storage.removeItem(k));
}
