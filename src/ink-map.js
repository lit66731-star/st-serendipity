// 行迹地图引擎：按剧情地点一点点「长」出一块大陆（海岸线 + 等高线 + 近海波纹），并可贴到线稿地球上。
// 纯计算 + SVG 字符串，不碰酒馆数据；index.js 负责取数据和弹窗。
// 坐标约定：地点放在「世界坐标」（单位≈相邻两地的距离），第一个地点在原点；渲染时再映射到屏幕或球面。

export function hashStr(str) {
    let h = 2166136261;
    const t = String(str);
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

export function rng(seed) {
    let x = (seed >>> 0) || 1;
    return () => {
        x = Math.imul(x ^ (x >>> 15), 2246822507) >>> 0;
        x = Math.imul(x ^ (x >>> 13), 3266489909) >>> 0;
        x = (x ^ (x >>> 16)) >>> 0;
        return x / 4294967296;
    };
}

// 布局：已有地点坐标不动；新地点挂在「它之前最近去过的那个地点」旁边约 1~1.6 个单位处，
// 在多个候选里挑离别人够远、又不离大陆中心太远的位置 → 大陆从第一个地点向外慢慢长，不会散成孤岛。
export function layoutPlaces(locs, order, prev) {
    const placed = [];
    const byName = new Map();
    for (const l of locs) {
        const old = prev && prev.get(l.name);
        if (old && Number.isFinite(old.wx) && Number.isFinite(old.wy)) {
            const q = { id: old.id || null, name: l.name, count: l.count, wx: old.wx, wy: old.wy };
            placed.push(q); byName.set(l.name, q);
            continue;
        }
        let anchor = null;
        const first = order.indexOf(l.name);
        for (let k = first - 1; k >= 0; k--) { const a = byName.get(order[k]); if (a) { anchor = a; break; } }
        if (!anchor && placed.length) anchor = placed[placed.length - 1];
        let pos = { wx: 0, wy: 0 };
        if (anchor) {
            const rnd = rng(hashStr(l.name));
            const cx = placed.reduce((s, q) => s + q.wx, 0) / placed.length;
            const cy = placed.reduce((s, q) => s + q.wy, 0) / placed.length;
            let best = null, bestScore = -Infinity;
            for (let t = 0; t < 40; t++) {
                const ang = rnd() * Math.PI * 2, dist = 1.0 + rnd() * 0.6;
                const x = anchor.wx + Math.cos(ang) * dist, y = anchor.wy + Math.sin(ang) * dist * 0.8;
                let md = Infinity;
                for (const q of placed) md = Math.min(md, Math.hypot(x - q.wx, y - q.wy));
                const score = Math.min(md, 1.4) - 0.12 * Math.hypot(x - cx, y - cy);
                if (score > bestScore) { bestScore = score; best = { wx: x, wy: y }; }
            }
            pos = best;
        }
        const q = { id: null, name: l.name, count: l.count, ...pos };
        placed.push(q); byName.set(l.name, q);
    }
    return placed;
}

// 值噪声 + 分形叠加：给海岸线加上自然的锯齿和半岛
function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const h = (i, j) => {
        let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ seed;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const s = (t) => t * t * (3 - 2 * t);
    const u = s(xf), v = s(yf);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, seed) {
    let f = 0, amp = 0.5, fr = 1, norm = 0;
    for (let o = 0; o < 4; o++) { f += amp * vnoise(x * fr, y * fr, (seed + o * 1013) | 0); norm += amp; amp *= 0.5; fr *= 2.03; }
    return f / norm;
}

// 地势场：每个地点是一座高斯「山」（去得越多越高）；先对坐标做一次噪声扭曲（domain warp），
// 再叠一层大尺度噪声 → 海岸线长出半岛、海湾和离岸小岛，不会是一块圆饼
export const LEVELS = { coast: 0.42, inner: 0.48, ripples: [0.3, 0.19], contours: [0.62, 0.78, 0.94, 1.1] };
const SIGMA2 = 0.78 * 0.78;
export function fieldAt(x, y, pts, seed) {
    const wx = x + 1.5 * (fbm(x * 0.38 + 5.2, y * 0.38 + 1.3, seed ^ 0x5bd1) - 0.5);
    const wy = y + 1.5 * (fbm(x * 0.38 - 3.7, y * 0.38 + 9.1, seed ^ 0x2c9f) - 0.5);
    let f = 0;
    for (const p of pts) {
        const dx = wx - p.wx, dy = wy - p.wy, d2 = dx * dx + dy * dy;
        if (d2 < 8) f += (1 + 0.06 * Math.min(p.count || 1, 8)) * Math.exp(-d2 / (2 * SIGMA2));
    }
    // 地点叠加后做饱和：再密集也不会堆成一整块高原，内陆起伏交给噪声 → 等高线在内陆圈出一座座山丘
    const land = 1 - Math.exp(-1.3 * f);
    // 每个地点脚下再垫一个不受扭曲影响的小土丘：保证地点本身一定在陆地上，不会被噪声冲进海里
    let base = 0;
    for (const p of pts) {
        const dx = x - p.wx, dy = y - p.wy, d2 = dx * dx + dy * dy;
        if (d2 < 1) base = Math.max(base, 0.85 * Math.exp(-d2 / 0.24));
    }
    return 0.92 * land + base + 0.95 * (fbm(x * 0.62, y * 0.62, seed) - 0.5) + 0.28 * (fbm(x * 1.7, y * 1.7, seed ^ 0x77) - 0.5);
}

// 行进方块法：在网格上抽等值线，返回线段 [x1, y1, x2, y2]（世界坐标）
export function isoSegments(v, nx, ny, x0, y0, h, L) {
    const segs = [];
    const t = (p, q) => (q === p ? 0.5 : (L - p) / (q - p));
    for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
            const a = v[j * nx + i], b = v[j * nx + i + 1], c = v[(j + 1) * nx + i + 1], d = v[(j + 1) * nx + i];
            const idx = (a >= L ? 8 : 0) | (b >= L ? 4 : 0) | (c >= L ? 2 : 0) | (d >= L ? 1 : 0);
            if (idx === 0 || idx === 15) continue;
            const x = x0 + i * h, y = y0 + j * h;
            const T = [x + h * t(a, b), y], R = [x + h, y + h * t(b, c)], B = [x + h * t(d, c), y + h], Lf = [x, y + h * t(a, d)];
            const add = (p, q) => segs.push([p[0], p[1], q[0], q[1]]);
            switch (idx) {
                case 1: case 14: add(Lf, B); break;
                case 2: case 13: add(B, R); break;
                case 3: case 12: add(Lf, R); break;
                case 4: case 11: add(T, R); break;
                case 6: case 9: add(T, B); break;
                case 7: case 8: add(Lf, T); break;
                case 5: add(T, R); add(Lf, B); break;
                case 10: add(Lf, T); add(B, R); break;
            }
        }
    }
    return segs;
}

