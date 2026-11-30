// 开屏动画工具函数回归测试：直接导入生产代码 src/ink-intro.js
// 运行：node test/ink-intro.test.mjs
import assert from 'node:assert';
import { toRoman } from '../src/ink-intro.js';

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
console.log('ink-intro.test.mjs');

t('罗马数字：常见天数', () => {
    assert.strictEqual(toRoman(1), 'I');
    assert.strictEqual(toRoman(4), 'IV');
    assert.strictEqual(toRoman(12), 'XII');
    assert.strictEqual(toRoman(49), 'XLIX');
    assert.strictEqual(toRoman(365), 'CCCLXV');
    assert.strictEqual(toRoman(2026), 'MMXXVI');
});
t('罗马数字：非法 / 越界返回空串（徽章中心改画 ∞）', () => {
    assert.strictEqual(toRoman(0), '');
    assert.strictEqual(toRoman(-3), '');
    assert.strictEqual(toRoman(null), '');
    assert.strictEqual(toRoman('abc'), '');
    assert.strictEqual(toRoman(4000), '');
});
console.log('全部通过：' + passed + ' 项');
