// 开屏动画：白纸墨线风的星盘徽章一笔一笔画出来，粒子汇聚，标题逐字浮现，一句文学引文，发丝进度条走完后散开退场。
// 纯展示层：不碰数据。点任意处 / 「跳过」立即进入；「不再播放」交给调用方永久关闭（onDisable）。

const QUOTES = [
    ['凡是过往，皆为序章。', "What's past is prologue.  — Shakespeare"],
    ['人生如逆旅，我亦是行人。', '— 苏轼《临江仙》'],
    ['浮生若梦，为欢几何。', '— 李白《春夜宴从弟桃花园序》'],
    ['时间是构成我的实质。', 'Time is the substance I am made of.  — Borges'],
];
const STAGES = ['展卷', '校时', '点名', '绘图', '落笔'];

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 罗马数字（1~3999），用来在徽章中心写「第几天」
export function toRoman(n) {
    n = Math.floor(Number(n));
    if (!Number.isFinite(n) || n < 1 || n > 3999) return '';
    const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
    return s;
}

// 星盘徽章（240×240）：外圈虚线环、主圈、24 道刻度、八角罗盘星、内圈、行迹连线、三颗轨道点、中心罗马数字
function emblemSvg(day) {
    const c = 120;
    let ticks = '';
    for (let i = 0; i < 24; i++) {
        const a = (i * 15 - 90) * Math.PI / 180, long = i % 6 === 0;
        const r1 = long ? 82 : 87, r2 = 94;
        ticks += '<path class="t" style="animation-delay:' + (0.35 + i * 0.025).toFixed(3) + 's" d="M' + (c + Math.cos(a) * r1).toFixed(1) + ' ' + (c + Math.sin(a) * r1).toFixed(1) + 'L' + (c + Math.cos(a) * r2).toFixed(1) + ' ' + (c + Math.sin(a) * r2).toFixed(1) + '"/>';
    }
    let star = '';
    for (let i = 0; i < 8; i++) {
        const a = (i * 45 - 90) * Math.PI / 180, r = i % 2 ? 38 : 66;
        const a1 = a - Math.PI / 8, a2 = a + Math.PI / 8;
        star += (i ? 'L' : 'M') + (c + Math.cos(a1) * 22).toFixed(1) + ' ' + (c + Math.sin(a1) * 22).toFixed(1) + 'L' + (c + Math.cos(a) * r).toFixed(1) + ' ' + (c + Math.sin(a) * r).toFixed(1) + 'L' + (c + Math.cos(a2) * 22).toFixed(1) + ' ' + (c + Math.sin(a2) * 22).toFixed(1);
    }
    star += 'Z';
    const pts = [[66, 146], [84, 166], [106, 174], [128, 160], [150, 172], [172, 150]]; // 行迹落在下半圈，避开中心的罗马数字
    const route = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join('');
    const dots = pts.map((p, i) => '<circle class="d" style="animation-delay:' + (1.15 + i * 0.07).toFixed(2) + 's" cx="' + p[0] + '" cy="' + p[1] + '" r="1.8"/>').join('');
    const roman = toRoman(day) || '∞';
    return '<svg class="st-sd__intro-emblem" viewBox="0 0 240 240" aria-hidden="true">'
        + '<g class="spin"><circle class="halo" cx="120" cy="120" r="112"/></g>'
        + '<circle class="ring draw" pathLength="100" cx="120" cy="120" r="100" style="animation-delay:.05s"/>'
        + '<circle class="ring thin draw" pathLength="100" cx="120" cy="120" r="94" style="animation-delay:.2s"/>'
        + ticks
        + '<path class="star draw" pathLength="100" d="' + star + '" style="animation-delay:.55s"/>'
        + '<circle class="ring thin draw" pathLength="100" cx="120" cy="120" r="22" style="animation-delay:.8s"/>'
        + '<path class="route draw" pathLength="100" d="' + route + '" style="animation-delay:1.05s"/>' + dots
        + '<g class="orbit o1"><circle cx="120" cy="20" r="2.4"/></g><g class="orbit o2"><circle cx="120" cy="14" r="1.6"/></g><g class="orbit o3"><circle cx="120" cy="26" r="1.2"/></g>'
        + '<text class="roman" x="120" y="125" text-anchor="middle">' + esc(roman) + '</text>'
        + '</svg>';
}

