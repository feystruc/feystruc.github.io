/* FEYStruc — modo Vías: rutas y línea de ceros.
   Perfil de cada ruta (abscisa y cota de sus puntos), pendiente de cada tramo, evaluación por el método de Bruce
   x0 = x + k·Σy en los dos sentidos (Σy = subidas + exceso de las bajadas más fuertes que la pendiente recomendada)
   y abertura del compás para trazar la línea de ceros: a = equidistancia / pendiente. */
(function (ARM) {
  'use strict';
  const V = ARM.vias, F = ARM.fmt;
  const { ok, esc, num, trim, absK, numField, readNum, msgCard, fitBox, svgWrap, tx, f1 } = V;
  const SURF = [['tierra', 'Carretera en tierra', 21], ['macadam', 'Macadam', 32], ['asfalto', 'Pavimento asfáltico', 35], ['rigido', 'Pavimento rígido', 44]];
  const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#dc2626'];

  const pt = (name, abs, cota) => ({ name, abs, cota });
  function defaults() {
    return { surf: 'asfalto', k: 35, prec: null, routes: [{ name: 'Ruta 1', pts: [pt('A', null, null), pt('B', null, null)] }], eq: null, pc: null, esc: null,
      view: 'perfil', tool: 'pan', active: 0, obl: [], rivers: [], tol: 10, riverEdit: null, fin: { on: false, R: null, c: 10 },
      rep: { route: 'auto', cn: false, others: true, tan: true } };
  }
  const model = () => V.model('rutas', defaults);
  /** ruta A–B del plano de referencia: azimuts (°) y longitudes (m) de la poligonal, desde A (1000 E, 1000 N) */
  function routeAB() {
    const AZ = [69, 48, 130, 106, 309, 111, 56, 274, 62, 10, 16, 38, 244, 34, 57];
    const LEN = [127, 123, 116, 120, 117, 119, 113, 109, 119, 117, 112, 99, 102, 101, 103];
    const NAMES = ['A', "A'", 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'B'];
    const RAD = [150, 80, 150, 9, 9, 80, 15, 15, 100, 300, 150, 11, 11, 120];
    // cotas leídas del plano: la ruta sube con pendiente uniforme de 108 m en A a 220 m en B
    let x = 1000, y = 1000, s = 0;
    const Lt = LEN.reduce((a, b) => a + b, 0);
    const pts = [{ name: 'A', x, y, cota: 108, cotaMan: true }];
    AZ.forEach((a, i) => { x += LEN[i] * Math.sin(a * V.D2R); y += LEN[i] * Math.cos(a * V.D2R); s += LEN[i]; pts.push({ name: NAMES[i + 1], x: Math.round(x * 1e6) / 1e6, y: Math.round(y * 1e6) / 1e6, cota: Math.round((108 + 112 * s / Lt) * 100) / 100, cotaMan: true }); });
    const Rpi = {};
    RAD.forEach((R, i) => { Rpi[i + 1] = R; });
    return { name: 'Ruta A–B', pts, Rpi };
  }
  /** terreno de ejemplo: ladera que sube de A (108 m) a B (220 m), con la ruta A–B como línea de pendiente uniforme
      (plano inclinado + corrección interpolada desde puntos del eje cada 10 m) */
  function terrainAB() {
    const r = routeAB(), P = r.pts, S = [];
    const Ltot = P.reduce((s, p, i) => s + (i ? Math.hypot(p.x - P[i - 1].x, p.y - P[i - 1].y) : 0), 0);
    const A = P[0], B = P[P.length - 1], ab = Math.hypot(B.x - A.x, B.y - A.y), ux = (B.x - A.x) / ab, uy = (B.y - A.y) / ab;
    const plane = (x, y) => 108 + 112 * ((x - A.x) * ux + (y - A.y) * uy) / ab;
    let s = 0;
    for (let i = 0; i + 1 < P.length; i++) {
      const L = Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y), n = Math.max(1, Math.round(L / 10));
      for (let j = 0; j < n; j++) { const t = j / n, x = P[i].x + t * (P[i + 1].x - P[i].x), y = P[i].y + t * (P[i + 1].y - P[i].y), zr = 108 + 112 * (s + t * L) / Ltot; S.push([x, y, zr - plane(x, y)]); }
      s += L;
    }
    S.push([B.x, B.y, 220 - plane(B.x, B.y)]);
    const fz = (x, y) => { let sw = 0, sz = 0; for (let k = 0; k < S.length; k++) { const d2 = (x - S[k][0]) ** 2 + (y - S[k][1]) ** 2, w = 1 / Math.pow(d2 + 400, 1.5); sw += w; sz += w * S[k][2]; } return plane(x, y) + sz / sw; };
    ARM.viasPlanta.contoursFrom(fz, { x0: 860, x1: 1820, y0: 860, y1: 1720 }, 10, 108, 220, 8, 'plano topográfico de la ruta A–B (ejemplo)');
  }
  const EXAMPLES = [
    { name: 'Ruta A–E con cinco puntos, pendiente recomendada 4 %, pavimento asfáltico (ejercicio de clase)', data: {
      surf: 'asfalto', k: 35, prec: 4, routes: [{ name: 'Ruta A–E', pts: [pt('A', 0, 100), pt('B', 3000, 220), pt('C', 5000, 340), pt('D', 8000, 260), pt('E', 10000, 310)] }] } },
    { name: 'Tres rutas entre A y B en concreto, pendiente recomendada 4 %', data: {
      surf: 'rigido', k: 44, prec: 4, routes: [
        { name: 'Ruta 1', pts: [pt('A', 0, 100), pt('a', 3400, 275), pt('b', 5000, 290), pt('c', 8100, 240), pt('B', 10200, 250)] },
        { name: 'Ruta 2', pts: [pt('A', 0, 100), pt('d', 2400, 180), pt('e', 7500, 170), pt('f', 9000, 210), pt('B', 10800, 250)] },
        { name: 'Ruta 3', pts: [pt('A', 0, 100), pt('g', 2600, 120), pt('h', 6000, 110), pt('i', 7300, 165), pt('B', 8300, 250)] }] } },
    { name: 'Dos rutas trazadas en planta sobre curvas de nivel de un cerro, con un río y dos puntos obligados', planta: true, data: {
      surf: 'asfalto', k: 35, prec: 6, eq: 5, pc: 6, view: 'planta', tool: 'pan', tol: 15, fin: { on: true, R: 150, c: 10 },
      routes: [
        { name: 'Ruta norte', pts: [{ name: 'A', x: 180, y: 600 }, { name: 'B', x: 450, y: 950 }, { name: 'C', x: 1000, y: 1000 }, { name: 'D', x: 1550, y: 950 }, { name: 'E', x: 1820, y: 650 }] },
        { name: 'Ruta sur', pts: [{ name: 'A', x: 180, y: 600 }, { name: 'B', x: 450, y: 450 }, { name: 'C', x: 1000, y: 420 }, { name: 'D', x: 1550, y: 450 }, { name: 'E', x: 1820, y: 650 }] }],
      obl: [{ name: 'Vereda', x: 1000, y: 1000 }, { name: 'Escuela', x: 1550, y: 450 }],
      rivers: [{ name: 'Quebrada Honda', pts: [[700, -150], [760, 200], [700, 500], [820, 900], [760, 1400]] }] } },
    { name: 'Informe final: ruta A–B con 14 curvas sobre curvas de nivel cada 8 m, comparada con una ruta directa (puntos obligados y un río)', terrain: terrainAB, data: {
      surf: 'asfalto', k: 35, prec: 8, eq: 8, pc: 7, view: 'informe', tool: 'pan', tol: 15, active: 0,
      fin: { on: true, R: null, c: null, lc: 'arco' }, rep: { route: 'auto', cn: false, others: true, tan: true },
      routes: [routeAB(),
        { name: 'Ruta directa A–B', pts: [{ name: 'A', x: 1000, y: 1000, cota: 108, cotaMan: true }, { name: 'R', x: 1250, y: 1300 }, { name: 'S', x: 1450, y: 1450 }, Object.assign({}, routeAB().pts[15])], Rpi: { 1: 120, 2: 120 } }],
      obl: [{ name: 'Escuela', x: 1210, y: 1098 }, { name: 'Vereda La Cumbre', x: 1562, y: 1347 }],
      rivers: [{ name: 'Quebrada La Honda', pts: [[1500, 1800], [1400, 1500], [1300, 1300], [1150, 1260], [900, 1240]] }] } },
    { name: 'Línea de ceros: curvas cada 5 m, pendiente 6 %, plano a escala 1:2000', data: { eq: 5, pc: 6, esc: 2000, routes: [{ name: 'Ruta 1', pts: [pt('A', null, null), pt('B', null, null)] }] } },
  ];

  /* ---------- cálculo ---------- */
  function bruce(route, k, prec, back) {
    const pts = back ? route.pts.slice().reverse() : route.pts;
    const tr = [];
    let L = 0, sum = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = Math.abs(b.abs - a.abs), dh = b.cota - a.cota, p = dx > 0 ? dh / dx : 0;
      let y = 0, why = '';
      if (dh > 0) { y = dh; why = 'subida'; }
      else if (prec != null && -p > prec / 100 + 1e-12) { y = (-p - prec / 100) * dx; why = 'exceso de pendiente'; }
      L += dx; sum += y;
      tr.push({ a, b, dx, dh, p, y, why });
    }
    return { tr, L, sum, x0: L + k * sum };
  }
  function run() {
    const z = model(), out = { z, errors: [], routes: [] };
    const PL = ARM.viasPlanta;
    if (PL) PL.sync(z); // rutas trazadas en planta: abscisas (y cotas con curvas DXF) desde el plano
    if (!(z.k > 0)) out.errors.push('Indica el valor de k (o el tipo de superficie).');
    z.routes.forEach((r, ri) => {
      const pts = r.pts;
      const bad = pts.some(p => !ok(p.abs) || !ok(p.cota));
      if (bad) { out.errors.push(`Completa la abscisa y la cota de todos los puntos de «${r.name || 'Ruta ' + (ri + 1)}».`); out.incomplete = true; return; }
      if (pts.length < 2) { out.errors.push('Cada ruta necesita al menos dos puntos.'); return; }
      for (let i = 0; i + 1 < pts.length; i++) if (!(pts[i + 1].abs > pts[i].abs)) { out.errors.push(`En «${r.name}» las abscisas deben ir en aumento (${pts[i].name} → ${pts[i + 1].name}).`); return; }
      out.routes.push({ r, ri, ida: bruce(r, z.k, z.prec, false), vuelta: bruce(r, z.k, z.prec, true) });
    });
    if (PL) { const ck = PL.checks(z); out.routes.forEach(o => { o.ck = ck[o.ri]; }); }
    if (out.routes.length > 1) {
      out.bestIda = out.routes.reduce((a, b) => (b.ida.x0 < a.ida.x0 ? b : a));
      out.bestVuelta = out.routes.reduce((a, b) => (b.vuelta.x0 < a.vuelta.x0 ? b : a));
    }
    // escala de dibujo recomendada para las rutas trazadas en planta (hoja elegida, A3 por defecto)
    if (PL) {
      const pts = [];
      z.routes.forEach(r => { if (PL.hasPlan(r)) r.pts.forEach(p => pts.push([p.x, p.y])); });
      (z.obl || []).forEach(o => pts.push([o.x, o.y]));
      if (pts.length > 1) {
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
        out.scale = Object.assign(V.drawScale(w, h, z.sheet || 'A3'), { w, h });
      }
    }
    // escala del plano para abrir el compás: la escrita, la de la calibración del PDF o la recomendada
    const bgp = PL && PL.bg && PL.bg.pdf && PL.bg.calibrated && PL.bg.pdf.E;
    const dxfE = PL && PL.cn && PL.cn.dxf && PL.cn.dxf.E > 1 && PL.cn.dxf.E;
    out.esc = z.esc > 0 ? { E: z.esc, src: 'escrita' } : dxfE ? { E: dxfE, src: 'dxf' } : bgp ? { E: bgp, src: 'pdf' } : out.scale ? { E: out.scale.E, src: 'rec' } : null;
    if (z.eq > 0 && z.pc > 0) { out.a = z.eq / (z.pc / 100); if (out.esc) out.aPlano = out.a / out.esc.E * 100; }
    return out;
  }

  /* ---------- dibujo: perfiles ---------- */
  function figure(W, H, cls) {
    if (model().view === 'planta' && ARM.viasPlanta) { run(); return ARM.viasPlanta.figure(W, H, cls); }
    if (model().view === 'informe' && ARM.viasInforme) return ARM.viasInforme.figure(W, H, cls);
    const R = run();
    const routes = R.routes;
    if (!routes.length) {
      if (R.a) return { svg: compass(W, H, R, cls) };
      return { svg: svgWrap(W, H, '', cls), hint: R.errors.join('<br>') };
    }
    const all = routes.flatMap(o => o.r.pts.map(p => [p.abs, p.cota]));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    all.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const ml = 64, mr = 30, mt = 40, mb = 54;
    const hy = Math.max(y1 - y0, 1), kx = (W - ml - mr) / Math.max(x1 - x0, 1), ky = (H - mt - mb) / (hy * 1.25);
    const X = x => ml + (x - x0) * kx, Y = y => H - mb - (y - (y0 - 0.1 * hy)) * ky;
    let g = '';
    // ejes
    const step = niceStep(hy / 5), xs = niceStep((x1 - x0) / 6);
    for (let y = Math.ceil((y0 - 0.1 * hy) / step) * step; y <= y1 + 0.15 * hy; y += step) g += `<line x1="${ml}" y1="${f1(Y(y))}" x2="${W - mr}" y2="${f1(Y(y))}" class="vi-grid"/>` + tx(ml - 6, Y(y) + 4, trim(y, 1), 'vi-ax', 'end');
    for (let x = Math.ceil(x0 / xs) * xs; x <= x1 + 1e-6; x += xs) g += `<line x1="${f1(X(x))}" y1="${mt}" x2="${f1(X(x))}" y2="${H - mb}" class="vi-grid"/>` + tx(X(x), H - mb + 16, absK(x, 0), 'vi-ax');
    g += tx(ml - 6, mt - 14, 'cota (m)', 'vi-ax', 'end') + tx(W - mr, H - 10, 'abscisa', 'vi-ax', 'end');
    routes.forEach((o, i) => {
      const col = COLORS[i % COLORS.length], pts = o.r.pts;
      g += `<polyline points="${pts.map(p => `${f1(X(p.abs))},${f1(Y(p.cota))}`).join(' ')}" class="vi-prof" style="stroke:${col}"/>`;
      o.ida.tr.forEach(t => {
        const mx = (X(t.a.abs) + X(t.b.abs)) / 2, my = (Y(t.a.cota) + Y(t.b.cota)) / 2;
        const bad = R.z.prec != null && Math.abs(t.p) > R.z.prec / 100 + 1e-12;
        g += tx(mx, my - 8, `${t.p >= 0 ? '+' : ''}${trim(t.p * 100, 2)} %`, 'vi-slope' + (bad ? ' bad' : ''));
      });
      pts.forEach(p => { g += `<circle cx="${f1(X(p.abs))}" cy="${f1(Y(p.cota))}" r="4" class="vi-pt" style="fill:${col}"/>` + tx(X(p.abs), Y(p.cota) - 10 - (i % 2) * 12, esc(p.name), 'vi-pl'); });
      // cruces de río (ruta trazada en planta)
      if (o.ck) o.ck.cross.forEach(c => {
        const j = pts.findIndex((p, k) => k + 1 < pts.length && c.abs >= p.abs && c.abs <= pts[k + 1].abs), a = pts[Math.max(0, j)], b = pts[Math.min(pts.length - 1, j + 1)];
        const zc = a && b && b.abs > a.abs ? a.cota + (b.cota - a.cota) * (c.abs - a.abs) / (b.abs - a.abs) : a.cota;
        g += `<line x1="${f1(X(c.abs))}" y1="${f1(Y(zc) - 16)}" x2="${f1(X(c.abs))}" y2="${f1(Y(zc) + 16)}" class="vp-rivmark"/>` + tx(X(c.abs), Y(zc) + 30, `${esc(c.river)}`, 'vi-ax');
      });
      if (routes.length > 1) g += `<line x1="${W - mr - 140}" y1="${mt + 14 * i}" x2="${W - mr - 118}" y2="${mt + 14 * i}" style="stroke:${col}" class="vi-prof"/>` + tx(W - mr - 112, mt + 14 * i + 4, esc(o.r.name), 'vi-ax', 'start');
    });
    const svg = svgWrap(W, H, g, cls);
    return R.errors.length ? { svg, hint: R.errors.join('<br>') } : { svg };
  }
  function niceStep(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-9)))), m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  /** esquema de la abertura del compás entre dos curvas de nivel */
  function compass(W, H, R, cls) {
    const z = R.z, cx = W / 2, y1 = H * 0.32, y2 = H * 0.62, a = Math.min(W * 0.5, 320);
    let g = `<path d="M60 ${f1(y1)} C ${W * 0.35} ${f1(y1 - 30)}, ${W * 0.65} ${f1(y1 + 30)}, ${W - 60} ${f1(y1)}" class="vi-cn"/>`;
    g += `<path d="M60 ${f1(y2)} C ${W * 0.35} ${f1(y2 - 30)}, ${W * 0.65} ${f1(y2 + 30)}, ${W - 60} ${f1(y2)}" class="vi-cn"/>`;
    g += tx(70, y1 - 8, `curva ${'n'}`, 'vi-ax', 'start') + tx(70, y2 - 8, `curva n + ${trim(z.eq, 2)} m`, 'vi-ax', 'start');
    const xa = cx - a / 2, xb = cx + a / 2;
    g += `<line x1="${f1(xa)}" y1="${f1(y1 + 2)}" x2="${f1(xb)}" y2="${f1(y2 - 2)}" class="vi-zero"/><circle cx="${f1(xa)}" cy="${f1(y1 + 2)}" r="4" class="vi-pt"/><circle cx="${f1(xb)}" cy="${f1(y2 - 2)}" r="4" class="vi-pt"/>`;
    g += tx(cx, (y1 + y2) / 2 - 12, `a = ${num(R.a, 2)} m${R.aPlano ? ` (${num(R.aPlano, 2)} cm en el plano)` : ''}`, 'vi-big');
    g += tx(cx, H - 30, `pendiente de la línea de ceros ${trim(z.pc, 2)} % · equidistancia ${trim(z.eq, 2)} m${z.esc ? ` · escala 1:${trim(z.esc, 0)}` : ''}`, 'vi-ax');
    return svgWrap(W, H, g, cls);
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), h = ARM.soilUI.h, R = run(), PL = ARM.viasPlanta;
    let x = PL ? h.seg('view', z.view, [['perfil', 'Perfil'], ['planta', 'Planta (plano)'], ['informe', 'Informe final']]) : '';
    if (PL && z.view === 'informe' && ARM.viasInforme) return x + ARM.viasInforme.panel(z);
    // errores de la ruta terminada (curvas que se chocan), visibles en Perfil y Planta
    if (PL) {
      const errs = [];
      z.routes.forEach(r => {
        if (!PL.hasPlan(r) || r.pts.length < 2) return;
        PL.issues(r).errors.forEach(e => errs.push(`${r.name}: ${e.txt}`));
        if (r.pts.length < 3) return;
        const fa = PL.finalAlign(r, z); if (fa) fa.errors.forEach(e => errs.push(`${r.name}: ${e.txt}`));
      });
      if (errs.length) x += `<div class="vp-errs card"><b>⚠ Errores en las rutas</b><ul>${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    }
    if (PL && z.view === 'planta') x += PL.panel(z);
    x += `<div class="card"><h3>Evaluación de rutas <small>método de Bruce</small></h3>
      <label class="field"><span>Superficie de rodadura</span><select data-k="surf">${SURF.map(([v, t, k]) => `<option value="${v}"${z.surf === v ? ' selected' : ''}>${t} (k = ${k})</option>`).join('')}<option value="otro"${z.surf === 'otro' ? ' selected' : ''}>Otro valor de k</option></select></label>
      <div class="grid2">${numField('k (inverso del coef. de tracción)', 'k', z.k, '')}${numField('Pendiente recomendada', 'prec', z.prec, '%', 'p. ej. 4')}</div>
      <p class="rnote">x<sub>0</sub> = x + k·Σy. En cada sentido, Σy suma las subidas y, en las bajadas más fuertes que la pendiente recomendada, el exceso (p − p<sub>rec</sub>)·L.</p></div>`;
    const auto = PL && PL.cn && PL.cn.hasZ;
    z.routes.forEach((r, ri) => {
      const plan = PL && PL.hasPlan(r);
      x += `<div class="card"><div class="card-head"><input type="text" class="vi-rname" data-rn="${ri}" value="${esc(r.name)}"><span class="sp"></span>${plan ? '<span class="chip">trazada en planta</span>' : ''}${z.routes.length > 1 ? `<button class="tbtn icon sm" data-act="delr" data-i="${ri}" title="Quitar ruta">✕</button>` : ''}</div>
        <div class="vi-ptrow vi-pthead"><span>Punto</span><span>Abscisa (m)</span><span>Cota (m)</span><span></span></div>
        ${r.pts.map((p, i) => `<div class="vi-ptrow"><input type="text" data-r="${ri}" data-i="${i}" data-f="name" value="${esc(p.name)}"><input type="text" inputmode="decimal" data-r="${ri}" data-i="${i}" data-f="abs" value="${ok(p.abs) ? p.abs : ''}"${plan ? ' readonly title="Sale de la longitud en planta"' : ''}><input type="text" inputmode="decimal" data-r="${ri}" data-i="${i}" data-f="cota" value="${ok(p.cota) ? p.cota : ''}"${plan && auto && !p.cotaMan ? ' title="Interpolada de las curvas de nivel (puedes corregirla)" class="vp-auto"' : ''}><button class="tbtn icon sm" data-act="delp" data-r="${ri}" data-i="${i}" title="Quitar punto"${r.pts.length <= 2 && !plan ? ' disabled' : ''}>✕</button></div>`).join('')}
        ${plan ? `<p class="rnote">Abscisas desde la planta${auto ? '; cotas interpoladas de las curvas de nivel (en cursiva; si escribes una, queda fija)' : '; escribe la cota de cada vértice'}.</p>` : `<button class="btn block" data-act="addp" data-r="${ri}">+ Agregar punto</button>`}</div>`;
    });
    x += `<button class="btn block" data-act="addr">+ Agregar otra ruta para comparar</button>`;
    const escTxt = R.esc ? { escrita: 'la escala escrita', dxf: 'la escala del papel del DXF', pdf: 'la escala del PDF calibrado', rec: `la escala de dibujo recomendada (hoja ${z.sheet || 'A3'})` }[R.esc.src] : '';
    x += `<div class="card"><h3>Línea de ceros <small>abertura del compás</small></h3><div class="grid2">
      ${numField('Equidistancia entre curvas', 'eq', z.eq, 'm')}${numField('Pendiente de la línea', 'pc', z.pc, '%')}
      ${numField('Escala del plano 1:', 'esc', z.esc, '', R.esc && R.esc.src !== 'escrita' ? String(R.esc.E) : 'p. ej. 2000')}
      <label class="field"><span>Hoja del dibujo</span><select data-k="sheet">${Object.keys(V.SHEETS).map(s => `<option${(z.sheet || 'A3') === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
      ${R.a ? `<p class="rvals">a = equidistancia / pendiente = ${trim(z.eq, 3)} / ${trim(z.pc / 100, 4)} = <b>${num(R.a, 2)} m</b> en el terreno</p>` : '<p class="rnote">Escribe la equidistancia y la pendiente para calcular la abertura del compás.</p>'}
      ${R.aPlano ? `<p class="rvals">En el plano a escala 1:${trim(R.esc.E, 0)} (${escTxt}): a = ${num(R.a, 2)} m / ${trim(R.esc.E, 0)} = ${trim(R.a / R.esc.E, 5)} m = <b>${num(R.aPlano, 2)} cm</b> → abre el compás ${num(R.aPlano * 10, 1)} mm.</p>` : ''}
      ${R.scale ? `<p class="rvals">Escala de dibujo recomendada (hoja ${R.scale.sheet}): <b>1:${trim(R.scale.E, 0)}</b></p><p class="rnote">Las rutas ocupan ${num(R.scale.w, 0)} × ${num(R.scale.h, 0)} m; la zona de dibujo de la hoja es de ${num(R.scale.aw, 0)} × ${num(R.scale.ah, 0)} mm, así que se necesita 1:${num(R.scale.need, 0)} o más pequeña; se toma la escala normalizada siguiente.</p>` : ''}</div>`;
    if (R.errors.length) x += msgCard(R.errors, R.incomplete);
    if (R.routes.length) {
      const anyCk = R.routes.some(o => o.ck);
      x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Ruta</th><th>x (m)</th><th>Σy ida</th><th>x<sub>0</sub> ida</th><th>Σy vuelta</th><th>x<sub>0</sub> vuelta</th>${anyCk ? '<th>Ríos</th><th>Obligados</th>' : ''}</tr>
        ${R.routes.map(o => `<tr><td><b>${esc(o.r.name)}</b></td><td>${num(o.ida.L, 0)}</td><td>${num(o.ida.sum, 1)}</td><td class="${R.bestIda === o ? 'okv' : ''}"><b>${num(o.ida.x0, 0)}</b></td><td>${num(o.vuelta.sum, 1)}</td><td class="${R.bestVuelta === o ? 'okv' : ''}"><b>${num(o.vuelta.x0, 0)}</b></td>${anyCk ? (o.ck ? `<td>${o.ck.cross.length}</td><td class="${o.ck.obl.every(q => q.ok) ? 'okv' : 'badv'}">${o.ck.obl.filter(q => q.ok).length}/${o.ck.obl.length}</td>` : '<td>—</td><td>—</td>') : ''}</tr>`).join('')}
        </table></div>${R.routes.length > 1 ? `<p class="rnote">En verde, la ruta de menor longitud resistente en cada sentido.</p>` : ''}${anyCk ? `<p class="rnote">Ríos: cruces de la ruta con los ríos (cada uno exige un puente o una obra de drenaje). Obligados: puntos obligados por los que pasa la ruta (a menos de ${trim(z.tol || 10, 1)} m).</p>` : ''}
        <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      x += bestCard(z, R);
    }
    return x;
  }
  /** ruta más favorable: con rutas trazadas en planta, la evaluación completa del informe final (puntos obligados,
      pendiente, de curva en curva, trazado válido, Bruce, ríos y longitud); si no, Bruce y la pendiente recomendada */
  function bestCard(z, R) {
    const I = ARM.viasInforme, ev = I && I.evaluate();
    if (ev && ev.items.length > 1 && ev.best) {
      const b = ev.best, rs = I.reasons(ev), act = (z.active || 0) === b.ri;
      return `<div class="card"><h3>Ruta más favorable <small>y por qué</small></h3><p class="rvals">Se recomienda <b>${esc(b.r.name)}</b>.</p>${I.criteriaTable(ev)}
        ${rs.pros.length ? `<h4 class="nf-h">A favor</h4><ul class="rlist vr-pros">${rs.pros.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
        ${rs.cons.length ? `<h4 class="nf-h">A tener en cuenta</h4><ul class="rlist vr-cons">${rs.cons.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
        <p class="rnote">${I.CRIT}</p>
        ${act ? `<p class="rnote okv">✓ Las curvas y los parámetros (Ruta terminada e Informe final) se sacan de esta ruta.</p>` : `<button class="btn primary block" data-act="vruse" data-ri="${b.ri}">Sacar las curvas y los parámetros de «${esc(b.r.name)}»</button>`}
        <button class="btn block" data-act="vrinf">Ver el informe final con sus curvas</button></div>`;
    }
    if (R.routes.length < 2) return '';
    const okG = o => z.prec == null || o.ida.tr.every(t => Math.abs(t.p) <= z.prec / 100 + 1e-9);
    const gmax = o => Math.max(...o.ida.tr.map(t => Math.abs(t.p))) * 100, x0 = o => (o.ida.x0 + o.vuelta.x0) / 2;
    const rk = R.routes.slice().sort((a, b) => (okG(a) ? 0 : 1) - (okG(b) ? 0 : 1) || x0(a) - x0(b)), b = rk[0];
    const why = [];
    if (z.prec != null) why.push(okG(b) ? `Su pendiente máxima (${num(gmax(b), 2)} %) no pasa de la recomendada (${trim(z.prec, 2)} %).` : `Ninguna ruta cumple la pendiente recomendada de ${trim(z.prec, 2)} %; esta llega a ${num(gmax(b), 2)} %.`);
    rk.slice(1).forEach(o => {
      if (z.prec != null && okG(b) && !okG(o)) why.push(`«${esc(o.r.name)}» llega a ${num(gmax(o), 2)} %, más que la recomendada.`);
      why.push(`Longitud resistente (Bruce, promedio de ida y vuelta): ${num(x0(b), 0)} m frente a ${num(x0(o), 0)} m de «${esc(o.r.name)}»${x0(b) <= x0(o) ? '' : ' (es mayor, pero la otra no cumple la pendiente)'}.`);
    });
    return `<div class="card"><h3>Ruta más favorable <small>y por qué</small></h3><p class="rvals">Se recomienda <b>${esc(b.r.name)}</b>.</p><ul class="rlist vr-pros">${why.map(t => `<li>${t}</li>`).join('')}</ul>
      <p class="rnote">Criterios: 1) cumple la pendiente recomendada; 2) menor longitud resistente x<sub>0</sub> = x + k·Σy (promedio de ida y vuelta). Para sacarle las curvas, traza las rutas en «Planta (plano)».</p></div>`;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    const pc = ARM.viasPlanta ? ARM.viasPlanta.change(t) : null;
    if (pc !== null && pc !== undefined) return pc;
    const ic = ARM.viasInforme ? ARM.viasInforme.change(t) : null;
    if (ic !== null && ic !== undefined) return ic;
    if (t.dataset.rn != null) { z.routes[+t.dataset.rn].name = t.value; return true; }
    if (t.dataset.f) {
      const p = z.routes[+t.dataset.r].pts[+t.dataset.i];
      if (t.dataset.f === 'name') p.name = t.value;
      else {
        const v = readNum(t);
        if (v !== undefined) { p[t.dataset.f] = v; if (t.dataset.f === 'cota') p.cotaMan = v !== null; }
      }
      return true;
    }
    if (k === 'sheet') { z.sheet = t.value; return true; }
    if (k === 'surf') { z.surf = t.value; const s = SURF.find(x => x[0] === t.value); if (s) z.k = s[2]; return true; }
    if (k) { const v = readNum(t, 0); if (v !== undefined) { z[k] = v; if (k === 'k') { const s = SURF.find(x => x[2] === v); z.surf = s ? s[0] : 'otro'; } } return true; }
    return false;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:view') { z.view = b.dataset.segv; if (ARM.viasPlanta) ARM.viasPlanta.resetView(); return true; }
    const pc = ARM.viasPlanta ? ARM.viasPlanta.click(act, b) : null;
    if (pc !== null && pc !== undefined) return pc;
    const ic = ARM.viasInforme ? ARM.viasInforme.click(act, b) : null;
    if (ic !== null && ic !== undefined) return ic;
    switch (act) {
      case 'addp': { const r = z.routes[+b.dataset.r], last = r.pts[r.pts.length - 1]; r.pts.push(pt(String.fromCharCode(65 + r.pts.length), null, null)); void last; return true; }
      case 'delp': z.routes[+b.dataset.r].pts.splice(+b.dataset.i, 1); return true;
      case 'vruse': { const ri = +b.dataset.ri; z.active = ri; z.rep = z.rep || {}; z.rep.route = 'auto'; z.fin = z.fin || {}; z.fin.on = true; ARM.app.toast(`Las curvas y los parámetros se sacan ahora de «${z.routes[ri].name}».`); return true; }
      case 'vrinf': z.view = 'informe'; if (ARM.viasPlanta) ARM.viasPlanta.resetView(); return true;
      case 'addr': z.routes.push({ name: 'Ruta ' + (z.routes.length + 1), pts: [pt('A', null, null), pt('B', null, null)] }); return true;
      case 'delr': z.routes.splice(+b.dataset.i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z;
    const doc = { name: 'Rutas y línea de ceros', sub: 'Evaluación por el método de Bruce', steps: [] };
    if (R.errors.length && !R.routes.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(900, 420, 'fig').svg;
    doc.caption = 'Perfil longitudinal de las rutas con la pendiente de cada tramo' + (z.prec != null ? ` (en rojo, mayores que ${trim(z.prec, 2)} %)` : '') + '.';
    const surf = SURF.find(s => s[0] === z.surf);
    doc.steps.push({ title: 'Método de Bruce', html: `<p>Compara las rutas con su <b>longitud resistente</b>: la longitud real más una longitud adicional equivalente al esfuerzo de tracción en las pendientes.</p>` +
      F.eqLine('', 'x<sub>0</sub> = x + k·Σy', '') +
      `<ul class="rlist"><li>x<sub>0</sub> = longitud resistente (m); x = longitud total del trazado (m).</li><li>Σy = suma de desniveles perjudiciales (m): en el sentido del recorrido, las <b>subidas</b>, y en las bajadas más fuertes que la pendiente recomendada, el <b>exceso</b> (p − p<sub>rec</sub>)·L.</li><li>k = inverso del coeficiente de tracción: tierra 21, macadam 32, pavimento asfáltico 35, pavimento rígido 44.</li></ul>` +
      `<p>Datos: ${surf ? surf[1].toLowerCase() : 'superficie indicada'}, k = ${trim(z.k, 2)}${z.prec != null ? `; pendiente recomendada ${trim(z.prec, 2)} %` : '; sin pendiente recomendada (solo se suman las subidas)'}.</p>` });
    R.routes.forEach(o => {
      let h = '';
      const tbl = b => `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Tramo</th><th>Δh = cota final − cota inicial (m)</th><th>Δx (m)</th><th>Pendiente Δh/Δx</th><th>%</th><th>y perjudicial (m)</th></tr></thead><tbody>${b.tr.map(t => `<tr><td>${esc(t.a.name)}${esc(t.b.name)}</td><td>${trim(t.b.cota, 3)} − ${trim(t.a.cota, 3)} = ${num(t.dh, 2)}</td><td>${num(t.dx, 2)}</td><td>${trim(t.p, 4)}</td><td>${trim(t.p * 100, 2)}</td><td>${t.y > 0 ? `${num(t.y, 2)} <small>(${t.why === 'subida' ? 'subida' : `(${trim(-t.p * 100, 2)} − ${trim(z.prec, 2)}) % × ${num(t.dx, 0)}`})</small>` : '0'}</td></tr>`).join('')}</tbody></table></div>`;
      const eqs = (b, lab) => {
        const ys = b.tr.filter(t => t.y > 0).map(t => num(t.y, 2));
        return F.eqLine(`Σy (${lab}) =`, `${ys.length ? ys.join(' + ') : '0'} = <b>${num(b.sum, 2)} m</b>`, '') +
          F.eqLine(`x<sub>0</sub> (${lab}) =`, `x + k·Σy = ${num(b.L, 2)} + ${trim(z.k, 2)}(${num(b.sum, 2)}) = <b>${num(b.x0, 2)} m</b>`, '');
      };
      h += `<h4>Sentido ${esc(o.r.pts[0].name)} → ${esc(o.r.pts[o.r.pts.length - 1].name)}</h4>` + tbl(o.ida) + eqs(o.ida, 'ida');
      h += `<h4>Sentido ${esc(o.r.pts[o.r.pts.length - 1].name)} → ${esc(o.r.pts[0].name)}</h4><p class="rnote">Al recorrerla al revés, las bajadas pasan a ser subidas y viceversa.</p>` + tbl(o.vuelta) + eqs(o.vuelta, 'vuelta');
      doc.steps.push({ title: o.r.name, html: h });
    });
    const withCk = R.routes.filter(o => o.ck);
    if (withCk.length) {
      let p = `<p>Rutas trazadas en planta${ARM.viasPlanta && ARM.viasPlanta.cn && ARM.viasPlanta.cn.hasZ ? ' sobre las curvas de nivel: la abscisa de cada vértice es la longitud acumulada en planta y su cota se interpola entre las dos curvas más cercanas, z = z<sub>1</sub> + (z<sub>2</sub> − z<sub>1</sub>)·d<sub>1</sub>/(d<sub>1</sub> + d<sub>2</sub>)' : ': la abscisa de cada vértice es la longitud acumulada en planta'}.</p>`;
      withCk.forEach(o => {
        p += `<h4>${esc(o.r.name)}</h4>`;
        p += o.ck.cross.length ? `<p>Cruza ríos ${o.ck.cross.length === 1 ? 'una vez' : o.ck.cross.length + ' veces'}:${o.ck.cross.map(c => `${esc(c.river)} en ${absK(c.abs, 1)}`).join('; ')}. Cada cruce requiere un puente o una obra de drenaje, que encarece la ruta.</p>` : '<p>No cruza ríos.</p>';
        if (o.ck.obl.length) p += `<ul class="rlist">${o.ck.obl.map(q => `<li>${esc(q.o.name)}: la ruta pasa a ${num(q.d, 1)} m → ${q.ok ? 'pasa por el punto obligado ✓' : `no pasa (tolerancia ${trim(z.tol || 10, 1)} m) ✗`}</li>`).join('')}</ul>`;
      });
      doc.steps.push({ title: 'Planta: puntos obligados y ríos', html: p });
    }
    // ruta terminada: cuadro de curvas
    if (z.fin && z.fin.on && ARM.viasPlanta) {
      let q = '';
      R.routes.forEach(o => {
        const fa = ARM.viasPlanta.finalAlign(o.r, z);
        if (!fa || !fa.curves.some(cv => !cv.none)) return;
        q += `<h4>${esc(o.r.name)}</h4><p>En cada PI se coloca una curva circular simple: Δ es el ángulo entre los alineamientos, G = 2·arcsen(c/2R) con ${fa.c ? `c = ${trim(fa.c, 2)} m` : 'la cuerda c de cada curva (2.5 m si R &lt; 20 m, 5 m si R &lt; 60 m, 10 m en los demás casos)'}, T = R·tan(Δ/2) y ${fa.arc ? 'Lc = π·R·Δ/180' : 'Lc = cΔ/G'}. Las abscisas siguen el eje definitivo (tangentes + curvas).</p>`;
        q += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Curva</th><th>PI</th><th>Δ</th><th>R (m)</th><th>G</th><th>T (m)</th><th>Lc (m)</th><th>PC</th><th>PT</th></tr></thead><tbody>${fa.curves.map((cv, k) => cv.none ? `<tr><td>—</td><td>${esc(cv.name)}</td><td>${V.dms(cv.D)} ${cv.dir}</td><td colspan="6" class="lt">sin curva (falta el radio o no hay deflexión)</td></tr>` : `<tr><td>C${k + 1}</td><td>${esc(cv.name)}</td><td>${V.dms(cv.D)} ${cv.dir}</td><td>${num(cv.R, 2)}</td><td>${V.dms(cv.G)}</td><td>${num(cv.T)}</td><td>${num(cv.Lc)}</td><td>${absK(cv.absPC)}</td><td>${absK(cv.absPT)}</td></tr>`).join('')}</tbody></table></div>`;
        q += fa.segs.map(sg => `<p class="rnote">Tramo ${esc(o.r.pts[sg.i].name)}${esc(o.r.pts[sg.i + 1].name)}: longitud ${num(sg.L, 2)} m − tangentes = entretangencia ${num(sg.free, 2)} m ${sg.ok ? '✓' : '✗ (las curvas se traslapan)'}</p>`).join('');
        q += `<p>Longitud de la ruta terminada: <b>${num(fa.Lfin, 2)} m</b> (poligonal: ${num(fa.Lpoly, 2)} m).</p>`;
      });
      if (q) doc.steps.push({ title: 'Ruta terminada: cuadro de curvas', html: q });
    }
    if (R.routes.length > 1) {
      doc.steps.push({ title: 'Comparación', html: `<table class="rtbl"><thead><tr><th>Ruta</th><th>x (m)</th><th>x<sub>0</sub> ida (m)</th><th>x<sub>0</sub> vuelta (m)</th></tr></thead><tbody>${R.routes.map(o => `<tr><td>${esc(o.r.name)}</td><td>${num(o.ida.L, 0)}</td><td>${num(o.ida.x0, 0)}</td><td>${num(o.vuelta.x0, 0)}</td></tr>`).join('')}</tbody></table>
        <p>La ruta de menor resistencia es <b>${esc(R.bestIda.r.name)}</b> en el sentido de ida y <b>${esc(R.bestVuelta.r.name)}</b> en el de vuelta. La decisión final también considera los costos (puentes, cortes, drenaje).</p>` });
    }
    if (R.a) doc.steps.push({ title: 'Línea de ceros', html: `<p>La línea de ceros pasa por los puntos obligados con pendiente uniforme; para trazarla se abre el compás la distancia horizontal que corresponde a la equidistancia entre curvas de nivel:</p>` +
      F.eqLine('a =', `equidistancia / pendiente = ${trim(z.eq, 3)} / ${trim(z.pc / 100, 4)} = <b>${num(R.a, 3)} m</b>`, '') +
      (R.aPlano ? F.eqLine('En el plano:', `a / escala = ${num(R.a, 3)} / ${trim(R.esc.E, 0)} = ${trim(R.a / R.esc.E, 5)} m = <b>${num(R.aPlano, 2)} cm</b>`, '') : '') +
      (R.scale ? `<p>Escala de dibujo recomendada para las rutas en hoja ${R.scale.sheet}: las rutas ocupan ${num(R.scale.w, 0)} × ${num(R.scale.h, 0)} m y la zona de dibujo ${num(R.scale.aw, 0)} × ${num(R.scale.ah, 0)} mm.</p>` +
        F.eqLine('Escala necesaria =', `máx(${num(R.scale.w, 0)} m / ${num(R.scale.aw, 0)} mm ; ${num(R.scale.h, 0)} m / ${num(R.scale.ah, 0)} mm) = 1:${num(R.scale.need, 0)} → <b>1:${trim(R.scale.E, 0)}</b>`, '') : '') });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.vrutas = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.vias.rutas = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() {
      ARM.soil.model.vias = ARM.soil.model.vias || {};
      ARM.soil.model.vias.rutas = Object.assign(defaults(), JSON.parse(JSON.stringify(ex.data)));
      if (ex.terrain && ARM.viasPlanta) ex.terrain();
      else if (ex.planta && ARM.viasPlanta) ARM.viasPlanta.demoContours(); else if (ARM.viasPlanta) ARM.viasPlanta.resetView();
      if (ARM.viasInforme) ARM.viasInforme.reset();
    } })),
  };
  ARM.viasRutas = { run, bruce, model };
})(window.ARM = window.ARM || {});
