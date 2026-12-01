// /api/admin/* 공통 보호: 유효한 관리자 세션 쿠키 필수, 변경 요청은 Origin 검사
import { json, originAllowed } from '../../_lib/http.js';
import { hasValidSession } from '../../_lib/session.js';

export async function onRequest({ request, env, next }) {
    if (request.method !== 'GET' && !originAllowed(request, env)) return json({ ok: false, error: 'forbidden' }, 403);
    if (!(await hasValidSession(request, env))) return json({ ok: false, error: 'unauthorized' }, 401);
    try {
        return await next();
    } catch (e) {
        console.error('admin api error:', e && e.message);
        return json({ ok: false, error: 'server_error' }, 502);
    }
}
