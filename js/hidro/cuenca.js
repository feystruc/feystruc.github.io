/* FEYStruc — modo Hidrología: cuenca en planta.
   Fondo: plano en imagen o PDF (calibrado) o curvas de nivel DXF. Delimitación: dibujada (divisoria, ríos, cauce
   principal, salida), importada de los programas de cuencas y SIG (shapefile .zip, KML/KMZ, GeoJSON, DXF) o automática
   desde la salida con las curvas de nivel (D8). Resultados: área, perímetro, Kc, Kf, longitud axial, cauce principal,
   Lc, cotas, pendiente del cauce (y Taylor-Schwarz), pendiente media (Alvord), densidad de drenaje, órdenes y
   relaciones de Horton, curva hipsométrica y tiempo de concentración por varias fórmulas y por tramos. */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt, G = ARM.hidroGeo;
  const { ok, esc, num, trim, numField, f1 } = H;
  const BGKEY = 'armazon.hidro.bg';
  let bg = null, cn = null, dem = null, demKey = '', cal = null, autoRes = null;
  try { const s = localStorage.getItem(BGKEY); if (s) { const o = JSON.parse(s); bg = o.bg || null; cn = o.cn || null; } } catch (e) { /* */ }
  const persist = () => { try { localStorage.setItem(BGKEY, JSON.stringify({ bg, cn })); return true; } catch (e) { return false; } };
  const view = { cx: 0, cy: 0, k: 1, ready: false };
  let lastW = 800, lastH = 500, drag = null, hover = null, drawing = null, raf = 0;
  const defaults = () => ({ u: 'SI', tool: 'pan', view: 'planta', showCn: true, basin: [], rivers: [], outlet: null, thr: null,
    man: { A: null, P: null, L: null, Lc: null, Lb: null, z1: null, z0: null, Hmax: null, Hmin: null, Hm: null, Sb: null }, CN: null, C: null, tcPick: 'kirpich', tramos: [], ord: [], areaRef: null });
  const model = () => H.model('cuenca', defaults);

  /* ---------- ejemplo: cuenca de la figura 5.8.1 (medida sobre la figura; 1 mi = 375 px) ---------- */
  function millerData() {
    const s = 1609.344 / 375, X = p => [Math.round((p[0] - 120) * s * 10) / 10, Math.round((1140 - p[1]) * s * 10) / 10];
    const B = [[465, 200], [490, 212], [520, 215], [548, 222], [572, 242], [578, 270], [582, 300], [590, 340], [588, 380], [580, 410], [580, 450], [588, 500], [592, 540], [588, 590], [590, 640], [588, 690], [584, 730], [580, 770], [588, 810], [585, 850], [578, 900], [580, 940], [568, 970], [545, 990], [525, 1030], [512, 1070], [495, 1100], [478, 1125], [465, 1135], [448, 1118], [428, 1115], [405, 1128], [385, 1130], [355, 1110], [320, 1080], [292, 1055], [272, 1015], [270, 975], [240, 945], [205, 915], [180, 880], [160, 850], [135, 835], [128, 800], [126, 740], [122, 690], [120, 640], [128, 625], [155, 618], [162, 590], [165, 560], [180, 530], [212, 512], [242, 495], [262, 465], [262, 420], [285, 390], [312, 355], [338, 310], [368, 270], [398, 240], [430, 218]];
    const R3 = [[350, 705], [350, 700], [355, 665], [368, 640], [358, 605], [373, 575], [365, 550], [370, 520], [390, 500], [420, 488], [442, 470], [446, 440], [448, 400], [452, 360], [462, 330], [472, 300], [458, 275], [470, 255], [485, 228], [465, 200]];
    const R2 = [[[210, 752], [245, 735], [270, 712], [292, 700], [320, 702], [350, 705]], [[390, 970], [382, 945], [383, 900], [378, 860], [362, 830], [358, 790], [345, 745], [350, 705]], [[460, 980], [445, 990], [415, 985], [390, 970]],
      [[560, 750], [540, 740], [520, 715], [505, 690], [500, 660], [503, 630], [515, 610], [512, 580], [505, 545], [490, 515], [465, 490], [445, 478]], [[490, 800], [465, 810], [445, 815], [420, 825], [400, 840], [380, 850], [362, 830]]];
    const R1 = [[[560, 270], [530, 260], [505, 250], [485, 240]], [[560, 340], [530, 330], [500, 325], [470, 310]], [[555, 405], [525, 395], [495, 380], [460, 370]], [[558, 450], [520, 440], [480, 435], [447, 432]], [[568, 485], [540, 492], [510, 500], [490, 515]],
      [[570, 520], [540, 520], [505, 545]], [[568, 548], [540, 545], [512, 560]], [[572, 600], [545, 580], [513, 590]], [[570, 670], [540, 650], [503, 640]], [[568, 745], [545, 730], [520, 715]], [[565, 815], [540, 800], [490, 800]], [[562, 890], [540, 875], [510, 860], [480, 812]],
      [[548, 912], [510, 925], [480, 945], [460, 980]], [[512, 1005], [490, 1000], [460, 980]], [[395, 355], [420, 365], [452, 362]], [[395, 420], [420, 438], [446, 440]], [[285, 540], [320, 548], [365, 550]], [[285, 575], [315, 585], [358, 605]], [[175, 608], [230, 605], [285, 590], [358, 605]],
      [[190, 672], [230, 675], [265, 688], [292, 700]], [[170, 745], [205, 735], [245, 735]], [[160, 790], [185, 770], [210, 752]], [[175, 820], [215, 800], [245, 770], [210, 752]], [[180, 825], [230, 800], [290, 795], [330, 790], [358, 790]], [[265, 905], [280, 860], [310, 820], [358, 790]],
      [[430, 675], [400, 660], [368, 650]], [[430, 770], [400, 740], [372, 725], [347, 722]], [[325, 990], [355, 985], [390, 970]]];
    const rivers = [{ name: 'Río principal', pts: R3.map(X), order: 3, main: true }].concat(R2.map((p, i) => ({ name: `Orden 2 · ${i + 1}`, pts: p.map(X), order: 2 }))).concat(R1.map((p, i) => ({ name: `Orden 1 · ${i + 1}`, pts: p.map(X), order: 1 })));
    return { basin: B.map(X), rivers, outlet: X([465, 200]) };
  }
  const EXAMPLES = [
    { name: 'Figura 5.8.1: cuenca del riachuelo Miller con la red de ríos ordenada (28 de orden 1, 5 de orden 2 y 1 de orden 3)', data: () => Object.assign({ u: 'US', view: 'planta', tool: 'pan', ord: [] }, millerData()), clearBg: true },
    { name: 'Ejemplo 5.7.1: tiempo de concentración por tramos (100 pies de pastizal y 1 000 pies de canal)', data: () => ({ u: 'US', view: 'planta', tramos: [{ desc: 'Pastizal, pendiente 5 % (tabla 5.7.1)', L: 100, V: 3.0 }, { desc: 'Canal, 0 a 200 pies', L: 200, V: 2.32 }, { desc: 'Canal, 200 a 400 pies', L: 200, V: 5.30 }, { desc: 'Canal, 400 a 600 pies', L: 200, V: 6.42 }, { desc: 'Canal, 600 a 800 pies', L: 200, V: 7.21 }, { desc: 'Canal, 800 a 1 000 pies', L: 200, V: 7.79 }] }) },
    { name: 'Ejemplo 7.7.1: cuenca medida en el mapa (L = 150 km, Lc = 75 km, A = 3 500 km²)', data: () => ({ u: 'SI', view: 'planta', man: { A: 3500, P: null, L: 150, Lc: 75, Lb: null, z1: null, z0: null, Hmax: null, Hmin: null, Hm: null, Sb: null } }) },
  ];

  /* ---------- cotas desde las curvas de nivel ---------- */
  function closest(p, pts) { let best = { d: Infinity, q: pts[0] }; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0, q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < best.d) best = { d, q }; } return best; }
  function zAt(p) {
    if (dem) { const v = ARM.hidroDEM.zAt(dem, p[0], p[1]); if (v != null) return v; }
    if (!cn || !cn.hasZ) return null;
    const byZ = new Map();
    cn.lines.forEach(l => { const c = closest(p, l.pts), k = Math.round(l.z * 1000); if (!byZ.has(k) || byZ.get(k).d > c.d) byZ.set(k, { z: l.z, d: c.d, q: c.q }); });
    const arr = [...byZ.values()].sort((a, b) => a.d - b.d);
    if (!arr.length) return null;
    const near = arr[0];
    if (near.d < 1e-6 || arr.length < 2) return near.z;
    const v1 = [near.q[0] - p[0], near.q[1] - p[1]], opp = arr.slice(1).find(o => (o.q[0] - p[0]) * v1[0] + (o.q[1] - p[1]) * v1[1] < 0 && o.z !== near.z);
    return opp ? near.z + (opp.z - near.z) * near.d / (near.d + opp.d) : near.z;
  }
  function ensureDEM() {
    if (!cn || !cn.hasZ) return null;
    const k = cn.lines.length + ':' + cn.zmin + ':' + cn.zmax + ':' + cn.bbox.x0;
    if (dem && demKey === k) return dem;
    dem = ARM.hidroDEM.hydro(ARM.hidroDEM.build(cn)); demKey = k;
    return dem;
  }

  /* ---------- cálculo ---------- */
  const U = sys => (sys === 'US' ? { L: 'mi', A: 'mi²', h: 'pie', fL: 1609.344, fA: 2589988.1, fh: 0.3048 } : { L: 'km', A: 'km²', h: 'm', fL: 1000, fA: 1e6, fh: 1 });
  function along(P, i, t) { return P.slice(0, i + 1).reduce((s, p, k) => s + (k ? Math.hypot(p[0] - P[k - 1][0], p[1] - P[k - 1][1]) : 0), 0) + t; }
  function run() {
    const z = model(), u = U(z.u), m = z.man, out = { z, u, errors: [], plan: z.basin.length >= 3 };
    const B = z.basin;
    // área, perímetro y longitud axial
    out.A = out.plan ? H.area(B) : m.A > 0 ? m.A * u.fA : null;
    out.P = out.plan ? H.perim(B) : m.P > 0 ? m.P * u.fL : null;
    if (out.plan) {
      out.C = H.centroid(B);
      const o = z.outlet;
      out.Lb = o ? Math.max(...B.map(p => Math.hypot(p[0] - o[0], p[1] - o[1]))) : (() => { let d = 0; B.forEach(a => B.forEach(b => { d = Math.max(d, Math.hypot(a[0] - b[0], a[1] - b[1])); })); return d; })();
    } else out.Lb = m.Lb > 0 ? m.Lb * u.fL : null;
    // cauce principal (de aguas arriba hacia la salida)
    const rv = z.rivers.filter(r => r.pts.length > 1);
    let main = rv.find(r => r.main) || (rv.length ? rv.reduce((a, b) => (H.plen(b.pts) > H.plen(a.pts) ? b : a)) : null);
    if (main) {
      let P = main.pts.slice();
      if (z.outlet) { const d0 = Math.hypot(P[0][0] - z.outlet[0], P[0][1] - z.outlet[1]), d1 = Math.hypot(P[P.length - 1][0] - z.outlet[0], P[P.length - 1][1] - z.outlet[1]); if (d0 < d1) P = P.reverse(); }
      out.main = P; out.L = H.plen(P);
      if (out.C) { // Lc: desde la salida hasta el punto del cauce más cercano al centroide
        let best = { d: Infinity, s: 0, q: P[0] };
        for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((out.C[0] - a[0]) * dx + (out.C[1] - a[1]) * dy) / l2)) : 0, q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(out.C[0] - q[0], out.C[1] - q[1]); if (d < best.d) best = { d, s: along(P, i, t * Math.sqrt(l2)), q }; }
        out.Lc = out.L - best.s; out.Cq = best.q;
      }
    } else { out.L = m.L > 0 ? m.L * u.fL : null; out.Lc = m.Lc > 0 ? m.Lc * u.fL : null; }
    if (m.L > 0 && !main) out.L = m.L * u.fL;
    // cotas
    const zf = v => (ok(v) ? v * u.fh : null);
    out.z1 = zf(m.z1); out.z0 = zf(m.z0); out.Hmax = zf(m.Hmax); out.Hmin = zf(m.Hmin); out.Hm = zf(m.Hm);
    if (out.main && (cn && cn.hasZ)) {
      const P = out.main, zs = zAt(P[0]), ze = zAt(P[P.length - 1]);
      if (zs != null && out.z1 == null) out.z1 = zs; if (ze != null && out.z0 == null) out.z0 = ze;
      // perfil del cauce
      const prof = [], Ltot = out.L, n = 40;
      for (let k = 0; k <= n; k++) { const s = Ltot * k / n; let acc = 0, q = P[P.length - 1]; for (let i = 0; i + 1 < P.length; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); if (acc + l >= s - 1e-9) { const t = l ? (s - acc) / l : 0; q = [P[i][0] + t * (P[i + 1][0] - P[i][0]), P[i][1] + t * (P[i + 1][1] - P[i][1])]; break; } acc += l; } const zz = zAt(q); if (zz != null) prof.push([s, zz]); }
      if (prof.length > 3) {
        out.prof = prof.map(p => [Ltot - p[0], p[1]]).reverse(); // distancia desde la salida
        let sumT = 0, okTS = true;
        for (let i = 1; i < out.prof.length; i++) { const l = out.prof[i][0] - out.prof[i - 1][0], si = (out.prof[i][1] - out.prof[i - 1][1]) / l; if (!(si > 0)) { okTS = false; break; } sumT += l / Math.sqrt(si); }
        if (okTS && sumT > 0) out.Sts = (out.L / sumT) ** 2;
      }
    }
    if (out.plan && cn && cn.hasZ) {
      // cotas de la cuenca y pendiente media (Alvord): S = D·ΣL_curvas / A
      let hi = -Infinity, lo = Infinity, Lsum = 0;
      cn.lines.forEach(l => { for (let i = 0; i + 1 < l.pts.length; i++) { const a = l.pts[i], b = l.pts[i + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (H.inside(mid, B)) { Lsum += Math.hypot(b[0] - a[0], b[1] - a[1]); hi = Math.max(hi, l.z); lo = Math.min(lo, l.z); } } });
      if (Lsum > 0 && cn.eq > 0) { out.Sb = cn.eq * Lsum / out.A; out.Lcn = Lsum; }
      if (out.Hmax == null && isFinite(hi)) out.Hmax = hi;
      if (out.Hmin == null) out.Hmin = z.outlet ? zAt(z.outlet) : isFinite(lo) ? lo : null;
      // cota media y curva hipsométrica por muestreo en malla
      const bb = H.bbox(B), nn = 36, zs = [];
      for (let j = 0; j < nn; j++) for (let i = 0; i < nn; i++) { const p = [bb.x0 + (i + 0.5) * (bb.x1 - bb.x0) / nn, bb.y0 + (j + 0.5) * (bb.y1 - bb.y0) / nn]; if (H.inside(p, B)) { const zz = zAt(p); if (zz != null) zs.push(zz); } }
      if (zs.length > 10) { zs.sort((a, b) => b - a); out.hyps = zs; if (out.Hm == null) out.Hm = zs.reduce((a, b) => a + b, 0) / zs.length; }
    }
    if (out.Sb == null && m.Sb > 0) out.Sb = m.Sb / 100;
    if (out.z1 != null && out.z0 != null && out.L > 0) out.S = (out.z1 - out.z0) / out.L;
    // índices
    if (out.A > 0 && out.P > 0) out.Kc = 0.282 * out.P / Math.sqrt(out.A);
    if (out.A > 0 && out.Lb > 0) { out.Kf = out.A / out.Lb ** 2; out.Re = 1.128 * Math.sqrt(out.A) / out.Lb; }
    // ΣL de la red: sin el cauce principal armado con los tramos (path), que ya están contados
    const net = rv.filter(r => !r.path);
    if (out.A > 0 && net.length) { out.Lr = net.reduce((a, r) => a + H.plen(r.pts), 0); out.Dd = out.Lr / out.A; }
    out.mainPath = main && main.path ? main.nReach || true : null;
    out.areaRef = z.areaRef > 0 ? z.areaRef * 1e6 : null;
    // órdenes de Horton: tabla escrita o conteo de los ríos con orden
    let ord = z.ord.filter(o => ok(o.o) && ok(o.N));
    if (!ord.length && net.some(r => r.order > 0)) {
      const mp = new Map();
      net.filter(r => r.order > 0).forEach(r => { const e = mp.get(r.order) || { o: r.order, N: 0, L: 0 }; e.N++; e.L += H.plen(r.pts); mp.set(r.order, e); });
      ord = [...mp.values()].sort((a, b) => a.o - b.o).map(e => ({ o: e.o, N: e.N, Lm: e.L / e.N / u.fL }));
      out.ordFrom = 'rios';
    } else ord = ord.map(o => ({ o: o.o, N: o.N, Lm: ok(o.L) ? o.L : null }));
    if (ord.length) { out.ord = ord; out.RB = []; out.RL = []; for (let i = 0; i + 1 < ord.length; i++) { out.RB.push(ord[i].N / ord[i + 1].N); if (ord[i].Lm > 0 && ord[i + 1].Lm > 0) out.RL.push(ord[i + 1].Lm / ord[i].Lm); } }
    // tiempo de concentración
    const tc = [];
    const Lm = out.L, S = out.S, Lkm = Lm / 1000, H0 = out.z1 != null && out.z0 != null ? out.z1 - out.z0 : null, Akm = out.A / 1e6;
    if (Lm > 0 && S > 0) {
      tc.push({ k: 'kirpich', n: 'Kirpich', h: 0.0195 * Lm ** 0.77 * S ** -0.385 / 60, f: `t<sub>c</sub> = 0.0195·L<sup>0.77</sup>·S<sup>−0.385</sup> (min; L en m) = 0.0195 × ${num(Lm, 1)}<sup>0.77</sup> × ${num(S, 5)}<sup>−0.385</sup>` });
      tc.push({ k: 'temez', n: 'Témez', h: 0.3 * (Lkm / S ** 0.25) ** 0.76, f: `t<sub>c</sub> = 0.3·(L/S<sup>0.25</sup>)<sup>0.76</sup> (h; L en km) = 0.3 × (${num(Lkm, 3)} / ${num(S, 5)}<sup>0.25</sup>)<sup>0.76</sup>` });
      tc.push({ k: 'california', n: 'California (Culverts Practice)', h: (0.87075 * Lkm ** 3 / H0) ** 0.385, f: `t<sub>c</sub> = (0.87075·L³/H)<sup>0.385</sup> (h; L en km, H en m) = (0.87075 × ${num(Lkm, 3)}³ / ${num(H0, 2)})<sup>0.385</sup>` });
    }
    if (Akm > 0 && Lkm > 0 && out.Hm != null && out.Hmin != null && out.Hm > out.Hmin) tc.push({ k: 'giandotti', n: 'Giandotti', h: (4 * Math.sqrt(Akm) + 1.5 * Lkm) / (0.8 * Math.sqrt(out.Hm - out.Hmin)), f: `t<sub>c</sub> = (4√A + 1.5L) / (0.8√(H<sub>m</sub> − H<sub>0</sub>)) (h; A en km², L en km, H en m) = (4√${num(Akm, 3)} + 1.5 × ${num(Lkm, 3)}) / (0.8√(${num(out.Hm, 1)} − ${num(out.Hmin, 1)}))` });
    if (Lm > 0 && z.CN > 0 && out.Sb > 0) { const Lft = Lm / 0.3048, Sr = 1000 / z.CN - 10, Y = out.Sb * 100, tl = Lft ** 0.8 * (Sr + 1) ** 0.7 / (1900 * Math.sqrt(Y)); tc.push({ k: 'scs', n: 'SCS (retardo / 0.6)', h: tl / 0.6, f: `t<sub>L</sub> = L<sup>0.8</sup>(S + 1)<sup>0.7</sup>/(1900·Y<sup>0.5</sup>) (h; L en pies, S = 1000/CN − 10, Y en %) = ${num(Lft, 0)}<sup>0.8</sup> × ${num(Sr + 1, 3)}<sup>0.7</sup> / (1900 × ${num(Y, 2)}<sup>0.5</sup>) = ${num(tl, 3)} h; t<sub>c</sub> = t<sub>L</sub>/0.6` }); }
    const tr = z.tramos.filter(t => t.L > 0 && t.V > 0);
    if (tr.length) { const ts = tr.reduce((a, t) => a + t.L / t.V, 0); tc.push({ k: 'tramos', n: 'Tiempo de tránsito por tramos', h: ts / 3600, f: `t<sub>c</sub> = ΣL<sub>i</sub>/V<sub>i</sub> = ${tr.map(t => `${trim(t.L, 3)}/${trim(t.V, 3)}`).join(' + ')} = ${num(ts, 1)} s` }); out.tramosS = ts; }
    out.tc = tc;
    out.tcSel = tc.find(t => t.k === z.tcPick) || tc[0] || null;
    if (out.A == null && !tc.length) { out.errors.push('Delimita la cuenca en el plano (dibújala, impórtala o delimítala desde la salida con curvas de nivel) o escribe sus datos.'); out.incomplete = true; }
    return out;
  }
  function summary() {
    const R = run();
    if (!(R.A > 0)) return null;
    return { Akm2: R.A / 1e6, Lkm: R.L ? R.L / 1000 : null, Lckm: R.Lc ? R.Lc / 1000 : null, tc: R.tcSel ? R.tcSel.h : null, basin: R.z.basin };
  }

  /* ---------- vista ---------- */
  function contentBox(z) {
    const pts = z.basin.slice();
    z.rivers.forEach(r => r.pts.forEach(p => pts.push(p)));
    if (z.outlet) pts.push(z.outlet);
    if (!pts.length && cn) { pts.push([cn.bbox.x0, cn.bbox.y0], [cn.bbox.x1, cn.bbox.y1]); }
    if (!pts.length && bg) pts.push([0, 0], [bg.w * bg.s, -bg.h * bg.s]);
    return pts.length ? H.bbox(pts) : null;
  }
  function fit(W, Hh, z) {
    const b = contentBox(z);
    if (!b) { view.cx = 0; view.cy = 0; view.k = 1; view.ready = true; return; }
    view.k = Math.min((W - 80) / Math.max(b.x1 - b.x0, 1), (Hh - 120) / Math.max(b.y1 - b.y0, 1)); view.cx = (b.x0 + b.x1) / 2; view.cy = (b.y0 + b.y1) / 2; view.ready = true;
  }
  const toS = (x, y) => [lastW / 2 + (x - view.cx) * view.k, lastH / 2 + 10 - (y - view.cy) * view.k];
  const toW = (sx, sy) => [view.cx + (sx - lastW / 2) / view.k, view.cy - (sy - lastH / 2 - 10) / view.k];
  const P2 = p => toS(p[0], p[1]).map(f1).join(',');
  function figure(W, Hh, cls) {
    const z = model(), R = run();
    if (z.view === 'perfil' || z.view === 'hipso') return chartView(W, Hh, cls, R);
    lastW = W; lastH = Hh;
    if (!view.ready) fit(W, Hh, z);
    let g = '';
    if (bg) { const [x, y] = toS(0, 0); g += `<image href="${bg.src}" x="${f1(x)}" y="${f1(y)}" width="${f1(bg.w * bg.s * view.k)}" height="${f1(bg.h * bg.s * view.k)}" preserveAspectRatio="none" opacity="0.9"/>`; }
    if (cn && z.showCn) {
      const idx = cn.eq ? cn.eq * 5 : 0; let thin = '', thick = '';
      cn.lines.forEach(l => { const d = l.pts.map((p, i) => `${i ? 'L' : 'M'}${P2(p).replace(',', ' ')}`).join(''); if (idx && Math.abs(l.z / idx - Math.round(l.z / idx)) < 1e-6) thick += d; else thin += d; });
      g += `<path d="${thin}" class="vp-cn"/><path d="${thick}" class="vp-cn major"/>`;
    }
    if (z.basin.length >= 2) g += `<polygon points="${z.basin.map(P2).join(' ')}" class="hc-basin"/>`;
    z.rivers.forEach((r, i) => { if (r.pts.length > 1) g += `<polyline points="${r.pts.map(P2).join(' ')}" class="hc-river o${Math.min(r.order || 1, 5)}${r === (R.main && z.rivers.find(q => q.main)) || r.main ? ' main' : ''}" data-hcr="${i}"/>`; });
    if (R.main && !z.rivers.some(r => r.main)) g += `<polyline points="${R.main.map(P2).join(' ')}" class="hc-river main"/>`;
    if (drawing && drawing.pts.length) { g += `<polyline points="${drawing.pts.map(P2).join(' ')}" class="hc-draw"/>`; if (hover) { const s = toS(drawing.pts[drawing.pts.length - 1][0], drawing.pts[drawing.pts.length - 1][1]); g += `<line x1="${f1(s[0])}" y1="${f1(s[1])}" x2="${f1(hover.sx)}" y2="${f1(hover.sy)}" class="vp-rubber"/>`; } }
    // vértices de la divisoria: siempre al dibujarla; al mover, solo si son pocos (una importada trae cientos)
    if (z.tool === 'divide' || (z.tool === 'pan' && z.basin.length <= 150)) z.basin.forEach((p, i) => { const s = toS(p[0], p[1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="${z.tool === 'divide' ? 3.5 : 2}" class="hp-bv" data-hcv="${i}"/>`; });
    if (R.C) { const s = toS(R.C[0], R.C[1]); g += `<path d="M${f1(s[0] - 6)} ${f1(s[1])}h12M${f1(s[0])} ${f1(s[1] - 6)}v12" class="hc-cent"/>` + H.tx(s[0] + 8, s[1] - 6, 'centroide', 'hc-lab', 'start'); if (R.Cq) { const q = toS(R.Cq[0], R.Cq[1]); g += `<line x1="${f1(s[0])}" y1="${f1(s[1])}" x2="${f1(q[0])}" y2="${f1(q[1])}" class="hc-lc"/>`; } }
    if (z.outlet) { const s = toS(z.outlet[0], z.outlet[1]); g += `<path d="M${f1(s[0])} ${f1(s[1] - 11)}l7 11h-14z" class="hc-out"/>` + H.tx(s[0] + 9, s[1] + 4, 'salida', 'hc-lab', 'start'); }
    if (cal) { const s = toS(cal[0], cal[1]); g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="5" class="vp-cal"/>`; }
    // escala gráfica en m/km o pies/millas
    const US = z.u === 'US', fu = US ? 0.3048 : 1, tgt = 120 / view.k / fu, p10 = Math.pow(10, Math.floor(Math.log10(tgt))), scu = [1, 2, 5, 10].map(v => v * p10).find(v => v >= tgt * 0.6) || p10, sc = scu * fu;
    const scl = US ? (scu >= 5280 ? trim(scu / 5280, 3) + ' mi' : trim(scu, 3) + ' pies') : (scu >= 1000 ? trim(scu / 1000, 3) + ' km' : trim(scu, 3) + ' m');
    g += `<g class="vp-scale"><line x1="20" y1="${Hh - 22}" x2="${f1(20 + sc * view.k)}" y2="${Hh - 22}"/><line x1="20" y1="${Hh - 27}" x2="20" y2="${Hh - 17}"/><line x1="${f1(20 + sc * view.k)}" y1="${Hh - 27}" x2="${f1(20 + sc * view.k)}" y2="${Hh - 17}"/><text x="${f1(20 + sc * view.k / 2)}" y="${Hh - 30}">${scl}</text></g>`;
    const TOOLS = [['pan', '✋ Mover'], ['divide', '✎ Divisoria'], ['river', '〰 Río'], ['main', '★ Cauce principal'], ['outlet', '▼ Salida'], ['cal', '📏 Calibrar'], ['del', '✕ Borrar']];
    const bar = `<div class="vp-bar">${TOOLS.map(([k, t]) => `<button class="tbtn${z.tool === k ? ' on' : ''}" data-hct="${k}"${k === 'cal' && !bg ? ' disabled title="Sube primero un plano en imagen o PDF"' : ''}>${t}</button>`).join('')}<button class="tbtn" data-hct="fit">Ajustar</button></div>`;
    const hint = { pan: 'Arrastra para mover la vista o los vértices de la divisoria · rueda para acercar', divide: 'Clic para agregar vértices de la divisoria · doble clic la cierra', river: 'Clic para trazar el río · doble clic termina', main: 'Clic sobre el río que es el cauce principal', outlet: cn && cn.hasZ ? 'Clic en la salida: la cuenca se delimita sola con las curvas de nivel' : 'Clic donde está la salida (punto de cierre) de la cuenca', cal: cal ? 'Clic en el segundo punto de distancia conocida' : 'Clic en el primer punto de una distancia conocida', del: 'Clic sobre un vértice, un río o la salida para borrarlo' }[z.tool || 'pan'];
    const info = hover ? `<div class="vp-cursor">E ${num(hover.x, 1)} · N ${num(hover.y, 1)}${hover.z != null ? ` · cota ≈ ${num(hover.z, 1)} m` : ''}</div>` : '';
    const empty = !bg && !cn && !z.basin.length && !z.rivers.length ? '<div class="vp-empty">Sube el plano (imagen, PDF o curvas de nivel DXF) o un archivo con la delimitación y los ríos desde el panel, o dibuja la divisoria y los ríos con las herramientas.</div>' : '';
    return { svg: `<div class="vi-plan hc-plan" style="width:${W}px;height:${Hh}px">${bar}<svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" class="${cls || 'fig'} soilfig vifig hyfig hc-svg" xmlns="http://www.w3.org/2000/svg">${g}</svg><div class="vp-hint">${hint}</div>${info}${empty}</div>` };
  }
  function chartView(W, Hh, cls, R) {
    const u = R.u;
    if (R.z.view === 'perfil') {
      if (!R.prof) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 1, label: `Distancia desde la salida (${u.L})` }, yL: { lo: 0, hi: 1, label: `Cota (${u.h})` } }, cls).svg, hint: 'El perfil del cauce necesita curvas de nivel con cota (DXF) y el cauce principal trazado.' };
      const pts = R.prof.map(p => [p[0] / u.fL, p[1] / u.fh]);
      return { svg: H.chart(W, Hh, { title: `Perfil del cauce principal · S = ${num((R.S || 0) * 100, 2)} %${R.Sts ? ` · Taylor-Schwarz ${num(R.Sts * 100, 2)} %` : ''}`, x: { lo: 0, hi: pts[pts.length - 1][0], label: `Distancia desde la salida (${u.L})` }, yL: { lo: Math.min(...pts.map(p => p[1])), hi: Math.max(...pts.map(p => p[1])), label: `Cota (${u.h})` },
        lines: [{ pts, cls: 'hy-line', dots: true }, { pts: [pts[0], pts[pts.length - 1]], cls: 'hy-base' }] }, cls).svg };
    }
    if (!R.hyps) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 100, label: 'Área por encima (%)' }, yL: { lo: 0, hi: 1, label: `Cota (${u.h})` } }, cls).svg, hint: 'La curva hipsométrica necesita curvas de nivel con cota (DXF) y la cuenca delimitada.' };
    const n = R.hyps.length, pts = R.hyps.map((zv, i) => [100 * (i + 0.5) / n, zv / u.fh]);
    return { svg: H.chart(W, Hh, { title: `Curva hipsométrica · cota media ${num(R.Hm / u.fh, 1)} ${u.h}`, x: { lo: 0, hi: 100, label: 'Área de la cuenca por encima de la cota (%)', exact: true }, yL: { lo: Math.min(...R.hyps) / u.fh, hi: Math.max(...R.hyps) / u.fh, label: `Cota (${u.h})` }, lines: [{ pts, cls: 'hy-cum' }] }, cls).svg };
  }
  function redraw() { const st = document.getElementById('soilStage'); if (!st || !st.querySelector('.hc-plan')) return; const r = st.getBoundingClientRect(); st.innerHTML = figure(Math.max(520, Math.round(r.width - 16)), Math.max(360, Math.round(r.height - 16)), 'soil-canvas').svg; }
  const req = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };

  /* ---------- interacción ---------- */
  function nearestRiver(z, sx, sy) { let best = null; z.rivers.forEach((r, i) => { const w = toW(sx, sy), d = closest(w, r.pts).d * view.k; if (d < 9 && (!best || d < best.d)) best = { i, d }; }); return best; }
  function nearestV(z, sx, sy) { let best = null; z.basin.forEach((p, i) => { const s = toS(p[0], p[1]), d = Math.hypot(s[0] - sx, s[1] - sy); if (d < 9 && (!best || d < best.d)) best = { i, d }; }); return best; }
  function commit(fn) { ARM.soilUI.pushUndo(); fn(); ARM.soilUI.changed(); }
  function autoDelineate(z, w) {
    const D = ensureDEM();
    if (!D) return false;
    const u = U(z.u), thr = z.thr > 0 ? z.thr * u.fA : null;
    const area0 = (D.nx * D.ny) * D.cell * D.cell, res = ARM.hidroDEM.delineate(D, w[0], w[1], thr || area0 * 0.01);
    if (!res || res.basin.length < 3) { ARM.app.toast('No se pudo delimitar desde ese punto: haz clic sobre un cauce, dentro de las curvas de nivel.'); return true; }
    autoRes = res;
    z.basin = res.basin.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
    z.outlet = res.outlet;
    z.areaRef = null;
    z.rivers = [{ name: 'Cauce principal', pts: res.main, order: res.maxOrder || 1, main: true, path: true }].concat(res.rivers.map((r, i) => ({ name: `Río ${i + 1} (orden ${r.order})`, pts: r.pts, order: r.order })));
    // número de ríos de cada orden (Strahler) y longitud media, de la red calculada
    z.ord = Object.keys(res.N).map(Number).sort((a, b) => a - b).map(o => ({ o, N: res.N[o], L: Math.round(res.Lo[o] / res.N[o] / u.fL * 1e4) / 1e4 }));
    ARM.app.toast(`Cuenca delimitada: ${num(res.A / u.fA, 3)} ${u.A}, ${res.rivers.length} tramos de río, orden ${res.maxOrder}.`);
    return true;
  }
  function init() {
    const st = document.getElementById('soilStage');
    if (!st) return;
    st.addEventListener('click', e => {
      const b = e.target.closest('[data-hct]');
      if (!b) return;
      const z = model(), k = b.dataset.hct;
      if (k === 'fit') { view.ready = false; req(); return; }
      if (drawing) { drawing = null; }
      z.tool = k; cal = null; ARM.soilUI.changed();
    });
    st.addEventListener('wheel', e => {
      const svg = e.target.closest('.hc-svg'); if (!svg) return; e.preventDefault();
      const rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top, w0 = toW(sx, sy);
      view.k *= Math.exp(-e.deltaY * 0.0015); const s1 = toS(w0[0], w0[1]); view.cx += (s1[0] - sx) / view.k; view.cy -= (s1[1] - sy) / view.k; req();
    }, { passive: false });
    st.addEventListener('pointerdown', e => {
      const svg = e.target.closest('.hc-svg'); if (!svg || e.button !== 0) return;
      const z = model(), rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if ((z.tool || 'pan') === 'pan') { const v = nearestV(z, sx, sy); drag = { sx, sy, cx: view.cx, cy: view.cy, v: v ? v.i : null, moved: false }; svg.setPointerCapture(e.pointerId); return; }
      drag = { click: true, sx, sy };
    });
    st.addEventListener('pointermove', e => {
      const svg = e.target.closest('.hc-svg') || document.querySelector('#soilStage .hc-svg'); if (!svg) return;
      const rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if (drag && !drag.click) {
        if (Math.hypot(sx - drag.sx, sy - drag.sy) > 3) drag.moved = true;
        const z = model();
        if (drag.v != null) { if (!drag.undo) { ARM.soilUI.pushUndo(); drag.undo = true; } const w = toW(sx, sy); z.basin[drag.v] = [Math.round(w[0] * 10) / 10, Math.round(w[1] * 10) / 10]; }
        else { view.cx = drag.cx - (sx - drag.sx) / view.k; view.cy = drag.cy + (sy - drag.sy) / view.k; }
        req(); return;
      }
      const w = toW(sx, sy); hover = { sx, sy, x: w[0], y: w[1], z: cn && cn.hasZ ? zAt(w) : null }; req();
    });
    st.addEventListener('pointerup', () => {
      const d = drag; drag = null; if (!d) return;
      const z = model();
      if (!d.click) { if (d.v != null && d.moved) ARM.soilUI.changed(); return; }
      const w = toW(d.sx, d.sy), rw = [Math.round(w[0] * 10) / 10, Math.round(w[1] * 10) / 10], tool = z.tool;
      if (tool === 'divide' || tool === 'river') {
        if (!drawing || drawing.kind !== tool) drawing = { kind: tool, pts: [] };
        if (tool === 'divide' && drawing.pts.length >= 3) { const s0 = toS(drawing.pts[0][0], drawing.pts[0][1]); if (Math.hypot(s0[0] - d.sx, s0[1] - d.sy) < 10) { const pts = drawing.pts; drawing = null; commit(() => { z.basin = pts; }); return; } }
        drawing.pts.push(rw); req(); return;
      }
      if (tool === 'main') { const r = nearestRiver(z, d.sx, d.sy); if (r) commit(() => { z.rivers.forEach((q, i) => { q.main = i === r.i; }); }); return; }
      if (tool === 'outlet') { commit(() => { if (!(cn && cn.hasZ && autoDelineate(z, rw))) z.outlet = rw; }); return; }
      if (tool === 'del') { const v = nearestV(z, d.sx, d.sy), r = nearestRiver(z, d.sx, d.sy), o = z.outlet && Math.hypot(toS(z.outlet[0], z.outlet[1])[0] - d.sx, toS(z.outlet[0], z.outlet[1])[1] - d.sy) < 10; if (o) commit(() => { z.outlet = null; }); else if (v) commit(() => { z.basin.splice(v.i, 1); }); else if (r) commit(() => { z.rivers.splice(r.i, 1); }); return; }
      if (tool === 'cal' && bg) { if (!cal) { cal = w; req(); } else { bg.calPx = Math.hypot(w[0] - cal[0], w[1] - cal[1]) / bg.s; cal = null; z.tool = 'pan'; ARM.soilUI.changed(); ARM.app.toast('Escribe en el panel la distancia real entre los dos puntos.'); } }
    });
    st.addEventListener('dblclick', e => {
      if (!e.target.closest('.hc-svg') || !drawing) return;
      const z = model(), dr = drawing; drawing = null;
      if (dr.kind === 'divide' && dr.pts.length >= 3) commit(() => { z.basin = dr.pts; });
      else if (dr.kind === 'river' && dr.pts.length >= 2) commit(() => { z.rivers.push({ name: `Río ${z.rivers.length + 1}`, pts: dr.pts, order: null, main: !z.rivers.length }); });
    });
    st.addEventListener('pointerleave', () => { hover = null; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ---------- red de ríos importada ----------
     Los programas de cuencas entregan cada tramo de río (entre dos confluencias) como una línea aparte. Se unen los
     extremos comunes (y los que caen sobre otro tramo), se orienta cada tramo hacia la salida y se obtienen:
     el cauce principal = el recorrido más largo desde la salida hasta la cabecera más lejana; el orden de Strahler de
     cada tramo (el del archivo, o calculado); y el número y la longitud media de los ríos de cada orden (un río de
     orden i reúne los tramos seguidos de ese orden, como en la clasificación de Horton). */
  function distToPoly(p, B) { let d = Infinity; for (let i = 0; i < B.length; i++) { const a = B[i], b = B[(i + 1) % B.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0; d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)); } return d; }
  /** punto de la polilínea más cercano a p: {d, i (segmento), t, q} */
  function nearOn(p, P) { let best = null; for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0, q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!best || d < best.d) best = { d, i, t, q }; } return best; }
  function riverNetwork(rivers, outlet, basin) {
    let R = rivers.filter(r => r.pts.length > 1).map(r => ({ name: r.name, pts: r.pts.slice(), order: r.order > 0 ? r.order : null }));
    if (!R.length) return null;
    const bb = H.bbox(R.flatMap(r => r.pts)), diag = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0), tol = Math.max(0.5, 2e-5 * diag);
    const hasB = basin && basin.length > 2, end = P => [P[0], P[P.length - 1]];
    // 1) tramos que terminan sobre otro (confluencia en medio de una línea): se parte el tramo receptor
    const cuts = R.map(() => []), boxes = R.map(r => H.bbox(r.pts));
    R.forEach((r, i) => end(r.pts).forEach(p => {
      R.forEach((s, j) => {
        if (i === j) return;
        const b = boxes[j]; if (p[0] < b.x0 - tol || p[0] > b.x1 + tol || p[1] < b.y0 - tol || p[1] > b.y1 + tol) return;
        const [s0, s1] = end(s.pts); if (Math.hypot(p[0] - s0[0], p[1] - s0[1]) <= tol || Math.hypot(p[0] - s1[0], p[1] - s1[1]) <= tol) return;
        const n = nearOn(p, s.pts); if (n && n.d <= tol) cuts[j].push(n);
      });
    }));
    // 2) salida en medio de un tramo: se parte ahí y se deja la parte que queda dentro de la cuenca
    let outCut = null;
    if (outlet) {
      let best = null;
      R.forEach((r, j) => { const n = nearOn(outlet, r.pts); if (n && (!best || n.d < best.n.d)) best = { j, n }; });
      if (best && best.n.d < 0.05 * diag) { const [s0, s1] = end(R[best.j].pts); if (Math.min(Math.hypot(best.n.q[0] - s0[0], best.n.q[1] - s0[1]), Math.hypot(best.n.q[0] - s1[0], best.n.q[1] - s1[1])) > tol) { cuts[best.j].push(best.n); outCut = best.n.q; } }
    }
    const split = (P, cs) => {
      const sorted = cs.slice().sort((a, b) => a.i - b.i || a.t - b.t), out = [];
      let cur = [P[0]], k = 0;
      for (let i = 0; i + 1 < P.length; i++) {
        while (k < sorted.length && sorted[k].i === i) { const q = sorted[k++].q; if (Math.hypot(q[0] - cur[cur.length - 1][0], q[1] - cur[cur.length - 1][1]) > 1e-9) cur.push(q); if (cur.length > 1) out.push(cur); cur = [q]; }
        cur.push(P[i + 1]);
      }
      if (cur.length > 1) out.push(cur);
      return out.filter(Q => H.plen(Q) > 1e-6);
    };
    // la parte del tramo que sigue aguas abajo de la salida no es de la cuenca: es la que no se une a ningún otro
    // tramo por su otro extremo (la de aguas arriba llega a una confluencia); si ninguna se une, la que queda fuera
    const ends = R.map(r => end(r.pts));
    const joined = (p, j) => ends.some((e, i) => i !== j && e.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol));
    R = R.flatMap((r, j) => {
      if (!cuts[j].length) return [r];
      let parts = split(r.pts, cuts[j]);
      if (outCut && parts.length > 1) {
        const at = Q => [Q[0], Q[Q.length - 1]].some(p => Math.hypot(p[0] - outCut[0], p[1] - outCut[1]) <= tol);
        const far = Q => { const [a, b] = end(Q); return Math.hypot(a[0] - outCut[0], a[1] - outCut[1]) <= tol ? b : a; };
        const touching = parts.filter(at), others = parts.filter(Q => !at(Q));
        let keep = touching.filter(Q => joined(far(Q), j));
        if (!keep.length && hasB) keep = touching.filter(Q => H.inside(far(Q), basin));
        if (keep.length && keep.length < touching.length) parts = others.concat(keep);
      }
      return parts.map(Q => ({ name: r.name, pts: Q, order: r.order }));
    });
    // 3) nudos: extremos que coinciden (malla de búsqueda)
    const nodes = [], grid = new Map();
    const nodeOf = p => {
      const gx = Math.round(p[0] / tol), gy = Math.round(p[1] / tol);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = grid.get((gx + dx) + ',' + (gy + dy)); if (l) for (const k of l) if (Math.hypot(nodes[k].p[0] - p[0], nodes[k].p[1] - p[1]) <= tol) return k; }
      const k = nodes.length, kk = gx + ',' + gy; nodes.push({ p, e: [] }); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(k); return k;
    };
    const E = R.map((r, i) => { const a = nodeOf(r.pts[0]), b = nodeOf(r.pts[r.pts.length - 1]); if (a !== b) { nodes[a].e.push(i); nodes[b].e.push(i); } return { r, a, b, len: H.plen(r.pts), down: null, up: null, ord: null }; });
    const deg = k => nodes[k].e.length;
    // 4) nudo de salida
    const leaves = nodes.map((n, k) => k).filter(k => deg(k) === 1);
    let root = -1;
    if (outCut || outlet) { const o = outCut || outlet; let bd = Infinity; nodes.forEach((n, k) => { if (!deg(k)) return; const d = Math.hypot(n.p[0] - o[0], n.p[1] - o[1]) - (deg(k) === 1 ? tol : 0); if (d < bd) { bd = d; root = k; } }); }
    if (root < 0 && leaves.length) {
      const ordOf = k => E[nodes[k].e[0]].r.order || 0, maxO = Math.max(0, ...leaves.map(ordOf)), cand = maxO > 0 ? leaves.filter(k => ordOf(k) === maxO) : leaves;
      root = hasB ? cand.reduce((a, b) => (distToPoly(nodes[b].p, basin) < distToPoly(nodes[a].p, basin) ? b : a), cand[0]) : cand[0];
    }
    if (root < 0) return null;
    // 5) recorrido desde la salida: cada tramo apunta hacia ella
    const par = new Array(nodes.length).fill(-2), dist = new Array(nodes.length).fill(0), seq = [root];
    par[root] = -1;
    for (let q = 0; q < seq.length; q++) {
      const k = seq[q];
      for (const ei of nodes[k].e) { const e = E[ei], o = e.a === k ? e.b : e.a; if (par[o] !== -2) continue; par[o] = ei; dist[o] = dist[k] + e.len; e.down = k; e.up = o; seq.push(o); }
    }
    const tree = E.filter(e => e.down != null);
    // 6) orden de Strahler: el del archivo si todos los tramos lo traen; si no, se calcula desde las cabeceras
    const fileOrd = tree.length > 0 && tree.every(e => e.r.order > 0);
    if (fileOrd) E.forEach(e => { e.ord = e.r.order || 1; });
    else {
      for (let q = seq.length - 1; q >= 0; q--) {
        const k = seq[q]; if (par[k] < 0) continue;
        const ch = nodes[k].e.filter(j => j !== par[k] && E[j].down === k).map(j => E[j].ord);
        const m = ch.length ? Math.max(...ch) : 0;
        E[par[k]].ord = !ch.length ? 1 : ch.filter(v => v === m).length >= 2 ? m + 1 : m;
      }
      E.forEach(e => { if (e.ord == null) e.ord = e.r.order || 1; });
    }
    // 7) cauce principal: de la cabecera más lejana a la salida
    let head = root; seq.forEach(k => { if (dist[k] > dist[head]) head = k; });
    const orient = e => (e.down == null || e.a === e.up ? e.r.pts : e.r.pts.slice().reverse());
    const main = []; let k = head, nMain = 0;
    while (par[k] >= 0) { const e = E[par[k]], P = orient(e); P.forEach((p, i) => { if (!(i === 0 && main.length)) main.push(p); }); nMain++; k = e.down; }
    // 8) ríos por orden (Horton): un río termina donde el tramo de aguas abajo tiene otro orden o en la salida
    const mp = new Map();
    tree.forEach(e => {
      const dn = par[e.down] >= 0 ? E[par[e.down]] : null, o = mp.get(e.ord) || { o: e.ord, N: 0, Lsum: 0 };
      o.Lsum += e.len; if (!dn || dn.ord !== e.ord) o.N++; mp.set(e.ord, o);
    });
    const ord = [...mp.values()].filter(o => o.N > 0).sort((a, b) => a.o - b.o);
    return { reaches: E.map(e => ({ name: e.r.name, pts: orient(e), order: e.ord })), main, L: dist[head], nMain, outletP: nodes[root].p, ord, maxOrder: Math.max(0, ...E.map(e => e.ord)), orphans: E.length - tree.length, fileOrd, nReach: E.length };
  }

  /* ---------- archivos ---------- */
  function pick(accept, cb) { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept; inp.style.display = 'none'; document.body.appendChild(inp); inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) cb(f); }); inp.click(); }
  async function importFile(f) {
    try {
      const r = await G.read(f), c = G.classify(r, H), z = model();
      if (!c.basin && !c.rivers.length && !c.contours.length) { ARM.app.toast('El archivo no tiene polígonos ni líneas.'); return; }
      ARM.soilUI.pushUndo();
      const rnd = p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10], u = U(z.u);
      if (c.contours.length) setContours(c.contours, f.name);
      if (c.basin) { z.basin = c.basin.map(rnd); z.areaRef = c.areaRef > 0 ? c.areaRef : null; }
      z.outlet = c.outlet ? rnd(c.outlet) : null;
      let net = null;
      if (c.rivers.length) {
        net = riverNetwork(c.rivers, c.outlet, c.basin);
        if (net) {
          // tramos con su orden y, encima, el cauce principal armado con los tramos (no se suma dos veces en ΣL)
          z.rivers = [{ name: 'Cauce principal (recorrido más largo)', pts: net.main.map(rnd), order: net.maxOrder || null, main: true, path: true, nReach: net.nMain }]
            .concat(net.reaches.map((rv, i) => ({ name: rv.name && !/^Río \d+$/.test(rv.name) ? rv.name : `Tramo ${i + 1}`, pts: rv.pts.map(rnd), order: rv.order, main: false })));
          z.ord = net.ord.map(o => ({ o: o.o, N: o.N, L: Math.round(o.Lsum / o.N / u.fL * 1e4) / 1e4 }));
          if (!z.outlet) z.outlet = rnd(net.outletP);
          // cotas del cauce si las coordenadas traen elevación
          const h0 = net.main[0][2], h1 = net.main[net.main.length - 1][2];
          if (isFinite(h0) && isFinite(h1) && (h0 || h1) && h0 !== h1) { if (z.man.z1 == null) z.man.z1 = Math.round(h0 / u.fh * 100) / 100; if (z.man.z0 == null) z.man.z0 = Math.round(h1 / u.fh * 100) / 100; }
        } else z.rivers = c.rivers.map(rv => ({ name: rv.name, pts: rv.pts.map(rnd), order: rv.order, main: false }));
      }
      view.ready = false; ARM.soilUI.changed();
      const A = c.basin ? H.area(c.basin) : 0;
      ARM.app.toast(`Importado de «${f.name}»: ${c.basin ? `divisoria de ${num(A / u.fA, 3)} ${u.A}` : 'sin divisoria'}${net ? `, ${net.nReach} tramos de río (orden ${net.maxOrder}${net.fileOrd ? ', del archivo' : ''}), cauce principal de ${num(net.L / u.fL, 3)} ${u.L}` : c.rivers.length ? `, ${c.rivers.length} ríos` : ''}${c.contours.length ? `, ${c.contours.length} curvas de nivel` : ''}${r.geo ? ` (coordenadas geográficas proyectadas a UTM zona ${r.zone})` : ''}.`);
    } catch (e) {
      ARM.app.toast({ formato: 'Formato no reconocido: usa .zip (shapefile), .shp, .kml, .kmz, .geojson o .dxf.', zip: 'No se pudo leer el archivo comprimido.', inflate: 'Este navegador no puede descomprimir el archivo; descomprímelo y sube el .shp o el .kml.', vacio: 'El archivo comprimido no trae .shp, .kml ni .geojson.' }[e && e.message] || 'No se pudo leer el archivo.');
    }
  }
  function setContours(lines, name) {
    const ls = lines.filter(l => l.pts.length > 1), zs = [...new Set(ls.map(l => Math.round(l.z * 1000) / 1000))].sort((a, b) => a - b), cnt = {};
    for (let i = 1; i < zs.length; i++) { const d = Math.round((zs[i] - zs[i - 1]) * 1000) / 1000; if (d > 0) cnt[d] = (cnt[d] || 0) + 1; }
    cn = { lines: ls.map(l => ({ z: l.z, pts: l.pts })), eq: +(Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 0), zmin: zs[0], zmax: zs[zs.length - 1], hasZ: zs.some(v => v !== 0), bbox: H.bbox(ls.flatMap(l => l.pts)), name };
    dem = null; persist();
  }
  function uploadContours() {
    pick('.dxf', f => { const rd = new FileReader(); rd.onload = () => { const d = ARM.viasPlanta.parseDXF(String(rd.result)), ls = d.lines.filter(l => l.z); if (!ls.length) { ARM.app.toast('El DXF no trae curvas con elevación.'); return; } setContours(ls, f.name); view.ready = false; ARM.soilUI.changed(); ARM.app.toast(`Curvas de nivel: ${cn.lines.length} líneas, cotas ${trim(cn.zmin, 2)} a ${trim(cn.zmax, 2)}.`); }; rd.readAsText(f); });
  }
  function uploadImage() {
    pick('image/*,.pdf,application/pdf', f => {
      const isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
      if (isPdf) { ARM.app.toast('Leyendo el PDF…'); f.arrayBuffer().then(buf => ARM.viasPlanta.pdfImage(buf, 1)).then(im => { bg = { src: im.src, w: im.w, h: im.h, s: 1, name: f.name, calibrated: false, pdf: { dpi: im.dpi, pages: im.pages } }; persist(); view.ready = false; ARM.soilUI.changed(); }).catch(() => ARM.app.toast('No se pudo leer el PDF.')); return; }
      const rd = new FileReader(); rd.onload = () => { const im = new Image(); im.onload = () => { const sc = Math.min(1, 2000 / Math.max(im.width, im.height)), cv = document.createElement('canvas'); cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); bg = { src: cv.toDataURL('image/jpeg', 0.82), w: cv.width, h: cv.height, s: 1, name: f.name, calibrated: false }; persist(); view.ready = false; ARM.soilUI.changed(); }; im.src = rd.result; }; rd.readAsDataURL(f);
    });
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), h = ARM.soilUI.h, u = R.u;
    let x = H.sysSeg(z.u) + h.seg('cview', z.view, [['planta', 'Planta'], ['perfil', 'Perfil del cauce'], ['hipso', 'Curva hipsométrica']]);
    x += `<div class="card"><h3>Plano y delimitación</h3>
      <div class="btn-row vp-up"><button class="btn" data-act="hcimg">Plano (imagen o PDF)</button><button class="btn" data-act="hccn">Curvas de nivel (DXF)</button><button class="btn" data-act="hcimp">Delimitación y ríos (archivo)</button></div>
      <p class="rnote">El archivo de delimitación puede venir de un programa de cuencas o de un SIG: shapefile comprimido (.zip con .shp, .dbf y .prj), .shp, KML/KMZ, GeoJSON o DXF. El polígono mayor (o la capa con «cuenca», «divisoria» o «watershed» en el nombre) es la divisoria y las líneas son los ríos; las coordenadas geográficas se pasan a UTM.</p>
      <p class="rnote">Si los ríos vienen por tramos, como en las aplicaciones web de delimitación, se unen en una red: el cauce principal es el recorrido más largo desde la salida, el orden de cada tramo se toma del archivo (sorder, strahler…) o se calcula, y la salida se lee de los atributos de la cuenca. Con eso salen solos el área, el perímetro, las longitudes, la densidad de drenaje y los órdenes.</p>`;
    if (bg) { x += `<p class="rnote">Plano «${esc(bg.name || '')}» · ${bg.calibrated ? `1 px = ${trim(bg.s, 4)} m` : '<b>sin calibrar</b>'}.</p>`; if (bg.calPx) x += `<div class="grid2">${numField(`Distancia real (${num(bg.calPx, 0)} px)`, 'calD', null, 'm')}<span></span></div><button class="btn block sm" data-act="hccal">Aplicar la escala</button>`; if (bg.pdf) x += `<div class="grid2">${numField('o escala del plano 1:', 'pdfE', bg.pdf.E, '')}<button class="btn sm" data-act="hcpdfe">Calibrar</button></div>`; }
    if (cn) x += `<p class="rnote">Curvas «${esc(cn.name || '')}»: ${cn.lines.length} líneas, cotas ${trim(cn.zmin, 2)} a ${trim(cn.zmax, 2)} m${cn.eq ? `, cada ${trim(cn.eq, 3)} m` : ''}. Con la herramienta «▼ Salida» la cuenca se delimita sola.</p><label class="check"><input type="checkbox" data-k="showCn"${z.showCn ? ' checked' : ''}> Mostrar las curvas de nivel</label><div class="grid2">${numField('Área mínima para formar cauce', 'thr', z.thr, u.A, 'auto')}<span></span></div>`;
    if (bg || cn) x += `<button class="btn block sm" data-act="hcclear">Quitar el plano y las curvas</button>`;
    if (z.basin.length || z.rivers.length) x += `<button class="btn block sm" data-act="hcclr">Borrar la delimitación y los ríos</button>`;
    x += '</div>';
    if (z.rivers.length) x += `<div class="card"><h3>Ríos <small>${z.rivers.length}</small></h3><div class="tblwrap hc-rlist"><table class="rtbl hy-in"><thead><tr><th>Río</th><th>Orden</th><th>L (${u.L})</th><th>Principal</th></tr></thead><tbody>${z.rivers.map((r, i) => `<tr><td><input type="text" data-hcrn="${i}" value="${esc(r.name)}" style="width:110px"></td><td><input type="text" inputmode="numeric" data-hcro="${i}" value="${r.order || ''}" style="width:38px"></td><td>${num(H.plen(r.pts) / u.fL, 3)}</td><td><input type="radio" name="hcmain" data-hcrm="${i}"${r.main ? ' checked' : ''}></td></tr>`).join('')}</tbody></table></div></div>`;
    const m = z.man, mf = (lab, k, unit) => numField(lab, 'man.' + k, m[k], unit);
    x += `<div class="card"><h3>Datos de la cuenca <small>si no salen del plano</small></h3><div class="grid2">
      ${mf('Área A', 'A', u.A)}${mf('Perímetro P', 'P', u.L)}${mf('Longitud del cauce L', 'L', u.L)}${mf('Distancia al centroide Lc', 'Lc', u.L)}${mf('Longitud axial Lb', 'Lb', u.L)}${mf('Pendiente media de la cuenca', 'Sb', '%')}
      ${mf('Cota del cauce aguas arriba', 'z1', u.h)}${mf('Cota del cauce en la salida', 'z0', u.h)}${mf('Cota máxima de la cuenca', 'Hmax', u.h)}${mf('Cota media de la cuenca', 'Hm', u.h)}</div>
      <p class="rnote">Lo que se mide en el plano tiene prioridad; estos valores completan lo que falta (por ejemplo, las cotas cuando el plano no trae curvas de nivel).</p></div>`;
    x += `<div class="card"><h3>Tiempo de tránsito por tramos <small>t<sub>c</sub> = ΣL/V</small></h3>${H.table('tramos', z.tramos, [{ k: 'desc', label: 'Tramo', txt: true, w: 120 }, { k: 'L', label: `L (${H.unit(z.u, 'len')})`, w: 56 }, { k: 'V', label: `V (${H.unit(z.u, 'vel')})`, w: 56 }], { addLabel: 'Agregar tramo' })}
      <div class="grid2">${numField('Número de curva CN (para SCS)', 'CN', z.CN, '')}<span></span></div></div>`;
    if (!R.ordFrom) x += `<div class="card"><h3>Órdenes de ríos <small>Horton y Strahler</small></h3>${H.table('ord', z.ord, [{ k: 'o', label: 'Orden', w: 44 }, { k: 'N', label: 'Número N', w: 56 }, { k: 'L', label: `L media (${u.L})`, w: 66 }], { addLabel: 'Agregar orden' })}<p class="rnote">Si los ríos del plano tienen su orden, se cuentan solos.</p></div>`;
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    const row = (a, b) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`, L = v => (v > 0 ? `${num(v / u.fL, 3)} ${u.L}` : '—'), Hh = v => (v != null ? `${num(v / u.fh, 1)} ${u.h}` : '—');
    x += `<div class="card"><h3>Parámetros de la cuenca</h3><table class="rtbl soil-res">
      ${row('Área A', R.A > 0 ? `${num(R.A / u.fA, 3)} ${u.A}` : '—')}${R.areaRef && R.A > 0 ? row('Área que indica el archivo', `${num(R.areaRef / u.fA, 3)} ${u.A} <small>(diferencia ${num(Math.abs(R.A - R.areaRef) / R.areaRef * 100, 2)} %)</small>`) : ''}${row('Perímetro P', L(R.P))}${row('Longitud axial Lb', L(R.Lb))}${row('Coeficiente de compacidad Kc', R.Kc ? num(R.Kc, 3) : '—')}${row('Factor de forma Kf = A/Lb²', R.Kf ? num(R.Kf, 3) : '—')}
      ${row('Longitud del cauce principal L', L(R.L))}${row('Distancia al centroide Lc', L(R.Lc))}${row('Cotas del cauce (arriba / salida)', `${Hh(R.z1)} / ${Hh(R.z0)}`)}${row('Pendiente del cauce S', R.S ? `${num(R.S * 100, 3)} %` : '—')}${R.Sts ? row('Pendiente de Taylor-Schwarz', `${num(R.Sts * 100, 3)} %`) : ''}
      ${row('Cotas de la cuenca (máx / mín / media)', `${Hh(R.Hmax)} / ${Hh(R.Hmin)} / ${Hh(R.Hm)}`)}${row('Pendiente media de la cuenca', R.Sb ? `${num(R.Sb * 100, 2)} %` : '—')}${R.Dd ? row('Densidad de drenaje Dd', `${num(R.Dd * u.fA / u.fL, 3)} ${u.L}/${u.A}`) : ''}</table>`;
    if (R.ord) x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>Orden</th><th>N</th><th>L media</th><th>R<sub>B</sub></th><th>R<sub>L</sub></th></tr>${R.ord.map((o, i) => `<tr><td>${o.o}</td><td>${o.N}</td><td>${o.Lm > 0 ? num(o.Lm, 3) : '—'}</td><td>${R.RB[i] ? num(R.RB[i], 2) : ''}</td><td>${R.RL[i] ? num(R.RL[i], 2) : ''}</td></tr>`).join('')}</table></div>`;
    if (R.tc.length) x += `<h4 class="nf-h">Tiempo de concentración</h4><div class="tblwrap"><table class="rtbl soil-res"><tr><th></th><th>Método</th><th>t<sub>c</sub> (h)</th><th>(min)</th></tr>${R.tc.map(t => `<tr><td><input type="radio" name="tcpick" data-tcp="${t.k}"${R.tcSel === t ? ' checked' : ''}></td><td>${t.n}</td><td>${num(t.h, 3)}</td><td>${num(t.h * 60, 1)}</td></tr>`).join('')}</table></div><p class="rnote">El t<sub>c</sub> marcado es el que se lleva a «Hidrograma unitario» (SCS).</p>`;
    x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (t.dataset.hcrn != null) { z.rivers[+t.dataset.hcrn].name = t.value; return true; }
    if (t.dataset.hcro != null) { const v = parseInt(t.value, 10); z.rivers[+t.dataset.hcro].order = v > 0 ? v : null; return true; }
    if (t.dataset.hcrm != null) { z.rivers.forEach((r, i) => { r.main = i === +t.dataset.hcrm; }); return true; }
    if (t.dataset.tcp != null) { z.tcPick = t.dataset.tcp; return true; }
    if (H.tableChange(t, n => z[n], ['desc'])) return true;
    if (k === 'showCn') { z.showCn = t.checked; return true; }
    if (k === 'calD' || k === 'pdfE') return false;
    if (k === 'thr' || k === 'CN') { const v = H.readNum(t, 0); if (v !== undefined) z[k] = v; return true; }
    if (k && k.startsWith('man.')) { const v = H.readNum(t); if (v !== undefined) z.man[k.slice(4)] = v; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') {
      const to = b.dataset.segv;
      if (to !== z.u) { H.convObj(z.man, { A: 'area', P: 'lenK', L: 'lenK', Lc: 'lenK', Lb: 'lenK', z1: 'len', z0: 'len', Hmax: 'len', Hmin: 'len', Hm: 'len' }, z.u, to); z.tramos.forEach(q => H.convObj(q, { L: 'len', V: 'vel' }, z.u, to)); z.ord.forEach(q => H.convObj(q, { L: 'lenK' }, z.u, to)); if (z.thr > 0) z.thr = Math.round(z.thr * H.conv('area', z.u, to) * 1e6) / 1e6; z.u = to; }
      return true;
    }
    if (act === 'seg:cview') { z.view = b.dataset.segv; return true; }
    if (act === 'hcimg') { uploadImage(); return false; }
    if (act === 'hccn') { uploadContours(); return false; }
    if (act === 'hcimp') { pick('.zip,.shp,.kml,.kmz,.geojson,.json,.dxf', importFile); return false; }
    if (act === 'hcclear') { bg = null; cn = null; dem = null; persist(); view.ready = false; return true; }
    if (act === 'hcclr') { z.basin = []; z.rivers = []; z.outlet = null; z.ord = []; z.areaRef = null; autoRes = null; return true; }
    if (act === 'hccal') { const inp = document.querySelector('#soilPanelBody [data-k="calD"]'), D = inp ? Number(String(inp.value).replace(',', '.')) : NaN; if (!(D > 0) || !bg || !bg.calPx) { ARM.app.toast('Escribe la distancia real en metros.'); return false; } bg.s = D / bg.calPx; bg.calibrated = true; delete bg.calPx; persist(); view.ready = false; return true; }
    if (act === 'hcpdfe') { const inp = document.querySelector('#soilPanelBody [data-k="pdfE"]'), E = inp ? Number(String(inp.value).replace(',', '.')) : NaN; if (!(E > 0) || !bg || !bg.pdf) { ARM.app.toast('Escribe la escala, por ejemplo 25000.'); return false; } bg.pdf.E = E; bg.s = 25.4 / bg.pdf.dpi / 1000 * E; bg.calibrated = true; persist(); view.ready = false; return true; }
    if (act === 'hadd') { const t = b.dataset.ht; if (t === 'tramos') z.tramos.push({ desc: '', L: null, V: null }); else z.ord.push({ o: z.ord.length + 1, N: null, L: null }); return true; }
    if (act === 'hdel') { z[b.dataset.ht].splice(+b.dataset.hr, 1); return true; }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, u = R.u;
    const doc = { name: 'Cuenca en planta', sub: 'Morfometría y tiempo de concentración', steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    if (R.plan) { const keep = { ...view }; view.ready = false; const sv = figure(860, 520, 'fig').svg; Object.assign(view, keep); doc.fig = sv.replace(/<div class="vp-bar">[\s\S]*?<\/div>/, '').replace(/<div class="vp-hint">[\s\S]*?<\/div>/, ''); doc.caption = 'Divisoria, red de drenaje (grosor según el orden), cauce principal, salida y centroide.'; }
    const Akm = R.A / u.fA, Pk = R.P / u.fL;
    let h = '';
    if (R.A > 0) h += F.eqLine('A =', `<b>${num(Akm, 3)} ${u.A}</b>${R.plan ? ' (área del polígono de la divisoria)' : ''}`, '');
    if (R.P > 0) h += F.eqLine('P =', `<b>${num(Pk, 3)} ${u.L}</b>`, '');
    if (R.Kc) h += F.eqLine('K<sub>c</sub> =', `0.282·P/√A = 0.282 × ${num(Pk, 3)} / √${num(Akm, 3)} = <b>${num(R.Kc, 3)}</b> (1 = circular; más alargada cuanto mayor)`, '');
    if (R.Kf) h += F.eqLine('K<sub>f</sub> =', `A/L<sub>b</sub>² = ${num(Akm, 3)} / ${num(R.Lb / u.fL, 3)}² = <b>${num(R.Kf, 3)}</b>`, '') + F.eqLine('R<sub>e</sub> =', `1.128√A/L<sub>b</sub> = <b>${num(R.Re, 3)}</b> (relación de elongación)`, '');
    if (R.Dd) h += F.eqLine('D<sub>d</sub> =', `ΣL/A = ${num(R.Lr / u.fL, 3)} / ${num(Akm, 3)} = <b>${num(R.Dd * u.fA / u.fL, 3)} ${u.L}/${u.A}</b>`, '');
    doc.steps.push({ title: 'Forma de la cuenca', html: h || '<p>Sin datos de forma.</p>' });
    let c = '';
    if (R.mainPath) c += `<p>El cauce principal es el recorrido más largo por la red de ríos, desde la salida hasta la cabecera más lejana${R.mainPath > 1 ? ` (${R.mainPath} tramos unidos)` : ''}.</p>`;
    if (R.L > 0) c += F.eqLine('L =', `<b>${num(R.L / u.fL, 3)} ${u.L}</b>${R.Lc ? `; L<sub>c</sub> = <b>${num(R.Lc / u.fL, 3)} ${u.L}</b> (de la salida al punto del cauce más cercano al centroide)` : ''}`, '');
    if (R.S) c += F.eqLine('S =', `(z<sub>1</sub> − z<sub>0</sub>)/L = (${num(R.z1 / u.fh, 2)} − ${num(R.z0 / u.fh, 2)}) / ${num(R.L / u.fh, 1)} = <b>${num(R.S * 100, 3)} %</b>`, '');
    if (R.Sts) c += F.eqLine('S<sub>TS</sub> =', `[L / Σ(l<sub>i</sub>/√s<sub>i</sub>)]² = <b>${num(R.Sts * 100, 3)} %</b> (Taylor-Schwarz, con el perfil del cauce)`, '');
    if (R.Sb) c += F.eqLine('S<sub>cuenca</sub> =', R.Lcn ? `D·ΣL<sub>curvas</sub>/A = ${trim(cn.eq, 3)} × ${num(R.Lcn, 0)} / ${num(R.A, 0)} = <b>${num(R.Sb * 100, 2)} %</b> (Alvord)` : `<b>${num(R.Sb * 100, 2)} %</b>`, '');
    if (c) doc.steps.push({ title: 'Cauce principal y pendientes', html: c });
    if (R.ord) doc.steps.push({ title: 'Órdenes de los ríos (Horton y Strahler)', html: `<p>Los cauces más pequeños son de orden 1; cuando se unen dos de orden i resulta uno de orden i + 1, y cuando uno de orden menor llega a uno mayor se mantiene el mayor.</p><div class="tblwrap"><table class="rtbl"><thead><tr><th>Orden i</th><th>N<sub>i</sub></th><th>L media (${u.L})</th></tr></thead><tbody>${R.ord.map(o => `<tr><td>${o.o}</td><td>${o.N}</td><td>${o.Lm > 0 ? num(o.Lm, 3) : '—'}</td></tr>`).join('')}</tbody></table></div>` +
      R.RB.map((rb, i) => F.eqLine(`R<sub>B</sub> =`, `N<sub>${R.ord[i].o}</sub>/N<sub>${R.ord[i + 1].o}</sub> = ${R.ord[i].N}/${R.ord[i + 1].N} = <b>${num(rb, 2)}</b>`, '')).join('') + R.RL.map((rl, i) => F.eqLine('R<sub>L</sub> =', `L<sub>${i + 2}</sub>/L<sub>${i + 1}</sub> = <b>${num(rl, 2)}</b>`, '')).join('') });
    if (R.tc.length) doc.steps.push({ title: 'Tiempo de concentración', html: R.tc.map(t => F.eqLine(t.n + ':', `${t.f} = <b>${num(t.h, 3)} h = ${num(t.h * 60, 1)} min</b>`, '')).join('') + (R.tramosS ? `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Tramo</th><th>L</th><th>V</th><th>Δt = L/V (s)</th></tr></thead><tbody>${z.tramos.filter(q => q.L > 0 && q.V > 0).map(q => `<tr><td>${esc(q.desc)}</td><td>${trim(q.L, 3)}</td><td>${trim(q.V, 3)}</td><td>${num(q.L / q.V, 1)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td></td><td>${num(R.tramosS, 1)}</td></tr></tbody></table></div>` : '') });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hcuenca = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.cuenca = defaults(); autoRes = null; view.ready = false; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; const d = defaults(), e = ex.data(); Object.keys(e).forEach(k => { d[k] = k === 'man' ? Object.assign(d.man, e.man) : e[k]; }); ARM.soil.model.hidro.cuenca = d; if (ex.clearBg) { bg = null; cn = null; dem = null; persist(); } view.ready = false; } })),
  };
  ARM.hidroCuenca = { run, summary, zAt, setContours, importFile, riverNetwork, delineateAt: (x, y) => { const z = model(); ARM.soilUI.pushUndo(); const okd = autoDelineate(z, [x, y]); view.ready = false; ARM.soilUI.changed(); return okd; }, get cn() { return cn; } };
})(window.ARM = window.ARM || {});
