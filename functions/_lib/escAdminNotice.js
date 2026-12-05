// ESC Admin(ESCADMIN1) 공지사항 연동 (라우트 아님: onRequest export 없음)
// 손님 접수 중 일부를 ESC Admin이 쓰는 Firestore(notices 컬렉션)에 해당 지점 공지로 등록한다.
// ESC Admin 웹앱과 같은 방식(공개 웹 API 키 + REST)으로 쓴다. 값은 env로 덮어쓸 수 있다:
//   ESCADMIN_FIREBASE_PROJECT_ID, ESCADMIN_FIREBASE_API_KEY
//   ESCADMIN_NOTICE_DISABLED=1 이면 공지 등록을 끈다.

const DEFAULT_PROJECT_ID = 'escadmin-c7655';
// Firebase 웹 API 키는 ESC Admin 프론트에 그대로 공개돼 있는 식별자다(비밀값 아님).
const DEFAULT_API_KEY = 'AIzaSyBYkUHgM9Xk9cwRrinOCJ7RvcYGyJeYapE';

// 이 사이트의 지점 키 → ESCADMIN1 src/data/stores.js 의 매장 id.
// 여기 없는 지점(예: 부평삼산점)은 ESC Admin에 매장이 없으므로 공지를 만들지 않는다.
const BRANCH_TO_STORE_ID = {
    '계양직영점': 'gyeyang',
    '박촌역점': 'bakchon',
    '부천상동점': 'sangdong',
    '부천신중동점': 'sinjungdong',
    '원당점': 'wondang',
    '방화점': 'banghwa',
    '도화점': 'dohwa',
    '검암점': 'geomam',
    '논현점': 'nonhyeon',
    '영종점': 'yeongjong'
};

// 불편 접수 중 공지로 올리는 세부 유형(index.html #complain-type 의 option value)
const CLEANING_SUBTYPES = new Set([
    '[클리닝] 좌석 주변 청소 요청',
    '[클리닝] 화장실/라운지 비품 보충'
]);

export function storeIdForBranch(branch) {
    return BRANCH_TO_STORE_ID[String(branch || '').trim()] || null;
}

// 공지 등록 대상인지 판정한다. 대상이 아니면 null.
//   kind(접수 화면)를 우선으로 보고, 없으면(구버전 프론트·캐시) category로 판정한다.
//   반환: { tag: 제목 말머리, includePhone: 연락처 포함 여부 }
export function classifyNotice({ kind, subtype, category }) {
    const LOCKER = { tag: '사물함', includePhone: true };
    const INQUIRY = { tag: '1:1 문의', includePhone: true };
    const CLEANING = { tag: '청소', includePhone: false };

    if (kind) {
        if (kind === 'locker') return LOCKER;
        if (kind === 'inquiry') return INQUIRY;
        if (kind === 'complain') {
            const isCleaning = subtype ? CLEANING_SUBTYPES.has(subtype) : category === '청소';
            return isCleaning ? CLEANING : null;
        }
        return null; // room(예약문의) 등: 텔레그램만
    }
    if (category === '사물함') return LOCKER;
    if (category === '기타') return INQUIRY;
    if (category === '청소') return CLEANING;
    return null;
}

// ESCADMIN1 Notices.jsx / useNotices 가 쓰는 문서 모양 그대로 만든다.
// q의 값은 꾸미지 않은 일반 텍스트여야 한다(HTML 이스케이프 전).
export function buildNotice(q, rule, storeId, now = Date.now()) {
    const summary = q.content.split(' - ')[0].slice(0, 40);
    const lines = [];
    if (q.seat && q.seat !== 'N/A') lines.push(`좌석/구역: ${q.seat}`);
    if (rule.includePhone) lines.push(`연락처: ${q.phone || '미입력'}`);
    lines.push(`내용: ${q.content}`);
    lines.push(`접수 시각: ${q.time || '-'}`);
    return {
        author: '손님 접수',
        title: `[${rule.tag}] ${summary}`,
        content: lines.join('\n'),
        images: [],
        targetStores: [storeId],
        checkedStores: [],
        pinned: false,
        createdAt: now
    };
}

function toFirestoreValue(v) {
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return { integerValue: String(Math.trunc(v)) };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(toFirestoreValue) } };
    throw new Error('unsupported value');
}

// 접수 1건을 규칙에 따라 공지로 등록한다. 대상이 아니면 { skipped } 를 돌려준다.
// 실패하면 throw 한다 — 호출부에서 텔레그램 전송과 분리(Promise.allSettled)해 처리할 것.
export async function postEscAdminNotice(env, q, meta) {
    if (String(env.ESCADMIN_NOTICE_DISABLED || '') === '1') return { skipped: 'disabled' };
    const rule = classifyNotice({ ...meta, category: q.category });
    if (!rule) return { skipped: 'not_target' };
    const storeId = storeIdForBranch(q.branch);
    if (!storeId) return { skipped: 'unknown_branch' };

    const projectId = env.ESCADMIN_FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
    const apiKey = env.ESCADMIN_FIREBASE_API_KEY || DEFAULT_API_KEY;
    const notice = buildNotice(q, rule, storeId);
    const fields = Object.fromEntries(Object.entries(notice).map(([k, v]) => [k, toFirestoreValue(v)]));

    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
        `/databases/(default)/documents/notices?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
        signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error('firestore ' + res.status);
    return { created: true, storeId };
}
