/* FEYStruc — modo Vías: curvas circulares simples y compuestas (2 o 3 radios).
   Simple: Gc = 2·arcsen(c/2R), T = R·tan(Δ/2), Lc = c·Δ/Gc (o πRΔ/180), CL = 2R·sen(Δ/2), E = R(1/cos(Δ/2) − 1), M = R(1 − cos(Δ/2));
   abscisas del PC y del PT, coordenadas (si se da el PI) y cartera de deflexiones (Gc/2 por cuerda, Gc/2c por metro).
   Compuesta: cada curva simple por separado y, para la compuesta, las tangentes de entrada y salida
   Tentrada = PTx − Tsalida·cos Δ, Tsalida = PTy / sen Δ, con PTx = Σ Ri(sen φi − sen φi−1), PTy = Σ Ri(cos φi−1 − cos φi). */
(function (ARM) {
  'use strict';
  const V = ARM.vias, F = ARM.fmt;
  const { D2R, ok, esc, parseAng, dms, parseAbs, absK, num, trim, txtField, numField, readNum, msgCard, gradeOf, cartera, carteraHtml, fitBox, arcPath, svgWrap, tx, f1 } = V;
  const sin = a => Math.sin(a * D2R), cos = a => Math.cos(a * D2R), tan = a => Math.tan(a * D2R);
  const eq = F.eqLine;

  /* ================= curva circular simple ================= */
  function sDefaults() {
    return { dir: 'D', delta: '', given: 'R', R: null, G: '', c: 10, len: 'cuerda', absRef: 'PC', abs: '', az: '', piN: null, piE: null };
  }
  const sModel = () => V.model('ccs', sDefaults);
  const S_EX = [
    { name: 'Curva derecha Δ = 60°, R = 70 m, c = 10 m, PC en K2+423.740, azimut 31°, PI (1000N, 500E)', data: { dir: 'D', delta: '60', given: 'R', R: 70, c: 10, len: 'cuerda', absRef: 'PC', abs: 'K2+423.740', az: '31', piN: 1000, piE: 500 } },
    { name: 'Curva izquierda Δ = 106°30′, R = 113 m (radio mínimo a 60 km/h), PI en K6+582.930, longitud por arco', data: { dir: 'I', delta: "106°30'", given: 'R', R: 113, c: 10, len: 'arco', absRef: 'PI', abs: 'K6+582.930' } },
    { name: 'Curva derecha de grado Gc = 4° con cuerda de 20 m, Δ = 42°18′, PI en K1+250', data: { dir: 'D', delta: "42°18'", given: 'G', G: '4', c: 20, len: 'cuerda', absRef: 'PI', abs: 'K1+250' } },
  ];
  function simple(z) {
    const r = { errors: [], warnings: [] };
    const miss = m => { r.errors.push(m); r.incomplete = true; };
    const D = parseAng(z.delta);
    if (D == null) miss('Indica el ángulo de deflexión Δ.'); else if (!(D > 0 && D < 180)) r.errors.push('Δ debe estar entre 0° y 180°.');
    if (!(z.c > 0)) miss('Indica la cuerda unidad c.');
    let R = null, G = null;
    if (z.given === 'R') { if (!(z.R > 0)) miss('Indica el radio R.'); else R = z.R; }
    else { G = parseAng(z.G); if (G == null) miss('Indica el grado de curvatura Gc.'); else if (!(G > 0 && G < 180)) r.errors.push('Gc no es válido.'); }
    if (r.errors.length) return r;
    if (z.given === 'R') { if (z.c > 2 * R) { r.errors.push('La cuerda no puede ser mayor que el diámetro.'); return r; } G = gradeOf(R, z.c); }
    else R = z.c / (2 * sin(G / 2));
    Object.assign(r, { D, R, G, c: z.c, dir: z.dir });
    r.T = R * tan(D / 2);
    r.Lc = z.len === 'arco' ? Math.PI * R * D / 180 : z.c * D / G;
    r.CL = 2 * R * sin(D / 2);
    r.E = R * (1 / cos(D / 2) - 1);
    r.M = R * (1 - cos(D / 2));
    r.dm = D / (2 * r.Lc); // deflexión por metro (grados)
    const A = parseAbs(z.abs);
    if (A != null && isFinite(A)) {
      if (z.absRef === 'PI') { r.PI = A; r.PC = A - r.T; } else { r.PC = A; r.PI = A + r.T; }
      r.PT = r.PC + r.Lc;
      r.cart = cartera(r.PC, r.Lc, z.c, D);
    } else if (z.abs) r.warnings.push('La abscisa no es válida (escríbela como K2+423.740).');
    const az = parseAng(z.az);
    if (az != null && isFinite(az)) {
      r.az = ((az % 360) + 360) % 360;
      r.azOut = (((r.az + (z.dir === 'D' ? D : -D)) % 360) + 360) % 360;
      if (ok(z.piN) && ok(z.piE)) {
        const pN = z.piN, pE = z.piE, back = r.az + 180;
        r.PCc = { N: pN + r.T * cos(back), E: pE + r.T * sin(back) };
        r.PTc = { N: pN + r.T * cos(r.azOut), E: pE + r.T * sin(r.azOut) };
        const toC = r.az + (z.dir === 'D' ? 90 : -90);
        r.Oc = { N: r.PCc.N + R * cos(toC), E: r.PCc.E + R * sin(toC) };
      }
    }
    return r;
  }
  function sFigure(W, H, cls) {
    const z = sModel(), r = simple(z);
    if (r.errors.length) return { svg: svgWrap(W, H, '', cls), [r.incomplete ? 'hint' : 'msg']: r.errors.join('<br>') };
    const h2 = r.D / 2, sgn = z.dir === 'D' ? 1 : -1;
    // PI arriba, bisectriz hacia abajo; curva derecha: el avance va de izquierda a derecha
    const PC = [-sgn * r.T * cos(h2), -r.T * sin(h2)], PT = [sgn * r.T * cos(h2), -r.T * sin(h2)], O = [0, -r.R / cos(h2)];
    const ext = 0.35 * r.T;
    const P0 = [PC[0] - sgn * ext * cos(h2), PC[1] - ext * sin(h2)], P1 = [PT[0] + sgn * ext * cos(h2), PT[1] - ext * sin(h2)];
    const B = fitBox([[0, 0], PC, PT, O, P0, P1], W, H, 60, 50, 50);
    let g = '';
    g += `<line x1="${f1(B.X(P0[0]))}" y1="${f1(B.Y(P0[1]))}" x2="${f1(B.X(0))}" y2="${f1(B.Y(0))}" class="vi-tan"/><line x1="${f1(B.X(0))}" y1="${f1(B.Y(0))}" x2="${f1(B.X(P1[0]))}" y2="${f1(B.Y(P1[1]))}" class="vi-tan"/>`;
    g += `<line x1="${f1(B.X(PC[0]))}" y1="${f1(B.Y(PC[1]))}" x2="${f1(B.X(O[0]))}" y2="${f1(B.Y(O[1]))}" class="vi-rad"/><line x1="${f1(B.X(PT[0]))}" y1="${f1(B.Y(PT[1]))}" x2="${f1(B.X(O[0]))}" y2="${f1(B.Y(O[1]))}" class="vi-rad"/>`;
    g += `<line x1="${f1(B.X(PC[0]))}" y1="${f1(B.Y(PC[1]))}" x2="${f1(B.X(PT[0]))}" y2="${f1(B.Y(PT[1]))}" class="vi-chord"/>`;
    g += `<line x1="${f1(B.X(0))}" y1="${f1(B.Y(0))}" x2="${f1(B.X(0))}" y2="${f1(B.Y(-r.E))}" class="vi-ext"/>`;
    const a0 = Math.atan2(PC[1] - O[1], PC[0] - O[0]), a1 = Math.atan2(PT[1] - O[1], PT[0] - O[0]);
    g += `<path d="${arcPath(B, O[0], O[1], r.R, a0, a1, 64)}" class="vi-curve"/>`;
    // estaciones de la cartera
    if (r.cart) r.cart.forEach(row => {
      if (row.st) return;
      const s = (row.x - r.PC) / r.Lc, a = a0 + (a1 - a0) * s, px = O[0] + r.R * Math.cos(a), py = O[1] + r.R * Math.sin(a);
      g += `<circle cx="${f1(B.X(px))}" cy="${f1(B.Y(py))}" r="2.6" class="vi-st"/>`;
    });
    const dot = (p, lab, dy = -10, an = 'middle') => `<circle cx="${f1(B.X(p[0]))}" cy="${f1(B.Y(p[1]))}" r="4" class="vi-pt"/>` + tx(B.X(p[0]), B.Y(p[1]) + dy, lab, 'vi-pl', an);
    g += dot([0, 0], 'PI') + dot(PC, 'PC', 18) + dot(PT, 'PT', 18) + dot(O, 'O', 18);
    if (r.cart) { g += tx(B.X(PC[0]), B.Y(PC[1]) + 32, absK(r.PC), 'vi-ax'); g += tx(B.X(PT[0]), B.Y(PT[1]) + 32, absK(r.PT), 'vi-ax'); }
    g += tx(B.X(-sgn * r.T * cos(h2) / 2) - sgn * 14, B.Y(-r.T * sin(h2) / 2) - 6, `T = ${num(r.T)}`, 'vi-dim');
    g += tx(B.X(0) + 8, B.Y(-r.E / 2), `E = ${num(r.E)}`, 'vi-dim', 'start');
    g += tx(B.X(0), B.Y(PC[1]) - 6, `CL = ${num(r.CL)}`, 'vi-dim');
    g += tx(B.X(0) + 8, B.Y(O[1] + r.R * 0.45), `R = ${num(r.R)}`, 'vi-dim', 'start');
    g += tx(B.X(0), B.Y(0) - 24, `Δ = ${dms(r.D)} ${z.dir === 'D' ? 'derecha' : 'izquierda'}`, 'vi-big');
    g += tx(B.X(0), B.Y(-r.E) + 16, `Lc = ${num(r.Lc)}`, 'vi-dim');
    return { svg: svgWrap(W, H, g, cls) };
  }
  function sPanel() {
    const z = sModel(), h = ARM.soilUI.h, r = simple(z);
    let x = `<div class="card"><h3>Curva circular simple</h3>
      ${h.seg('dir', z.dir, [['D', 'Derecha'], ['I', 'Izquierda']])}
      <div class="grid2">${txtField('Deflexión Δ', 'delta', z.delta, "p. ej. 60 o 106°30'")}${numField('Cuerda unidad c', 'c', z.c, 'm')}</div>
      ${h.seg('given', z.given, [['R', 'Dato: radio R'], ['G', 'Dato: grado Gc']])}
      <div class="grid2">${z.given === 'R' ? numField('Radio R', 'R', z.R, 'm') : txtField('Grado de curvatura Gc', 'G', z.G, "p. ej. 4°")}
      <label class="field"><span>Longitud de la curva</span><select data-k="len"><option value="cuerda"${z.len === 'cuerda' ? ' selected' : ''}>Por cuerdas: Lc = cΔ/Gc</option><option value="arco"${z.len === 'arco' ? ' selected' : ''}>Por arco: L = πRΔ/180</option></select></label></div></div>`;
    x += `<div class="card"><h3>Localización <small>opcional</small></h3>
      <div class="grid2"><label class="field"><span>Abscisa conocida</span><select data-k="absRef"><option value="PC"${z.absRef === 'PC' ? ' selected' : ''}>del PC</option><option value="PI"${z.absRef === 'PI' ? ' selected' : ''}>del PI</option></select></label>${txtField('Abscisa', 'abs', z.abs, 'K2+423.740')}
      ${txtField('Azimut de la tangente de entrada', 'az', z.az, 'p. ej. 31')}<span></span>
      ${numField('Norte del PI', 'piN', z.piN, 'm')}${numField('Este del PI', 'piE', z.piE, 'm')}</div></div>`;
    if (r.errors.length) return x + msgCard(r.errors, r.incomplete);
    x += `<div class="card"><h3>Elementos</h3><table class="rtbl soil-res">
      <tr><td>Grado Gc (c = ${trim(z.c, 2)} m)</td><td><b>${dms(r.G)}</b></td></tr>${z.given === 'G' ? `<tr><td>Radio R</td><td><b>${num(r.R)} m</b></td></tr>` : ''}
      <tr><td>Tangente T</td><td><b>${num(r.T)} m</b></td></tr><tr><td>Longitud ${z.len === 'arco' ? 'L' : 'Lc'}</td><td><b>${num(r.Lc)} m</b></td></tr>
      <tr><td>Cuerda larga CL</td><td>${num(r.CL)} m</td></tr><tr><td>Externa E</td><td>${num(r.E)} m</td></tr><tr><td>Ordenada media M</td><td>${num(r.M)} m</td></tr>
      ${r.PC != null ? `<tr><td>Abscisa del PC</td><td><b>${absK(r.PC)}</b></td></tr><tr><td>Abscisa del PT</td><td><b>${absK(r.PT)}</b></td></tr>` : ''}
      ${r.az != null ? `<tr><td>Azimut de salida</td><td>${dms(r.azOut)}</td></tr>` : ''}
      ${r.PCc ? `<tr><td>PC (N, E)</td><td>${num(r.PCc.N)}, ${num(r.PCc.E)}</td></tr><tr><td>PT (N, E)</td><td>${num(r.PTc.N)}, ${num(r.PTc.E)}</td></tr><tr><td>Centro O (N, E)</td><td>${num(r.Oc.N)}, ${num(r.Oc.E)}</td></tr>` : ''}
      </table>${r.warnings.map(w => `<p class="rnote">${esc(w)}</p>`).join('')}
      ${r.cart ? `<h4 class="nf-h">Cartera de deflexiones</h4>${carteraHtml(r.cart)}` : '<p class="rnote">Escribe la abscisa del PC o del PI para obtener la cartera de deflexiones.</p>'}
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function sChange(t) {
    const z = sModel(), k = t.dataset.k;
    if (!k) return false;
    if (['delta', 'G', 'abs', 'az'].includes(k)) { z[k] = t.value.trim(); return true; }
    if (k === 'len' || k === 'absRef') { z[k] = t.value; return true; }
    const v = readNum(t, k === 'piN' || k === 'piE' ? null : 0);
    if (v !== undefined) z[k] = v;
    return true;
  }
  function sClick(act, b) {
    const z = sModel();
    if (act.indexOf('seg:') === 0) { z[act.slice(4)] = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(sBuild); return false; }
    return false;
  }
  /** pasos de una curva simple (también los usa la compuesta) */
  function simpleSteps(r, z, sub = '') {
    const s = sub ? `<sub>${sub}</sub>` : '';
    let h = '';
    if (z.given === 'G') h += eq(`R${s} =`, `c / (2·sen(G${s}/2)) = ${trim(r.c, 3)} / (2·sen(${dms(r.G / 2)})) = <b>${num(r.R)} m</b>`, '');
    else h += eq(`G${s} =`, `2·arcsen(c/2R) = 2·arcsen(${trim(r.c, 3)} / (2·${num(r.R)})) = <b>${dms(r.G)}</b>`, '');
    h += eq(`T${s} =`, `R·tan(Δ/2) = ${num(r.R)}·tan(${dms(r.D / 2)}) = <b>${num(r.T)} m</b>`, '');
    h += z.len === 'arco' ? eq(`L${s} =`, `πRΔ/180 = π(${num(r.R)})(${trim(r.D, 6)})/180 = <b>${num(r.Lc)} m</b>`, '') : eq(`Lc${s} =`, `c·Δ/G = ${trim(r.c, 3)}(${dms(r.D)}) / ${dms(r.G)} = <b>${num(r.Lc)} m</b>`, '');
    h += eq(`CL${s} =`, `2R·sen(Δ/2) = 2(${num(r.R)})·sen(${dms(r.D / 2)}) = <b>${num(r.CL)} m</b>`, '');
    h += eq(`E${s} =`, `R(1/cos(Δ/2) − 1) = ${num(r.R)}(1/cos(${dms(r.D / 2)}) − 1) = <b>${num(r.E)} m</b>`, '');
    h += eq(`M${s} =`, `R(1 − cos(Δ/2)) = ${num(r.R)}(1 − cos(${dms(r.D / 2)})) = <b>${num(r.M)} m</b>`, '');
    return h;
  }
  function deflSteps(r, c) {
    const rows = r.cart, first = rows[1] && !rows[1].st ? rows[1] : null, last = rows[rows.length - 2] && !rows[rows.length - 2].st ? rows[rows.length - 2] : null;
    let h = eq('Deflexión por metro:', `d = G/(2c) = ${dms(r.G)} / (2·${trim(c, 3)}) = <b>${dms(r.dm)}</b> por metro`, '');
    h += eq('Deflexión por cuerda:', `G/2 = <b>${dms(r.G / 2)}</b>`, '');
    if (first) h += eq('Subcuerda junto al PC:', `${absK(first.x)} − ${absK(r.PC)} = ${num(first.x - r.PC)} m → ${num(first.x - r.PC)} × ${dms(r.dm)} = <b>${dms(first.def - rows[0].def)}</b>`, '');
    if (last) h += eq('Subcuerda junto al PT:', `${absK(r.PC + r.Lc)} − ${absK(last.x)} = ${num(r.PC + r.Lc - last.x)} m → ${num(r.PC + r.Lc - last.x)} × ${dms(r.dm)} = <b>${dms(rows[rows.length - 1].def - last.def)}</b>`, '');
    h += `<p class="rnote">La deflexión de cada estación es la anterior más la de su cuerda o subcuerda; en el PT debe valer Δ/2 = ${dms(r.D / 2)}.</p>`;
    return h;
  }
  function sBuild() {
    const z = sModel(), r = simple(z);
    const doc = { name: 'Curva circular simple', sub: `${z.dir === 'D' ? 'Derecha' : 'Izquierda'} · Δ = ${ok(r.D) ? dms(r.D) : '—'}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = sFigure(900, 460, 'fig').svg; doc.caption = 'Elementos geométricos de la curva circular simple.';
    doc.steps.push({ title: 'Datos', html: `<ul class="rlist"><li>Curva ${z.dir === 'D' ? 'derecha' : 'izquierda'}, Δ = ${dms(r.D)}.</li><li>${z.given === 'R' ? `Radio R = ${num(r.R)} m` : `Grado Gc = ${dms(r.G)}`}, cuerda unidad c = ${trim(z.c, 3)} m.</li>${r.PC != null ? `<li>Abscisa del ${z.absRef} = ${absK(z.absRef === 'PI' ? r.PI : r.PC)}.</li>` : ''}${r.az != null ? `<li>Azimut de la tangente de entrada = ${dms(r.az)}.</li>` : ''}</ul>` });
    doc.steps.push({ title: 'Elementos geométricos', html: simpleSteps(r, z) });
    if (r.PC != null) {
      let h = '';
      if (z.absRef === 'PI') h += eq('Abscisa del PC =', `PI − T = ${absK(r.PI)} − ${num(r.T)} = <b>${absK(r.PC)}</b>`, '');
      h += eq('Abscisa del PT =', `PC + ${z.len === 'arco' ? 'L' : 'Lc'} = ${absK(r.PC)} + ${num(r.Lc)} = <b>${absK(r.PT)}</b>`, '');
      doc.steps.push({ title: 'Abscisas', html: h });
    }
    if (r.PCc) {
      const h = eq('Azimut de salida =', `${dms(r.az)} ${z.dir === 'D' ? '+' : '−'} ${dms(r.D)} = <b>${dms(r.azOut)}</b>`, '') +
        eq('PC:', `N = ${num(z.piN)} + T·cos(${dms(r.az + 180)}) = <b>${num(r.PCc.N)}</b>; E = ${num(z.piE)} + T·sen(${dms(r.az + 180)}) = <b>${num(r.PCc.E)}</b>`, '') +
        eq('PT:', `N = ${num(z.piN)} + T·cos(${dms(r.azOut)}) = <b>${num(r.PTc.N)}</b>; E = ${num(z.piE)} + T·sen(${dms(r.azOut)}) = <b>${num(r.PTc.E)}</b>`, '') +
        eq('Centro O:', `desde el PC a ${dms(r.az + (z.dir === 'D' ? 90 : -90))}, distancia R → N = <b>${num(r.Oc.N)}</b>, E = <b>${num(r.Oc.E)}</b>`, '');
      doc.steps.push({ title: 'Coordenadas', html: h });
    }
    if (r.cart) doc.steps.push({ title: 'Deflexiones (cartera de localización)', html: deflSteps(r, z.c) + carteraHtml(r.cart) });
    return doc;
  }

  /* ================= curva circular compuesta ================= */
  const arc = (R, delta, c) => ({ R, delta, c });
  function cDefaults() { return { dir: 'D', n: 2, arcs: [arc(null, '', 10), arc(null, '', 5), arc(null, '', 5)], absRef: 'PC', abs: '' }; }
  const cModel = () => V.model('ccc', cDefaults);
  const C_EX = [
    { name: 'Compuesta de dos radios derecha: R1 = 76.80 m (Δ1 = 34°), R2 = 45.098 m (Δ2 = 78°), PC en K0+968', data: { dir: 'D', n: 2, arcs: [arc(76.8, '34', 10), arc(45.098, '78', 5), arc(null, '', 5)], absRef: 'PC', abs: 'K0+968' } },
    { name: 'Compuesta de tres radios izquierda: 120 m (25°), 80 m (30°), 50 m (40°), PI en K3+210.50', data: { dir: 'I', n: 3, arcs: [arc(120, '25', 10), arc(80, '30', 10), arc(50, '40', 5)], absRef: 'PI', abs: 'K3+210.50' } },
  ];
  function compound(z) {
    const r = { errors: [], warnings: [], arcs: [] };
    const miss = m => { r.errors.push(m); r.incomplete = true; };
    const n = z.n === 3 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = z.arcs[i], D = parseAng(a.delta);
      if (!(a.R > 0)) miss(`Indica el radio R${i + 1}.`);
      if (D == null) miss(`Indica la deflexión Δ${i + 1}.`); else if (!(D > 0)) r.errors.push(`Δ${i + 1} no es válida.`);
      if (!(a.c > 0)) miss(`Indica la cuerda c${i + 1}.`);
      if (r.errors.length) continue;
      if (a.c > 2 * a.R) { r.errors.push(`La cuerda c${i + 1} no puede ser mayor que el diámetro.`); continue; }
      const G = gradeOf(a.R, a.c);
      r.arcs.push({ R: a.R, D, c: a.c, G, T: a.R * tan(D / 2), Lc: a.c * D / G, CL: 2 * a.R * sin(D / 2), E: a.R * (1 / cos(D / 2) - 1), M: a.R * (1 - cos(D / 2)), dm: G / (2 * a.c) });
    }
    if (r.errors.length) return r;
    r.D = r.arcs.reduce((s, a) => s + a.D, 0);
    if (!(r.D < 180)) { r.errors.push('La deflexión total Δ = ΣΔi debe ser menor que 180°.'); return r; }
    let phi = 0, px = 0, py = 0;
    r.arcs.forEach(a => { const p0 = phi; phi += a.D; px += a.R * (sin(phi) - sin(p0)); py += a.R * (cos(p0) - cos(phi)); a.phi0 = p0; a.phi1 = phi; });
    r.PTx = px; r.PTy = py;
    r.Ts = py / sin(r.D);
    r.Te = px - r.Ts * cos(r.D);
    r.L = r.arcs.reduce((s, a) => s + a.Lc, 0);
    const A = parseAbs(z.abs);
    if (A != null && isFinite(A)) {
      r.PC = z.absRef === 'PI' ? A - r.Te : A; r.PI = r.PC + r.Te;
      let x = r.PC, d0 = 0;
      r.cart = [];
      r.arcs.forEach((a, i) => {
        const names = [i === 0 ? 'PC' : `PCC${n > 2 ? i : ''}`, i === n - 1 ? 'PT' : `PCC${n > 2 ? i + 1 : ''}`];
        a.x0 = x;
        const rows = cartera(x, a.Lc, a.c, a.D, d0, names);
        if (i > 0) rows.shift();
        r.cart.push(...rows);
        x += a.Lc; d0 += a.D / 2; a.x1 = x;
      });
      r.PT = x;
    } else if (z.abs) r.warnings.push('La abscisa no es válida (escríbela como K0+968.000).');
    return r;
  }
  function cFigure(W, H, cls) {
    const z = cModel(), r = compound(z);
    if (r.errors.length) return { svg: svgWrap(W, H, '', cls), [r.incomplete ? 'hint' : 'msg']: r.errors.join('<br>') };
    const sg = z.dir === 'D' ? -1 : 1; // derecha: gira en sentido horario
    // trazado local: PC en el origen, tangente de entrada hacia +x
    const pts = [[0, 0]], centers = [], joints = [[0, 0]];
    let phi = 0, P = [0, 0];
    r.arcs.forEach(a => {
      // punto a la deflexión φ: P = C + R(sen φ, −sg·cos φ)  →  C = P − R(sen φ, −sg·cos φ)
      const C = [P[0] - a.R * sin(phi), P[1] + sg * a.R * cos(phi)];
      centers.push(C);
      const n = 40;
      for (let i = 1; i <= n; i++) { const ph = phi + a.D * i / n; pts.push([C[0] + a.R * sin(ph), C[1] - sg * a.R * cos(ph)]); }
      phi += a.D; P = pts[pts.length - 1]; joints.push(P);
    });
    const PI = [r.Te, 0], ext = 0.3 * Math.max(r.Te, r.Ts);
    const P0 = [-ext, 0], P1 = [PI[0] + (r.Ts + ext) * cos(r.D), sg * (r.Ts + ext) * sin(r.D)];
    const B = fitBox(pts.concat([PI, P0, P1], centers), W, H, 60, 50, 50);
    const L = (a, b, c) => `<line x1="${f1(B.X(a[0]))}" y1="${f1(B.Y(a[1]))}" x2="${f1(B.X(b[0]))}" y2="${f1(B.Y(b[1]))}" class="${c}"/>`;
    let g = L(P0, PI, 'vi-tan') + L(PI, P1, 'vi-tan');
    centers.forEach((C, i) => { g += L(joints[i], C, 'vi-rad') + L(joints[i + 1], C, 'vi-rad'); });
    g += `<polyline points="${pts.map(p => `${f1(B.X(p[0]))},${f1(B.Y(p[1]))}`).join(' ')}" class="vi-curve"/>`;
    const dot = (p, lab, dy = -10) => `<circle cx="${f1(B.X(p[0]))}" cy="${f1(B.Y(p[1]))}" r="4" class="vi-pt"/>` + tx(B.X(p[0]), B.Y(p[1]) + dy, lab, 'vi-pl');
    g += dot(PI, 'PI', -12) + dot(joints[0], 'PC', 18) + dot(joints[joints.length - 1], 'PT', 18);
    for (let i = 1; i < joints.length - 1; i++) g += dot(joints[i], r.arcs.length > 2 ? `PCC${i}` : 'PCC', 18);
    centers.forEach((C, i) => { g += dot(C, `O${i + 1}`, 18) + tx((B.X(C[0]) + B.X(joints[i][0])) / 2 + 6, (B.Y(C[1]) + B.Y(joints[i][1])) / 2, `R${i + 1} = ${num(r.arcs[i].R)}`, 'vi-dim', 'start'); });
    g += tx(B.X(PI[0] / 2), B.Y(0) - 8, `T entrada = ${num(r.Te)}`, 'vi-dim');
    g += tx(B.X((PI[0] + P1[0]) / 2) + 10, B.Y(P1[1] / 2) , `T salida = ${num(r.Ts)}`, 'vi-dim', 'start');
    g += tx(W / 2, 24, `Δ = ${dms(r.D)} ${z.dir === 'D' ? 'derecha' : 'izquierda'}`, 'vi-big');
    return { svg: svgWrap(W, H, g, cls) };
  }
  function cPanel() {
    const z = cModel(), h = ARM.soilUI.h, r = compound(z), n = z.n === 3 ? 3 : 2;
    let x = `<div class="card"><h3>Curva circular compuesta</h3>
      ${h.seg('n', String(n), [['2', 'Dos radios'], ['3', 'Tres radios']])}
      ${h.seg('dir', z.dir, [['D', 'Derecha'], ['I', 'Izquierda']])}
      <p class="rnote">Las curvas van en el orden de avance, desde el PC.</p>`;
    for (let i = 0; i < n; i++) {
      const a = z.arcs[i];
      x += `<div class="vi-arc"><b>Curva ${i + 1}</b><div class="grid3">${numField(`R${i + 1}`, `R${i}`, a.R, 'm')}${txtField(`Δ${i + 1}`, `D${i}`, a.delta, 'p. ej. 34')}${numField(`c${i + 1}`, `c${i}`, a.c, 'm')}</div></div>`;
    }
    x += `<div class="grid2"><label class="field"><span>Abscisa conocida</span><select data-k="absRef"><option value="PC"${z.absRef === 'PC' ? ' selected' : ''}>del PC</option><option value="PI"${z.absRef === 'PI' ? ' selected' : ''}>del PI</option></select></label>${txtField('Abscisa', 'abs', z.abs, 'K0+968.000')}</div></div>`;
    if (r.errors.length) return x + msgCard(r.errors, r.incomplete);
    x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th></th>${r.arcs.map((a, i) => `<th>Curva ${i + 1}</th>`).join('')}</tr>
      <tr><td>G</td>${r.arcs.map(a => `<td>${dms(a.G)}</td>`).join('')}</tr><tr><td>T</td>${r.arcs.map(a => `<td>${num(a.T)}</td>`).join('')}</tr><tr><td>Lc</td>${r.arcs.map(a => `<td>${num(a.Lc)}</td>`).join('')}</tr></table></div>
      <table class="rtbl soil-res"><tr><td>Deflexión total Δ</td><td><b>${dms(r.D)}</b></td></tr><tr><td>Tangente de entrada (PC–PI)</td><td><b>${num(r.Te)} m</b></td></tr><tr><td>Tangente de salida (PI–PT)</td><td><b>${num(r.Ts)} m</b></td></tr><tr><td>Longitud total</td><td>${num(r.L)} m</td></tr>
      ${r.PC != null ? `<tr><td>Abscisa del PC</td><td><b>${absK(r.PC)}</b></td></tr>${r.arcs.slice(0, -1).map((a, i) => `<tr><td>Abscisa del PCC${n > 2 ? i + 1 : ''}</td><td>${absK(a.x1)}</td></tr>`).join('')}<tr><td>Abscisa del PT</td><td><b>${absK(r.PT)}</b></td></tr>` : ''}</table>
      ${r.warnings.map(w => `<p class="rnote">${esc(w)}</p>`).join('')}
      ${r.cart ? `<h4 class="nf-h">Cartera de deflexiones</h4>${carteraHtml(r.cart)}` : ''}
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function cChange(t) {
    const z = cModel(), k = t.dataset.k;
    if (!k) return false;
    const m = k.match(/^([RDc])(\d)$/);
    if (m) { const a = z.arcs[+m[2]]; if (m[1] === 'D') a.delta = t.value.trim(); else { const v = readNum(t, 0); if (v !== undefined) a[m[1]] = v; } return true; }
    if (k === 'abs') { z.abs = t.value.trim(); return true; }
    if (k === 'absRef') { z.absRef = t.value; return true; }
    return false;
  }
  function cClick(act, b) {
    const z = cModel();
    if (act === 'seg:n') { z.n = +b.dataset.segv; return true; }
    if (act.indexOf('seg:') === 0) { z[act.slice(4)] = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(cBuild); return false; }
    return false;
  }
  function cBuild() {
    const z = cModel(), r = compound(z), n = r.arcs.length;
    const doc = { name: `Curva circular compuesta de ${n === 3 ? 'tres' : 'dos'} radios`, sub: `${z.dir === 'D' ? 'Derecha' : 'Izquierda'}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = cFigure(900, 460, 'fig').svg; doc.caption = 'Curva compuesta: centros, radios, puntos de curvatura compuesta y tangentes.';
    r.arcs.forEach((a, i) => { doc.steps.push({ title: `Curva ${i + 1}`, html: `<p>R${i + 1} = ${num(a.R)} m, Δ${i + 1} = ${dms(a.D)}, c${i + 1} = ${trim(a.c, 3)} m.</p>` + simpleSteps(a, { given: 'R', len: 'cuerda' }, String(i + 1)) }); });
    const sumD = r.arcs.map(a => dms(a.D)).join(' + ');
    let h = eq('Deflexión total:', `Δ = ${sumD} = <b>${dms(r.D)}</b>`, '');
    h += `<p>Con el PC en el origen y la tangente de entrada como eje x, el PT queda en (las φ son las deflexiones acumuladas al final de cada curva):</p>`;
    h += eq('PT<sub>x</sub> =', `Σ R<sub>i</sub>(sen φ<sub>i</sub> − sen φ<sub>i−1</sub>) = ${r.arcs.map(a => `${num(a.R)}(sen ${dms(a.phi1)} − sen ${dms(a.phi0)})`).join(' + ')} = <b>${num(r.PTx)} m</b>`, '');
    h += eq('PT<sub>y</sub> =', `Σ R<sub>i</sub>(cos φ<sub>i−1</sub> − cos φ<sub>i</sub>) = ${r.arcs.map(a => `${num(a.R)}(cos ${dms(a.phi0)} − cos ${dms(a.phi1)})`).join(' + ')} = <b>${num(r.PTy)} m</b>`, '');
    h += eq('Tangente de salida:', `T<sub>s</sub> = PT<sub>y</sub> / sen Δ = ${num(r.PTy)} / sen(${dms(r.D)}) = <b>${num(r.Ts)} m</b>`, '');
    h += eq('Tangente de entrada:', `T<sub>e</sub> = PT<sub>x</sub> − T<sub>s</sub>·cos Δ = ${num(r.PTx)} − ${num(r.Ts)}·cos(${dms(r.D)}) = <b>${num(r.Te)} m</b>`, '');
    if (n === 2) h += `<p class="rnote">Para dos radios equivale a T<sub>e</sub> = [R<sub>2</sub> − R<sub>1</sub> cos Δ + (R<sub>1</sub> − R<sub>2</sub>) cos Δ<sub>2</sub>] / sen Δ y T<sub>s</sub> = [R<sub>1</sub> − R<sub>2</sub> cos Δ − (R<sub>1</sub> − R<sub>2</sub>) cos Δ<sub>1</sub>] / sen Δ. Si R<sub>1</sub> &gt; R<sub>2</sub>, T<sub>e</sub> es la tangente larga TL y T<sub>s</sub> la corta TC.</p>`;
    doc.steps.push({ title: 'Tangentes de la curva compuesta', html: h });
    if (r.cart) {
      let a = '';
      if (z.absRef === 'PI') a += eq('Abscisa del PC =', `PI − T<sub>e</sub> = ${absK(r.PI)} − ${num(r.Te)} = <b>${absK(r.PC)}</b>`, '');
      r.arcs.forEach((c, i) => { a += eq(`${i === n - 1 ? 'PT' : `PCC${n > 2 ? i + 1 : ''}`} =`, `${absK(c.x0)} + ${num(c.Lc)} = <b>${absK(c.x1)}</b>`, ''); });
      a += `<p class="rnote">En cada curva la deflexión por metro es G/(2c); a partir del PCC las deflexiones continúan desde la acumulada (Σ Δ anteriores / 2), con el tránsito orientado sobre la tangente común. En el PT vale Δ/2 = ${dms(r.D / 2)}.</p>`;
      a += r.arcs.map((c, i) => eq(`Curva ${i + 1}:`, `d = ${dms(c.G)} / (2·${trim(c.c, 3)}) = ${dms(c.dm)} por metro; por cuerda ${dms(c.G / 2)}`, '')).join('');
      doc.steps.push({ title: 'Abscisas y deflexiones', html: a + carteraHtml(r.cart) });
    }
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  const reg = (id, key, def, ex, o) => {
    ARM.soilTopics[id] = Object.assign({ reset() { ARM.soil.model.vias[key] = def(); }, examples: ex.map(e => ({ name: e.name, apply() { ARM.soil.model.vias = ARM.soil.model.vias || {}; ARM.soil.model.vias[key] = Object.assign(def(), JSON.parse(JSON.stringify(e.data))); } })) }, o);
  };
  reg('vccs', 'ccs', sDefaults, S_EX, { panel: sPanel, change: sChange, click: sClick, svg: (w, h) => sFigure(w, h, 'soil-canvas') });
  reg('vccc', 'ccc', cDefaults, C_EX, { panel: cPanel, change: cChange, click: cClick, svg: (w, h) => cFigure(w, h, 'soil-canvas') });
  ARM.viasCurvas = { simple, compound, simpleSteps };
})(window.ARM = window.ARM || {});
