// 行迹地图引擎回归测试：直接导入生产代码 src/ink-map.js
// 运行：node test/ink-map.test.mjs
import assert from 'node:assert';
import { layoutPlaces, isoSegments, buildTerrain, placeBounds, mapSvg, fieldAt, LEVELS } from '../src/ink-map.js';

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }

console.log('ink-map.test.mjs');

const locs3 = [{ name: '清河镇', count: 3 }, { name: '渡口', count: 1 }, { name: '旧宅', count: 2 }];
const order3 = ['清河镇', '渡口', '清河镇', '旧宅', '清河镇'];

t('第一个地点落在原点，布局可复现（同输入同输出）', () => {
    const a = layoutPlaces(locs3, order3, new Map());
    const b = layoutPlaces(locs3, order3, new Map());
    assert.deepStrictEqual(a[0].wx, 0); assert.deepStrictEqual(a[0].wy, 0);
    assert.deepStrictEqual(a.map(q => [q.wx, q.wy]), b.map(q => [q.wx, q.wy]));
});

t('新地点挂在上一个去过的地点旁边（约 1~1.6 个单位）', () => {
    const a = layoutPlaces(locs3, order3, new Map());
    const d = Math.hypot(a[1].wx - a[0].wx, a[1].wy - a[0].wy);
    assert.ok(d >= 0.79 && d <= 1.61, '渡口离清河镇 ' + d);
});

t('已有地点坐标不动，只给新地点找位置（大陆逐步长出来）', () => {
    const first = layoutPlaces(locs3, order3, new Map());
    const prev = new Map(first.map(q => [q.name, q]));
    const locs4 = locs3.concat([{ name: '山寺', count: 1 }]);
    const next = layoutPlaces(locs4, order3.concat(['山寺']), prev);
    for (let i = 0; i < 3; i++) {
        assert.strictEqual(next[i].wx, first[i].wx);
        assert.strictEqual(next[i].wy, first[i].wy);
    }
    assert.ok(Number.isFinite(next[3].wx) && Number.isFinite(next[3].wy));
});

t('行进方块法：单峰场的等值线围成一圈（线段首尾都在网格内）', () => {
    const n = 21, h = 0.1, x0 = -1, y0 = -1;
    const v = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i * h, y = y0 + j * h; v[j * n + i] = 1 - Math.hypot(x, y); }
    const segs = isoSegments(v, n, n, x0, y0, h, 0.5);
    assert.ok(segs.length > 20);
    for (const s of segs) {
        const r1 = Math.hypot(s[0], s[1]), r2 = Math.hypot(s[2], s[3]);
        assert.ok(Math.abs(r1 - 0.5) < 0.06 && Math.abs(r2 - 0.5) < 0.06, '线段应落在半径 0.5 的圆上');
    }
});

t('任何种子下，地点脚下都是陆地；远海一定是海', () => {
    const locs = [['清河镇', 5], ['渡口', 1], ['旧宅', 2], ['集市', 1], ['山寺', 1], ['金陵城', 3], ['秦淮河', 1]].map(([name, count]) => ({ name, count }));
    const places = layoutPlaces(locs, locs.map(l => l.name), new Map());
    for (let s = 1; s <= 300; s++) {
        for (const p of places) assert.ok(fieldAt(p.wx, p.wy, places, s * 7919) > LEVELS.coast, '种子 ' + s + '：' + p.name + ' 应在陆地上');
        assert.ok(fieldAt(60, 60, places, s * 7919) < LEVELS.coast, '种子 ' + s + '：远海应是海');
    }
});

t('地形与 SVG：有海岸线、地名转义、不含 NaN', () => {
    const places = layoutPlaces([{ name: '<渡口>', count: 1 }].concat(locs3), ['<渡口>'].concat(order3), new Map());
    const terr = buildTerrain(places, placeBounds(places, 2), 0.1, 7);
    assert.ok(terr.coast.length > 0);
    const svg = mapSvg({ W: 640, H: 380, places, routeNames: ['<渡口>'].concat(order3), here: '清河镇', seed: 7 });
    assert.ok(svg.includes('&lt;渡口&gt;') && !svg.includes('<渡口>'));
    assert.ok(!svg.includes('<text'), '地图上不写文字，地名只在弹窗里');
    assert.ok(!/NaN|Infinity/.test(svg));
    assert.ok(svg.includes('class="pulse"'), '当前所在有脉冲圈');
});

console.log('全部通过：' + passed + ' 项');
