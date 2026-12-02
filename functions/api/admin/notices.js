// /api/admin/notices — 공지 목록(GET), 등록(POST {title, content}), 삭제(DELETE {key})
import { json, readJson } from '../../_lib/http.js';
import { rtdb, toSortedList, KEY_PATTERN } from '../../_lib/firebase.js';

export async function onRequestGet({ env }) {
    return json({ ok: true, notices: toSortedList(await rtdb(env, 'notices')) });
}

export async function onRequestPost({ request, env }) {
    const body = await readJson(request, 16384);
    const title = body ? String(body.title || '').trim().slice(0, 200) : '';
    const content = body ? String(body.content || '').trim().slice(0, 5000) : '';
    if (!title || !content) return json({ ok: false, error: 'bad_request' }, 400);
    const now = Date.now();
    const date = new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10); // 한국 시간 기준 날짜
    await rtdb(env, 'notices', { method: 'POST', body: { title, content, date, timestamp: now } });
    return json({ ok: true });
}

export async function onRequestDelete({ request, env }) {
    const body = await readJson(request, 512);
    if (!body || !KEY_PATTERN.test(String(body.key || ''))) return json({ ok: false, error: 'bad_request' }, 400);
    await rtdb(env, 'notices/' + body.key, { method: 'DELETE' });
    return json({ ok: true });
}
