/* FEYStruc — modo Hidrología: precipitación media sobre una cuenca.
   Estaciones con coordenadas y lluvia registrada (se agregan con clic o en la tabla) y contorno de la cuenca (dibujado,
   escrito por coordenadas o traído de «Cuenca en planta»). Métodos: media aritmética (estaciones dentro de la cuenca),
   polígonos de Thiessen (recortados a la cuenca) e isoyetas (interpolación lineal sobre la red de triángulos que une las estaciones).
   También se pueden escribir directamente las áreas de Thiessen o las áreas entre isoyetas medidas en un mapa. */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  const CU = { SI: [['km', 'km'], ['m', 'm']], US: [['mi', 'mi'], ['pie', 'pie']] };
  const defaults = () => ({ u: 'SI', src: 'coords', cu: 'km', view: 'thiessen', tool: 'move', basin: [], stations: [], thT: [], isoT: [], step: null, inAll: false });
  const model = () => H.model('precip', defaults);
  // figura 3.4.3: contorno y pluviómetros medidos sobre la figura (px) y escalados para que el área sea 9.14
  function figData() {
    const B = [[232, 1000], [255, 1003], [268, 1012], [262, 1030], [268, 1045], [290, 1050], [322, 1047], [345, 1033], [365, 1040], [380, 1055], [410, 1055], [413, 1090], [428, 1110], [430, 1150], [428, 1185], [410, 1205], [392, 1225], [375, 1262], [345, 1272], [340, 1300], [342, 1335], [372, 1362], [365, 1395], [345, 1410], [322, 1425], [318, 1445], [290, 1455], [262, 1448], [245, 1430], [210, 1408], [180, 1392], [165, 1360], [160, 1330], [148, 1305], [150, 1270], [158, 1240], [150, 1210], [155, 1185], [140, 1165], [130, 1150], [120, 1130], [135, 1100], [140, 1075], [160, 1068], [185, 1055], [205, 1045], [215, 1020], [230, 1005]];
    const S = [['P1', 445, 915, 10], ['P2', 295, 1215, 20], ['P3', 315, 1385, 30], ['P4', 195, 1355, 40], ['P5', 152, 1123, 50]];
    const A = H.area(B), s = Math.sqrt(9.14 / A), X = px => Math.round((px - 120) * s * 1000) / 1000, Y = py => Math.round((1460 - py) * s * 1000) / 1000;
    return { basin: B.map(p => [X(p[0]), Y(p[1])]), stations: S.map(([name, x, y, P]) => ({ name, x: X(x), y: Y(y), P })) };
  }
  const EXAMPLES = [
    { name: 'Figura 3.4.3: media aritmética, Thiessen e isoyetas con las áreas medidas en el mapa (5 pluviómetros, 9.14 km²)', data: () => ({ u: 'SI', src: 'table', view: 'thiessen',
      stations: [{ name: 'P1', x: null, y: null, P: 10, out: true }, { name: 'P2', x: null, y: null, P: 20 }, { name: 'P3', x: null, y: null, P: 30 }, { name: 'P4', x: null, y: null, P: 40 }, { name: 'P5', x: null, y: null, P: 50 }],
      thT: [{ name: 'P1', P: 10, A: 0.22 }, { name: 'P2', P: 20, A: 4.02 }, { name: 'P3', P: 30, A: 1.35 }, { name: 'P4', P: 40, A: 1.60 }, { name: 'P5', P: 50, A: 1.95 }],
      isoT: [{ name: '< 10 (estimado)', P: 5, A: 0.88 }, { name: '10 – 20', P: 15, A: 1.59 }, { name: '20 – 30', P: 25, A: 2.24 }, { name: '30 – 40', P: 35, A: 3.01 }, { name: '40 – 50', P: 45, A: 1.22 }, { name: '> 50 (estimado)', P: 53, A: 0.20 }] }) },
    { name: 'Figura 3.4.3 con coordenadas: cuenca y pluviómetros ubicados sobre el plano (las áreas salen de la geometría)', data: () => Object.assign({ u: 'SI', src: 'coords', cu: 'km', view: 'thiessen', step: 10 }, figData()) },
  ];

  /* ---------- cálculo ---------- */
  function run() {
    const z = model(), out = { z, errors: [], warn: [] };
    if (z.src === 'table') {
      const st = z.stations.filter(s => ok(s.P) && !s.out);
      out.arit = st.length ? { list: st, P: st.reduce((a, s) => a + s.P, 0) / st.length } : null;
      const th = z.thT.filter(r => ok(r.P) && ok(r.A));
      if (th.length) { const A = th.reduce((a, r) => a + r.A, 0); out.th = { rows: th.map(r => ({ name: r.name, P: r.P, A: r.A, PA: r.P * r.A, w: r.A / A })), A, P: th.reduce((a, r) => a + r.P * r.A, 0) / A }; }
      const iso = z.isoT.filter(r => ok(r.P) && ok(r.A));
      if (iso.length) { const A = iso.reduce((a, r) => a + r.A, 0); out.iso = { rows: iso.map(r => ({ name: r.name, P: r.P, A: r.A, PA: r.P * r.A })), A, P: iso.reduce((a, r) => a + r.P * r.A, 0) / A }; }
      if (!out.arit && !out.th && !out.iso) { out.errors.push('Escribe la lluvia de las estaciones y, para Thiessen o isoyetas, el área que le corresponde a cada una.'); out.incomplete = true; }
      return out;
    }
    const st = z.stations.filter(s => ok(s.x) && ok(s.y) && ok(s.P));
    const B = z.basin.filter(p => ok(p[0]) && ok(p[1]));
    if (B.length < 3) { out.errors.push('Dibuja el contorno de la cuenca (herramienta «Cuenca») o escribe sus vértices.'); out.incomplete = true; }
    if (!st.length) { out.errors.push('Agrega al menos una estación con su lluvia.'); out.incomplete = true; }
    if (out.errors.length) return out;
    const A = H.area(B);
    out.A = A; out.B = B; out.st = st;
    const inside = st.filter(s => H.inside([s.x, s.y], B));
    const ar = z.inAll ? st : inside;
    out.arit = ar.length ? { list: ar, P: ar.reduce((a, s) => a + s.P, 0) / ar.length } : null;
    if (!inside.length) out.warn.push('Ninguna estación queda dentro de la cuenca: la media aritmética usa todas.');
    if (!out.arit) out.arit = { list: st, P: st.reduce((a, s) => a + s.P, 0) / st.length };
    // Thiessen
    const cells = H.thiessen(st, B);
    const rows = st.map((s, i) => ({ name: s.name, P: s.P, A: cells[i].length ? H.area(cells[i]) : 0, cell: cells[i], s })).map(r => Object.assign(r, { PA: r.P * r.A, w: r.A / A }));
    out.th = { rows, A, P: rows.reduce((a, r) => a + r.PA, 0) / A };
    // isoyetas: interpolación lineal sobre la red de triángulos que une las estaciones (como se trazan a mano),
    // malla sobre la cuenca y las estaciones, y áreas entre isoyetas dentro de la cuenca
    const fz = H.tin(st);
    out.tris = fz.tris;
    const bb = H.bbox(B.concat(st.map(s => [s.x, s.y]))), nx = 220, cell = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) / nx, ny = Math.ceil((bb.y1 - bb.y0) / cell) + 1, mx = Math.ceil((bb.x1 - bb.x0) / cell) + 1;
    const Ps = st.map(s => s.P), lo = Math.min(...Ps), hi = Math.max(...Ps);
    const step = z.step > 0 ? z.step : niceStep((hi - lo) / 5 || 1);
    const grid = [];
    for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= mx; i++) row.push(fz(bb.x0 + i * cell, bb.y0 + j * cell)); grid.push(row); }
    const bands = new Map();
    for (let j = 0; j < ny; j++) for (let i = 0; i < mx; i++) {
      const cx = bb.x0 + (i + 0.5) * cell, cy = bb.y0 + (j + 0.5) * cell;
      if (!H.inside([cx, cy], B)) continue;
      const v = (grid[j][i] + grid[j][i + 1] + grid[j + 1][i] + grid[j + 1][i + 1]) / 4, k0 = Math.floor(v / step + 1e-9), k = k0 * step >= hi - 1e-9 * step && k0 > 0 ? k0 - 1 : k0; // la lluvia máxima cierra la última franja
      if (!bands.has(k)) bands.set(k, { k, n: 0, sum: 0 });
      const b = bands.get(k); b.n++; b.sum += v;
    }
    const n = [...bands.values()].reduce((a, b) => a + b.n, 0), ks = [...bands.keys()].sort((a, b) => a - b);
    const iso = ks.map((k, idx) => {
      const b = bands.get(k), Ab = A * b.n / n, end = idx === 0 || idx === ks.length - 1, Pm = end ? b.sum / b.n : (k + 0.5) * step;
      return { name: `${trim(k * step, 3)} – ${trim((k + 1) * step, 3)}${end ? ' (promedio de la franja)' : ''}`, P: Pm, A: Ab, PA: Pm * Ab, k };
    });
    out.iso = { rows: iso, A, P: iso.reduce((a, r) => a + r.PA, 0) / A, step, grid, bb, cell, mx, ny, levels: [] };
    for (let L = Math.ceil(lo / step) * step; L <= hi + 1e-9; L += step) out.iso.levels.push(L);
    return out;
  }
  function niceStep(v) { const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  /** isoyeta de nivel L por cuadrados de marcha (segmentos sueltos, basta para dibujar) */
  function isoSegs(I, L) {
    const segs = [], X = i => I.bb.x0 + i * I.cell, Y = j => I.bb.y0 + j * I.cell;
    for (let j = 0; j < I.ny; j++) for (let i = 0; i < I.mx; i++) {
      const c = [[X(i), Y(j), I.grid[j][i]], [X(i + 1), Y(j), I.grid[j][i + 1]], [X(i + 1), Y(j + 1), I.grid[j + 1][i + 1]], [X(i), Y(j + 1), I.grid[j + 1][i]]], pts = [];
      for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if ((a[2] < L) !== (b[2] < L)) { const t = (L - a[2]) / (b[2] - a[2]); pts.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); } }
      if (pts.length === 2) segs.push(pts); else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
    }
    return segs;
  }

  /** punto para el rótulo del área de un polígono: su centroide si cae dentro de la celda y de la cuenca; si no, el
      punto de la celda más alejado del borde de la cuenca */
  function labelPt(r, B) {
    const c = H.centroid(r.cell);
    if (H.inside(c, r.cell) && H.inside(c, B)) return c;
    const b = H.bbox(r.cell);
    let best = null;
    for (let j = 1; j < 12; j++) for (let i = 1; i < 12; i++) {
      const p = [b.x0 + (b.x1 - b.x0) * i / 12, b.y0 + (b.y1 - b.y0) * j / 12];
      if (H.inside(p, r.cell) && H.inside(p, B)) { const d = Math.hypot(p[0] - r.s.x, p[1] - r.s.y); if (!best || d < best.d) best = { p, d }; }
    }
    return best ? best.p : c;
  }
  /* ---------- figura ---------- */
  let T = null, lastW = 800, lastH = 500, drag = null;
  function transform(W, Hh, pts) {
    const b = H.bbox(pts.length ? pts : [[0, 0], [10, 10]]), bw = Math.max(b.x1 - b.x0, 1e-6), bh = Math.max(b.y1 - b.y0, 1e-6);
    const k = Math.min((W - 120) / bw, (Hh - 120) / bh), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return { k, X: x => W / 2 + (x - cx) * k, Y: y => Hh / 2 + 20 - (y - cy) * k, iX: sx => cx + (sx - W / 2) / k, iY: sy => cy - (sy - Hh / 2 - 20) / k };
  }
  function figure(W, Hh, cls, forReport) {
    const z = model(), R = run();
    if (z.src === 'table') return tableFig(W, Hh, cls, R);
    const pts = z.basin.concat(z.stations.filter(s => ok(s.x) && ok(s.y)).map(s => [s.x, s.y]));
    const Tr = drag && drag.T ? drag.T : transform(W, Hh, pts);
    if (!forReport) { T = Tr; lastW = W; lastH = Hh; }
    const P2 = p => `${f1(Tr.X(p[0]))},${f1(Tr.Y(p[1]))}`;
    let g = '';
    const B = z.basin;
    if (B.length >= 2) g += `<clipPath id="hpclip${forReport ? 'r' : ''}"><polygon points="${B.map(P2).join(' ')}"/></clipPath>`;
    const cid = `hpclip${forReport ? 'r' : ''}`;
    // red de triángulos entre estaciones (líneas que se unen para trazar mediatrices e interpolar isoyetas)
    const tri = !R.errors.length && z.view !== 'aritmetica' && R.tris ? R.tris.map(([a, b, c]) => `M${P2([R.st[a].x, R.st[a].y])}L${P2([R.st[b].x, R.st[b].y])}L${P2([R.st[c].x, R.st[c].y])}Z`).join('') : '';
    if (!R.errors.length && z.view === 'thiessen') g += `<g clip-path="url(#${cid})">${R.th.rows.map((r, i) => (r.cell.length ? `<polygon points="${r.cell.map(P2).join(' ')}" class="hp-cell c${i % 6}"/>` : '')).join('')}</g>`;
    if (tri) g += `<path d="${tri}" class="hp-tri"/>`;
    if (!R.errors.length && z.view === 'isoyetas') {
      let d = '';
      R.iso.levels.forEach(L => { isoSegs(R.iso, L).forEach(s => { d += `M${P2(s[0])}L${P2(s[1])}`; }); });
      g += `<path d="${d}" class="hp-iso out"/><g clip-path="url(#${cid})"><path d="${d}" class="hp-iso"/></g>`;
      // rótulos de isoyetas: en el punto medio de su recorrido dentro de la cuenca
      R.iso.levels.forEach(L => { const s = isoSegs(R.iso, L).filter(q => H.inside(q[0], B)); if (s.length) { const m = s[Math.floor(s.length / 2)][0]; g += H.tx(Tr.X(m[0]), Tr.Y(m[1]) - 3, trim(L, 3), 'hp-isol'); } });
    }
    if (B.length >= 2) g += `<polygon points="${B.map(P2).join(' ')}" class="hp-basin${B.length < 3 ? ' open' : ''}"/>`;
    if (z.tool === 'basin' && !forReport) B.forEach((p, i) => { g += `<circle cx="${f1(Tr.X(p[0]))}" cy="${f1(Tr.Y(p[1]))}" r="3.5" class="hp-bv" data-hbv="${i}"/>`; });
    if (!R.errors.length && z.view === 'thiessen') R.th.rows.forEach((r, i) => { if (r.cell.length && r.A > R.A * 0.01) { const c = labelPt(r, B); g += H.tx(Tr.X(c[0]), Tr.Y(c[1]) + 16, `A = ${num(r.A, 2)}`, 'hp-al'); } });
    z.stations.forEach((s, i) => {
      if (!ok(s.x) || !ok(s.y)) return;
      const inb = B.length >= 3 && H.inside([s.x, s.y], B);
      g += `<circle cx="${f1(Tr.X(s.x))}" cy="${f1(Tr.Y(s.y))}" r="5.5" class="hp-st${inb ? '' : ' out'}" data-hst="${i}"/>` + H.tx(Tr.X(s.x) + 8, Tr.Y(s.y) - 8, `${esc(s.name)}${ok(s.P) ? ` · ${trim(s.P, 2)}` : ''}`, 'hp-stl', 'start');
    });
    const ul = z.cu, sc = (() => { const tgt = 110 / Tr.k, p10 = Math.pow(10, Math.floor(Math.log10(tgt))); return [1, 2, 5, 10].map(v => v * p10).find(v => v >= tgt * 0.6) || p10; })();
    g += `<g class="vp-scale"><line x1="20" y1="${Hh - 22}" x2="${f1(20 + sc * Tr.k)}" y2="${Hh - 22}"/><line x1="20" y1="${Hh - 27}" x2="20" y2="${Hh - 17}"/><line x1="${f1(20 + sc * Tr.k)}" y1="${Hh - 27}" x2="${f1(20 + sc * Tr.k)}" y2="${Hh - 17}"/><text x="${f1(20 + sc * Tr.k / 2)}" y="${Hh - 30}">${trim(sc, 3)} ${ul}</text></g>`;
    if (!R.errors.length) g += H.tx(W - 16, Hh - 16, `P̄ ${z.view === 'isoyetas' ? 'isoyetas' : z.view === 'aritmetica' ? 'aritmética' : 'Thiessen'} = ${num(z.view === 'isoyetas' ? R.iso.P : z.view === 'aritmetica' ? R.arit.P : R.th.P, 2)} ${H.unit(z.u, 'depth')}`, 'hp-res', 'end');
    const svg = `<svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" class="${cls || 'fig'} soilfig vifig hyfig hp-svg${z.tool === 'station' || z.tool === 'basin' ? ' add' : ''}" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (forReport) return { svg };
    const TOOLS = [['move', '✋ Mover'], ['station', '＋ Estación'], ['basin', '✎ Cuenca'], ['del', '✕ Borrar']];
    const bar = `<div class="vp-bar">${TOOLS.map(([k, t]) => `<button class="tbtn${z.tool === k ? ' on' : ''}" data-hpt="${k}">${t}</button>`).join('')}${z.tool === 'basin' && B.length ? '<button class="tbtn" data-hpt="clearb">Borrar contorno</button>' : ''}</div>`;
    const hint = { move: 'Arrastra las estaciones para moverlas', station: 'Clic donde va la estación (luego escribe su lluvia en la tabla)', basin: 'Clic para agregar vértices del contorno de la cuenca; arrastra un vértice para moverlo', del: 'Clic sobre una estación o un vértice del contorno para borrarlo' }[z.tool || 'move'];
    return { svg: `<div class="vi-plan hp-plan" style="width:${W}px;height:${Hh}px">${bar}${svg}<div class="vp-hint">${hint}</div></div>`, hint: R.errors.length ? R.errors.join('<br>') : '' };
  }
  function tableFig(W, Hh, cls, R) {
    const z = R.z, ud = H.unit(z.u, 'depth');
    if (R.errors.length) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 5, label: 'Estación' }, yL: { lo: 0, hi: 1, label: 'Lluvia' } }, cls).svg, hint: R.errors.join('<br>') };
    const src = z.view === 'isoyetas' && R.iso ? R.iso : z.view === 'aritmetica' || !R.th ? null : R.th;
    if (!src) {
      const L = R.arit.list, bars = L.map((s, i) => ({ x0: i + 0.15, x1: i + 0.85, v: s.P, lab: esc(s.name) }));
      const ch = H.chart(W, Hh, { x: { lo: 0, hi: L.length, label: 'Estaciones (media aritmética)', exact: true, n: L.length }, yL: { lo: 0, hi: Math.max(...L.map(s => s.P)) * 1.2, label: `Lluvia (${ud})` }, bars, lines: [{ pts: [[0, R.arit.P], [L.length, R.arit.P]], cls: 'hy-mean' }], marks: [{ x: L.length * 0.5, y: R.arit.P, t: `P̄ = ${num(R.arit.P, 2)} ${ud}` }] }, cls);
      return { svg: ch.svg };
    }
    // barras de ancho proporcional al área: el área total de barras es el volumen de lluvia
    let x = 0;
    const bars = src.rows.map(r => { const b = { x0: x, x1: x + r.A, v: r.P, lab: esc(r.name), tip: `${r.name}: ${num(r.P, 2)} ${ud} × ${num(r.A, 2)} = ${num(r.PA, 2)}` }; x += r.A; return b; });
    const ch = H.chart(W, Hh, { x: { lo: 0, hi: src.A, label: `Área acumulada (${H.unit(z.u, 'area')})`, exact: true }, yL: { lo: 0, hi: Math.max(...src.rows.map(r => r.P)) * 1.2, label: `Lluvia (${ud})` }, bars, lines: [{ pts: [[0, src.P], [src.A, src.P]], cls: 'hy-mean' }], marks: [{ x: src.A * 0.5, y: src.P, t: `P̄ = ${num(src.P, 2)} ${ud}` }] }, cls);
    return { svg: ch.svg };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), ud = H.unit(z.u, 'depth'), h = ARM.soilUI.h;
    const au = z.src === 'table' ? H.unit(z.u, 'area') : `${z.cu}²`;
    let x = H.sysSeg(z.u) + h.seg('src', z.src, [['coords', 'Estaciones con coordenadas'], ['table', 'Áreas medidas en el mapa']]);
    x += h.seg('pview', z.view, [['aritmetica', 'Media aritmética'], ['thiessen', 'Thiessen'], ['isoyetas', 'Isoyetas']]);
    if (z.src === 'coords') {
      x += `<div class="card"><h3>Estaciones <small>coordenadas y lluvia</small></h3>
        <label class="field"><span>Unidad de las coordenadas</span><select data-k="cu">${CU[z.u].map(([k, t]) => `<option value="${k}"${z.cu === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        ${H.table('stations', z.stations, [{ k: 'name', label: 'Estación', txt: true, w: 58 }, { k: 'x', label: `X (${z.cu})`, w: 66 }, { k: 'y', label: `Y (${z.cu})`, w: 66 }, { k: 'P', label: `P (${ud})`, w: 58 }], { addLabel: 'Agregar estación' })}
        <p class="rnote">También puedes agregar estaciones con «＋ Estación» haciendo clic en el plano y moverlas arrastrándolas.</p></div>`;
      x += `<div class="card"><h3>Contorno de la cuenca</h3>
        ${H.table('basin', z.basin.map(p => ({ x: p[0], y: p[1] })), [{ k: 'x', label: `X (${z.cu})`, w: 80 }, { k: 'y', label: `Y (${z.cu})`, w: 80 }], { idx: true, addLabel: 'Agregar vértice' })}
        <div class="btn-row"><button class="btn sm" data-act="fromcuenca">Usar la cuenca de «Cuenca en planta»</button></div>
        ${z.view === 'isoyetas' ? `<div class="grid2">${numField('Separación entre isoyetas', 'step', z.step, ud, R.iso ? String(trim(R.iso.step, 3)) : 'auto')}<span></span></div>` : ''}
        ${z.view === 'aritmetica' ? `<label class="check"><input type="checkbox" data-k="inAll"${z.inAll ? ' checked' : ''}> Incluir las estaciones que están fuera de la cuenca</label>` : ''}</div>`;
    } else {
      x += `<div class="card"><h3>Estaciones <small>media aritmética</small></h3>
        ${H.table('stations', z.stations, [{ k: 'name', label: 'Estación', txt: true, w: 70 }, { k: 'P', label: `P (${ud})`, w: 70 }], { addLabel: 'Agregar estación' })}
        <p class="rnote">Marca con ✓ las estaciones que están dentro de la cuenca: ${z.stations.map((s, i) => `<label class="check inline"><input type="checkbox" data-hin="${i}"${s.out ? '' : ' checked'}> ${esc(s.name)}</label>`).join(' ')}</p></div>`;
      x += `<div class="card"><h3>Thiessen <small>área de cada polígono</small></h3>${H.table('thT', z.thT, [{ k: 'name', label: 'Estación', txt: true, w: 60 }, { k: 'P', label: `P (${ud})`, w: 62 }, { k: 'A', label: `Área (${au})`, w: 70 }], { addLabel: 'Agregar polígono' })}</div>`;
      x += `<div class="card"><h3>Isoyetas <small>área entre isoyetas</small></h3>${H.table('isoT', z.isoT, [{ k: 'name', label: 'Entre isoyetas', txt: true, w: 96 }, { k: 'P', label: `P media (${ud})`, w: 62 }, { k: 'A', label: `Área (${au})`, w: 64 }], { addLabel: 'Agregar franja' })}
        <p class="rnote">La lluvia media de cada franja es el promedio de sus dos isoyetas; en las franjas extremas se estima.</p></div>`;
    }
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    const res = (lab, v) => `<tr><td>${lab}</td><td><b>${num(v, 2)} ${ud}</b></td></tr>`;
    x += `<div class="card"><h3>Precipitación media</h3>${R.warn.map(w => `<p class="rnote badv">${esc(w)}</p>`).join('')}
      <table class="rtbl soil-res">${R.arit ? res(`Media aritmética (${R.arit.list.length} estaciones)`, R.arit.P) : ''}${R.th ? res('Polígonos de Thiessen', R.th.P) : ''}${R.iso ? res('Isoyetas', R.iso.P) : ''}</table>
      ${R.th ? `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>Estación</th><th>P (${ud})</th><th>Área (${au})</th><th>%</th><th>P·A</th></tr>${R.th.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${trim(r.P, 3)}</td><td>${num(r.A, 3)}</td><td>${num(r.w * 100, 1)}</td><td>${num(r.PA, 2)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td>${num(R.th.A, 3)}</td><td>100</td><td>${num(R.th.rows.reduce((a, r) => a + r.PA, 0), 2)}</td></tr></table></div>` : ''}
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (t.dataset.ht === 'basin') { const i = +t.dataset.hr, c = t.dataset.hc === 'x' ? 0 : 1, val = H.readNum(t); if (val !== undefined && z.basin[i]) z.basin[i][c] = val; return true; }
    if (H.tableChange(t, n => z[n], ['name'])) return true;
    if (t.dataset.hin != null) { z.stations[+t.dataset.hin].out = !t.checked; return true; }
    if (k === 'cu') { z.cu = t.value; return true; }
    if (k === 'step') { const val = H.readNum(t, 0); if (val !== undefined) z.step = val; return true; }
    if (k === 'inAll') { z.inAll = t.checked; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') {
      const to = b.dataset.segv;
      if (to !== z.u) {
        z.stations.forEach(s => H.convObj(s, { P: 'depth' }, z.u, to)); z.thT.forEach(r => H.convObj(r, { P: 'depth', A: 'area' }, z.u, to)); z.isoT.forEach(r => H.convObj(r, { P: 'depth', A: 'area' }, z.u, to));
        if (z.step > 0) z.step = Math.round(z.step * H.conv('depth', z.u, to) * 1e6) / 1e6;
        // coordenadas: km ↔ mi y m ↔ pie
        const map = { km: 'mi', m: 'pie', mi: 'km', pie: 'm' }, kind = z.cu === 'km' || z.cu === 'mi' ? 'lenK' : 'len', f = H.conv(kind, z.u, to);
        z.stations.forEach(s => { if (ok(s.x)) s.x = Math.round(s.x * f * 1e6) / 1e6; if (ok(s.y)) s.y = Math.round(s.y * f * 1e6) / 1e6; });
        z.basin = z.basin.map(p => [Math.round(p[0] * f * 1e6) / 1e6, Math.round(p[1] * f * 1e6) / 1e6]);
        z.cu = map[z.cu]; z.u = to;
      }
      return true;
    }
    if (act === 'seg:src') { z.src = b.dataset.segv; return true; }
    if (act === 'seg:pview') { z.view = b.dataset.segv; return true; }
    if (act === 'hadd') { const t = b.dataset.ht; if (t === 'basin') z.basin.push([null, null]); else if (t === 'stations') z.stations.push({ name: 'E' + (z.stations.length + 1), x: null, y: null, P: null }); else z[t].push({ name: '', P: null, A: null }); return true; }
    if (act === 'hdel') { const t = b.dataset.ht; (t === 'basin' ? z.basin : z[t]).splice(+b.dataset.hr, 1); return true; }
    if (act === 'fromcuenca') {
      const c = ARM.soil.model.hidro && ARM.soil.model.hidro.cuenca;
      if (!c || !c.basin || c.basin.length < 3) { ARM.app.toast('Primero delimita la cuenca en «Cuenca en planta».'); return false; }
      const f = z.u === 'US' ? (z.cu === 'mi' ? 1 / 1609.344 : 1 / 0.3048) : (z.cu === 'km' ? 1 / 1000 : 1);
      z.basin = c.basin.map(p => [Math.round(p[0] * f * 1e4) / 1e4, Math.round(p[1] * f * 1e4) / 1e4]); z.src = 'coords';
      ARM.app.toast('Contorno traído de «Cuenca en planta».');
      return true;
    }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- interacción en el plano ---------- */
  function init() {
    const st = document.getElementById('soilStage');
    if (!st) return;
    const pos = (e, svg) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * lastW / r.width, (e.clientY - r.top) * lastH / r.height]; };
    st.addEventListener('click', e => {
      const b = e.target.closest('[data-hpt]');
      if (!b) return;
      const z = model();
      if (b.dataset.hpt === 'clearb') { ARM.soilUI.pushUndo(); z.basin = []; } else z.tool = b.dataset.hpt;
      ARM.soilUI.changed();
    });
    st.addEventListener('pointerdown', e => {
      const svg = e.target.closest('.hp-svg');
      if (!svg || !T || e.button !== 0) return;
      const z = model(), [sx, sy] = pos(e, svg), hs = e.target.closest('[data-hst]'), hv = e.target.closest('[data-hbv]');
      if (z.tool === 'del') {
        if (hs) { ARM.soilUI.pushUndo(); z.stations.splice(+hs.dataset.hst, 1); ARM.soilUI.changed(); }
        else if (hv) { ARM.soilUI.pushUndo(); z.basin.splice(+hv.dataset.hbv, 1); ARM.soilUI.changed(); }
        return;
      }
      if (hs && (z.tool === 'move' || z.tool === 'station')) { drag = { kind: 's', i: +hs.dataset.hst, T, moved: false }; svg.setPointerCapture(e.pointerId); return; }
      if (hv && z.tool === 'basin') { drag = { kind: 'b', i: +hv.dataset.hbv, T, moved: false }; svg.setPointerCapture(e.pointerId); return; }
      if (z.tool === 'station') { ARM.soilUI.pushUndo(); z.stations.push({ name: 'E' + (z.stations.length + 1), x: rnd(T.iX(sx)), y: rnd(T.iY(sy)), P: null }); ARM.soilUI.changed(); return; }
      if (z.tool === 'basin') { ARM.soilUI.pushUndo(); z.basin.push([rnd(T.iX(sx)), rnd(T.iY(sy))]); ARM.soilUI.changed(); }
    });
    st.addEventListener('pointermove', e => {
      if (!drag) return;
      const svg = document.querySelector('#soilStage .hp-svg');
      if (!svg) return;
      const z = model(), [sx, sy] = pos(e, svg), x = rnd(drag.T.iX(sx)), y = rnd(drag.T.iY(sy));
      if (!drag.moved) { ARM.soilUI.pushUndo(); drag.moved = true; }
      if (drag.kind === 's') { const s = z.stations[drag.i]; s.x = x; s.y = y; } else z.basin[drag.i] = [x, y];
      ARM.soilUI.refresh();
    });
    st.addEventListener('pointerup', () => { if (drag) { const m = drag.moved; drag = null; if (m) ARM.soilUI.changed(); } });
  }
  const rnd = v => Math.round(v * 1000) / 1000;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, ud = H.unit(z.u, 'depth'), au = z.src === 'table' ? H.unit(z.u, 'area') : `${z.cu}²`;
    const doc = { name: 'Precipitación media sobre la cuenca', sub: 'Media aritmética, Thiessen e isoyetas', steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(860, 460, 'fig', true).svg;
    doc.caption = z.src === 'table' ? 'Lluvia de cada estación o franja contra el área que representa: el área de las barras es el volumen de lluvia y la línea es la precipitación media.' : `Cuenca, estaciones y ${z.view === 'isoyetas' ? 'isoyetas' : 'polígonos de Thiessen'}.`;
    if (R.arit) doc.steps.push({ title: 'Media aritmética', html: `<p>Promedio de la lluvia de las estaciones ${z.src === 'coords' && !z.inAll ? 'que están dentro de la cuenca' : 'consideradas'}:</p>` +
      F.eqLine('P̄ =', `ΣP<sub>i</sub> / n = (${R.arit.list.map(s => trim(s.P, 3)).join(' + ')}) / ${R.arit.list.length} = ${num(R.arit.list.reduce((a, s) => a + s.P, 0), 2)} / ${R.arit.list.length} = <b>${num(R.arit.P, 2)} ${ud}</b>`, '') });
    const tbl = (rows, A, lab) => `<div class="tblwrap"><table class="rtbl"><thead><tr><th>${lab}</th><th>P (${ud})</th><th>Área (${au})</th><th>P·A</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${trim(r.P, 3)}</td><td>${num(r.A, 3)}</td><td>${num(r.PA, 2)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td>${num(A, 3)}</td><td>${num(rows.reduce((a, r) => a + r.PA, 0), 2)}</td></tr></tbody></table></div>`;
    if (R.th) doc.steps.push({ title: 'Polígonos de Thiessen', html: `<p>${z.src === 'coords' ? 'Cada polígono reúne los puntos de la cuenca más cercanos a una estación; sus lados son las mediatrices entre estaciones vecinas, recortadas por el contorno de la cuenca.' : 'Áreas de los polígonos de Thiessen medidas en el mapa.'} La lluvia media pondera la lluvia de cada estación por su área:</p>` + tbl(R.th.rows, R.th.A, 'Estación') +
      F.eqLine('P̄ =', `ΣA<sub>i</sub>P<sub>i</sub> / A = ${num(R.th.rows.reduce((a, r) => a + r.PA, 0), 2)} / ${num(R.th.A, 3)} = <b>${num(R.th.P, 2)} ${ud}</b>`, '') });
    if (R.iso) doc.steps.push({ title: 'Isoyetas', html: `<p>${z.src === 'coords' ? `Las isoyetas (cada ${trim(R.iso.step, 3)} ${ud}) se trazan uniendo las estaciones vecinas con una red de triángulos e interpolando linealmente la lluvia sobre cada lado, como se hace a mano; fuera de la red se prolonga el valor de su borde. Se mide el área de la cuenca entre cada par de isoyetas y se multiplica por la lluvia media de esa franja (el promedio de sus dos isoyetas; en las franjas extremas, el promedio de la franja).` : 'Áreas entre isoyetas medidas en el mapa; la lluvia de cada franja es el promedio de sus dos isoyetas (estimada en las franjas extremas).'}</p>` + tbl(R.iso.rows, R.iso.A, 'Entre isoyetas') +
      F.eqLine('P̄ =', `ΣA<sub>j</sub>P<sub>j</sub> / A = ${num(R.iso.rows.reduce((a, r) => a + r.PA, 0), 2)} / ${num(R.iso.A, 3)} = <b>${num(R.iso.P, 2)} ${ud}</b>`, '') });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hprecip = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.precip = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.precip = Object.assign(defaults(), ex.data()); } })),
  };
  ARM.hidroPrecip = { run };
})(window.ARM = window.ARM || {});
