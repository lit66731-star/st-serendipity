// ============================================================================
// 永久记忆数据模型（纯逻辑，可离线测试）
// 取代旧「短期记忆 + 长期记忆」两层：
//   - 迁移：旧 短期/长期 → 永久记忆（数据保留不丢，字段尽力映射）
//   - 遗忘曲线：按「剧情天数」计算模糊度（0=清晰，1=完全模糊，但永不删除、仍可向量召回）
//   - 地点叠加：同名地点合并，多次访问堆进 visits
// 衣着 / 物品（是否使用）/ 重大事件 / 纪念日 等字段由后续 AI 抽取阶段填充。
// ============================================================================

// 权重等级：S=绝对不能忘，A=重要，B=普通但也不该忘
export const IMPORTANCE = ['S', 'A', 'B'];

// 遗忘曲线参数（按剧情天数，不按现实时间）
export const FADE_DAYS_CLEAR = 3;  // 近 N 天内完全清晰
export const FADE_DAYS_FULL = 30;  // 超过 N 天后接近完全模糊

// 把值转成「第几天」；null/undefined/空串/NaN 一律当未知(null)，避免 Number(null)===0 被当成第0天
function toDay(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

// 一条记忆距「当前剧情日」多少天；未知/越界一律当 0 天（避免误判成模糊）
export function memoryDaysAgo(mem, currentDay) {
    const d = toDay(mem && mem.day);
    const cur = toDay(currentDay);
    if (d == null || cur == null || cur <= d) return 0;
    return cur - d;
}

// 遗忘进度 0~1：0=清晰，1=完全模糊
export function fadeProgress(daysAgo) {
    const d = Math.max(0, Number(daysAgo) || 0);
    if (d <= FADE_DAYS_CLEAR) return 0;
    return Math.min(1, (d - FADE_DAYS_CLEAR) / (FADE_DAYS_FULL - FADE_DAYS_CLEAR));
}

// 是否需要在注入时加「此段较久远、细节可能模糊」标记（进度 > 0 即开始模糊）
export function isFuzzy(daysAgo) {
    return fadeProgress(daysAgo) > 0;
}

// 同地点叠加：同名地点合并进同一条，多次访问堆进 visits（纯函数，不改入参）
export function upsertLocation(locations, { name, day, period, event }) {
    const clean = String(name || '').trim();
    const list = (Array.isArray(locations) ? locations : []).map(l => ({
        ...l,
        visits: Array.isArray(l.visits) ? l.visits.slice() : [],
    }));
    if (!clean) return { locations: list, id: '' };
    const hit = list.find(l => typeof l.name === 'string' && l.name.trim() === clean);
    if (hit) {
        hit.visits.push({ day, period, event });
        return { locations: list, id: hit.id };
    }
    const id = 'loc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    list.push({ id, name: clean, visits: [{ day, period, event }] });
    return { locations: list, id };
}

// 归一化一条永久记忆记录：缺失字段补默认、权重白名单、物品结构规范化
// 同时带出「旧字段兼容」副本（text/storyDay/storyLocation/storyPeriod/entityRef/srcIdx/time），
// 让 index.js 里既有渲染/注入/召回/对账/编辑代码无需全量改引用点就能直接读永久记忆。
export function normalizePermanentMemory(m) {
    const mem = (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
    const imp = String(mem.importance || 'B').toUpperCase();
    const event = typeof mem.event === 'string' && mem.event ? mem.event
        : (typeof mem.text === 'string' ? mem.text : '');
    const day = toDay(mem.day);
    const location = typeof mem.location === 'string' ? mem.location : '';
    const period = typeof mem.period === 'string' ? mem.period : '';
    const storyTime = typeof mem.storyTime === 'string' ? mem.storyTime : '';
    const createdAt = Number(mem.createdAt) || Number(mem.time) || Date.now();
    return {
        id: typeof mem.id === 'string' && mem.id ? mem.id
            : ('mem-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)),
        day,
        period,
        storyTime,
        location,
        event,
        clothing: typeof mem.clothing === 'string' ? mem.clothing : '',
        items: Array.isArray(mem.items)
            ? mem.items.map(it => ({ name: typeof it.name === 'string' ? it.name : String(it || ''), used: !!it.used }))
            : [],
        isMajorEvent: !!mem.isMajorEvent,
        importance: IMPORTANCE.includes(imp) ? imp : 'B',
        anniversary: (mem.anniversary && typeof mem.anniversary === 'object')
            ? { name: String(mem.anniversary.name || ''), reason: String(mem.anniversary.reason || '') }
            : null,
        tier: mem.tier === 'long' ? 'long' : 'short',
        dayFrom: toDay(mem.dayFrom),
        dayTo: toDay(mem.dayTo),
        createdAt,
        src: typeof mem.src === 'string' ? mem.src : null,
        srcSig: typeof mem.srcSig === 'string' ? mem.srcSig : null,
        // —— 旧字段兼容副本（index.js 现有代码直接读这些键）——
        text: event,
        storyDay: day,
        storyLocation: typeof mem.storyLocation === 'string' ? mem.storyLocation : location,
        storyPeriod: typeof mem.storyPeriod === 'string' ? mem.storyPeriod : period,
        entityRef: typeof mem.entityRef === 'string' ? mem.entityRef : '',
        srcIdx: (mem.srcIdx == null || Number.isNaN(Number(mem.srcIdx))) ? null : Number(mem.srcIdx),
        time: Number(mem.time) || createdAt,
    };
}

// 迁移：旧 短期(memories) + 长期(longMemories) → 永久记忆
// 数据保留不丢：原文进 event、已知字段映射；衣着/物品/纪念日留待后续 AI 抽取补充。
export function migrateToPermanentMemory({ memories = [], longMemories = [] }) {
    const out = [];
    for (const m of (Array.isArray(memories) ? memories : [])) {
        out.push(normalizePermanentMemory({
            ...m,
            event: m.text,
            day: m.storyDay,
            period: m.storyPeriod,
            location: m.storyLocation,
            tier: 'short',
        }));
    }
    for (const m of (Array.isArray(longMemories) ? longMemories : [])) {
        out.push(normalizePermanentMemory({
            ...m,
            event: m.text,
            day: m.storyDay,
            period: m.storyPeriod,
            location: m.storyLocation,
            dayFrom: m.dayFrom,
            dayTo: m.dayTo,
            tier: 'long',
        }));
    }
    return out;
}
