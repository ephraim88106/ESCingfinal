// /api/admin/inquiries — 민원 목록(GET), 조치완료(PATCH {key}), 전체 삭제(DELETE)
import { json, readJson } from '../../_lib/http.js';
import { rtdb, toSortedList, KEY_PATTERN } from '../../_lib/firebase.js';

export async function onRequestGet({ env }) {
    return json({ ok: true, inquiries: toSortedList(await rtdb(env, 'inquiries')) });
}

export async function onRequestPatch({ request, env }) {
    const body = await readJson(request, 512);
    if (!body || !KEY_PATTERN.test(String(body.key || ''))) return json({ ok: false, error: 'bad_request' }, 400);
    await rtdb(env, 'inquiries/' + body.key, { method: 'PATCH', body: { status: 'COMPLETED' } });
    return json({ ok: true });
}

export async function onRequestDelete({ env }) {
    await rtdb(env, 'inquiries', { method: 'DELETE' });
    return json({ ok: true });
}
