// 공용 HTTP 유틸 (라우트 아님: onRequest export 없음)

const FIXED_ORIGINS = ['https://escingfinal.pages.dev'];
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.escingfinal\.pages\.dev$/;

export function json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            ...headers
        }
    });
}

// Origin 허용목록: 운영 도메인, Pages 미리보기 도메인, 요청과 같은 출처, env.ALLOWED_ORIGINS(쉼표 구분)
export function originAllowed(request, env) {
    const origin = request.headers.get('Origin');
    if (!origin) return false;
    if (origin === new URL(request.url).origin) return true;
    if (FIXED_ORIGINS.includes(origin) || PREVIEW_ORIGIN.test(origin)) return true;
    const extra = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    return extra.includes(origin);
}

export function clientIp(request) {
    return request.headers.get('CF-Connecting-IP') || 'unknown';
}

// IP당 분당 limit건. env.RATE(KV) 바인딩이 없으면 제한 없이 통과.
export async function rateLimited(env, bucket, ip, limit = 5) {
    if (!env.RATE) return false;
    try {
        const key = `rl:${bucket}:${ip}:${Math.floor(Date.now() / 60000)}`;
        const count = parseInt(await env.RATE.get(key), 10) || 0;
        if (count >= limit) return true;
        await env.RATE.put(key, String(count + 1), { expirationTtl: 120 });
    } catch (e) {
        console.error('rate limit check failed');
    }
    return false;
}

// 본문을 maxBytes 이하의 JSON 객체로 읽는다. 실패 시 null.
export async function readJson(request, maxBytes = 4096) {
    try {
        const text = await request.text();
        if (text.length > maxBytes) return null;
        const data = JSON.parse(text);
        return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
    } catch (e) {
        return null;
    }
}