export function playIntro(root, { name = '', day = null, place = '', version = '', reduce = false, lite = false, onDone, onDisable } = {}) {
    if (!root) return null;
    const old = root.querySelector('.st-sd__intro');
    if (old) old.remove();
    const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
    const title = 'Serendipity'.split('').map((ch, i) => '<span style="animation-delay:' + (0.7 + i * 0.05).toFixed(2) + 's">' + ch + '</span>').join('');
    const story = [name, day != null ? '第 ' + day + ' 天' : '', place].filter(Boolean).map(esc).join('<i></i>');
    const el = document.createElement('div');
    el.className = 'st-sd__intro' + (lite ? ' is-lite' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '开屏动画，点击任意处跳过');
    el.innerHTML = '<canvas class="st-sd__intro-fx"></canvas>'
        + '<div class="st-sd__intro-top"><span>SERENDIPITY</span><i></i><span>N° ' + esc(version) + '</span></div>'
        + '<div class="st-sd__intro-stage">'
        + emblemSvg(day)
        + '<div class="st-sd__intro-title">' + title + '</div>'
        + '<div class="st-sd__intro-sub">剧情连续性 · 长期记忆</div>'
        + '<div class="st-sd__intro-quote"><p>' + esc(q[0]) + '</p><em>' + esc(q[1]) + '</em></div>'
        + (story ? '<div class="st-sd__intro-story">' + story + '</div>' : '')
        + '</div>'
        + '<div class="st-sd__intro-progress"><div class="st-sd__intro-bar"><b></b>' + STAGES.map((_, i) => '<s style="left:' + ((i + 1) * 20) + '%"></s>').join('') + '</div>'
        + '<div class="st-sd__intro-meta"><span class="st-sd__intro-step">' + STAGES[0] + '</span><span class="st-sd__intro-steps">' + STAGES.join(' · ') + '</span><span class="st-sd__intro-pct">000%</span></div></div>'
        + '<div class="st-sd__intro-ctrl"><button type="button" class="st-sd__intro-off">不再播放</button><button type="button" class="st-sd__intro-skip">跳过 ›</button></div>';
    root.appendChild(el);

    const bar = el.querySelector('.st-sd__intro-bar b');
    const pctEl = el.querySelector('.st-sd__intro-pct');
    const stepEl = el.querySelector('.st-sd__intro-step');
    const cv = el.querySelector('.st-sd__intro-fx');
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, ems = { x: 0, y: 0, r: 0 };
    const measure = () => {
        const r = el.getBoundingClientRect();
        const dpr = Math.min(lite ? 1.5 : 2, window.devicePixelRatio || 1);
        W = r.width; H = r.height;
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const e = el.querySelector('.st-sd__intro-emblem').getBoundingClientRect();
        ems = { x: e.left - r.left + e.width / 2, y: e.top - r.top + e.height / 2, r: e.width * 0.47 };
    };
    measure();
    // 粒子：从四周飞来落在徽章外圈上，绕圈缓转；退场时向外散开
    const N = lite ? 36 : 84;
    const parts = Array.from({ length: N }, (_, i) => {
        const ang = (i / N) * Math.PI * 2;
        const far = Math.max(W, H) * (0.6 + Math.random() * 0.5);
        return { a: ang, x: ems.x + Math.cos(ang + Math.random()) * far, y: ems.y + Math.sin(ang + Math.random()) * far, r: 0.6 + Math.random() * 1.1, jit: (Math.random() - 0.5) * 10, delay: Math.random() * 0.5 };
    });

    const DUR = reduce ? 600 : (lite ? 2600 : 3300);
    const t0 = performance.now();
    let done = false, exitAt = 0, raf = 0;
    const ease = (t) => 1 - Math.pow(1 - t, 3);

    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish(); };
    const finish = () => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey);
        exitAt = performance.now();
        el.classList.add('is-out');
        setTimeout(() => { cancelAnimationFrame(raf); el.remove(); if (onDone) onDone(); }, reduce ? 50 : 650);
    };

    const frame = (now) => {
        const t = (now - t0) / 1000;
        // 进度条：0.2s 起走，DUR 时满；阶段文字跟着走
        const p = Math.max(0, Math.min(1, (now - t0 - 200) / (DUR - 400)));
        const pe = ease(p);
        bar.style.width = (pe * 100).toFixed(1) + '%';
        pctEl.textContent = String(Math.round(pe * 100)).padStart(3, '0') + '%';
        stepEl.textContent = STAGES[Math.min(STAGES.length - 1, Math.floor(pe * STAGES.length))];
        // 粒子
        ctx.clearRect(0, 0, W, H);
        const out = done ? Math.min(1, (now - exitAt) / 600) : 0;
        for (const s of parts) {
            const k = ease(Math.max(0, Math.min(1, (t - s.delay) / 1.3)));
            const ang = s.a + t * 0.12;
            const R = ems.r + s.jit + out * Math.max(W, H) * 0.6;
            const tx = ems.x + Math.cos(ang) * R, ty = ems.y + Math.sin(ang) * R;
            const x = s.x + (tx - s.x) * k, y = s.y + (ty - s.y) * k;
            ctx.fillStyle = 'rgba(20,20,20,' + ((0.2 + 0.45 * k) * (1 - out)).toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.283); ctx.fill();
        }
        if (!done && now - t0 >= DUR) finish();
        if (!done || out < 1) raf = requestAnimationFrame(frame);
    };
    if (reduce) { bar.style.width = '100%'; pctEl.textContent = '100%'; setTimeout(finish, DUR); }
    else raf = requestAnimationFrame(frame);

    el.addEventListener('click', (e) => {
        if (e.target.closest('.st-sd__intro-off')) {
            if (onDisable) onDisable();
            finish();
            return;
        }
        finish();
    });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', measure, { once: true });
    return { skip: finish };
}
