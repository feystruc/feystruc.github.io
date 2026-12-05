/* FEYStruc — modo Vías: planta de rutas sobre el plano topográfico.
   Fondo: imagen o PDF del plano (calibrado con dos puntos de distancia conocida o, el PDF, con su escala) o curvas de nivel en DXF (con su cota).
   Herramientas: mover, trazar ruta (con el círculo del compás a = equidistancia/pendiente), punto obligado, río,
   calibrar y borrar. Las rutas trazadas toman sus abscisas de la planta y, si hay curvas DXF, la cota de cada vértice
   interpolada entre las dos curvas más cercanas. Se revisan los puntos obligados y se cuentan los cruces de río. */
(function (ARM) {
  'use strict';
  const V = ARM.vias;
  const { ok, esc, num, trim, f1 } = V;
  const BGKEY = 'armazon.vias.bg';
  // fondo y curvas (fuera del modelo para no recargar el deshacer ni el guardado)
  let bg = null;      // { kind: 'img', src, w, h, s }  (s = m por píxel)
  let cn = null;      // { lines: [{ z, pts: [[x,y],…] }], eq, zmin, zmax, bbox, layers }
  let cal = null;     // calibración en curso: [p1]
  const view = { cx: 0, cy: 0, k: 1, ready: false };
  let hover = null, drag = null, raf = 0;
  try { const s = localStorage.getItem(BGKEY); if (s) { const o = JSON.parse(s); bg = o.bg || null; cn = o.cn || null; if (cn && cn.dxf) buildCn(); } } catch (e) { cn = null; /* sin almacenamiento */ }
  function persist() {
    try { localStorage.setItem(BGKEY, JSON.stringify({ bg, cn: cn && cn.dxf ? { dxf: cn.dxf, name: cn.name, layers: cn.layers } : cn })); return true; }
    catch (e) { return false; }
  }

  /* ---------- lectura de DXF ---------- */
  // unidades del dibujo ($INSUNITS) en metros
  const INSUNITS = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 14: 0.1 };
  const UNITS = [['m', 1, 'metros'], ['cm', 0.01, 'centímetros'], ['mm', 0.001, 'milímetros'], ['km', 1000, 'kilómetros'], ['ft', 0.3048, 'pies'], ['in', 0.0254, 'pulgadas']];
  /** pares (código, valor); si una línea de código no es un número entero se salta para volver a alinear */
  function dxfPairs(text) {
    const L = text.split(/\r\n|\r|\n/), out = [];
    for (let i = 0; i + 1 < L.length;) {
      const s = L[i].trim();
      if (!/^-?\d+$/.test(s)) { i++; continue; }
      out.push([+s, L[i + 1].replace(/\s+$/, '').replace(/^\s+/, '')]);
      i += 2;
    }
    return out;
  }
  const g1 = (g, c, d) => { const e = g.find(p => p[0] === c); return e ? (c >= 10 && c < 60 || c === 210 || c === 220 || c === 230 ? +e[1] : e[1]) : d; };
  /** puntos de un arco de polilínea entre a y b con «bulge» = tan(θ/4) */
  function bulgeArc(a, b, bulge, out) {
    const th = 4 * Math.atan(bulge), dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    if (!d || Math.abs(th) < 1e-9) { out.push(b); return; }
    const h = d / 2 / Math.tan(th / 2), c = [(a[0] + b[0]) / 2 - dy / d * h, (a[1] + b[1]) / 2 + dx / d * h];
    const r = Math.hypot(a[0] - c[0], a[1] - c[1]), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
    const n = Math.max(2, Math.ceil(Math.abs(th) / (Math.PI / 24)));
    for (let k = 1; k < n; k++) out.push([c[0] + r * Math.cos(a0 + th * k / n), c[1] + r * Math.sin(a0 + th * k / n)]);
    out.push(b);
  }
  /** puntos sobre una B-spline (NURBS) con el algoritmo de De Boor */
  function splinePts(deg, knots, ctrl, w) {
    const n = ctrl.length;
    if (n <= deg || knots.length !== n + deg + 1) return ctrl.map(p => [p[0], p[1]]);
    const t0 = knots[deg], t1 = knots[n], N = Math.max(8, n * 8), out = [];
    for (let s = 0; s <= N; s++) {
      const t = Math.min(t0 + (t1 - t0) * s / N, t1 - 1e-12 * Math.max(1, Math.abs(t1)));
      let k = deg;
      while (k < n - 1 && t >= knots[k + 1]) k++;
      const dd = [];
      for (let j = 0; j <= deg; j++) { const p = ctrl[k - deg + j], wj = w ? w[k - deg + j] : 1; dd.push([p[0] * wj, p[1] * wj, wj]); }
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const i = k - deg + j, den = knots[i + deg - r + 1] - knots[i], al = den ? (t - knots[i]) / den : 0;
        dd[j] = [0, 1, 2].map(q => (1 - al) * dd[j - 1][q] + al * dd[j][q]);
      }
      const q = dd[deg];
      out.push([q[0] / q[2], q[1] / q[2]]);
    }
    return out;
  }
  /** texto de un MTEXT sin códigos de formato */
  const mtextPlain = s => s.replace(/\\[PpNn~]/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/\\[LlOoKk]/g, '').replace(/[{}]/g, '').trim();
  /** lee entidades de las secciones ENTITIES y BLOCKS (los bloques se insertan con su escala, giro y desplazamiento) */
  function parseDXF(text) {
    const P = dxfPairs(text);
    let sec = '', blk = null, poly = null, ent = null, hvar = '';
    const top = [], blocks = {}, hdr = {};
    const keep = () => sec === 'ENTITIES' || (sec === 'BLOCKS' && blk);
    const end = () => {
      if (!ent) return;
      if (ent.type === 'VERTEX') { if (poly) poly.verts.push(ent); }
      else if (ent !== poly && ent.type !== 'SECTION' && ent.type !== 'BLOCK' && keep()) (blk ? blk.ents : top).push(ent);
      ent = null;
    };
    for (const [c, v] of P) {
      if (c === 0) {
        end();
        if (v === 'SECTION') { ent = { type: 'SECTION', g: [] }; continue; }
        if (v === 'ENDSEC') { sec = ''; continue; }
        if (v === 'BLOCK' && sec === 'BLOCKS') { blk = { name: '', ents: [], base: [0, 0, 0] }; ent = { type: 'BLOCK', g: [] }; continue; }
        if (v === 'ENDBLK') { if (blk) blocks[blk.name] = blk; blk = null; continue; }
        if (v === 'POLYLINE') { poly = { type: 'POLYLINE', g: [], verts: [] }; ent = poly; continue; }
        if (v === 'SEQEND') { if (poly && keep()) (blk ? blk.ents : top).push(poly); poly = null; continue; }
        if (v === 'EOF') break;
        ent = { type: v, g: [] };
        continue;
      }
      if (ent && ent.type === 'SECTION') { if (c === 2) { sec = v; ent = null; } continue; }
      if (sec === 'HEADER') { if (c === 9) hvar = v; else if (hvar === '$INSUNITS' && c === 70) hdr.insunits = +v; continue; }
      if (ent && ent.type === 'BLOCK') { if (c === 2) blk.name = v; else if (c === 10) blk.base[0] = +v; else if (c === 20) blk.base[1] = +v; else if (c === 30) blk.base[2] = +v; continue; }
      if (ent) ent.g.push([c, v]);
    }
    end();
    const lines = [], texts = [], layers = new Set();
    const addLine = (pts, z, layer) => { if (pts.length > 1 && pts.every(p => isFinite(p[0]) && isFinite(p[1]))) { lines.push({ pts, z, layer }); layers.add(layer); } };
    function walk(ents, T, lay0, depth) {
      for (const e of ents) {
        const g = e.g, layer0 = g1(g, 8, '0'), layer = layer0 === '0' && lay0 ? lay0 : layer0;
        const mir = g1(g, 230, 1) < 0;                 // sistema de coordenadas del objeto visto desde abajo
        const o = p => (mir ? [-p[0], p[1], p[2] || 0] : p);
        const W = (pts, z) => pts.map(p => T([...o([p[0], p[1], 0]).slice(0, 2), z]));
        const put = (pts, z) => { const q = W(pts, z || 0); addLine(q.map(p => [p[0], p[1]]), q.length ? q.reduce((s, p) => s + p[2], 0) / q.length : 0, layer); };
        if (e.type === 'LWPOLYLINE') {
          const vs = [];
          g.forEach(([c, v]) => { if (c === 10) vs.push({ x: +v, y: 0, b: 0 }); else if (c === 20 && vs.length) vs[vs.length - 1].y = +v; else if (c === 42 && vs.length) vs[vs.length - 1].b = +v; });
          const closed = (+g1(g, 70, 0) & 1) === 1, pts = vs.length ? [[vs[0].x, vs[0].y]] : [];
          for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) { const a = vs[i], b = vs[(i + 1) % vs.length]; if (a.b) bulgeArc([a.x, a.y], [b.x, b.y], a.b, pts); else pts.push([b.x, b.y]); }
          put(pts, g1(g, 38, 0));
        } else if (e.type === 'POLYLINE') {
          const fl = +g1(g, 70, 0);
          if (fl & (16 | 64)) continue;              // mallas
          const is3d = (fl & 8) === 8, closed = (fl & 1) === 1, elev = g1(g, 30, 0);
          const vs = e.verts.filter(vx => !(+g1(vx.g, 70, 0) & (16 | 128))).map(vx => ({ x: g1(vx.g, 10, 0), y: g1(vx.g, 20, 0), z: is3d ? g1(vx.g, 30, 0) : elev, b: is3d ? 0 : g1(vx.g, 42, 0) }));
          if (vs.length < 2) continue;
          if (is3d) {
            const q = vs.map(vx => T([vx.x, vx.y, vx.z]));
            if (closed) q.push(q[0]);
            addLine(q.map(p => [p[0], p[1]]), q.reduce((s, p) => s + p[2], 0) / q.length, layer);
          } else {
            const pts = [[vs[0].x, vs[0].y]];
            for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) { const a = vs[i], b = vs[(i + 1) % vs.length]; if (a.b) bulgeArc([a.x, a.y], [b.x, b.y], a.b, pts); else pts.push([b.x, b.y]); }
            put(pts, elev);
          }
        } else if (e.type === 'LINE') {
          const q = [T([g1(g, 10, 0), g1(g, 20, 0), g1(g, 30, 0)]), T([g1(g, 11, 0), g1(g, 21, 0), g1(g, 31, 0)])];
          addLine(q.map(p => [p[0], p[1]]), (q[0][2] + q[1][2]) / 2, layer);
        } else if (e.type === 'ARC' || e.type === 'CIRCLE') {
          const cx = g1(g, 10, 0), cy = g1(g, 20, 0), r = g1(g, 40, 0);
          let a0 = e.type === 'ARC' ? g1(g, 50, 0) : 0, a1 = e.type === 'ARC' ? g1(g, 51, 360) : 360;
          if (a1 <= a0) a1 += 360;
          const n = Math.max(4, Math.ceil((a1 - a0) / 7.5)), pts = [];
          for (let k = 0; k <= n; k++) { const t = (a0 + (a1 - a0) * k / n) * Math.PI / 180; pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
          put(pts, g1(g, 30, 0));
        } else if (e.type === 'SPLINE') {
          const deg = +g1(g, 71, 3), knots = [], ctrl = [], w = [], fit = [];
          g.forEach(([c, v]) => {
            if (c === 40) knots.push(+v); else if (c === 41) w.push(+v);
            else if (c === 10) ctrl.push([+v, 0, 0]); else if (c === 20 && ctrl.length) ctrl[ctrl.length - 1][1] = +v; else if (c === 30 && ctrl.length) ctrl[ctrl.length - 1][2] = +v;
            else if (c === 11) fit.push([+v, 0, 0]); else if (c === 21 && fit.length) fit[fit.length - 1][1] = +v; else if (c === 31 && fit.length) fit[fit.length - 1][2] = +v;
          });
          const src = ctrl.length ? ctrl : fit, zs = src.map(p => p[2]);
          const pts = ctrl.length > deg ? splinePts(deg, knots, ctrl, w.length === ctrl.length ? w : null) : fit.map(p => [p[0], p[1]]);
          const q = pts.map(p => T([...o([p[0], p[1], 0]).slice(0, 2), zs.length ? zs.reduce((s, z) => s + z, 0) / zs.length : 0]));
          addLine(q.map(p => [p[0], p[1]]), q.length ? q[0][2] : 0, layer);
        } else if (e.type === 'TEXT' || e.type === 'MTEXT' || e.type === 'ATTRIB') {
          let t = e.type === 'MTEXT' ? mtextPlain(g.filter(p => p[0] === 3).map(p => p[1]).join('') + g1(g, 1, '')) : g1(g, 1, '');
          const al = e.type !== 'MTEXT' && (+g1(g, 72, 0) || +g1(g, 73, 0) || +g1(g, 74, 0)) && g.some(p => p[0] === 11);
          const p = T([al ? g1(g, 11, 0) : g1(g, 10, 0), al ? g1(g, 21, 0) : g1(g, 20, 0), 0]);
          const h = g1(g, 40, 0) * (T.k || 1);
          if (t) texts.push({ x: p[0], y: p[1], t: String(t).trim(), h, layer });
        } else if (e.type === 'INSERT' && depth < 8) {
          const b = blocks[g1(g, 2, '')];
          if (!b) continue;
          const ix = g1(g, 10, 0), iy = g1(g, 20, 0), iz = g1(g, 30, 0), sx = g1(g, 41, 1) || 1, sy = g1(g, 42, 1) || 1, sz = g1(g, 43, 1) || 1;
          const rot = g1(g, 50, 0) * Math.PI / 180, cs = Math.cos(rot), sn = Math.sin(rot), bs = b.base;
          const T2 = p => {
            const x = (p[0] - bs[0]) * sx, y = (p[1] - bs[1]) * sy;
            const q = o([ix + x * cs - y * sn, iy + x * sn + y * cs, iz + ((p[2] || 0) - bs[2]) * sz]);
            return T(q);
          };
          T2.k = (T.k || 1) * Math.abs(sy);
          walk(b.ents, T2, layer, depth + 1);
        }
      }
    }
    const I = p => [p[0], p[1], p[2] || 0];
    I.k = 1;
    walk(top, I, '', 0);
    return { lines, texts, layers: [...layers], insunits: hdr.insunits };
  }
  const RIVER = /r[ií]o|quebrada|ca[nñ]o|drenaj|cauce|agua|river|stream/i;
  const numLabel = t => { const m = /^[^\d-]{0,8}(-?\d+(?:[.,]\d+)?)\s*(?:m|msnm|m\.s\.n\.m\.?)?$/i.exec(t.trim()); return m ? +m[1].replace(',', '.') : null; };
  /** cotas de las curvas sin elevación tomadas del texto (número) más cercano a cada una */
  function labelZ(lines, texts, diag) {
    const lab = texts.map(t => ({ ...t, v: numLabel(t.t) })).filter(t => t.v != null);
    if (!lab.length) return 0;
    const got = lines.map(() => []);
    lab.forEach(t => {
      let best = -1, bd = Infinity;
      lines.forEach((l, i) => { const d = polyDist([t.x, t.y], l.pts); if (d < bd) { bd = d; best = i; } });
      const tol = Math.max(3 * (t.h || 0), diag * 0.02);
      if (best >= 0 && bd <= tol) got[best].push({ v: t.v, d: bd });
    });
    let n = 0;
    lines.forEach((l, i) => { if (got[i].length) { got[i].sort((a, b) => a.d - b.d); l.z = got[i][0].v; l.lab = true; n++; } else l.z = null; });
    return n;
  }
  /** curvas en metros a partir de lo leído (unidades del dibujo × escala del papel) y capas activas */
  function buildCn() {
    const D = cn.dxf, f = D.u * (D.E || 1), off = new Set(D.off || []);
    let lines = D.all.filter(l => !off.has(l.layer)).map(l => ({ z: l.z, src: l.z != null, lab: l.lab, pts: l.pts.map(p => [p[0] * f, p[1] * f]), layer: l.layer }));
    cn.txt = (D.txt || []).filter(t => !off.has(t.layer)).map(t => ({ x: t.x * f, y: t.y * f, t: t.t, h: (t.h || 0) * f }));
    const total = lines.reduce((s, l) => s + l.pts.length, 0), step = Math.max(1, Math.ceil(total / 60000));
    if (step > 1) lines = lines.map(l => ({ z: l.z, src: l.src, lab: l.lab, layer: l.layer, pts: l.pts.filter((p, i) => i % step === 0 || i === l.pts.length - 1) }));
    // curvas intermedias sin número: se reconocen por su forma y su cota se deduce contando curvas entre las índice
    lines.forEach(l => { l.cont = l.z != null || contLike(l.pts); });
    const ix = segIndex(lines);
    D.inferred = inferZ(lines, ix);
    const known = lines.filter(l => l.z != null);
    const zs = [...new Set(known.map(l => Math.round(l.z * 1000) / 1000))].sort((a, b) => a - b);
    const diffs = [];
    for (let i = 1; i < zs.length; i++) diffs.push(Math.round((zs[i] - zs[i - 1]) * 1000) / 1000);
    const cnt = {}; diffs.forEach(v => { if (v > 0) cnt[v] = (cnt[v] || 0) + 1; });
    const eq = +(Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 0);
    // las líneas sin cota (marco, cuadrícula, textos) se dibujan en gris y no cuentan para las cotas
    Object.assign(cn, { lines: known, minor: lines.filter(l => l.z == null && l.cont), other: lines.filter(l => l.z == null && !l.cont), ix, ixLines: lines, eq, zmin: zs[0], zmax: zs[zs.length - 1], hasZ: zs.length > 1 || (zs.length === 1 && zs[0] !== 0), bbox: bboxOf(lines.flatMap(l => l.pts)) });
  }
  /** ¿parece una curva de nivel? (polilínea de 6 o más puntos que no es recta: descarta marco, cuadrícula y ejes) */
  function contLike(P) {
    if (P.length < 6) return false;
    let len = 0;
    for (let i = 0; i + 1 < P.length; i++) len += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
    const ch = Math.hypot(P[P.length - 1][0] - P[0][0], P[P.length - 1][1] - P[0][1]);
    return len > ch * 1.02 + 1e-9;
  }
  /** índice espacial de los segmentos de las curvas de nivel (con o sin cota) para contar cortes rápido */
  function segIndex(lines) {
    const segs = [];
    lines.forEach((l, li) => { if (l.cont) for (let k = 0; k + 1 < l.pts.length; k++) segs.push([l.pts[k], l.pts[k + 1], li]); });
    if (!segs.length) return null;
    const bb = bboxOf(segs.flatMap(q => [q[0], q[1]])), cs = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) / 120 || 1, map = new Map();
    const cell = (x, y) => [Math.floor((x - bb.x0) / cs), Math.floor((y - bb.y0) / cs)];
    segs.forEach((q, si) => {
      const [i0, j0] = cell(Math.min(q[0][0], q[1][0]), Math.min(q[0][1], q[1][1])), [i1, j1] = cell(Math.max(q[0][0], q[1][0]), Math.max(q[0][1], q[1][1]));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * 100003 + j; if (!map.has(k)) map.set(k, []); map.get(k).push(si); }
    });
    return { segs, map, cs, cell };
  }
  /** cortes del segmento a–b con las curvas de nivel: [{ li (curva), t (0 a 1 sobre a–b) }] */
  function crossings(ix, a, b) {
    if (!ix) return [];
    const [i0, j0] = ix.cell(Math.min(a[0], b[0]), Math.min(a[1], b[1])), [i1, j1] = ix.cell(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
    const seen = new Set(), out = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) (ix.map.get(i * 100003 + j) || []).forEach(si => {
      if (seen.has(si)) return; seen.add(si);
      const q = ix.segs[si], x = segX(a, b, q[0], q[1]);
      if (x) out.push({ li: q[2], t: x.t });
    });
    return out.sort((u, v) => u.t - v.t);
  }
  /** cota de las curvas sin número: entre dos curvas con cota a lados opuestos, contando las curvas que hay entre ellas
      (equidistancia = diferencia de cotas / intervalos); en el borde del plano, siguiendo el sentido de las dos curvas con
      cota más cercanas. Devuelve { n, E } (curvas deducidas y equidistancia) */
  function inferZ(lines, ix) {
    const C = lines.map((l, i) => i).filter(i => lines[i].cont);
    let E = 0, n = 0;
    const r3 = v => Math.round(v * 1000) / 1000;
    for (let pass = 0; pass < 8; pass++) {
      const known = C.filter(i => lines[i].z != null), unk = C.filter(i => lines[i].z == null);
      if (!known.length || !unk.length) break;
      const res = [];
      unk.forEach(i => {
        const U = lines[i], p = U.pts[Math.floor(U.pts.length / 2)];
        const near = known.map(j => ({ j, c: closest(p, lines[j].pts) })).sort((u, v) => u.c.d - v.c.d);
        const between = o => { const xs = crossings(ix, p, o.c.q).filter(x => x.li !== i && x.li !== o.j && x.t < 1 - 1e-6); return xs.some(x => lines[x.li].z != null) ? null : new Set(xs.map(x => x.li)).size; };
        const a = near[0], ca = between(a);
        if (ca == null) return;
        const v1 = [a.c.q[0] - p[0], a.c.q[1] - p[1]], za = lines[a.j].z;
        const b = near.slice(1).find(o => (o.c.q[0] - p[0]) * v1[0] + (o.c.q[1] - p[1]) * v1[1] < 0), cb = b ? between(b) : null;
        if (b && cb != null && lines[b.j].z !== za) res.push({ i, two: true, za, zb: lines[b.j].z, ca, cb });
        else { const f = near.find(o => lines[o.j].z !== za); if (f) res.push({ i, two: false, za, sg: Math.sign(za - lines[f.j].z), ca }); }
      });
      // entre dos curvas con número: la diferencia de cotas se divide en partes iguales entre las curvas que hay entre ellas
      const two = res.filter(r => r.two);
      if (!E && two.length) { const es = two.map(r => Math.abs(r.zb - r.za) / (r.ca + r.cb + 2)).sort((u, v) => u - v); E = es[Math.floor(es.length / 2)]; }
      let ch = 0;
      if (pass === 0 || two.length) two.forEach(r => { lines[r.i].z = r3(r.za + (r.ca + 1) * (r.zb - r.za) / (r.ca + r.cb + 2)); ch++; });
      // más allá de la última curva con número: la misma separación entre cotas
      if (!ch && E) res.filter(r => !r.two && r.sg).forEach(r => { lines[r.i].z = r3(r.za + r.sg * (r.ca + 1) * E); ch++; });
      n += ch;
      if (!ch) break;
    }
    return { n, E: Math.round(E * 1000) / 1000 };
  }
  /** índice de cortes de las curvas cargadas (las de ejemplo o generadas no lo traen hecho) */
  function cnIndex() {
    if (!cn) return null;
    if (cn.ix === undefined) { const all = cn.lines.concat(cn.minor || []); all.forEach(l => { l.cont = true; }); cn.ix = segIndex(all); cn.ixLines = all; }
    return cn.ix;
  }
  const cnIndexLines = () => (cnIndex() && cn.ixLines) || [];
  /** punto del trazado con el compás: sobre la curva de nivel más cercana al clic, donde la corta el círculo de radio a
      desde el último vértice; si el círculo no la alcanza, el punto más cercano de esa curva y la abertura que haría falta */
  function snapRoute(m, w, last) {
    const L = cnIndexLines();
    if (!L.length) return { p: w };
    let best = null;
    L.forEach((l, li) => { const c = closest(w, l.pts); if (!best || c.d < best.d) best = { li, d: c.d, q: c.q }; });
    const a = aUse(m);
    if (!best || best.d * view.k > 16) {
      // lejos de las curvas: el vértice queda a la distancia x del anterior, en la dirección del clic
      if (last && a) { const dx = w[0] - last.x, dy = w[1] - last.y, d = Math.hypot(dx, dy) || 1; return { p: [last.x + a * dx / d, last.y + a * dy / d], free: true, circle: true }; }
      return { p: w, free: true };
    }
    const line = L[best.li].pts;
    if (!last || !a) return { p: best.q, li: best.li };
    const c0 = [last.x, last.y], X = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const p = line[i], q = line[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], fx = p[0] - c0[0], fy = p[1] - c0[1];
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), Cc = fx * fx + fy * fy - a * a, D = B * B - 4 * A * Cc;
      if (A < 1e-18 || D < 0) continue;
      [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)].forEach(t => { if (t >= 0 && t <= 1) X.push([p[0] + t * dx, p[1] + t * dy]); });
    }
    if (X.length) { const p = X.reduce((u, v) => (Math.hypot(v[0] - w[0], v[1] - w[1]) < Math.hypot(u[0] - w[0], u[1] - w[1]) ? v : u)); return { p, li: best.li, circle: true }; }
    return { p: best.q, li: best.li, far: true, aNew: Math.hypot(best.q[0] - c0[0], best.q[1] - c0[1]) };
  }
  /** distancia x con la que se traza: la calculada (equidistancia / pendiente) o la x nueva que se eligió */
  function aUse(m) { const ac = aComp(m); return ac && m.aMode === 'nueva' && m.aNew > 0 ? m.aNew : ac; }
  /** barra del plano para elegir con qué distancia x se traza */
  function xBar(m) {
    const ac = aComp(m);
    if (!ac) return '';
    const nv = m.aMode === 'nueva' && m.aNew > 0, b = (k, on, t) => `<button class="tbtn${on ? ' on' : ''}" data-vpx="${k}">${t}</button>`;
    let x = `<div class="vp-xbar"><span>Distancia x:</span>${b('calc', !nv, `x calculada ${num(ac, 2)} m`)}`;
    if (m.aNew > 0) x += b('new', nv, `x nueva ${num(m.aNew, 2)} m`);
    if (m.aSug > 0 && !(nv && Math.abs(m.aSug - m.aNew) < 0.005)) x += b('sug', false, `Usar x nueva ${num(m.aSug, 2)} m (pend. ${num(ac * m.pc / m.aSug, 2)} %)`);
    return x + '</div>';
  }
  /** cambia la distancia x del trazado: 'calc' = x calculada, 'new' = x nueva escrita, 'sug' = la x nueva que hizo falta */
  function setX(m, kind) {
    if (kind === 'calc') { m.aMode = 'calc'; ARM.app.toast(`Se traza con la x calculada = ${num(aComp(m), 2)} m.`); return true; }
    if (kind === 'sug' && m.aSug > 0) m.aNew = Math.round(m.aSug * 100) / 100;
    if (!(m.aNew > 0)) { ARM.app.toast('Escribe primero la x nueva en el panel («Distancia x al trazar»).'); return false; }
    m.aMode = 'nueva'; m.aSug = null;
    ARM.app.toast(`Se traza con la x nueva = ${num(m.aNew, 2)} m (pendiente ${num(aComp(m) * m.pc / m.aNew, 2)} %).`);
    return true;
  }
  /** abertura del compás a = equidistancia / pendiente (la equidistancia escrita o, si falta, la de las curvas) */
  function aComp(m) { const eq = m.eq > 0 ? m.eq : cn && cn.eq > 0 ? cn.eq : 0; return eq > 0 && m.pc > 0 ? eq / (m.pc / 100) : null; }
  /** convierte lo leído del DXF en curvas de nivel (y ríos, si vienen en capas con ese nombre) */
  function loadDXF(text, name) {
    const d = parseDXF(text);
    if (!d.lines.length) return { error: 'El archivo no tiene polilíneas, líneas, arcos ni splines en la sección de entidades (puede estar en formato binario: guárdalo como DXF ASCII).' };
    const rivers = d.lines.filter(l => RIVER.test(l.layer || ''));
    const all = d.lines.filter(l => !RIVER.test(l.layer || ''));
    const bb = bboxOf(all.flatMap(l => l.pts)), diag = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0);
    // cotas: elevación de las polilíneas; si ninguna la tiene, el número escrito junto a cada curva
    let src = 'elev', labeled = 0;
    const nz = all.filter(l => Math.abs(l.z) > 1e-9);
    if (!nz.length) { labeled = labelZ(all, d.texts, diag); src = labeled ? 'texto' : 'none'; if (!labeled) all.forEach(l => { l.z = null; }); }
    else {
      // líneas con elevación 0 entre curvas con cota (marco, cuadrícula…): sin cota si 0 queda lejos del rango
      const zsn = nz.map(l => l.z), lo = Math.min(...zsn);
      if (lo > 0) all.forEach(l => { if (Math.abs(l.z) <= 1e-9) l.z = null; });
    }
    // unidades: las del archivo ($INSUNITS) o metros; si el dibujo cabe en una hoja, se pide la escala del papel
    const u = INSUNITS[d.insunits] || 1, ext = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) * u;
    const paper = ext > 0 && ext < 1.3 && u < 1;
    cn = { dxf: { all, txt: d.texts.map(t => ({ x: t.x, y: t.y, t: t.t, h: t.h, layer: t.layer })), u, E: 1, off: [], ins: d.insunits || 0, paper, src, labeled, nTxt: d.texts.length }, name: name || 'curvas.dxf', layers: d.layers };
    buildCn();
    bg = null;
    const f = u;
    return { rivers: rivers.map((l, i) => ({ name: (l.layer || 'Río') + (rivers.length > 1 ? ' ' + (i + 1) : ''), pts: l.pts.map(p => [p[0] * f, p[1] * f]), dxf: true })), stored: persist() };
  }
  /** cambia las unidades o la escala del papel del DXF y lleva al mismo factor todo lo trazado encima */
  function setDxfScale(m, u, E) {
    const D = cn && cn.dxf;
    if (!D) return false;
    const f0 = D.u * (D.E || 1), f1_ = (u || D.u) * (E || D.E || 1), r = f1_ / f0;
    D.u = u || D.u; D.E = E || D.E || 1;
    buildCn();
    if (Math.abs(r - 1) > 1e-12) {
      m.routes.forEach(rt => rt.pts.forEach(p => { if (ok(p.x)) { p.x *= r; p.y *= r; } }));
      (m.obl || []).forEach(o => { o.x *= r; o.y *= r; });
      (m.rivers || []).forEach(rv => { rv.pts = rv.pts.map(p => [p[0] * r, p[1] * r]); });
    }
    view.ready = false; persist();
    return true;
  }
  /** escala del papel del plano: la del DXF, la del PDF calibrado o la escrita en la línea de ceros */
  function paperE(m) {
    if (cn && cn.dxf && cn.dxf.E > 1) return cn.dxf.E;
    if (bg && bg.pdf && bg.calibrated && bg.pdf.E) return bg.pdf.E;
    return m && m.esc > 0 ? m.esc : null;
  }
  function bboxOf(pts) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return { x0, x1, y0, y1 };
  }

  /* ---------- geometría ---------- */
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  const polyDist = (p, pts) => { let d = Infinity; for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, segDist(p, pts[i], pts[i + 1])); return d; };
  /** punto más cercano de una polilínea */
  function closest(p, pts) {
    let best = { d: Infinity, q: pts[0] };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) best = { d, q };
    }
    return best;
  }
  /** cota en un punto: interpolada entre la curva más cercana y la más cercana de otra cota que quede al otro lado;
      si las dos quedan del mismo lado (el punto está fuera de las curvas) se extrapola, como máximo una equidistancia */
  function zAt(p) {
    if (!cn || !cn.hasZ) return null;
    const byZ = new Map();
    cn.lines.forEach(l => { const c = closest(p, l.pts), k = Math.round(l.z * 1000); if (!byZ.has(k) || byZ.get(k).d > c.d) byZ.set(k, { z: l.z, d: c.d, q: c.q }); });
    const arr = [...byZ.values()].sort((a, b) => a.d - b.d);
    if (!arr.length) return null;
    const near = arr[0];
    if (near.d < 1e-6 || arr.length < 2) return { z: near.z, near, far: null };
    const v1 = [near.q[0] - p[0], near.q[1] - p[1]];
    const opp = arr.slice(1).find(o => (o.q[0] - p[0]) * v1[0] + (o.q[1] - p[1]) * v1[1] < 0 && o.z !== near.z);
    if (opp) return { z: near.z + (opp.z - near.z) * near.d / (near.d + opp.d), near, far: opp };
    const far = arr.slice(1).find(o => o.z !== near.z);
    if (!far) return { z: near.z, near, far: null };
    const sp = Math.hypot(far.q[0] - near.q[0], far.q[1] - near.q[1]) || 1, eq = cn.eq || Math.abs(far.z - near.z);
    const dz = Math.max(-eq, Math.min(eq, (near.z - far.z) * near.d / sp));
    return { z: near.z + dz, near, far, out: true };
  }
  function segX(a, b, c, d) {
    const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-12) return null;
    const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, p: [a[0] + t * r[0], a[1] + t * r[1]] } : null;
  }

  /* ---------- sincronización con el perfil y revisiones ---------- */
  const hasPlan = r => r.pts.length > 0 && r.pts.every(p => ok(p.x) && ok(p.y));
  /** actualiza abscisas (y cotas, si hay curvas) de las rutas trazadas en planta */
  function sync(z) {
    z.routes.forEach(r => {
      if (!hasPlan(r)) return;
      let s = ok(r.abs0) ? r.abs0 : 0;
      r.pts.forEach((p, i) => {
        if (i > 0) s += Math.hypot(p.x - r.pts[i - 1].x, p.y - r.pts[i - 1].y);
        p.abs = Math.round(s * 1000) / 1000;
        if (!p.cotaMan) { const q = zAt([p.x, p.y]); if (q) p.cota = Math.round(q.z * 100) / 100; }
      });
    });
  }
  /** cruces de río y puntos obligados de cada ruta trazada en planta */
  function checks(z) {
    return z.routes.map(r => {
      if (!hasPlan(r)) return null;
      const P = r.pts.map(p => [p.x, p.y]);
      const cross = [];
      (z.rivers || []).forEach(rv => {
        for (let i = 0; i + 1 < P.length; i++) for (let j = 0; j + 1 < rv.pts.length; j++) {
          const x = segX(P[i], P[i + 1], rv.pts[j], rv.pts[j + 1]);
          if (x) cross.push({ river: rv.name, p: x.p, abs: r.pts[i].abs + x.t * (r.pts[i + 1].abs - r.pts[i].abs) });
        }
      });
      const tol = z.tol > 0 ? z.tol : 10;
      // con la ruta terminada, el paso por los puntos obligados se mide sobre el eje con curvas
      const fa = z.fin && z.fin.on ? finalAlign(r, z) : null, path = fa ? fa.path : P;
      const obl = (z.obl || []).map(o => { const d = path.length > 1 ? polyDist([o.x, o.y], path) : Math.hypot(o.x - path[0][0], o.y - path[0][1]); return { o, d, ok: d <= tol }; });
      return { cross: cross.sort((a, b) => a.abs - b.abs), obl };
    });
  }

  /* ---------- trazado definitivo: curva circular en cada PI ---------- */
  /** curvas de la ruta: Δ en cada vértice interior, T = R·tan(Δ/2), Lc = cΔ/Gc, PC, PT, centro y abscisas continuas
      sobre el eje definitivo; revisa que las tangentes quepan entre vértices (entretangencia ≥ 0) */
  /** cuerda unidad automática según el radio (curvas cerradas con cuerdas cortas) */
  const cAuto = R => (R < 20 ? 2.5 : R < 60 ? 5 : 10);
  /** azimut desde el norte, sentido horario (x = este, y = norte) */
  const azOf = u => ((Math.atan2(u[0], u[1]) / V.D2R) + 360) % 360;
  function finalAlign(r, z) {
    if (!hasPlan(r) || r.pts.length < 2) return null;
    const P = r.pts.map(p => [p.x, p.y]), n = P.length;
    const f = z.fin || {}, cFix = f.c > 0 ? f.c : null, arc = f.lc === 'arco', emin = f.emin > 0 ? f.emin : 0;
    const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L, L]; };
    const curves = [];
    let cnum = 0;
    for (let i = 1; i < n - 1; i++) {
      const u = unit(P[i - 1], P[i]), w = unit(P[i], P[i + 1]);
      const cr = u[0] * w[1] - u[1] * w[0], dt = Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]));
      const D = Math.acos(dt) / V.D2R; // deflexión (grados)
      const own = r.Rpi && r.Rpi[i] > 0 ? r.Rpi[i] : null, R = own || (f.R > 0 ? f.R : null);
      const cv = { i, name: r.pts[i].name, PI: P[i], D, dir: cr < 0 ? 'D' : 'I', R, own: !!own, u, w, azIn: azOf(u), azOut: azOf(w) };
      if (D < 1e-6 || !R) { cv.none = true; curves.push(cv); continue; }
      const h = D / 2 * V.D2R;
      cv.num = ++cnum;
      cv.c = cFix || cAuto(R);
      cv.T = R * Math.tan(h);
      cv.G = V.gradeOf(R, cv.c);
      cv.Lc = arc ? R * D * V.D2R : cv.c * D / cv.G;
      cv.CL = 2 * R * Math.sin(h);
      cv.E = R * (1 / Math.cos(h) - 1);
      cv.M = R * (1 - Math.cos(h));
      cv.PC = [P[i][0] - cv.T * u[0], P[i][1] - cv.T * u[1]];
      cv.PT = [P[i][0] + cv.T * w[0], P[i][1] + cv.T * w[1]];
      const nl = cr < 0 ? [u[1], -u[0]] : [-u[1], u[0]]; // normal hacia el centro (derecha o izquierda)
      cv.O = [cv.PC[0] + R * nl[0], cv.PC[1] + R * nl[1]];
      const bis = [P[i][0] - cv.O[0], P[i][1] - cv.O[1]], lb = Math.hypot(bis[0], bis[1]) || 1;
      cv.MID = [cv.O[0] + R * bis[0] / lb, cv.O[1] + R * bis[1] / lb]; // punto medio del arco (sobre la externa)
      curves.push(cv);
    }
    // entretangencias y abscisas sobre el eje definitivo
    const segs = [];
    for (let i = 0; i < n - 1; i++) {
      const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
      const tA = i > 0 && curves[i - 1] && !curves[i - 1].none ? curves[i - 1].T : 0, tB = i < n - 2 && curves[i] && !curves[i].none ? curves[i].T : 0;
      // entre dos curvas se exige la entretangencia mínima; en los extremos basta con que la curva quepa
      const both = tA > 0 && tB > 0, need = tA + tB + (both ? emin : 0), free = L - tA - tB;
      segs.push({ i, L, free, need, emin: both ? emin : 0, ok: L - need >= -1e-6, cross: free < -1e-6 });
    }
    // curvas con errores: se traslapan con la vecina (o no dejan la entretangencia mínima)
    const errors = [];
    segs.forEach(sg => {
      if (sg.ok) return;
      const a = r.pts[sg.i].name, b = r.pts[sg.i + 1].name;
      [curves[sg.i - 1], curves[sg.i]].forEach(cv => { if (cv && !cv.none) cv.bad = true; });
      errors.push({ seg: sg.i, txt: sg.cross
        ? `Tramo ${a}–${b}: las curvas se chocan. Mide ${sg.L.toFixed(2)} m y necesita al menos ${sg.need.toFixed(2)} m (T de la curva en ${a} + T de la curva en ${b}${sg.emin ? ` + ${sg.emin} m de entretangencia` : ''}); faltan ${(sg.need - sg.L).toFixed(2)} m. Reduce los radios o separa los vértices.`
        : `Tramo ${a}–${b}: la recta entre las curvas es de ${sg.free.toFixed(2)} m, menor que la entretangencia mínima de ${sg.emin} m; faltan ${(sg.need - sg.L).toFixed(2)} m.` });
    });
    const abs0 = ok(r.abs0) ? r.abs0 : 0;
    let s = abs0;
    // tramos del eje definitivo (rectas y arcos) con su abscisa inicial y final, para ubicar abscisas sobre la planta
    const pieces = [];
    let at = P[0];
    curves.forEach((cv, k) => {
      const seg = segs[k];
      const tA = k > 0 && !curves[k - 1].none ? curves[k - 1].T : 0;
      const straight = seg.L - tA - (cv.none ? 0 : cv.T);
      if (cv.none) { pieces.push({ kind: 'line', a: at, b: cv.PI, s0: s, s1: s + seg.L - tA }); s += seg.L - tA; cv.absPI = s; at = cv.PI; return; }
      pieces.push({ kind: 'line', a: at, b: cv.PC, s0: s, s1: s + straight });
      cv.before = straight;
      s += straight; cv.absPC = s; cv.absPI = s + cv.T;
      pieces.push({ kind: 'arc', cv, s0: s, s1: s + cv.Lc });
      s += cv.Lc; cv.absPT = s; at = cv.PT;
    });
    const lastSeg = segs[n - 2], tLast = curves.length && !curves[curves.length - 1].none ? curves[curves.length - 1].T : 0;
    pieces.push({ kind: 'line', a: at, b: P[n - 1], s0: s, s1: s + lastSeg.L - tLast });
    s += lastSeg.L - tLast;
    // recta después del PT: hasta el PC (o PI sin curva) siguiente o hasta el final
    pieces.forEach((pc, j) => { if (pc.kind === 'arc') { const nx = pieces[j + 1]; pc.cv.after = nx ? nx.s1 - nx.s0 : 0; } });
    // polilínea del eje definitivo para dibujar
    const arcPts = (cv, m) => { const a0 = Math.atan2(cv.PC[1] - cv.O[1], cv.PC[0] - cv.O[0]), sg = cv.dir === 'D' ? -1 : 1, out = []; for (let j = 0; j <= m; j++) { const a = a0 + sg * cv.D * V.D2R * j / m; out.push([cv.O[0] + cv.R * Math.cos(a), cv.O[1] + cv.R * Math.sin(a)]); } return out; };
    const path = [P[0]];
    curves.forEach(cv => {
      if (cv.none) { path.push(cv.PI); return; }
      cv.path = arcPts(cv, Math.max(8, Math.ceil(cv.D / 3)));
      cv.path.forEach(q => path.push(q));
    });
    path.push(P[n - 1]);
    const Lpoly = segs.reduce((a, g) => a + g.L, 0);
    /** punto y dirección del eje definitivo en la abscisa x */
    const pointAt = x => {
      const pc = pieces.find(p => x >= p.s0 - 1e-9 && x <= p.s1 + 1e-9) || (x < abs0 ? pieces[0] : pieces[pieces.length - 1]);
      if (pc.kind === 'line') { const L = pc.s1 - pc.s0, t = L > 0 ? (x - pc.s0) / L : 0, d = unit(pc.a, pc.b); return { p: [pc.a[0] + t * (pc.b[0] - pc.a[0]), pc.a[1] + t * (pc.b[1] - pc.a[1])], d }; }
      const cv = pc.cv, frac = (x - pc.s0) / (pc.s1 - pc.s0), a0 = Math.atan2(cv.PC[1] - cv.O[1], cv.PC[0] - cv.O[0]), sg = cv.dir === 'D' ? -1 : 1, a = a0 + sg * cv.D * V.D2R * frac;
      return { p: [cv.O[0] + cv.R * Math.cos(a), cv.O[1] + cv.R * Math.sin(a)], d: [-sg * Math.sin(a), sg * Math.cos(a)] };
    };
    return { curves, segs, path, pieces, pointAt, abs0, absEnd: s, Lfin: s - abs0, Lpoly, c: cFix, arc, emin, errors, ok: segs.every(g => g.ok) };
  }

  /* ---------- reglas del trazado: la ruta no se cruza a sí misma y cada curva de nivel tiene como máximo dos puntos ---------- */
  const lvKey = zv => Math.round(zv * 1000);
  /** cortes de un tramo con las curvas de nivel DXF, agrupados por cota */
  function cutsOf(a, b, into) {
    if (!cn || !cn.hasZ) return into;
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    cn.lines.forEach(l => {
      for (let j = 0; j + 1 < l.pts.length; j++) {
        const p = l.pts[j], q = l.pts[j + 1];
        if (Math.max(p[0], q[0]) < x0 || Math.min(p[0], q[0]) > x1 || Math.max(p[1], q[1]) < y0 || Math.min(p[1], q[1]) > y1) continue;
        const x = segX(a, b, p, q);
        if (x) { const k = lvKey(l.z); if (!into.has(k)) into.set(k, { z: l.z, pts: [] }); into.get(k).pts.push(x.p); }
      }
    });
    return into;
  }
  const issueCache = new Map();
  /** problemas de la poligonal de una ruta: cruces entre sus tramos y curvas de nivel con más de dos puntos */
  function issues(r) {
    if (!hasPlan(r) || r.pts.length < 2) return { cross: [], levels: [], errors: [] };
    // con la ruta terminada activa (y sin curvas traslapadas) los cortes con las curvas de nivel se miden sobre el eje con curvas
    const z = ARM.viasRutas ? ARM.viasRutas.model() : null, fa = z && z.fin && z.fin.on && r.pts.length > 2 ? finalAlign(r, z) : null, onAxis = !!(fa && fa.ok);
    const key = JSON.stringify(r.pts.map(p => [p.x, p.y, p.cota])) + JSON.stringify(r.Rpi || {}) + (onAxis ? JSON.stringify(z.fin) : '') + '|' + (cn ? cn.lines.length + ':' + cn.zmin + ':' + cn.zmax : '');
    if (issueCache.has(key)) return issueCache.get(key);
    const P = r.pts.map(p => [p.x, p.y]), N = r.pts, AX = onAxis ? fa.path : P;
    const cross = [];
    for (let i = 0; i + 1 < P.length; i++) for (let j = i + 2; j + 1 < P.length; j++) {
      const x = segX(P[i], P[i + 1], P[j], P[j + 1]);
      if (x) cross.push({ i, j, p: x.p });
    }
    const levels = [];
    // con curvas DXF: cortes de toda la poligonal con cada curva de nivel (un vértice sobre la curva cuenta una vez)
    if (cn && cn.hasZ) {
      const m = new Map();
      for (let i = 0; i + 1 < AX.length; i++) cutsOf(AX[i], AX[i + 1], m);
      m.forEach(v => {
        const u = [];
        v.pts.forEach(p => { if (!u.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01)) u.push(p); });
        if (u.length > 2) levels.push({ z: v.z, n: u.length, pts: u, kind: 'cut' });
      });
    } else {
      // sin curvas DXF: vértices con la misma cota (puestos sobre la misma curva de nivel)
      const g = new Map();
      N.forEach((p, i) => { if (!ok(p.cota)) return; const k = Math.round(p.cota * 100); if (!g.has(k)) g.set(k, []); g.get(k).push(i); });
      g.forEach((ids, k) => { if (ids.length > 2) levels.push({ z: k / 100, n: ids.length, pts: ids.map(i => P[i]), names: ids.map(i => N[i].name), kind: 'pts' }); });
    }
    const errors = cross.map(c => ({ txt: `La ruta se cruza a sí misma: el tramo ${N[c.i].name}–${N[c.i + 1].name} corta al tramo ${N[c.j].name}–${N[c.j + 1].name}. Una ruta no puede pasar dos veces por el mismo sitio: mueve o borra vértices.` }))
      .concat(levels.map(l => ({ txt: l.kind === 'cut'
        ? `La curva de nivel ${trim(l.z, 2)} m tiene ${l.n} puntos de la ruta${onAxis ? ' (sobre el eje con curvas)' : ''} (máximo 2): la ruta sube y baja varias veces por la misma curva. Reordena el trazado.`
        : `Los vértices ${l.names.join(', ')} están en la misma curva de nivel (cota ${trim(l.z, 2)} m): cada curva de nivel puede tener como máximo 2 puntos de la ruta.` })));
    const out = { cross, levels, errors };
    if (issueCache.size > 50) issueCache.clear();
    issueCache.set(key, out);
    return out;
  }
  /** al trazar: ¿el tramo del último vértice al punto w cruza la ruta o deja una curva de nivel con más de dos puntos? */
  function newSegCheck(r, w) {
    const lv = r.pts.filter(p => ok(p.x)), n = lv.length;
    if (!n) return { cross: null, level: null };
    const a = [lv[n - 1].x, lv[n - 1].y];
    let cross = null;
    for (let i = 0; i + 2 < n; i++) { const x = segX(a, w, [lv[i].x, lv[i].y], [lv[i + 1].x, lv[i + 1].y]); if (x && x.t > 1e-6) { cross = { i, name: `${lv[i].name}–${lv[i + 1].name}` }; break; } }
    let level = null;
    if (cn && cn.hasZ) {
      const m = new Map();
      for (let i = 0; i + 1 < n; i++) cutsOf([lv[i].x, lv[i].y], [lv[i + 1].x, lv[i + 1].y], m);
      const add = cutsOf(a, w, new Map());
      add.forEach((v, k) => { const old = m.has(k) ? m.get(k).pts : [], u = []; old.concat(v.pts).forEach(p => { if (!u.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01)) u.push(p); }); if (u.length > 2 && (!level || u.length > level.n)) level = { z: v.z, n: u.length }; });
    }
    return { cross, level };
  }
  /** un tramo de la línea de ceros, de a a b: curvas de nivel que salta (cortadas por dentro del tramo, sin contar las
      de sus extremos), intervalos entre curvas k = saltadas + 1, y la abertura del compás que exige: el tramo no puede
      medir más de k·a (a = equidistancia / pendiente). Si mide más, la abertura necesaria es L/k y su pendiente eq/(L/k). */
  function stepCheck(a, b, m, axNew) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), out = { L, skip: 0, k: 1 };
    if (!(L > 1e-9)) return out;
    const ix = cnIndex();
    if (ix) {
      // cotas que pasa el tramo: las curvas que corta o a las que llega, sin contar la de su punto de partida
      const tol = Math.max(0.01, L * 0.01), pass = new Set();
      crossings(ix, a, b).forEach(x => { if (x.t * L > tol) pass.add(x.li); });
      cnIndexLines().forEach((l, li) => { if (!pass.has(li) && polyDist(b, l.pts) <= tol && polyDist(a, l.pts) > tol) pass.add(li); });
      out.skip = pass.size; out.k = Math.max(1, out.skip); out.bad3 = out.skip >= 2;
    }
    const ac = aComp(m);
    if (ac && ix) {
      const x = L / out.k, same = v => v > 0 && Math.abs(x - v) <= Math.max(0.01, v * 0.005);
      out.a = ac; out.x = x; out.pNew = ac * m.pc / x;
      out.xCalc = same(ac); out.xNew = !out.xCalc && same(axNew === undefined ? (m.aMode === 'nueva' ? m.aNew : 0) : axNew);
      out.over = !out.xCalc; out.aNew = x; out.otra = !out.xCalc && !out.xNew;
    }
    return out;
  }
  /** revisión de cota en cota de toda una ruta: tramos que pasan dos o más cotas y que superan la abertura */
  function steps(r, m) {
    const lv = r ? r.pts.filter(p => ok(p.x)) : [], rows = [];
    if (!cnIndex()) return { rows, n3: 0, nOver: 0, nBad: 0, on: false };
    for (let i = 0; i + 1 < lv.length; i++) rows.push({ a: lv[i], b: lv[i + 1], sc: stepCheck([lv[i].x, lv[i].y], [lv[i + 1].x, lv[i + 1].y], m, lv[i + 1].ax || 0) });
    return { rows, n3: rows.filter(q => q.sc.bad3).length, nOver: rows.filter(q => q.sc.xNew).length, nBad: rows.filter(q => q.sc.otra).length, on: true };
  }
  const stepTxt = (sc, pE) => `x = ${num(sc.aNew, 2)} m${pE ? ` (${num(sc.aNew / pE * 100, 2)} cm en el papel)` : ''} → pendiente ${num(sc.pNew, 2)} %`;

  /* ---------- vista ---------- */
  function contentBox(z) {
    const pts = [];
    if (cn && cn.bbox && isFinite(cn.bbox.x0)) { const b = cn.bbox; pts.push([b.x0, b.y0], [b.x1, b.y1]); }
    if (bg) pts.push([0, 0], [bg.w * bg.s, -bg.h * bg.s]);
    z.routes.forEach(r => r.pts.forEach(p => { if (ok(p.x)) pts.push([p.x, p.y]); }));
    (z.obl || []).forEach(o => pts.push([o.x, o.y]));
    (z.rivers || []).forEach(rv => rv.pts.forEach(p => pts.push(p)));
    return pts.length ? bboxOf(pts) : null;
  }
  function fitView(W, H, z) {
    const b = contentBox(z);
    if (!b) { view.cx = 0; view.cy = 0; view.k = 1; view.ready = true; return; }
    const bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(b.y1 - b.y0, 1);
    view.k = Math.min((W - 60) / bw, (H - 110) / bh);
    view.cx = (b.x0 + b.x1) / 2; view.cy = (b.y0 + b.y1) / 2; view.ready = true;
  }
  let lastW = 800, lastH = 500;
  const toS = (x, y) => [lastW / 2 + (x - view.cx) * view.k, lastH / 2 - 10 - (y - view.cy) * view.k];
  const toW = (sx, sy) => [view.cx + (sx - lastW / 2) / view.k, view.cy - (sy - lastH / 2 + 10) / view.k];
  const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#dc2626'];

  function figure(W, H, cls) {
    const m = ARM.viasRutas.model();
    lastW = W; lastH = H;
    if (!view.ready) fitView(W, H, m);
    let g = '';
    // fondo
    if (bg) {
      const [x, y] = toS(0, 0);
      g += `<image href="${bg.src}" x="${f1(x)}" y="${f1(y)}" width="${f1(bg.w * bg.s * view.k)}" height="${f1(bg.h * bg.s * view.k)}" preserveAspectRatio="none" opacity="0.92"/>`;
    }
    if (cn) {
      const idx = cn.eq ? cn.eq * 5 : 0;
      let thin = '', thick = '', labs = '';
      cn.lines.forEach(l => {
        const d = l.pts.map((p, i) => { const s = toS(p[0], p[1]); return `${i ? 'L' : 'M'}${f1(s[0])} ${f1(s[1])}`; }).join('');
        // plano tal cual: con DXF solo se resaltan las curvas que traían número y solo se escriben los textos del archivo
        const major = cn.dxf ? (cn.dxf.src === 'texto' ? !!l.lab : l.src && idx && Math.abs(l.z / idx - Math.round(l.z / idx)) < 1e-6) : idx && Math.abs(l.z / idx - Math.round(l.z / idx)) < 1e-6;
        if (major && cn.dxf) thick += d;
        else if (major) { thick += d; const mid = l.pts[Math.floor(l.pts.length / 2)], s = toS(mid[0], mid[1]); if (s[0] > 0 && s[0] < W && s[1] > 0 && s[1] < H) labs += `<text class="vp-cnl" x="${f1(s[0])}" y="${f1(s[1])}">${trim(l.z, 2)}</text>`; }
        else thin += d;
      });
      (cn.minor || []).forEach(l => { thin += l.pts.map((p, i) => { const s = toS(p[0], p[1]); return `${i ? 'L' : 'M'}${f1(s[0])} ${f1(s[1])}`; }).join(''); });
      if (cn.dxf && cn.txt) cn.txt.forEach(t => { const s = toS(t.x, t.y); if (s[0] > -50 && s[0] < W + 50 && s[1] > -20 && s[1] < H + 20) labs += `<text class="vp-cnl dxf" x="${f1(s[0])}" y="${f1(s[1])}" style="font-size:${f1(Math.max(8, Math.min(14, (t.h || 0) * view.k)))}px">${esc(t.t)}</text>`; });
      const oth = (cn.other || []).map(l => l.pts.map((p, i) => { const s = toS(p[0], p[1]); return `${i ? 'L' : 'M'}${f1(s[0])} ${f1(s[1])}`; }).join('')).join('');
      g += `${oth ? `<path d="${oth}" class="vp-cn other"/>` : ''}<path d="${thin}" class="vp-cn"/><path d="${thick}" class="vp-cn major"/>${labs}`;
    }
    // ríos
    (m.rivers || []).forEach((rv, i) => {
      if (!rv.pts.length) return;
      g += `<polyline points="${rv.pts.map(p => toS(p[0], p[1]).map(f1).join(',')).join(' ')}" class="vp-river${i === m.riverEdit ? ' edit' : ''}"/>`;
      const s = toS(rv.pts[Math.floor(rv.pts.length / 2)][0], rv.pts[Math.floor(rv.pts.length / 2)][1]);
      g += `<text class="vp-rl" x="${f1(s[0] + 6)}" y="${f1(s[1] - 6)}">${esc(rv.name)}</text>`;
    });
    // rutas
    const ck = checks(m);
    m.routes.forEach((r, ri) => {
      const P = r.pts.filter(p => ok(p.x));
      if (!P.length) return;
      const col = COLORS[ri % COLORS.length], act = ri === (m.active || 0);
      const fa = m.fin && m.fin.on ? finalAlign(r, m) : null;
      g += `<polyline points="${P.map(p => toS(p.x, p.y).map(f1).join(',')).join(' ')}" class="vp-route${act ? ' act' : ''}${fa ? ' ghost' : ''}" style="stroke:${col}"/>`;
      // con radio definido se revisa siempre que las curvas quepan: tramos en rojo si se chocan
      // cruces de la ruta consigo misma y curvas de nivel con más de dos puntos
      if (P.length === r.pts.length) {
        const is = issues(r);
        is.cross.forEach(c => { [c.i, c.j].forEach(i => { const s1 = toS(r.pts[i].x, r.pts[i].y), s2 = toS(r.pts[i + 1].x, r.pts[i + 1].y); g += `<line x1="${f1(s1[0])}" y1="${f1(s1[1])}" x2="${f1(s2[0])}" y2="${f1(s2[1])}" class="vp-badseg"/>`; }); const s = toS(c.p[0], c.p[1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="9" class="vp-xmark"/><path d="M${f1(s[0] - 5)} ${f1(s[1] - 5)}l10 10m0-10l-10 10" class="vp-xline"/><text class="vp-bad" x="${f1(s[0])}" y="${f1(s[1] - 14)}">⚠ la ruta se cruza</text>`; });
        is.levels.forEach(l => { l.pts.forEach(p => { const s = toS(p[0], p[1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="6" class="vp-lvmark"/>`; }); const s = toS(l.pts[l.pts.length - 1][0], l.pts[l.pts.length - 1][1]); g += `<text class="vp-bad" x="${f1(s[0])}" y="${f1(s[1] + 20)}">⚠ curva ${trim(l.z, 1)} m: ${l.n} puntos (máx. 2)</text>`; });
      }
      const fchk = fa || (P.length === r.pts.length && P.length > 2 ? finalAlign(r, m) : null);
      if (fchk && !fa) fchk.segs.forEach(sg => { if (!sg.ok) { const a = r.pts[sg.i], b = r.pts[sg.i + 1], s1 = toS(a.x, a.y), s2 = toS(b.x, b.y), s = toS((a.x + b.x) / 2, (a.y + b.y) / 2); g += `<line x1="${f1(s1[0])}" y1="${f1(s1[1])}" x2="${f1(s2[0])}" y2="${f1(s2[1])}" class="vp-badseg"/><text class="vp-bad" x="${f1(s[0])}" y="${f1(s[1] - 8)}">⚠ ${sg.cross ? 'se chocan' : 'entretangencia corta'} (faltan ${num(sg.need - sg.L, 1)} m)</text>`; } });
      if (fa) {
        // ruta terminada: tangentes y curvas circulares
        g += `<polyline points="${fa.path.map(p => toS(p[0], p[1]).map(f1).join(',')).join(' ')}" class="vp-final" style="stroke:${col}"/>`;
        fa.curves.forEach((cv, k) => {
          if (cv.none) return;
          [['PC', cv.PC], ['PT', cv.PT]].forEach(([lab, q]) => { const s = toS(q[0], q[1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="3" class="vp-pcpt"/><text class="vp-pcl" x="${f1(s[0] + 5)}" y="${f1(s[1] + 12)}">${lab}${k + 1}</text>`; });
          const s = toS(cv.PI[0], cv.PI[1]);
          g += `<text class="vp-cvl" x="${f1(s[0])}" y="${f1(s[1] + 22)}" style="fill:${col}">C${k + 1} · R ${trim(cv.R, 1)}</text>`;
        });
        fa.curves.forEach(cv => { if (cv.bad && cv.path) g += `<polyline points="${cv.path.map(p => toS(p[0], p[1]).map(f1).join(',')).join(' ')}" class="vp-badarc"/>`; });
        fa.segs.forEach(sg => { if (!sg.ok) { const a = r.pts[sg.i], b = r.pts[sg.i + 1], s1 = toS(a.x, a.y), s2 = toS(b.x, b.y), s = toS((a.x + b.x) / 2, (a.y + b.y) / 2); g += `<line x1="${f1(s1[0])}" y1="${f1(s1[1])}" x2="${f1(s2[0])}" y2="${f1(s2[1])}" class="vp-badseg"/><text class="vp-bad" x="${f1(s[0])}" y="${f1(s[1] - 8)}">⚠ ${sg.cross ? 'se chocan' : 'entretangencia corta'} (faltan ${num(sg.need - sg.L, 1)} m)</text>`; } });
      }
      P.forEach(p => { const s = toS(p.x, p.y); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="${act ? 4.5 : 3.5}" class="vp-v" style="stroke:${col}"/><text class="vp-vl" x="${f1(s[0] + 7)}" y="${f1(s[1] - 7)}">${esc(p.name)}${ok(p.cota) ? ` · ${trim(p.cota, 1)}` : ''}</text>`; });
      const c = ck[ri];
      if (c) c.cross.forEach(x => { const s = toS(x.p[0], x.p[1]); g += `<rect x="${f1(s[0] - 7)}" y="${f1(s[1] - 4)}" width="14" height="8" rx="2" class="vp-bridge"/>`; });
    });
    // puntos obligados
    (m.obl || []).forEach(o => {
      const s = toS(o.x, o.y), okAll = ck.some(c => c && c.obl.find(q => q.o === o && q.ok));
      g += `<path d="M${f1(s[0])} ${f1(s[1] - 9)}l8 9-8 9-8-9z" class="vp-obl${okAll ? ' ok' : ''}"/><text class="vp-ol" x="${f1(s[0] + 10)}" y="${f1(s[1] + 4)}">${esc(o.name)}</text>`;
    });
    // círculo del compás en el último vértice de la ruta activa
    const R = m.routes[m.active || 0], lastV = R && R.pts.filter(p => ok(p.x)).slice(-1)[0];
    const a = aUse(m);
    if (m.tool === 'route' && lastV && a) { const s = toS(lastV.x, lastV.y); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="${f1(a * view.k)}" class="vp-compass"/>`; }
    let live = '';
    if (m.tool === 'route' && lastV && hover) {
      const sn = snapRoute(m, [hover.x, hover.y], lastV), ss = toS(sn.p[0], sn.p[1]), hv = { x: sn.p[0], y: sn.p[1], sx: ss[0], sy: ss[1] };
      const s = toS(lastV.x, lastV.y), L2 = Math.hypot(hv.x - lastV.x, hv.y - lastV.y);
      const lv = R.pts.filter(p => ok(p.x)), n = lv.length, prev = n > 1 ? lv[n - 2] : null, f = m.fin || {}, emin = f.emin > 0 ? f.emin : 0;
      const Rv = (R.Rpi && R.Rpi[n - 1] > 0 ? R.Rpi[n - 1] : null) || (f.R > 0 ? f.R : null);
      const pE = paperE(m);
      let bad = false, txt = `L = ${num(L2, 1)} m${pE ? ` (${num(L2 / pE * 100, 2)} cm en el papel 1:${trim(pE, 0)})` : ''}`;
      const nc = newSegCheck(R, [hv.x, hv.y]);
      if (nc.cross) { bad = true; txt += ` · ⛔ cruza el tramo ${esc(nc.cross.name)}: aquí no se puede poner el vértice`; }
      if (nc.level) { bad = true; txt += ` · ⛔ la curva de nivel ${trim(nc.level.z, 1)} m quedaría con ${nc.level.n} puntos (máx. 2)`; }
      const sc = stepCheck([lastV.x, lastV.y], [hv.x, hv.y], m);
      const xName = m.aMode === 'nueva' && m.aNew > 0 ? 'x nueva' : 'x calculada';
      if (sn.circle) txt += sn.free ? ` · a la ${xName} = ${num(a, 2)} m (acerca el cursor a una curva de nivel)` : ` · sobre la curva, a la ${xName} = ${num(a, 2)} m`;
      if (sn.far) { const aN = sn.aNew, pN = aComp(m) * m.pc / aN; bad = true; txt += ` · ⛔ con la ${xName} = ${num(a, 2)} m el compás no corta esta curva: x nueva = ${num(aN, 2)} m${pE ? ` (${num(aN / pE * 100, 2)} cm en el papel)` : ''} → pendiente ${num(pN, 2)} %. Toca para proponerla`; }
      if (cnIndex()) txt += ` · pasa ${sc.skip} cota${sc.skip === 1 ? '' : 's'}`;
      if (sc.bad3) { bad = true; txt += ' · ⛔ pasa dos o más cotas: el trazado va de cota en cota'; }
      else if (sc.otra && !sn.far) { bad = true; txt += ` · ⛔ este tramo no usa la x calculada (${num(sc.a, 2)} m)${m.aMode === 'nueva' && m.aNew > 0 ? ` ni la x nueva (${num(m.aNew, 2)} m)` : ''}: haría falta ${stepTxt(sc, pE)}`; }
      if (prev && L2 > 1e-6) {
        // curva que se formará en el último vértice con el tramo que se está trazando
        const u = [lastV.x - prev.x, lastV.y - prev.y], L1 = Math.hypot(u[0], u[1]), w = [hv.x - lastV.x, hv.y - lastV.y];
        const D = Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (L1 * L2 || 1)))) / V.D2R;
        txt += ` · Δ = ${V.dms(D, 0)}`;
        if (Rv) {
          const Tv = Rv * Math.tan(D / 2 * V.D2R);
          const fa0 = n > 2 ? finalAlign({ pts: lv.slice(0, n), Rpi: R.Rpi, abs0: R.abs0 }, m) : null, cp = fa0 && fa0.curves.find(c => c.i === n - 2), Tp = cp && !cp.none ? cp.T : 0;
          const need1 = Tp + Tv + (Tp > 0 && Tv > 0 ? emin : 0), min2 = Tv;
          txt += ` · R = ${trim(Rv, 1)} m → T = ${num(Tv, 1)} m · este tramo ≥ ${num(min2, 1)} m + T de la curva siguiente${emin ? ` + ${trim(emin, 1)} m` : ''}`;
          if (L1 < need1 - 1e-6) { bad = true; txt += ` · ⚠ el tramo ${esc(prev.name)}–${esc(lastV.name)} (${num(L1, 1)} m) necesita ${num(need1, 1)} m: abre menos el ángulo o aleja el vértice`; }
          else if (L2 < min2) { bad = true; txt += ' · ⚠ todavía no cabe la curva'; }
          if (Tv * view.k > 4) g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="${f1((Tv + emin) * view.k)}" class="vp-tmin${bad ? ' bad' : ''}"/>`;
        } else txt += ' · escribe el radio R en «Ruta terminada» para ver la distancia mínima';
      }
      g += `<line x1="${f1(s[0])}" y1="${f1(s[1])}" x2="${f1(hv.sx)}" y2="${f1(hv.sy)}" class="vp-rubber${bad ? ' bad' : ''}"/>`;
      if (!sn.free) g += `<circle cx="${f1(ss[0])}" cy="${f1(ss[1])}" r="5" class="vp-snap${bad ? ' bad' : ''}"/>`;
      live = `<div class="vp-live${bad ? ' bad' : ''}">${txt}</div>`;
    }
    if (cal && cal.length) { const s = toS(cal[0][0], cal[0][1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="5" class="vp-cal"/>`; }
    // barra de escala
    const target = 120 / view.k, p10 = Math.pow(10, Math.floor(Math.log10(target))), sc = [1, 2, 5, 10].map(v => v * p10).find(v => v >= target * 0.6) || p10;
    g += `<g class="vp-scale"><line x1="20" y1="${H - 22}" x2="${f1(20 + sc * view.k)}" y2="${H - 22}"/><line x1="20" y1="${H - 27}" x2="20" y2="${H - 17}"/><line x1="${f1(20 + sc * view.k)}" y1="${H - 27}" x2="${f1(20 + sc * view.k)}" y2="${H - 17}"/><text x="${f1(20 + sc * view.k / 2)}" y="${H - 30}">${trim(sc, 2)} m</text></g>`;
    const TOOLS = [['pan', '✋ Mover'], ['route', '✎ Ruta'], ['obl', '◆ Punto obligado'], ['river', '〰 Río'], ['cal', '📏 Calibrar'], ['del', '✕ Borrar']];
    const bar = `<div class="vp-bar">${TOOLS.map(([k, t]) => `<button class="tbtn${m.tool === k ? ' on' : ''}" data-vpt="${k}"${k === 'cal' && !bg ? ' disabled title="Sube primero una imagen del plano"' : ''}>${t}</button>`).join('')}<button class="tbtn" data-vpt="fit" title="Ajustar la vista">Ajustar</button>${m.tool === 'route' ? xBar(m) : ''}</div>`;
    const hint = { pan: 'Arrastra para mover · rueda para acercar', route: `Clic para agregar vértices a «${esc(R ? R.name : '')}»${a ? ` · el círculo es la ${m.aMode === 'nueva' && m.aNew > 0 ? 'x nueva' : 'x calculada'} = ${num(a, 2)} m${paperE(m) ? ` = ${num(a / paperE(m) * 100, 2)} cm en el papel 1:${trim(paperE(m), 0)}` : ''}` : ''} · doble clic termina`, obl: 'Clic donde va el punto obligado', river: 'Clic para trazar el río · doble clic termina', cal: cal && cal.length ? 'Clic en el segundo punto de distancia conocida' : 'Clic en el primer punto de una distancia conocida', del: 'Clic sobre un vértice, punto obligado o río para borrarlo' }[m.tool || 'pan'];
    const info = hover ? `<div class="vp-cursor">E ${num(hover.x, 1)} · N ${num(hover.y, 1)}${hover.z != null ? ` · cota ≈ ${num(hover.z, 2)} m` : ''}</div>` : '';
    const svg = `<div class="vi-plan" style="width:${W}px;height:${H}px">${bar}<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="${cls || 'fig'} soilfig vifig vp-svg" xmlns="http://www.w3.org/2000/svg">${g}</svg><div class="vp-hint">${hint}</div>${info}${live}${!bg && !cn ? '<div class="vp-empty">Sube el plano con las curvas de nivel (imagen, PDF o DXF) desde el panel, o traza directamente las rutas, los ríos y los puntos obligados.</div>' : ''}</div>`;
    return { svg };
  }
  function redraw() {
    const st = document.getElementById('soilStage');
    if (!st || !st.querySelector('.vi-plan')) return;
    const r = st.getBoundingClientRect(), w = Math.max(520, Math.round(r.width - 16)), h = Math.max(360, Math.round(r.height - 16));
    st.innerHTML = figure(w, h, 'soil-canvas').svg;
  }
  const req = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };

  /* ---------- interacción ---------- */
  function nearest(m, sx, sy) {
    const tolPx = 10;
    let best = null;
    m.routes.forEach((r, ri) => r.pts.forEach((p, i) => { if (!ok(p.x)) return; const s = toS(p.x, p.y), d = Math.hypot(s[0] - sx, s[1] - sy); if (d < tolPx && (!best || d < best.d)) best = { kind: 'v', ri, i, d }; }));
    (m.obl || []).forEach((o, i) => { const s = toS(o.x, o.y), d = Math.hypot(s[0] - sx, s[1] - sy); if (d < tolPx + 4 && (!best || d < best.d)) best = { kind: 'o', i, d }; });
    if (!best) (m.rivers || []).forEach((rv, i) => { const w = toW(sx, sy); const d = polyDist(w, rv.pts) * view.k; if (d < tolPx && (!best || d < best.d)) best = { kind: 'r', i, d }; });
    return best;
  }
  function commit(fn) { ARM.soilUI.pushUndo(); fn(); ARM.soilUI.changed(); }
  function init() {
    const st = document.getElementById('soilStage');
    if (!st) return;
    st.addEventListener('click', e => {
      const bx = e.target.closest('[data-vpx]');
      if (bx) { const m = ARM.viasRutas.model(); if (setX(m, bx.dataset.vpx)) ARM.soilUI.changed(); return; }
      const b = e.target.closest('[data-vpt]');
      if (!b) return;
      const m = ARM.viasRutas.model(), k = b.dataset.vpt;
      if (k === 'fit') { view.ready = false; req(); return; }
      m.tool = k; cal = null; m.riverEdit = null;
      ARM.soilUI.changed();
    });
    st.addEventListener('wheel', e => {
      if (!e.target.closest('.vp-svg')) return;
      e.preventDefault();
      const rc = e.target.closest('.vp-svg').getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top, w0 = toW(sx, sy);
      view.k *= Math.exp(-e.deltaY * 0.0015);
      const s1 = toS(w0[0], w0[1]); view.cx += (s1[0] - sx) / view.k; view.cy -= (s1[1] - sy) / view.k;
      req();
    }, { passive: false });
    st.addEventListener('pointerdown', e => {
      const svg = e.target.closest('.vp-svg');
      if (!svg) return;
      const m = ARM.viasRutas.model(), rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if ((m.tool || 'pan') === 'pan' || e.button !== 0) {
        // mover la vista (o arrastrar un vértice en «Mover»)
        const hit = e.button === 0 ? nearest(m, sx, sy) : null;
        drag = { sx, sy, cx: view.cx, cy: view.cy, hit: hit && (hit.kind === 'v' || hit.kind === 'o') ? hit : null, moved: false };
        svg.setPointerCapture(e.pointerId);
        return;
      }
      drag = { click: true, sx, sy };
    });
    st.addEventListener('pointermove', e => {
      const svg = e.target.closest('.vp-svg') || document.querySelector('#soilStage .vp-svg');
      if (!svg) return;
      const rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if (drag && !drag.click) {
        const m = ARM.viasRutas.model();
        if (Math.hypot(sx - drag.sx, sy - drag.sy) > 3) drag.moved = true;
        if (drag.hit) {
          const w = toW(sx, sy);
          if (drag.hit.kind === 'v') { const p = m.routes[drag.hit.ri].pts[drag.hit.i]; p.x = w[0]; p.y = w[1]; }
          else { const o = m.obl[drag.hit.i]; o.x = w[0]; o.y = w[1]; }
          if (!drag.undo) { ARM.soilUI.pushUndo(); drag.undo = true; }
        } else { view.cx = drag.cx - (sx - drag.sx) / view.k; view.cy = drag.cy + (sy - drag.sy) / view.k; }
        req();
        return;
      }
      const w = toW(sx, sy);
      hover = { sx, sy, x: w[0], y: w[1], z: null };
      if (cn && cn.hasZ) { const q = zAt(w); hover.z = q ? q.z : null; }
      req();
    });
    st.addEventListener('pointerup', e => {
      const m = ARM.viasRutas.model();
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.click) { if (d.hit && d.moved) ARM.soilUI.changed(); return; }
      const w = toW(d.sx, d.sy);
      const tool = m.tool;
      if (tool === 'route') {
        const r0 = m.routes[m.active || 0], lv0 = r0.pts.filter(p => ok(p.x)), last = lv0[lv0.length - 1];
        // el vértice se pone sobre la curva de nivel, donde la corta el círculo del compás
        const sn = snapRoute(m, w, last);
        if (sn.far) { const aN = sn.aNew; m.aSug = aN; ARM.app.toast(`Con la ${m.aMode === 'nueva' && m.aNew > 0 ? 'x nueva' : 'x calculada'} = ${num(aUse(m), 2)} m el compás no corta esa curva. x nueva = ${num(aN, 2)} m (pendiente ${num(aComp(m) * m.pc / aN, 2)} %): tócala arriba del plano si quieres usarla.`); ARM.soilUI.changed(); return; }
        w[0] = sn.p[0]; w[1] = sn.p[1];
        // reglas del trazado: no se acepta un vértice que cruce la ruta o deje una curva de nivel con más de dos puntos
        const nc = newSegCheck(m.routes[m.active || 0], w);
        if (nc.cross) { ARM.app.toast(`No se puede: ese tramo cruzaría la ruta en el tramo ${nc.cross.name}. Una ruta no se cruza a sí misma.`); return; }
        if (nc.level) { ARM.app.toast(`No se puede: la curva de nivel ${trim(nc.level.z, 2)} m quedaría con ${nc.level.n} puntos de la ruta (máximo 2).`); return; }
        if (last) {
          const sc = stepCheck([last.x, last.y], w, m), pE = paperE(m);
          if (sc.bad3) { ARM.app.toast(`No se puede: ese tramo pasa ${sc.skip} cotas. El trazado va de cota en cota: de una curva de nivel a la siguiente.`); return; }
          if (sc.otra) { m.aSug = sc.aNew; ARM.app.toast(`No se puede: el tramo mide ${num(sc.L, 1)} m y no usa la x calculada (${num(sc.a, 2)} m)${m.aMode === 'nueva' && m.aNew > 0 ? ` ni la x nueva (${num(m.aNew, 2)} m)` : ''}. Haría falta ${stepTxt(sc, pE)}: tócala arriba del plano si quieres usarla.`); ARM.soilUI.changed(); return; }
        }
      }
      if (tool === 'route') commit(() => { const r = m.routes[m.active || 0]; const fresh = r.pts.filter(p => ok(p.x)).length === 0; if (fresh) r.pts = []; const ax = m.aMode === 'nueva' && m.aNew > 0 && aComp(m) ? m.aNew : null; r.pts.push({ name: String.fromCharCode(65 + r.pts.length), abs: null, cota: null, x: w[0], y: w[1], ...(ax ? { ax } : {}) }); });
      else if (tool === 'obl') commit(() => { m.obl = m.obl || []; m.obl.push({ name: 'P' + (m.obl.length + 1), x: w[0], y: w[1] }); });
      else if (tool === 'river') commit(() => { m.rivers = m.rivers || []; if (m.riverEdit == null || !m.rivers[m.riverEdit]) { m.rivers.push({ name: 'Río ' + (m.rivers.length + 1), pts: [] }); m.riverEdit = m.rivers.length - 1; } m.rivers[m.riverEdit].pts.push(w); });
      else if (tool === 'del') { const h = nearest(m, d.sx, d.sy); if (h) commit(() => { if (h.kind === 'v') m.routes[h.ri].pts.splice(h.i, 1); else if (h.kind === 'o') m.obl.splice(h.i, 1); else m.rivers.splice(h.i, 1); }); }
      else if (tool === 'cal' && bg) {
        if (!cal) { cal = [w]; req(); }
        else {
          // la distancia real se escribe en el panel (los cuadros de diálogo pueden estar bloqueados en claude.ai)
          bg.calPx = Math.hypot(w[0] - cal[0][0], w[1] - cal[0][1]) / bg.s;
          cal = null; m.tool = 'pan';
          ARM.soilUI.changed();
          ARM.app.toast('Escribe en el panel la distancia real entre los dos puntos.');
        }
      }
    });
    st.addEventListener('dblclick', e => {
      if (!e.target.closest('.vp-svg')) return;
      const m = ARM.viasRutas.model();
      if (m.tool === 'river' || m.tool === 'route') { m.riverEdit = null; m.tool = 'pan'; ARM.soilUI.changed(); }
    });
    st.addEventListener('pointerleave', () => { hover = null; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ---------- archivos ---------- */
  function pick(accept, cb) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) cb(f); });
    inp.click();
  }
  function uploadImage() {
    pick('image/*', f => {
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          // se reduce para no llenar el almacenamiento del navegador
          const MAX = 2000, sc = Math.min(1, MAX / Math.max(im.width, im.height));
          const cv = document.createElement('canvas'); cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc);
          cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
          bg = { kind: 'img', src: cv.toDataURL('image/jpeg', 0.82), w: cv.width, h: cv.height, s: 1, name: f.name, calibrated: false };
          cn = null; view.ready = false;
          const okSave = persist();
          ARM.soilUI.changed();
          ARM.app.toast(`Plano cargado${okSave ? '' : ' (no se pudo guardar en el navegador: se perderá al recargar)'}. Calibra la escala con «📏 Calibrar».`);
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
  }
  function uploadDXF() {
    pick('.dxf', f => {
      const rd = new FileReader();
      rd.onload = () => {
        const res = loadDXF(String(rd.result), f.name);
        if (res.error) { ARM.app.toast(res.error); return; }
        const m = ARM.viasRutas.model();
        ARM.soilUI.pushUndo();
        if (res.rivers.length) { m.rivers = (m.rivers || []).concat(res.rivers); }
        view.ready = false;
        ARM.soilUI.changed();
        ARM.app.toast(`Curvas de nivel cargadas: ${cn.lines.length} líneas${cn.hasZ ? `, cotas ${trim(cn.zmin, 2)} a ${trim(cn.zmax, 2)} m` : ' (sin cota)'}${res.rivers.length ? `; ${res.rivers.length} río(s) de sus capas` : ''}${res.stored ? '' : '. No se pudieron guardar en el navegador: se perderán al recargar'}.`);
      };
      rd.readAsText(f);
    });
  }
  /* ---------- plano en PDF: se dibuja la página como imagen (pdf.js, en el hilo principal) ---------- */
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let pdfLoading = null, pdfDoc = null;
  function script(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { s.remove(); rej(new Error('red')); }; document.head.appendChild(s); });
  }
  function pdfLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfLoading) {
      // el «worker» se carga como script normal: pdf.js lo usa en el hilo principal (sin Web Worker, que el entorno puede bloquear)
      pdfLoading = script(PDFJS + 'pdf.worker.min.js').then(() => script(PDFJS + 'pdf.min.js')).then(() => {
        if (!window.pdfjsLib) throw new Error('pdf');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
        return window.pdfjsLib;
      }).catch(e => { pdfLoading = null; throw e; });
    }
    return pdfLoading;
  }
  /** dibuja la página n del PDF abierto y la pone de fondo; dpi queda guardado para calibrar con la escala del plano */
  async function renderPdfPage(n, name) {
    const page = await pdfDoc.getPage(n);
    const v1 = page.getViewport({ scale: 1 }), MAX = 2400, sc = Math.min(MAX / Math.max(v1.width, v1.height), 4);
    const vp = page.getViewport({ scale: sc });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    bg = { kind: 'img', src: cv.toDataURL('image/jpeg', 0.85), w: cv.width, h: cv.height, s: 1, name: name || (bg && bg.name) || 'plano.pdf', calibrated: false,
      pdf: { page: n, pages: pdfDoc.numPages, dpi: 72 * sc, wmm: v1.width * 25.4 / 72, hmm: v1.height * 25.4 / 72 } };
    cn = null; view.ready = false;
    return persist();
  }
  /** página n de un PDF como imagen JPEG (para otros módulos que usan un plano de fondo) */
  async function pdfImage(buf, n = 1) {
    const lib = await pdfLib(), doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise, page = await doc.getPage(Math.min(Math.max(1, n), doc.numPages));
    const v1 = page.getViewport({ scale: 1 }), sc = Math.min(2400 / Math.max(v1.width, v1.height), 4), vp = page.getViewport({ scale: sc });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { src: cv.toDataURL('image/jpeg', 0.85), w: cv.width, h: cv.height, dpi: 72 * sc, pages: doc.numPages, page: n, wmm: v1.width * 25.4 / 72, hmm: v1.height * 25.4 / 72 };
  }
  function uploadPDF() {
    pick('.pdf,application/pdf', f => {
      ARM.app.toast('Leyendo el PDF…');
      const rd = new FileReader();
      rd.onload = () => openPdf(rd.result, f.name);
      rd.readAsArrayBuffer(f);
    });
  }
  async function openPdf(buf, name) {
    try {
      const lib = await pdfLib();
      pdfDoc = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
      const okSave = await renderPdfPage(1, name);
      ARM.soilUI.changed();
      ARM.app.toast(`PDF cargado (página 1 de ${pdfDoc.numPages})${okSave ? '' : '; no se pudo guardar en el navegador: se perderá al recargar'}. Calibra con la escala del plano en el panel o con «📏 Calibrar».`);
      return true;
    } catch (e) {
      ARM.app.toast(e && e.message === 'red' ? 'No se pudo cargar el lector de PDF (sin conexión a internet). Sube el plano como imagen o DXF.' : 'No se pudo leer el PDF. Revisa que no esté protegido con contraseña.');
      return false;
    }
  }
  function clearBase() { bg = null; cn = null; persist(); view.ready = false; }
  /** curvas de nivel de ejemplo: un cerro elíptico (cota 100 a 190 m cada 5 m) */
  function demoContours() {
    const lines = [], cx = 1000, cy = 700, a = 900, b = 600;
    for (let z = 100; z <= 190; z += 5) {
      const r = (200 - z) / 100, pts = [];
      for (let i = 0; i <= 72; i++) { const t = 2 * Math.PI * i / 72; pts.push([cx + a * r * Math.cos(t), cy + b * r * Math.sin(t)]); }
      lines.push({ z, pts });
    }
    cn = { lines, eq: 5, zmin: 100, zmax: 190, hasZ: true, bbox: bboxOf(lines.flatMap(l => l.pts)), name: 'cerro de ejemplo', layers: [] };
    bg = null; view.ready = false; persist();
  }

  /** curvas de nivel de un terreno z = fz(x, y) (cuadrados de marcha sobre una malla y unión de los trozos en polilíneas) */
  function contoursFrom(fz, box, cell, z0, z1, eq, name) {
    const nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
    const Z = [];
    for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= nx; i++) row.push(fz(box.x0 + i * cell, box.y0 + j * cell)); Z.push(row); }
    const lines = [];
    for (let z = z0; z <= z1 + 1e-9; z += eq) {
      const segs = [];
      const P = (i, j) => [box.x0 + i * cell, box.y0 + j * cell];
      const cut = (a, za, b, zb) => { const t = (z - za) / (zb - za); return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; };
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const c = [[P(i, j), Z[j][i]], [P(i + 1, j), Z[j][i + 1]], [P(i + 1, j + 1), Z[j + 1][i + 1]], [P(i, j + 1), Z[j + 1][i]]];
        const pts = [];
        for (let e = 0; e < 4; e++) { const [a, za] = c[e], [b, zb] = c[(e + 1) % 4]; if ((za < z) !== (zb < z)) pts.push(cut(a, za, b, zb)); }
        if (pts.length === 2) segs.push(pts);
        else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
      }
      // une los trozos que comparten extremo
      const key = p => Math.round(p[0] * 100) + ',' + Math.round(p[1] * 100);
      const ends = new Map();
      segs.forEach((s, k) => [0, 1].forEach(e => { const kk = key(s[e]); if (!ends.has(kk)) ends.set(kk, []); ends.get(kk).push(k); }));
      const used = new Array(segs.length).fill(false);
      const grow = (line, tail) => {
        for (;;) {
          const p = tail ? line[line.length - 1] : line[0], list = ends.get(key(p)) || [];
          const k = list.find(q => !used[q]);
          if (k == null) return;
          used[k] = true;
          const s = segs[k], nxt = key(s[0]) === key(p) ? s[1] : s[0];
          if (tail) line.push(nxt); else line.unshift(nxt);
        }
      };
      segs.forEach((s, k) => { if (used[k]) return; used[k] = true; const line = [s[0], s[1]]; grow(line, true); grow(line, false); if (line.length > 2) lines.push({ z: Math.round(z * 1000) / 1000, pts: line.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]) }); });
    }
    cn = { lines, eq, zmin: z0, zmax: z1, hasZ: true, bbox: bboxOf(lines.flatMap(l => l.pts)), name: name || 'terreno', layers: [] };
    bg = null; view.ready = false; persist();
    return cn;
  }

  /* ---------- panel (vista en planta) ---------- */
  function panel(m) {
    const ck = checks(m);
    let x = `<div class="card"><h3>Plano de curvas de nivel</h3>
      <div class="btn-row vp-up"><button class="btn" data-act="vpimg">Subir plano (imagen)</button><button class="btn" data-act="vppdf">Subir plano (PDF)</button><button class="btn" data-act="vpdxf">Subir curvas (DXF)</button></div>`;
    if (bg) {
      x += `<p class="rnote">${bg.pdf ? 'PDF' : 'Imagen'} «${esc(bg.name || 'plano')}»${bg.pdf ? `, página ${bg.pdf.page} de ${bg.pdf.pages} (${num(bg.pdf.wmm, 0)} × ${num(bg.pdf.hmm, 0)} mm)` : ''}, ${bg.w} × ${bg.h} px · ${bg.calibrated ? `escala 1 px = ${trim(bg.s, 4)} m` : `<b>sin calibrar</b>: ${bg.pdf ? 'escribe la escala del plano o ' : ''}usa «📏 Calibrar» y haz clic en dos puntos de distancia conocida (por ejemplo, la barra de escala del plano)`}. Las cotas de los vértices se escriben en la tabla de la ruta.</p>`;
      if (bg.pdf) {
        x += `<div class="grid2">${V.numField('Escala del plano 1:', 'pdfE', bg.pdf.E, '', 'p. ej. 2500')}<span></span></div><button class="btn block" data-act="vppdfscale">Calibrar con la escala del plano</button>
          <p class="rnote">Sirve si el PDF está a tamaño real del papel (como sale del programa de dibujo). Si fue escaneado o reducido, calibra con dos puntos de la barra de escala.</p>`;
        if (bg.pdf.pages > 1) x += `<div class="grid2">${V.numField(`Página (1 a ${bg.pdf.pages})`, 'pdfPage', bg.pdf.page, '')}<button class="btn" data-act="vppdfpage">Ver esa página</button></div>`;
      }
      if (bg.calPx) x += `<div class="grid2">${V.numField(`Distancia real entre los dos puntos (${num(bg.calPx, 0)} px)`, 'calD', null, 'm')}<span></span></div><button class="btn primary block" data-act="vpcal">Aplicar la escala</button>`;
    }
    else if (cn) {
      const D = cn.dxf;
      x += `<p class="rnote">«${esc(cn.name)}»: ${cn.lines.length} curvas con cota${cn.hasZ ? `, de ${trim(cn.zmin, 2)} a ${trim(cn.zmax, 2)} m${cn.eq ? `, equidistancia ${trim(cn.eq, 3)} m` : ''}` : ''}${cn.other && cn.other.length ? `; ${cn.other.length} líneas sin cota (marco, cuadrícula, vías…) se dibujan en gris y no cuentan` : ''}. ${cn.hasZ ? 'La cota de cada vértice se interpola entre las dos curvas más cercanas.' : 'Sin cotas: escríbelas en la tabla de la ruta.'}</p>`;
      if (D) {
        if (D.src === 'texto') x += `<p class="rnote">Las polilíneas no traen elevación: la cota de ${D.labeled} curvas se tomó del número escrito junto a cada una.</p>`;
        if (D.inferred && D.inferred.n) x += `<p class="rnote">${D.inferred.n} curvas intermedias sin número: su cota se dedujo contando las curvas entre las que tienen cota (equidistancia ${trim(D.inferred.E, 3)} m).</p>`;
        if (cn.minor && cn.minor.length) x += `<p class="rnote">${cn.minor.length} curvas sin cota que no se pudieron deducir: se dibujan como curvas y cuentan al saltar curvas, pero no para interpolar cotas.</p>`;
        if (D.src === 'none') x += `<p class="note warn-txt">⚠ Las curvas no traen elevación (todas están en 0) ni hay números escritos junto a ellas. En AutoCAD, dale a cada polilínea su elevación (propiedad «Elevación») o escribe la cota junto a cada curva.</p>`;
        const uName = (UNITS.find(q => Math.abs(q[1] - D.u) < 1e-12) || UNITS[0]), f = D.u * (D.E || 1), bb = cn.bbox;
        const wu = (bb.x1 - bb.x0) / f, hu = (bb.y1 - bb.y0) / f;
        x += `<h4 class="nf-h">Medidas del dibujo</h4>
          <div class="grid2"><label class="field"><span>Unidades del dibujo</span><select data-k="dxfU">${UNITS.map(([k, fu, n]) => `<option value="${fu}"${Math.abs(D.u - fu) < 1e-12 ? ' selected' : ''}>${n} (${k})</option>`).join('')}</select></label>${V.numField('Escala del papel 1:', 'dxfE', D.E > 1 ? D.E : null, '', 'vacío = terreno')}</div>
          ${D.paper && !(D.E > 1) ? `<p class="note warn-txt">⚠ El dibujo mide ${num(wu, 0)} × ${num(hu, 0)} ${uName[0]}: cabe en una hoja, así que parece dibujado a escala del papel. Escribe la escala del plano (por ejemplo 2000 para 1:2000).</p>` : ''}
          <p class="rnote">El dibujo mide ${num(wu, 1)} × ${num(hu, 1)} ${uName[0]}${D.E > 1 ? ` en el papel; a escala 1:${trim(D.E, 0)} son ${num(bb.x1 - bb.x0, 1)} × ${num(bb.y1 - bb.y0, 1)} m en el terreno` : ` = ${num(bb.x1 - bb.x0, 1)} × ${num(bb.y1 - bb.y0, 1)} m`}. Si las curvas se dibujaron sobre la hoja (en mm o cm, como el plano impreso), elige esas unidades y escribe la escala: todo pasa a metros del terreno y la abertura del compás y las longitudes también se dan en cm del papel. Si el DXF está en coordenadas del terreno, deja la escala vacía.</p>`;
        if (cn.layers && cn.layers.length > 1) {
          const cnt = {}; D.all.forEach(l => { cnt[l.layer] = (cnt[l.layer] || 0) + 1; });
          x += `<h4 class="nf-h">Capas</h4><div class="vp-lays">${cn.layers.filter(l => cnt[l]).map(l => `<label class="check sm"><input type="checkbox" data-k="dxfLay" data-lay="${esc(l)}"${(D.off || []).includes(l) ? '' : ' checked'}> ${esc(l)} <small>(${cnt[l]})</small></label>`).join('')}</div><p class="rnote">Quita las capas que no son curvas de nivel (marco, textos, vías, cuadrícula).</p>`;
        }
      }
    }
    else x += `<p class="rnote">DXF exportado de AutoCAD o Civil 3D con las curvas como polilíneas con elevación. Si trae capas de ríos o quebradas (con «río», «quebrada», «caño» o «drenaje» en el nombre), también se cargan como ríos.</p>`;
    if (bg || cn) x += `<button class="btn block" data-act="vpclear">Quitar el plano</button>`;
    x += `</div>`;
    x += `<div class="card"><h3>Trazado en planta</h3>
      <label class="field"><span>Ruta que se traza</span><select data-k="active">${m.routes.map((r, i) => `<option value="${i}"${(m.active || 0) === i ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <div class="grid2">${V.numField('Tolerancia de paso por los puntos obligados', 'tol', m.tol, 'm', '10')}<span></span></div>
      <p class="rnote">Usa las herramientas sobre el plano. Con equidistancia y pendiente (tarjeta de línea de ceros) aparece el círculo del compás al trazar.</p>`;
    x += `<button class="btn block sm" data-act="addr">+ Nueva ruta para comparar</button>`;
    x += bestNote(m);
    x += stepCard(m);
    // trazado definitivo
    const fx = finCard(m, m.active || 0, true);
    if ((m.obl || []).length) x += `<h4 class="nf-h">Puntos obligados</h4>${m.obl.map((o, i) => `<div class="pt-row"><input type="text" data-obn="${i}" value="${esc(o.name)}"><span class="vp-ck">${m.routes.map((r, ri) => { const c = ck[ri] && ck[ri].obl[i]; return c ? `<span class="${c.ok ? 'okv' : 'badv'}" title="${esc(r.name)}: a ${num(c.d, 1)} m">${c.ok ? '✓' : '✗'}</span>` : ''; }).join(' ')}</span><button class="tbtn icon sm" data-act="delobl" data-i="${i}" title="Quitar">✕</button></div>`).join('')}`;
    if ((m.rivers || []).length) x += `<h4 class="nf-h">Ríos</h4>${m.rivers.map((rv, i) => `<div class="pt-row"><input type="text" data-rvn="${i}" value="${esc(rv.name)}"><span class="rnote">${rv.pts.length} puntos</span><button class="tbtn icon sm" data-act="delriv" data-i="${i}" title="Quitar">✕</button></div>`).join('')}`;
    x += '</div>' + fx;
    return x;
  }
  /** ruta más favorable entre las trazadas y botón para sacarle las curvas */
  function bestNote(m) {
    const I = ARM.viasInforme;
    if (!I || m.routes.filter(r => hasPlan(r) && r.pts.length > 1).length < 2) return '';
    const ev = I.evaluate();
    if (!ev.best || ev.items.length < 2) return '';
    const act = (m.active || 0) === ev.best.ri;
    return `<p class="rvals">Ruta más favorable: <b>${esc(ev.best.r.name)}</b>${act ? ' (es la que se está trazando)' : ''}</p>${act ? '' : `<button class="btn block sm" data-act="vruse" data-ri="${ev.best.ri}">Sacar las curvas de «${esc(ev.best.r.name)}»</button>`}<p class="rnote">El porqué está en «Datos y resultados» y en «Informe final».</p>`;
  }
  /** abertura del compás de cada tramo de la ruta activa y opción de usar la establecida o hallar otra */
  function stepCard(m) {
    const ac = aComp(m), pE = paperE(m), R = m.routes[m.active || 0], cm = v => (pE ? ` = ${num(v / pE * 100, 2)} cm en el papel 1:${trim(pE, 0)}` : '');
    let x = `<h4 class="nf-h">Distancia x al trazar</h4>`;
    if (!ac) return x + '<p class="rnote">Escribe la equidistancia y la pendiente en «Línea de ceros» para calcular la distancia x entre curva y curva.</p>';
    const nv = m.aMode === 'nueva' && m.aNew > 0;
    x += `<p class="rvals">x calculada = equidistancia / pendiente = ${num(ac, 2)} m${cm(ac)}</p>
      <p class="rnote">Cada tramo va de una curva de nivel a la siguiente y mide exactamente la x con la que se traza: la calculada o, si hace falta, una x nueva.</p>
      <label class="field"><span>Trazar con</span><select data-k="aMode"><option value="calc"${nv ? '' : ' selected'}>x calculada (${num(ac, 2)} m)</option><option value="nueva"${nv ? ' selected' : ''}>x nueva${m.aNew > 0 ? ` (${num(m.aNew, 2)} m)` : ''}</option></select></label>
      <div class="grid2">${V.numField('x nueva', 'aNew', m.aNew > 0 ? m.aNew : null, 'm', 'la que haga falta')}<span class="rnote">${m.aNew > 0 ? `pendiente ${num(ac * m.pc / m.aNew, 2)} %${cm(m.aNew)}` : ''}</span></div>`;
    if (m.aSug > 0) x += `<p class="rnote">⚠ El último tramo necesitaba x nueva = <b>${num(m.aSug, 2)} m</b> (pendiente ${num(ac * m.pc / m.aSug, 2)} %).</p><button class="btn block sm" data-act="vpxsug">Usar x nueva = ${num(m.aSug, 2)} m</button>`;
    if (nv) x += `<button class="btn block sm" data-act="vpxcalc">Volver a la x calculada (${num(ac, 2)} m)</button>`;
    if (!cnIndex()) return x + '<p class="rnote">El control de curva en curva necesita las curvas de nivel con cota (DXF o terreno generado); con una imagen del plano mide tú las distancias con el círculo del compás.</p>';
    const lv = R ? R.pts.filter(p => ok(p.x)) : [];
    if (lv.length < 2) return x;
    const rows = [];
    for (let i = 0; i + 1 < lv.length; i++) rows.push({ a: lv[i], b: lv[i + 1], sc: stepCheck([lv[i].x, lv[i].y], [lv[i + 1].x, lv[i + 1].y], m, lv[i + 1].ax || 0) });
    const kind = sc => (sc.xCalc ? 'calculada' : sc.xNew ? '<b>nueva</b>' : 'otra ⛔');
    x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>Tramo</th><th>L (m)</th>${cn && cn.hasZ ? '<th>Cotas que pasa</th>' : ''}<th>x usada (m)</th><th>x</th><th>Pendiente</th></tr>${rows.map(({ a, b, sc }) => `<tr${sc.bad3 || sc.otra ? ' class="bad"' : ''}><td><b>${esc(a.name)}–${esc(b.name)}</b></td><td>${num(sc.L, 1)}</td>${cn && cn.hasZ ? `<td>${sc.skip}${sc.bad3 ? ' ⛔' : ''}</td>` : ''}<td>${num(sc.x, 2)}</td><td>${kind(sc)}</td><td>${num(sc.xCalc ? m.pc : sc.pNew, 2)} %</td></tr>`).join('')}</table></div>`;
    const n3 = rows.filter(r => r.sc.bad3), nB = rows.filter(r => r.sc.otra), nN = rows.filter(r => r.sc.xNew);
    if (n3.length) x += `<p class="note warn-txt">⛔ ${n3.map(r => `${esc(r.a.name)}–${esc(r.b.name)}`).join(', ')}: pasa${n3.length > 1 ? 'n' : ''} dos o más cotas. El trazado va de cota en cota (de una curva de nivel a la siguiente): agrega vértices intermedios.</p>`;
    if (nB.length) x += `<p class="note warn-txt">⛔ ${nB.map(r => `${esc(r.a.name)}–${esc(r.b.name)}`).join(', ')}: no ${nB.length > 1 ? 'usan' : 'usa'} ni la x calculada ni una x nueva elegida. Bórra${nB.length > 1 ? 'los' : 'lo'} y vuelve a trazar${nB.length > 1 ? 'los' : 'lo'} con el compás.</p>`;
    if (nN.length) x += `<p class="rnote">${nN.map(r => `${esc(r.a.name)}–${esc(r.b.name)}`).join(', ')}: ${nN.length > 1 ? 'usan' : 'usa'} una x nueva (pendiente distinta de la de diseño).</p>`;
    return x;
  }
  /** tarjeta del trazado definitivo de la ruta ri: radio general, cuerda, longitud de curva y radio propio de cada PI */
  function finCard(m, ri, withToggle) {
    const fin = m.fin || {}, R = m.routes[ri], fa = R ? finalAlign(R, m) : null;
    let fx = `<div class="card"><h3>Ruta terminada <small>curvas en cada PI</small></h3>
      ${withToggle ? `<label class="check"><input type="checkbox" data-k="finOn"${fin.on ? ' checked' : ''}> Ver la ruta con sus curvas circulares terminadas</label>` : ''}
      <div class="grid2">${V.numField('Radio de las curvas R', 'finR', fin.R, 'm', 'p. ej. 80')}${V.numField('Cuerda unidad c', 'finC', fin.c, 'm', 'auto')}${V.numField('Entretangencia mínima entre curvas', 'finE', fin.emin, 'm', '0')}<span></span></div>
      <label class="field"><span>Longitud de cada curva</span><select data-k="finLc"><option value="cuerda"${fin.lc !== 'arco' ? ' selected' : ''}>Por cuerdas: Lc = c·Δ/G</option><option value="arco"${fin.lc === 'arco' ? ' selected' : ''}>Por arco: Lc = π·R·Δ/180</option></select></label>
      <p class="rnote">En cada vértice interior (PI) de «${esc(R ? R.name : '')}» se coloca una curva circular simple tangente a los dos alineamientos. Puedes darle a cada PI su propio radio en la tabla. Con la cuerda vacía se usa c = 2.5 m si R &lt; 20 m, 5 m si R &lt; 60 m y 10 m en los demás casos.</p>`;
    if (fa && fa.curves.length) {
      fx += `<div class="tblwrap"><table class="rtbl soil-res vp-ctab"><tr><th>PI</th><th>Δ</th><th>R (m)</th><th>T</th><th>Lc</th><th>PC</th><th>PT</th></tr>
        ${fa.curves.map(cv => `<tr${cv.bad ? ' class="bad"' : ''}><td><b>${esc(cv.name)}</b>${cv.bad ? ' ⚠' : ''}</td><td>${V.dms(cv.D, 0)} ${cv.dir}</td><td><input type="text" inputmode="decimal" data-rpi="${cv.i}" data-rr="${ri}" value="${cv.own ? cv.R : ''}" placeholder="${fin.R > 0 ? fin.R : 'R'}"></td><td>${cv.none ? '—' : num(cv.T, 2)}</td><td>${cv.none ? '—' : num(cv.Lc, 2)}</td><td>${cv.none ? '—' : V.absK(cv.absPC, 2)}</td><td>${cv.none ? '—' : V.absK(cv.absPT, 2)}</td></tr>`).join('')}
        </table></div>
        <p class="rnote">Longitud de la ruta terminada: <b>${num(fa.Lfin, 2)} m</b> (la poligonal mide ${num(fa.Lpoly, 2)} m).</p>
        ${(() => { const E = issues(R).errors.concat(fa.errors); return E.length ? `<div class="vp-errs"><b>⚠ ${E.length === 1 ? 'Hay un error' : `Hay ${E.length} errores`} en la ruta</b><ul>${E.map(e => `<li>${esc(e.txt)}</li>`).join('')}</ul></div>` : (fa.curves.some(cv => !cv.none) ? '<p class="rnote okv">✓ Trazado válido: no se cruza, cada curva de nivel tiene como máximo dos puntos y ninguna curva se choca con la siguiente.</p>' : ''); })()}`;
    } else if (R && hasPlan(R)) fx += '<p class="rnote">La ruta necesita al menos tres vértices para tener curvas.</p>';
    return fx + '</div>';
  }
  function click(act, b) {
    const m = ARM.viasRutas.model();
    if (act === 'vpxsug') return setX(m, 'sug');
    if (act === 'vpxcalc') return setX(m, 'calc');
    if (act === 'vpimg') { uploadImage(); return false; }
    if (act === 'vpdxf') { uploadDXF(); return false; }
    if (act === 'vppdf') { uploadPDF(); return false; }
    if (act === 'vppdfscale') {
      const inp = document.querySelector('#soilPanelBody [data-k="pdfE"]'), E = inp ? Number(String(inp.value).replace(',', '.')) : NaN;
      if (!(E > 0) || !bg || !bg.pdf) { ARM.app.toast('Escribe la escala del plano, por ejemplo 2500 para 1:2500.'); return false; }
      bg.pdf.E = E; bg.s = 25.4 / bg.pdf.dpi / 1000 * E; bg.calibrated = true; persist(); view.ready = false;
      ARM.app.toast(`Escala 1:${trim(E, 0)} → 1 px = ${trim(bg.s, 4)} m.`);
      return true;
    }
    if (act === 'vppdfpage') {
      const inp = document.querySelector('#soilPanelBody [data-k="pdfPage"]'), n = inp ? Math.round(Number(inp.value)) : NaN;
      if (!bg || !bg.pdf || !(n >= 1 && n <= bg.pdf.pages)) { ARM.app.toast('Escribe un número de página válido.'); return false; }
      if (!pdfDoc) { ARM.app.toast('Vuelve a subir el PDF para cambiar de página.'); return false; }
      renderPdfPage(n).then(() => ARM.soilUI.changed()).catch(() => ARM.app.toast('No se pudo dibujar esa página.'));
      return false;
    }
    if (act === 'vpclear') { clearBase(); return true; }
    if (act === 'vpcal') {
      const inp = document.querySelector('#soilPanelBody [data-k="calD"]'), D = inp ? Number(String(inp.value).replace(',', '.')) : NaN;
      if (!(D > 0) || !bg || !bg.calPx) { ARM.app.toast('Escribe la distancia real en metros.'); return false; }
      bg.s = D / bg.calPx; bg.calibrated = true; delete bg.calPx; persist(); view.ready = false;
      ARM.app.toast(`Escala del plano: 1 px = ${trim(bg.s, 4)} m.`);
      return true;
    }
    if (act === 'delobl') { m.obl.splice(+b.dataset.i, 1); return true; }
    if (act === 'delriv') { m.rivers.splice(+b.dataset.i, 1); return true; }
    return null;
  }
  function change(t) {
    const m = ARM.viasRutas.model();
    if (t.dataset.obn != null) { m.obl[+t.dataset.obn].name = t.value; return true; }
    if (t.dataset.rvn != null) { m.rivers[+t.dataset.rvn].name = t.value; return true; }
    if (t.dataset.k === 'active') { m.active = +t.value; return true; }
    if (t.dataset.k === 'calD' || t.dataset.k === 'pdfE' || t.dataset.k === 'pdfPage') return false; // se aplican con su botón
    if (t.dataset.k === 'dxfU') { setDxfScale(m, +t.value, null); return true; }
    if (t.dataset.k === 'dxfE') { const v = V.readNum(t, 0); if (v === undefined) return false; setDxfScale(m, null, v > 0 ? v : 1); return true; }
    if (t.dataset.k === 'dxfLay' && cn && cn.dxf) { const D = cn.dxf, l = t.dataset.lay; D.off = (D.off || []).filter(q => q !== l); if (!t.checked) D.off.push(l); buildCn(); view.ready = false; persist(); return true; }
    if (t.dataset.k === 'finOn') { m.fin = m.fin || {}; m.fin.on = t.checked; return true; }
    if (t.dataset.k === 'finR' || t.dataset.k === 'finC' || t.dataset.k === 'finE') { m.fin = m.fin || {}; const v = V.readNum(t, 0); if (v !== undefined) m.fin[{ finR: 'R', finC: 'c', finE: 'emin' }[t.dataset.k]] = v; return true; }
    if (t.dataset.k === 'finLc') { m.fin = m.fin || {}; m.fin.lc = t.value; return true; }
    if (t.dataset.rpi != null) { const r = m.routes[t.dataset.rr != null ? +t.dataset.rr : m.active || 0], v = V.readNum(t, 0); if (v !== undefined) { r.Rpi = r.Rpi || {}; if (v > 0) r.Rpi[t.dataset.rpi] = v; else delete r.Rpi[t.dataset.rpi]; } return true; }
    if (t.dataset.k === 'aMode') { if (t.value === 'nueva') return setX(m, 'new') || true; m.aMode = 'calc'; return true; }
    if (t.dataset.k === 'aNew') { const v = V.readNum(t, 0); if (v === undefined) return false; m.aNew = v > 0 ? v : null; if (!m.aNew && m.aMode === 'nueva') m.aMode = 'calc'; return true; }
    if (t.dataset.k === 'tol') { const v = V.readNum(t, 0); if (v !== undefined) m.tol = v; return true; }
    return null;
  }

  ARM.viasPlanta = { steps, paperE, setDxfScale, figure, panel, finCard, click, change, sync, checks, zAt, issues, parseDXF, loadDXF, hasPlan, demoContours, contoursFrom, openPdf, pdfImage, finalAlign, polyDist, segX, azOf, resetView: () => { view.ready = false; }, get cn() { return cn; }, get bg() { return bg; } };
})(window.ARM = window.ARM || {});
