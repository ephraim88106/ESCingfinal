// 관리자 세션: HMAC 서명 쿠키 (HttpOnly, 서버에서만 검증)

const COOKIE = 'esc_admin';
const MAX_AGE = 60 * 60 * 8; // 8시간
const enc = new TextEncoder();

function b64url(buf) {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret, message) {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

function equalBytes(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}

export function sessionConfigured(env) {
    return typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length > 0 &&
        typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 16;
}

// 길이·내용이 드러나지 않도록 HMAC 결과끼리 비교
export async function passwordMatches(env, candidate) {
    const [a, b] = await Promise.all([
        hmac(env.SESSION_SECRET, 'pw:' + String(candidate)),
        hmac(env.SESSION_SECRET, 'pw:' + env.ADMIN_PASSWORD)
    ]);
    return equalBytes(a, b);
}

export async function createSessionCookie(env) {
    const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
    const sig = b64url(await hmac(env.SESSION_SECRET, 'admin.' + exp));
    return `${COOKIE}=${exp}.${sig}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`;
}

export function clearSessionCookie() {
    return `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export async function hasValidSession(request, env) {
    if (!sessionConfigured(env)) return false;
    const match = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=(\\d{1,12})\\.([A-Za-z0-9_-]{20,64})(?:;|$)'));
    if (!match) return false;
    const exp = Number(match[1]);
    if (!(exp > Date.now() / 1000)) return false;
    const expected = b64url(await hmac(env.SESSION_SECRET, 'admin.' + exp));
    return equalBytes(enc.encode(expected), enc.encode(match[2]));
}