// 在给定世界范围内生成地形线：海岸线、近海波纹、等高线
export function buildTerrain(places, bounds, step, seed) {
    const { x0, y0, x1, y1 } = bounds;
    const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1;
    const v = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = fieldAt(x0 + i * step, y0 + j * step, places, seed);
    const iso = (L) => isoSegments(v, nx, ny, x0, y0, step, L);
    return { coast: iso(LEVELS.coast), inner: iso(LEVELS.inner), ripples: LEVELS.ripples.map(iso), contours: LEVELS.contours.map(iso) };
}

export function placeBounds(places, margin) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of places) { x0 = Math.min(x0, p.wx); y0 = Math.min(y0, p.wy); x1 = Math.max(x1, p.wx); y1 = Math.max(y1, p.wy); }
    if (!places.length) { x0 = y0 = x1 = y1 = 0; }
    return { x0: x0 - margin, y0: y0 - margin, x1: x1 + margin, y1: y1 + margin };
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const segPath = (segs, fx, fy) => {
    let d = '';
    for (const s of segs) d += 'M' + fx(s[0]).toFixed(1) + ' ' + fy(s[1]).toFixed(1) + 'L' + fx(s[2]).toFixed(1) + ' ' + fy(s[3]).toFixed(1);
    return d;
};

