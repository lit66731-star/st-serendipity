import assert from 'node:assert';
import {
    IMPORTANCE,
    FADE_DAYS_CLEAR,
    FADE_DAYS_FULL,
    memoryDaysAgo,
    fadeProgress,
    isFuzzy,
    upsertLocation,
    normalizePermanentMemory,
    migrateToPermanentMemory,
} from '../src/permanent-memory.js';

let passed = 0;
function t(name, fn) {
    fn();
    passed++;
    console.log('  ✓ ' + name);
}

console.log('permanent-memory.test.mjs');

// 1. 遗忘进度：清晰区=0，满区=1，中间线性
t('遗忘进度：近 3 天清晰、满 30 天接近全模糊、中间线性', () => {
    assert.strictEqual(fadeProgress(0), 0);
    assert.strictEqual(fadeProgress(FADE_DAYS_CLEAR), 0);
    assert.strictEqual(fadeProgress(FADE_DAYS_FULL), 1);
    const mid = FADE_DAYS_CLEAR + (FADE_DAYS_FULL - FADE_DAYS_CLEAR) / 2;
    assert.ok(fadeProgress(mid) > 0 && fadeProgress(mid) < 1);
    assert.strictEqual(fadeProgress(1000), 1); // 极久远封顶，不越界
});

// 2. isFuzzy：刚开始超过清晰区就 true
t('isFuzzy：刚过清晰区即开始标记模糊', () => {
    assert.strictEqual(isFuzzy(FADE_DAYS_CLEAR), false);
    assert.strictEqual(isFuzzy(FADE_DAYS_CLEAR + 1), true);
});

// 3. memoryDaysAgo：未知 day / 当前日未知 / 未来日 都当 0
t('memoryDaysAgo：未知或越界一律 0，不误判', () => {
    assert.strictEqual(memoryDaysAgo({ day: null }, 5), 0);
    assert.strictEqual(memoryDaysAgo({ day: 3 }, null), 0);
    assert.strictEqual(memoryDaysAgo({ day: 8 }, 5), 0); // 记忆日在未来（异常）当 0
    assert.strictEqual(memoryDaysAgo({ day: 2 }, 5), 3);
});

// 4. 地点叠加：同名合并、异名新建、不改入参
t('地点叠加：同名合并 visits，异名新建', () => {
    const a = [{ id: 'loc-a', name: '清河镇', visits: [{ day: 1 }] }];
    const r1 = upsertLocation(a, { name: '清河镇', day: 2, period: '午后', event: '再访' });
    assert.strictEqual(r1.locations.length, 1);
    assert.strictEqual(r1.locations[0].visits.length, 2);
    assert.strictEqual(r1.id, 'loc-a');
    assert.strictEqual(a[0].visits.length, 1); // 原数组未被改

    const r2 = upsertLocation(a, { name: ' 金陵城 ', day: 3 });
    assert.strictEqual(r2.locations.length, 2);
    assert.strictEqual(r2.locations[1].name, '金陵城'); // 名称去空白
});

// 5. 归一化：缺字段补默认、权重白名单、物品规范化
t('归一化：补默认、权重钳制 S/A/B、物品结构', () => {
    const n = normalizePermanentMemory({ importance: 'X', items: [{ name: '短刀', used: true }, '包袱'] });
    assert.strictEqual(n.importance, 'B'); // 非法权重回落 B
    assert.strictEqual(n.event, '');
    assert.strictEqual(n.clothing, '');
    assert.strictEqual(n.items[0].used, true);
    assert.strictEqual(n.items[1].name, '包袱');
    assert.strictEqual(n.items[1].used, false);
    assert.ok(n.id);
});

// 6. 迁移：短期+长期 → 永久记忆，原文进 event、字段映射、数据不丢
t('迁移：旧短期/长期 → 永久记忆，字段映射、原文保留', () => {
    const memories = [
        { id: 's1', text: '在清河镇吃了碗面', storyDay: 1, storyPeriod: '午后', storyLocation: '清河镇', storyTime: '第1天 午后', importance: 'A', src: 'k1', srcSig: 'sig1', entityRef: '@e1', srcIdx: 3, time: 123 },
    ];
    const longMemories = [
        { id: 'l1', text: '沈昭与你在清河镇初识，结伴而行', storyDay: 5, dayFrom: 1, dayTo: 5, storyLocation: '清河镇', importance: 'S' },
    ];
    const pm = migrateToPermanentMemory({ memories, longMemories });
    assert.strictEqual(pm.length, 2);
    assert.strictEqual(pm[0].event, '在清河镇吃了碗面');
    assert.strictEqual(pm[0].day, 1);
    assert.strictEqual(pm[0].location, '清河镇');
    assert.strictEqual(pm[0].importance, 'A');
    assert.strictEqual(pm[0].tier, 'short');
    assert.strictEqual(pm[0].src, 'k1');
    // 旧字段兼容副本：现有 index.js 渲染/注入/召回/编辑直接读这些键，迁移后必须保留
    assert.strictEqual(pm[0].text, '在清河镇吃了碗面');
    assert.strictEqual(pm[0].storyDay, 1);
    assert.strictEqual(pm[0].storyLocation, '清河镇');
    assert.strictEqual(pm[0].entityRef, '@e1');
    assert.strictEqual(pm[0].srcIdx, 3);
    assert.strictEqual(pm[0].time, 123);
    assert.strictEqual(pm[1].tier, 'long');
    assert.strictEqual(pm[1].dayFrom, 1);
    assert.strictEqual(pm[1].dayTo, 5);
    assert.strictEqual(pm[1].importance, 'S');
});

console.log('全部通过：' + passed + ' 项');
