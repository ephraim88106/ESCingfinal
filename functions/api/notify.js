// POST /api/notify — 문의 접수 알림을 서버에서만 텔레그램으로 전송한다.
// 토큰·chat_id는 env.TELEGRAM_TARGETS(JSON 문자열)에서만 읽는다:
//   [{"token":"...","chatId":"...","branchFilter":"삼산"}]   (branchFilter는 선택)
// 일부 접수(사물함·1:1 문의·청소/비품)는 ESC Admin 공지사항에도 등록한다 → ../_lib/escAdminNotice.js
import { json, originAllowed, clientIp, rateLimited, readJson } from '../_lib/http.js';
import { postEscAdminNotice } from '../_lib/escAdminNotice.js';

const LIMITS = { branch: 40, category: 20, seat: 40, phone: 30, content: 1000, time: 20 };

// 접수 화면(kind)·세부 유형(subtype): 공지 등록 판정에만 쓰고 텔레그램 문구에는 넣지 않는다.
const META_LIMITS = { kind: 20, subtype: 60 };

// <,> 제거, 제어문자 제거, 길이 제한 (일반 텍스트)
function plain(value, max) {
    return String(value ?? '')
        .replace(/[<>]/g, '')
        .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
        .trim()
        .slice(0, max);
}

// parse_mode HTML 보호: plain() + & 이스케이프
function clean(value, max) {
    return plain(value, max).replace(/&/g, '&amp;');
}

function loadTargets(env) {
    try {
        const list = JSON.parse(env.TELEGRAM_TARGETS || '[]');
        if (!Array.isArray(list)) return [];
        return list
            .map(t => ({ token: t && (t.token || t.botToken), chatId: t && t.chatId, branchFilter: t && t.branchFilter }))
            .filter(t => typeof t.token === 'string' && /^\d+:[A-Za-z0-9_-]+$/.test(t.token) && t.chatId);
    } catch (e) {
        return [];
    }
}

export async function onRequestPost({ request, env }) {
    if (!originAllowed(request, env)) return json({ ok: false, error: 'forbidden' }, 403);
    if (await rateLimited(env, 'notify', clientIp(request), 5)) return json({ ok: false, error: 'rate_limited' }, 429);

    const body = await readJson(request, 4096);
    if (!body) return json({ ok: false, error: 'bad_request' }, 400);

    const q = {};
    for (const [field, max] of Object.entries(LIMITS)) q[field] = clean(body[field], max);
    if (!q.branch || !q.category || !q.content) return json({ ok: false, error: 'bad_request' }, 400);

    const targets = loadTargets(env);
    if (targets.length === 0) {
        console.error('TELEGRAM_TARGETS is missing or invalid');
        return json({ ok: false, error: 'not_configured' }, 500);
    }

    const text = `<b>🔔 [에브라임 - ${q.category}] 새로운 문의 접수</b>\n\n` +
        `📍 <b>지점:</b> ${q.branch}\n` +
        `👤 <b>카테고리:</b> ${q.category}\n` +
        `💺 <b>좌석/구역:</b> ${q.seat || 'N/A'}\n` +
        `📞 <b>연락처:</b> ${q.phone || '미입력'}\n` +
        `📝 <b>내용:</b> ${q.content}\n` +
        `⏰ <b>시간:</b> ${q.time || '-'}`;

    // 공지 등록은 텔레그램과 따로 돈다. 실패해도 텔레그램 전송·응답에는 영향을 주지 않는다.
    const raw = {};
    for (const [field, max] of Object.entries(LIMITS)) raw[field] = plain(body[field], max);
    const meta = {};
    for (const [field, max] of Object.entries(META_LIMITS)) meta[field] = plain(body[field], max);
    const noticeJob = Promise.allSettled([postEscAdminNotice(env, raw, meta)]);

    const results = await Promise.allSettled(targets
        .filter(t => !t.branchFilter || q.branch.includes(String(t.branchFilter)))
        .map(async t => {
            const res = await fetch(`https://api.telegram.org/bot${t.token}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: t.chatId, text, parse_mode: 'HTML' })
            });
            if (!res.ok) throw new Error('telegram ' + res.status);
        }));

    const sent = results.filter(r => r.status === 'fulfilled').length;
    // 토큰이 URL에 들어 있으므로 오류 객체는 로그에 남기지 않는다.
    if (sent < results.length) console.error(`telegram delivery failed for ${results.length - sent} target(s)`);

    const [notice] = await noticeJob;
    if (notice.status === 'rejected') console.error('esc admin notice failed: ' + (notice.reason && notice.reason.message));

    return json({ ok: sent > 0, sent }, sent > 0 || results.length === 0 ? 200 : 502);
}

export function onRequest() {
    return json({ ok: false, error: 'method_not_allowed' }, 405, { Allow: 'POST' });
}
