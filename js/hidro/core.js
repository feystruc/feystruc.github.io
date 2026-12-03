/* FEYStruc — modo Hidrología: utilidades comunes.
   Unidades por tema (SI o inglesas, como en los ejercicios de clase), geometría de polígonos (área, perímetro, recorte),
   polígonos de Thiessen, interpolación para isoyetas y gráficas con uno o dos ejes verticales (barras + curvas). */
(function (ARM) {
  'use strict';
  const V = ARM.vias; // formatos y campos compartidos con Vías
  const { ok, esc, num, trim, numField, readNum, msgCard, f1, tx } = V;

  /* ---------- unidades: cada tema guarda sus datos en el sistema elegido; al cambiarlo se convierten ---------- */
  const SYS = {
    SI: { depth: 'mm', rate: 'mm/h', len: 'm', lenK: 'km', area: 'km²', areaS: 'ha', Q: 'm³/s', cond: 'cm/h', head: 'cm', vel: 'm/s' },
    US: { depth: 'pulg', rate: 'pulg/h', len: 'pie', lenK: 'mi', area: 'mi²', areaS: 'acre', Q: 'cfs', cond: 'pulg/h', head: 'pulg', vel: 'pie/s' },
  };
  // valor SI por cada unidad inglesa
  const FAC = { depth: 25.4, rate: 25.4, len: 0.3048, lenK: 1.609344, area: 2.589988, areaS: 0.4046856, Q: 0.0283168, cond: 2.54, head: 2.54, vel: 0.3048 };
  const unit = (sys, kind) => (kind && SYS[sys] ? SYS[sys][kind] : '');
  /** factor para pasar un valor de un sistema al otro */
  const conv = (kind, from, to) => (!kind || from === to ? 1 : from === 'US' ? FAC[kind] : 1 / FAC[kind]);
  /** convierte los campos de un objeto según su clase de unidad: schema = { campo: clase } */
  function convObj(o, schema, from, to) {
    if (!o) return;
    Object.keys(schema).forEach(k => { if (ok(o[k])) o[k] = Math.round(o[k] * conv(schema[k], from, to) * 1e6) / 1e6; });
  }
  function sysSeg(cur) { return ARM.soilUI.h.seg('usys', cur, [['SI', 'SI (mm, m, km², m³/s)'], ['US', 'Inglés (pulg, pie, mi², cfs)']]); }

  /* ---------- geometría ---------- */
  function areaSigned(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
  const area = P => Math.abs(areaSigned(P));
  const perim = (P, closed = true) => { let s = 0; for (let i = 0; i + (closed ? 0 : 1) < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };
  const plen = P => perim(P, false);
  function centroid(P) {
    let cx = 0, cy = 0, A = 0;
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], c = a[0] * b[1] - b[0] * a[1]; A += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c; }
    return A ? [cx / (3 * A), cy / (3 * A)] : P[0];
  }
  function inside(p, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  /** recorta el polígono P con el semiplano a·x + b·y ≤ c (Sutherland-Hodgman) */
  function clipHalf(P, a, b, c) {
    const out = [], f = p => a * p[0] + b * p[1] - c;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], fp = f(p), fq = f(q);
      if (fp <= 0) out.push(p);
      if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    }
    return out;
  }
  /** polígonos de Thiessen de las estaciones dentro del contorno de la cuenca: celda = puntos más cercanos a esa estación */
  function thiessen(stations, basin) {
    return stations.map((s, i) => {
      let cell = basin.slice();
      stations.forEach((t, j) => {
        if (i === j || cell.length < 3) return;
        // mediatriz entre s y t: lado de s → (t − s)·x ≤ (|t|² − |s|²)/2
        const a = t.x - s.x, b = t.y - s.y, c = (t.x * t.x + t.y * t.y - s.x * s.x - s.y * s.y) / 2;
        if (a === 0 && b === 0) return;
        cell = clipHalf(cell, a, b, c);
      });
      return cell.length >= 3 ? cell : [];
    });
  }
  /** lluvia en un punto interpolada por inverso de la distancia al cuadrado (para dibujar isoyetas) */
  function idw(stations, x, y, pw = 2) {
    let sw = 0, sz = 0;
    for (const s of stations) { const d2 = (x - s.x) ** 2 + (y - s.y) ** 2; if (d2 < 1e-9) return s.P; const w = 1 / Math.pow(d2, pw / 2); sw += w; sz += w * s.P; }
    return sz / sw;
  }
  /** triangulación de Delaunay (Bowyer-Watson) de los puntos [x, y]: devuelve triángulos [i, j, k] */
  function delaunay(P) {
    const n = P.length;
    if (n < 3) return [];
    const b = bbox(P), d = Math.max(b.x1 - b.x0, b.y1 - b.y0) || 1, mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
    const V = P.concat([[mx - 20 * d, my - d], [mx, my + 20 * d], [mx + 20 * d, my - d]]);
    const circ = (i, j, k) => {
      const [ax, ay] = V[i], [bx, by] = V[j], [cx, cy] = V[k], D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
      if (Math.abs(D) < 1e-12) return { x: 0, y: 0, r2: Infinity };
      const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
      const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / D, y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / D;
      return { x, y, r2: (ax - x) ** 2 + (ay - y) ** 2 };
    };
    let T = [{ v: [n, n + 1, n + 2], c: circ(n, n + 1, n + 2) }];
    for (let p = 0; p < n; p++) {
      const [px, py] = V[p], bad = [], keep = [];
      T.forEach(t => ((px - t.c.x) ** 2 + (py - t.c.y) ** 2 < t.c.r2 * (1 + 1e-12) ? bad : keep).push(t));
      const edges = new Map();
      bad.forEach(t => [[0, 1], [1, 2], [2, 0]].forEach(([a, c]) => { const e = [t.v[a], t.v[c]], k = Math.min(...e) + ',' + Math.max(...e); edges.set(k, edges.has(k) ? null : e); }));
      edges.forEach(e => { if (e) keep.push({ v: [e[0], e[1], p], c: circ(e[0], e[1], p) }); });
      T = keep;
    }
    return T.filter(t => t.v.every(i => i < n)).map(t => t.v).filter(([i, j, k]) => Math.abs(areaSigned([P[i], P[j], P[k]])) > 1e-12 * d * d);
  }
  /** interpolación lineal sobre la red de triángulos (como se trazan las isoyetas a mano); fuera de la red se toma
      el valor interpolado en el punto más cercano del borde de la red */
  function tin(stations) {
    const P = stations.map(s => [s.x, s.y]), Z = stations.map(s => s.P), tris = delaunay(P);
    const cnt = new Map();
    tris.forEach(t => [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]].forEach(e => { const k = Math.min(...e) + ',' + Math.max(...e); cnt.set(k, (cnt.get(k) || 0) + 1); }));
    let hull = [...cnt].filter(([, c]) => c === 1).map(([k]) => k.split(',').map(Number));
    if (!tris.length) { hull = []; for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) hull.push([i, j]); }
    const f = (x, y) => {
      if (P.length === 1) return Z[0];
      for (const [i, j, k] of tris) {
        const [ax, ay] = P[i], [bx, by] = P[j], [cx, cy] = P[k], D = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / D, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / D, l3 = 1 - l1 - l2;
        if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * Z[i] + l2 * Z[j] + l3 * Z[k];
      }
      let best = Infinity, v = Z[0];
      hull.forEach(([i, j]) => {
        const [ax, ay] = P[i], [bx, by] = P[j], L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = L2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)) : 0;
        const d2 = (x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2;
        if (d2 < best) { best = d2; v = Z[i] + t * (Z[j] - Z[i]); }
      });
      return v;
    };
    f.tris = tris;
    return f;
  }
  function bbox(pts) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return { x0, x1, y0, y1 };
  }

  /* ---------- gráficas ---------- */
  function nice(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(v), 1e-9)))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
  /** escala de un eje: de lo a hi con unas 5 divisiones redondas */
  function axis(lo, hi, n = 5) {
    if (!(hi > lo)) hi = lo + 1;
    const st = nice((hi - lo) / n), a = Math.floor(lo / st + 1e-9) * st, b = Math.ceil(hi / st - 1e-9) * st, ticks = [];
    for (let v = a; v <= b + st * 1e-6; v += st) ticks.push(Math.round(v / st) * st);
    return { lo: a, hi: b, st, ticks };
  }
  /** gráfica: o = { x: {lo, hi, label}, yL: {lo, hi, label}, yR?: {...}, bars: [{x0, x1, v, cls, lab}], lines: [{pts, cls, axis, dots, lab}], marks: [{x, y, axis, t}], legend: [[cls, texto]] } */
  function chart(W, H, o, cls) {
    const ml = 62, mr = o.yR ? 62 : 22, mt = o.title ? 38 : 22, mb = 50;
    const ax = axis(o.x.lo, o.x.hi, o.x.n || 8), aL = axis(o.yL.lo || 0, o.yL.hi), aR = o.yR ? axis(o.yR.lo || 0, o.yR.hi) : null;
    if (o.x.exact) { ax.lo = o.x.lo; ax.hi = o.x.hi; }
    const X = x => ml + (x - ax.lo) / (ax.hi - ax.lo) * (W - ml - mr);
    const YL = y => H - mb - (y - aL.lo) / (aL.hi - aL.lo) * (H - mt - mb), YR = y => aR ? H - mb - (y - aR.lo) / (aR.hi - aR.lo) * (H - mt - mb) : 0;
    let g = '';
    if (o.title) g += tx(W / 2, 20, o.title, 'hy-title');
    aL.ticks.forEach(v => { g += `<line x1="${ml}" y1="${f1(YL(v))}" x2="${W - mr}" y2="${f1(YL(v))}" class="vi-grid"/>` + tx(ml - 6, YL(v) + 4, trim(v, 4), 'vi-ax', 'end'); });
    if (aR) aR.ticks.forEach(v => { g += tx(W - mr + 6, YR(v) + 4, trim(v, 4), 'vi-ax hy-axr', 'start'); });
    ax.ticks.forEach(v => { if (v < ax.lo - 1e-9 || v > ax.hi + 1e-9) return; g += `<line x1="${f1(X(v))}" y1="${mt}" x2="${f1(X(v))}" y2="${H - mb}" class="vi-grid"/>` + tx(X(v), H - mb + 16, trim(v, 4), 'vi-ax'); });
    g += `<line x1="${ml}" y1="${H - mb}" x2="${W - mr}" y2="${H - mb}" class="hy-axis"/><line x1="${ml}" y1="${mt}" x2="${ml}" y2="${H - mb}" class="hy-axis"/>`;
    if (aR) g += `<line x1="${W - mr}" y1="${mt}" x2="${W - mr}" y2="${H - mb}" class="hy-axis hy-axr"/>`;
    g += tx((ml + W - mr) / 2, H - 12, o.x.label, 'vi-ax hy-lab');
    g += `<text class="vi-ax hy-lab" transform="translate(16 ${f1((mt + H - mb) / 2)}) rotate(-90)" text-anchor="middle">${o.yL.label}</text>`;
    if (aR) g += `<text class="vi-ax hy-lab hy-axr" transform="translate(${W - 14} ${f1((mt + H - mb) / 2)}) rotate(90)" text-anchor="middle">${o.yR.label}</text>`;
    (o.bars || []).forEach(b => {
      const y0 = YL(Math.max(aL.lo, 0)), y1 = YL(b.v), xa = X(b.x0), xb = X(b.x1);
      g += `<rect x="${f1(Math.min(xa, xb) + 0.5)}" y="${f1(Math.min(y0, y1))}" width="${f1(Math.max(1, Math.abs(xb - xa) - 1))}" height="${f1(Math.abs(y1 - y0))}" class="${b.cls || 'hy-bar'}"><title>${b.tip || ''}</title></rect>`;
      if (b.lab) g += tx((xa + xb) / 2, Math.min(y0, y1) - 4, b.lab, 'hy-barl');
    });
    (o.lines || []).forEach(l => {
      const Y = l.axis === 'R' ? YR : YL;
      if (l.pts.length > 1) g += `<polyline points="${l.pts.map(p => `${f1(X(p[0]))},${f1(Y(p[1]))}`).join(' ')}" class="${l.cls || 'hy-line'}"/>`;
      if (l.dots) l.pts.forEach(p => { g += `<circle cx="${f1(X(p[0]))}" cy="${f1(Y(p[1]))}" r="2.6" class="${(l.cls || 'hy-line') + ' dot'}"/>`; });
    });
    (o.marks || []).forEach(m => { const Y = m.axis === 'R' ? YR : YL; g += `<circle cx="${f1(X(m.x))}" cy="${f1(Y(m.y))}" r="4" class="hy-mark"/>` + tx(X(m.x) + (m.dx || 0), Y(m.y) - 9, m.t, 'hy-markl'); });
    if (o.legend) o.legend.forEach(([c, t], i) => { const lx = ml + 12 + i * 190; g += `<rect x="${lx}" y="${mt + 6}" width="14" height="8" class="${c}"/>` + tx(lx + 20, mt + 14, t, 'vi-ax', 'start'); });
    return { svg: `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig vifig hyfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`, X, YL, YR };
  }

  /* ---------- tablas editables ---------- */
  /** tabla de filas: cols = [{ k, label, kind?, w? }]; data-hr = fila, data-hc = columna, data-ht = nombre de la tabla */
  function table(name, rows, cols, opts = {}) {
    return `<div class="tblwrap"><table class="rtbl hy-in"><thead><tr>${opts.idx ? '<th>#</th>' : ''}${cols.map(c => `<th>${c.label}</th>`).join('')}${opts.del === false ? '' : '<th></th>'}</tr></thead><tbody>${rows.map((r, i) => `<tr>${opts.idx ? `<td>${i + 1}</td>` : ''}${cols.map(c => `<td><input type="text"${c.txt ? '' : ' inputmode="decimal"'} data-ht="${name}" data-hr="${i}" data-hc="${c.k}" value="${c.txt ? esc(r[c.k] == null ? '' : r[c.k]) : ok(r[c.k]) ? r[c.k] : ''}"${c.ph ? ` placeholder="${esc(c.ph)}"` : ''}${c.w ? ` style="width:${c.w}px"` : ''}></td>`).join('')}${opts.del === false ? '' : `<td><button class="tbtn icon sm" data-act="hdel" data-ht="${name}" data-hr="${i}" title="Quitar fila">✕</button></td>`}</tr>`).join('')}</tbody></table></div>${opts.add === false ? '' : `<button class="btn block sm" data-act="hadd" data-ht="${name}">+ ${opts.addLabel || 'Agregar fila'}</button>`}`;
  }
  /** cambio en una celda de tabla: devuelve true si lo manejó */
  function tableChange(t, getRows, txtCols = []) {
    if (t.dataset.ht == null || t.dataset.hr == null) return false;
    const rows = getRows(t.dataset.ht);
    if (!rows) return false;
    const r = rows[+t.dataset.hr], k = t.dataset.hc;
    if (!r) return false;
    if (txtCols.includes(k)) r[k] = t.value;
    else { const s = String(t.value).trim().replace(/,/g, '.'); if (s === '') r[k] = null; else if (isFinite(+s)) r[k] = +s; }
    return true;
  }
  /** pega varias filas desde una hoja de cálculo (columnas separadas por tabulador, punto y coma o espacios) */
  function parsePaste(text, ncols) {
    return String(text).trim().split(/\r?\n/).map(l => l.trim().split(/\t|;|\s+/).map(s => s.replace(',', '.'))).filter(a => a.length >= ncols && a.slice(0, ncols).every(v => v !== '' && isFinite(+v))).map(a => a.slice(0, ncols).map(Number));
  }

  /** modelo del tema dentro de S.model.hidro */
  function model(key, defaults) {
    const S = ARM.soil;
    if (!S.model.hidro) S.model.hidro = {};
    if (!S.model.hidro[key]) S.model.hidro[key] = defaults();
    const d = defaults(), m = S.model.hidro[key];
    Object.keys(d).forEach(k => { if (!(k in m)) m[k] = d[k]; });
    return m;
  }

  ARM.hidro = { SYS, FAC, unit, conv, convObj, sysSeg, area, areaSigned, perim, plen, centroid, inside, clipHalf, thiessen, idw, delaunay, tin, bbox, axis, chart, table, tableChange, parsePaste, model, ok, esc, num, trim, numField, readNum, msgCard, f1, tx };
})(window.ARM = window.ARM || {});
