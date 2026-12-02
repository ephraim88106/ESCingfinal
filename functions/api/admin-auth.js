// /api/admin-auth — 관리자 로그인(POST), 세션 확인(GET), 로그아웃(DELETE)
// 비밀번호는 env.ADMIN_PASSWORD, 세션 서명 키는 env.SESSION_SECRET 에서만 읽는다.
import { json, originAllowed, clientIp, rateLimited, readJson } from '../_lib/http.js';
import { sessionConfigured, passwordMatches, createSessionCookie, clearSessionCookie, hasValidSession } from '../_lib/session.js';

export async function onRequestGet({ request, env }) {
    return json({ authenticated: await hasValidSession(request, env) });
}

export async function onRequestPost({ request, env }) {
    if (!originAllowed(request, env)) return json({ ok: false, error: 'forbidden' }, 403);
    if (!sessionConfigured(env)) return json({ ok: false, error: 'not_configured' }, 500);
    if (await rateLimited(env, 'login', clientIp(request), 5)) return json({ ok: false, error: 'rate_limited' }, 429);

    const body = await readJson(request, 1024);
    const password = body && typeof body.password === 'string' ? body.password : '';
    if (!password || !(await passwordMatches(env, password))) return json({ ok: false, error: 'invalid_password' }, 401);

    return json({ ok: true }, 200, { 'Set-Cookie': await createSessionCookie(env) });
}

export async function onRequestDelete({ request, env }) {
    if (!originAllowed(request, env)) return json({ ok: false, error: 'forbidden' }, 403);
    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
}
