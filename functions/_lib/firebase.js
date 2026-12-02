// Firebase RTDB 서버 접근: 서비스 계정(env.FIREBASE_SERVICE_ACCOUNT)으로 OAuth 토큰을 받아 REST 호출.
// 서비스 계정 토큰은 보안 규칙을 우회하므로, 반드시 관리자 세션 검증 뒤에서만 호출한다.

const DEFAULT_DB_URL = 'https://esc-info-92948-default-rtdb.asia-southeast1.firebasedatabase.app';
const SCOPE = 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const enc = new TextEncoder();

let cached = null; // { token, exp }

function b64url(input) {
    const bytes = typeof input === 'string' ? enc.encode(input) : new Uint8Array(input);
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
    const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
}

async function accessToken(env) {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - 60 > now) return cached.token;

    let sa;
    try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); } catch (e) { sa = null; }
    if (!sa || !sa.client_email || !sa.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT not configured');

    const unsigned = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' +
        b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
    const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key),
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));

    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') +
            '&assertion=' + unsigned + '.' + b64url(signature)
    });
    if (!res.ok) throw new Error('google token exchange failed: ' + res.status);
    const data = await res.json();
    cached = { token: data.access_token, exp: now + (data.expires_in || 3600) };
    return cached.token;
}

// path 예: 'inquiries', 'notices/-Nabc'. 실패 시 예외.
export async function rtdb(env, path, { method = 'GET', body } = {}) {
    const base = (env.FIREBASE_DATABASE_URL || DEFAULT_DB_URL).replace(/\/+$/, '');
    const res = await fetch(`${base}/${path}.json`, {
        method,
        headers: { 'Authorization': 'Bearer ' + await accessToken(env), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!res.ok) throw new Error('rtdb ' + method + ' failed: ' + res.status);
    return res.json();
}

export const KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// { key: value } → timestamp 오름차순 배열
export function toSortedList(obj) {
    return Object.entries(obj || {})
        .filter(([, v]) => v && typeof v === 'object')
        .map(([key, v]) => ({ ...v, _key: key }))
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}