// 平面地图：视野随地点增多自动拉远；只有地名一种文字
export function mapSvg({ W, H, places, routeNames, here, seed }) {
    let b = placeBounds(places, 2.4);
    let bw = Math.max(7, b.x1 - b.x0), bh = Math.max(4.4, b.y1 - b.y0);
    const cxw = (b.x0 + b.x1) / 2, cyw = (b.y0 + b.y1) / 2;
    if (bw / bh > W / H) bh = bw * H / W; else bw = bh * W / H; // 保持屏幕比例
    b = { x0: cxw - bw / 2, y0: cyw - bh / 2, x1: cxw + bw / 2, y1: cyw + bh / 2 };
    const sc = W / bw;
    const fx = (x) => (x - b.x0) * sc, fy = (y) => (y - b.y0) * sc;
    const step = Math.min(0.25, Math.max(0.04, 7 / sc));
    const terr = buildTerrain(places, b, step, seed);
    const p = [];
    p.push('<rect class="frame" x=".5" y=".5" width="' + (W - 1) + '" height="' + (H - 1) + '"/>');
    // 经纬十字（每 2 个单位一个小十字，极淡）
    let cross = '';
    for (let gx = Math.ceil(b.x0 / 2) * 2; gx <= b.x1; gx += 2) for (let gy = Math.ceil(b.y0 / 2) * 2; gy <= b.y1; gy += 2) {
        const X = fx(gx), Y = fy(gy);
        cross += 'M' + (X - 3).toFixed(1) + ' ' + Y.toFixed(1) + 'h6M' + X.toFixed(1) + ' ' + (Y - 3).toFixed(1) + 'v6';
    }
    p.push('<path class="grid" d="' + cross + '"/>');
    terr.ripples.forEach((s, i) => p.push('<path class="ripple r' + i + '" d="' + segPath(s, fx, fy) + '"/>'));
    terr.contours.forEach((s, i) => p.push('<path class="contour c' + i + '" d="' + segPath(s, fx, fy) + '"/>'));
    p.push('<path class="inner" d="' + segPath(terr.inner, fx, fy) + '"/>');
    p.push('<path class="coast" d="' + segPath(terr.coast, fx, fy) + '"/>');
    // 行迹：虚线，停在标记外
    const pos = new Map(places.map((q) => [q.name, { x: fx(q.wx), y: fy(q.wy), r: 3.2 + Math.min(q.count || 1, 6) * 0.55 }]));
    const names = routeNames.filter((n, i) => (i === 0 || n !== routeNames[i - 1]) && pos.has(n));
    const drawn = new Set();
    let route = '';
    for (let i = 1; i < names.length; i++) {
        const key = [names[i - 1], names[i]].sort().join('\u0000');
        if (drawn.has(key)) continue;
        drawn.add(key);
        const a = pos.get(names[i - 1]), c = pos.get(names[i]);
        const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
        const ua = (a.r + 5) / d, uc = (c.r + 5) / d;
        if (!d || ua + uc >= 1) continue;
        route += 'M' + (a.x + dx * ua).toFixed(1) + ' ' + (a.y + dy * ua).toFixed(1) + 'L' + (c.x - dx * uc).toFixed(1) + ' ' + (c.y - dy * uc).toFixed(1);
    }
    if (route) p.push('<path class="route" d="' + route + '"/>');
    for (const q of places) {
        const s = pos.get(q.name);
        const isHere = q.name === here;
        p.push('<g class="st-sd__map-loc' + (isHere ? ' is-here' : '') + '" data-place="' + esc(q.name) + '" role="button" tabindex="0">' +
            '<circle class="hit" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + (s.r + 12) + '"/>' +
            (isHere ? '<circle class="pulse" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + (s.r + 6) + '"/>' : '') +
            '<circle class="mk" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + s.r.toFixed(1) + '"/>' +
            '<circle class="mk-dot" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="1"/>' +
            '<text class="st-sd__map-label" x="' + (s.x + s.r + 6).toFixed(1) + '" y="' + (s.y + 4).toFixed(1) + '">' + esc(q.name) + '</text></g>');
    }
    // 指北针（无字）+ 比例尺（无字）
    const nx = W - 26, ny = 30;
    p.push('<g class="deco"><circle cx="' + nx + '" cy="' + ny + '" r="11"/><path d="M' + nx + ' ' + (ny - 9) + 'l3.5 9-3.5 9-3.5-9z"/><path class="grid" d="M' + nx + ' ' + (ny - 16) + 'v4"/></g>');
    p.push('<g class="deco"><path d="M14 ' + (H - 14) + 'h' + Math.round(sc) + 'M14 ' + (H - 18) + 'v8M' + (14 + Math.round(sc)) + ' ' + (H - 18) + 'v8"/></g>');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="st-sd__map-svg" xmlns="http://www.w3.org/2000/svg">' + p.join('') + '</svg>';
}

// 线稿地球：同一块大陆按经纬贴到球面上（正射投影），慢慢自转，可拖动
const DEG = Math.PI / 180;
const LON0 = 105, LAT0 = 32, K = 5; // 世界坐标 1 单位 ≈ 5°，大陆落在东经 105°、北纬 32° 一带
const toLonLat = (x, y) => [LON0 + x * K, LAT0 - y * K];

export function mountGlobe(stage, { places, here, seed, reduce, lite }) {
    const size = Math.max(260, Math.min(520, Math.round(stage.clientWidth || 400)));
    const W = Math.round(stage.clientWidth || size), H = size;
    const R = Math.min(W, H) * 0.42, cx = W / 2, cy = H / 2;
    const terr = buildTerrain(places, placeBounds(places, 3), 0.1, seed);
    const coast = terr.coast.map((s) => [toLonLat(s[0], s[1]), toLonLat(s[2], s[3])]);
    const contour = terr.contours[0].concat(terr.contours[2] || []).map((s) => [toLonLat(s[0], s[1]), toLonLat(s[2], s[3])]);
    const pts = places.map((q) => ({ name: q.name, ll: toLonLat(q.wx, q.wy), here: q.name === here }));
    const mean = pts.length ? pts.reduce((a, q) => [a[0] + q.ll[0], a[1] + q.ll[1]], [0, 0]).map((v) => v / pts.length) : [LON0, LAT0];
    let lam = mean[0] - 25, phi = Math.max(-60, Math.min(60, mean[1] - 8));

    stage.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="st-sd__globe-svg" xmlns="http://www.w3.org/2000/svg">' +
        '<circle class="halo" cx="' + cx + '" cy="' + cy + '" r="' + (R + 7) + '"/><circle class="sphere" cx="' + cx + '" cy="' + cy + '" r="' + R + '"/>' +
        '<path class="grat"/><path class="contour"/><path class="coast"/><g class="marks"></g></svg>';
    const svg = stage.firstChild;
    const elG = svg.querySelector('.grat'), elC = svg.querySelector('.coast'), elT = svg.querySelector('.contour'), elM = svg.querySelector('.marks');

    const proj = (lon, lat) => {
        const l = (lon - lam) * DEG, f = lat * DEG, f0 = phi * DEG;
        const cosc = Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(l);
        if (cosc < 0) return null;
        return [cx + R * Math.cos(f) * Math.sin(l), cy - R * (Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(l))];
    };
    const line = (arr) => {
        let d = '', pen = false;
        for (const [lon, lat] of arr) {
            const q = proj(lon, lat);
            if (!q) { pen = false; continue; }
            d += (pen ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
            pen = true;
        }
        return d;
    };
    const segs = (list) => {
        let d = '';
        for (const [a, b] of list) {
            const p = proj(a[0], a[1]), q = proj(b[0], b[1]);
            if (p && q) d += 'M' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + 'L' + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
        }
        return d;
    };
    const draw = () => {
        let g = '';
        for (let lon = -180; lon < 180; lon += 20) { const a = []; for (let lat = -90; lat <= 90; lat += 4) a.push([lon, lat]); g += line(a); }
        for (let lat = -60; lat <= 60; lat += 20) { const a = []; for (let lon = -180; lon <= 180; lon += 4) a.push([lon, lat]); g += line(a); }
        elG.setAttribute('d', g);
        elC.setAttribute('d', segs(coast));
        elT.setAttribute('d', segs(contour));
        let m = '';
        for (const q of pts) {
            const s = proj(q.ll[0], q.ll[1]);
            if (!s) continue;
            m += (q.here ? '<circle class="pulse" cx="' + s[0].toFixed(1) + '" cy="' + s[1].toFixed(1) + '" r="7"/>' : '') +
                '<circle class="mk" cx="' + s[0].toFixed(1) + '" cy="' + s[1].toFixed(1) + '" r="' + (q.here ? 3 : 2) + '"/>';
        }
        elM.innerHTML = m;
    };

    let dragging = false, last = null, idleUntil = 0, alive = true, tick = 0;
    svg.addEventListener('pointerdown', (e) => { dragging = true; last = [e.clientX, e.clientY]; svg.setPointerCapture && svg.setPointerCapture(e.pointerId); });
    svg.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        lam -= (e.clientX - last[0]) * 0.35;
        phi = Math.max(-80, Math.min(80, phi + (e.clientY - last[1]) * 0.35));
        last = [e.clientX, e.clientY];
        draw();
    });
    const up = () => { dragging = false; idleUntil = performance.now() + 2500; };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);

    draw();
    if (!reduce) {
        const loop = () => {
            if (!alive || !stage.isConnected || !svg.isConnected) return;
            const vis = stage.offsetParent !== null && !document.hidden;
            if (vis && !dragging && performance.now() > idleUntil) {
                tick++;
                if (!lite || tick % 2 === 0) { lam += lite ? 0.12 : 0.06; draw(); }
            }
            if (vis) requestAnimationFrame(loop); else setTimeout(loop, 500);
        };
        requestAnimationFrame(loop);
    }
    return { destroy() { alive = false; } };
}
