// 墨线外壳：面板底层的粒子场（canvas）+ 线框角标（SVG）。纯展示层，不碰任何数据。
// 设计：白纸墨线——粒子是极淡的墨点，近邻连细线；鼠标靠近会让开并牵线；点击按钮炸开一小团粒子。
// 手机端（粗指针 / 窄屏）收着点：粒子少、不牵线、帧率减半、爆点更小。
// 系统开启「减少动态效果」时只画一帧静态粒子，不做任何动画。

const INK = '20,20,20';
const ACCENT = '155,92,85';
const BURST_SELECTOR = 'button, .st-sd__floor-pill, .st-sd__diary-book, .st-sd__map-loc, .st-sd__switch';

export function mountInkFx(root, { version = '' } = {}) {
    if (!root || root.querySelector(':scope > .st-sd__fx')) return null;

    const canvas = document.createElement('canvas');
    canvas.className = 'st-sd__fx';
    canvas.setAttribute('aria-hidden', 'true');
    const frame = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    frame.setAttribute('class', 'st-sd__frame');
    frame.setAttribute('aria-hidden', 'true');
    root.prepend(frame);
    root.prepend(canvas);

    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lite = false;          // 手机端克制模式
    let W = 0, H = 0;
    let pts = [];
    const sparks = [];
    const ptr = { x: 0, y: 0, on: false };
    let tick = 0;

    const visible = () => root.offsetParent !== null || root.getClientRects().length > 0;

    function drawFrame() {
        const m = lite ? 8 : 12, L = lite ? 12 : 18, w = W, h = H;
        const corner = (x, y, dx, dy) => `<path d="M${x} ${y + dy * L}V${y}H${x + dx * L}"/>`;
        let s = `<rect class="soft" x="${m}" y="${m}" width="${Math.max(0, w - m * 2)}" height="${Math.max(0, h - m * 2)}"/>`;
        s += corner(m, m, 1, 1) + corner(w - m, m, -1, 1) + corner(m, h - m, 1, -1) + corner(w - m, h - m, -1, -1);
        if (!lite) {
            for (let y = 80; y < h - 40; y += 40) s += `<path class="soft" d="M${w - m} ${y}h-${y % 200 === 0 ? 8 : 4}"/>`;
            s += `<path d="M${w / 2 - 6} ${m}h12M${w / 2} ${m - 4}v8"/>`;
            s += `<text x="${m + 6}" y="${h - m - 6}">SERENDIPITY · v${version}</text>`;
        }
        frame.setAttribute('viewBox', `0 0 ${w} ${h}`);
        frame.innerHTML = s;
    }

    const makePt = () => ({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.16, vy: (Math.random() - 0.5) * 0.16,
        r: 0.5 + Math.random() * 1.1, a: (lite ? 0.12 : 0.16) + Math.random() * (lite ? 0.22 : 0.34),
    });

    function resize() {
        const r = root.getBoundingClientRect();
        if (!r.width || !r.height) return;
        lite = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || r.width < 700;
        const dpr = Math.min(lite ? 1.5 : 2, window.devicePixelRatio || 1);
        W = r.width; H = r.height;
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const n = lite ? Math.min(28, Math.round(W * H / 16000)) : Math.min(110, Math.round(W * H / 9000));
        pts = Array.from({ length: n }, makePt);
        drawFrame();
        if (reduce) render(false);
    }

    function burst(x, y, accent, big) {
        if (reduce) return;
        const n = lite ? (big ? 14 : 8) : (big ? 34 : 20);
        const speed = lite ? 1.8 : 2.4;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * speed;
            sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, r: 0.6 + Math.random() * 1.2, c: accent ? ACCENT : INK });
        }
    }

    function render(step = true) {
        ctx.clearRect(0, 0, W, H);
        for (const p of pts) {
            if (step) {
                p.x += p.vx; p.y += p.vy;
                if (ptr.on && !lite) {
                    const dx = p.x - ptr.x, dy = p.y - ptr.y, d = Math.hypot(dx, dy) || 1;
                    if (d < 120) { const f = (120 - d) * 0.0035; p.x += dx / d * f; p.y += dy / d * f; }
                }
                if (p.x < -5) p.x = W + 5; else if (p.x > W + 5) p.x = -5;
                if (p.y < -5) p.y = H + 5; else if (p.y > H + 5) p.y = -5;
            }
            ctx.fillStyle = `rgba(${INK},${p.a})`;
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
        }
        const link = lite ? 52 : 64, linkA = lite ? 0.08 : 0.12;
        ctx.lineWidth = 0.6;
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
            const a = pts[i], b = pts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
            if (d < link) {
                ctx.strokeStyle = `rgba(${INK},${(1 - d / link) * linkA})`;
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
        }
        if (ptr.on && !lite) for (const p of pts) {
            const d = Math.hypot(p.x - ptr.x, p.y - ptr.y);
            if (d < 140) {
                ctx.strokeStyle = `rgba(${INK},${(1 - d / 140) * 0.28})`;
                ctx.beginPath(); ctx.moveTo(ptr.x, ptr.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            }
        }
        for (let i = sparks.length - 1; i >= 0; i--) {
            const s = sparks[i];
            s.x += s.vx; s.y += s.vy; s.vx *= 0.93; s.vy *= 0.93; s.life -= 0.022;
            if (s.life <= 0) { sparks.splice(i, 1); continue; }
            ctx.fillStyle = `rgba(${s.c},${s.life * 0.85})`;
            ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
        }
    }

    // 面板隐藏 / 页面切到后台时停帧，只低频轮询是否重新可见
    let wasVisible = false;
    function loop() {
        const vis = visible() && !document.hidden;
        if (vis && !wasVisible) resize();
        wasVisible = vis;
        if (!vis) { setTimeout(loop, 400); return; }
        tick++;
        if (!lite || tick % 2 === 0) render(true); // 手机端 30fps
        requestAnimationFrame(loop);
    }

    const rel = (e) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    root.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const p = rel(e); ptr.x = p.x; ptr.y = p.y; ptr.on = true;
    });
    root.addEventListener('pointerleave', () => { ptr.on = false; });
    root.addEventListener('click', (e) => {
        const t = e.target.closest(BURST_SELECTOR);
        if (!t || !root.contains(t)) return;
        const p = rel(e);
        const accent = t.classList.contains('is-failed');
        const big = t.classList.contains('st-sd__single-summary') || t.classList.contains('is-primary');
        burst(p.x, p.y, accent, big);
    });

    if (window.ResizeObserver) new ResizeObserver(() => { if (visible()) resize(); }).observe(root);
    else window.addEventListener('resize', () => { if (visible()) resize(); });

    if (reduce) { resize(); return { resize }; }
    loop();
    return { resize, burst };
}
