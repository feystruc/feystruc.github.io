/* FEYStruc — modo Vías: peralte y transición; curva circular con espirales de transición (clotoides iguales).
   Peralte: Rmín = V²/(127(emáx + fTmáx)), f necesario, longitud de transición Lt = (a·e/m)·nl·bw y de aplanamiento
   N = (a·b/m)·nl·bw, abscisas de las secciones importantes (rotación alrededor del eje) y posición de los bordes.
   Espiral: K = √(Rc·Le), θe = Le/(2Rc), Xc, Yc (series), p, k, Te, Ee, TL, TC, Δc = Δ − 2θe, abscisas TE, EC, CE, ET,
   longitudes mínimas (Smirnoff, transición del peralte, percepción, estética) y máxima, y cartera de la espiral. */
(function (ARM) {
  'use strict';
  const V = ARM.vias, F = ARM.fmt;
  const { D2R, ok, esc, parseAng, dms, parseAbs, absK, num, trim, txtField, numField, readNum, msgCard, gradeOf, cartera, carteraHtml, fitBox, arcPath, svgWrap, tx, f1 } = V;
  const sin = a => Math.sin(a * D2R), cos = a => Math.cos(a * D2R), tan = a => Math.tan(a * D2R);
  const eq = F.eqLine;
  // tablas por velocidad específica (km/h)
  const VEL = [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
  const FT = [0.35, 0.28, 0.23, 0.19, 0.17, 0.15, 0.14, 0.13, 0.12, 0.11, 0.09, 0.08];
  const MREL = [1.35, 1.28, 0.96, 0.77, 0.60, 0.55, 0.50, 0.47, 0.44, 0.41, 0.38, 0.35];
  const JTAB = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.6, 0.6, 0.5, 0.5, 0.4, 0.4];
  const BW = { 1: 1, 1.5: 0.83, 2: 0.75, 2.5: 0.70, 3: 0.67, 3.5: 0.64 };
  /** valor de tabla por velocidad (interpolado entre velocidades de la tabla) */
  function tab(arr, v) {
    if (!(v > 0)) return null;
    if (v <= VEL[0]) return arr[0];
    if (v >= VEL[VEL.length - 1]) return arr[arr.length - 1];
    const i = VEL.findIndex(x => x >= v);
    if (VEL[i] === v) return arr[i];
    const t = (v - VEL[i - 1]) / (VEL[i] - VEL[i - 1]);
    return arr[i - 1] + t * (arr[i] - arr[i - 1]);
  }

  /* ================= peralte y transición ================= */
  function pDefaults() { return { V: null, emax: 8, R: null, e: null, f: null, delta: '', abs: '', a: 3.65, nl: 1, b: 2, m: null, pct: 70, dir: 'D' }; }
  const pModel = () => V.model('per', pDefaults);
  const P_EX = [
    { name: 'Curva de radio mínimo a 60 km/h (emáx = 8 %), Δ = 106°30′ D, PI en K6+582.930, calzada de 7.30 m, bombeo 2 %, 70 % en recta', data: { V: 60, emax: 8, R: null, e: null, delta: "106°30'", abs: 'K6+582.930', a: 3.65, nl: 1, b: 2, m: null, pct: 70, dir: 'D' } },
    { name: 'Carretera terciaria a 40 km/h, emáx = 6 %, R = 60 m, e = 6 %, Δ = 48° I, PI en K0+812.40, carril de 3.0 m', data: { V: 40, emax: 6, R: 60, e: 6, delta: '48', abs: 'K0+812.40', a: 3.0, nl: 1, b: 2, pct: 70, dir: 'I' } },
  ];
  function peralte(z) {
    const r = { errors: [], warnings: [] };
    const miss = m => { r.errors.push(m); r.incomplete = true; };
    if (!(z.V > 0)) miss('Indica la velocidad específica V.');
    if (!(z.emax > 0)) miss('Indica el peralte máximo emáx.');
    if (r.errors.length) return r;
    r.V = z.V; r.emax = z.emax;
    r.f = z.f > 0 ? z.f : tab(FT, z.V); r.fTab = !(z.f > 0);
    r.Rcalc = z.V * z.V / (127 * (z.emax / 100 + r.f));
    r.Rmin = Math.round(r.Rcalc); // redondeado como en las tablas de radios mínimos
    r.R = z.R > 0 ? z.R : r.Rmin; r.Rgiven = z.R > 0;
    r.e = z.e > 0 ? z.e : z.emax; r.eGiven = z.e > 0;
    if (r.R < r.Rmin - 1e-6) r.warnings.push(`R = ${num(r.R, 1)} m es menor que el radio mínimo (${num(r.Rcalc, 1)} m) para ${trim(z.V, 0)} km/h.`);
    if (r.Rgiven && !r.eGiven && r.R > r.Rmin) r.warnings.push('Para un radio mayor que el mínimo el peralte puede ser menor que emáx (tablas de peralte según R y V); se usó emáx. Escribe e si lo tienes.');
    if (r.e > z.emax + 1e-9) r.warnings.push('El peralte e supera el peralte máximo.');
    r.fNeed = z.V * z.V / (127 * r.R) - r.e / 100;
    // tolerancia: el radio mínimo de tabla está redondeado
    if (r.fNeed > r.f + 0.003) r.warnings.push(`La fricción necesaria (${trim(r.fNeed, 3)}) supera la máxima (${trim(r.f, 3)}).`);
    // transición
    if (!(z.a > 0)) { miss('Indica el ancho del carril.'); return r; }
    r.a = z.a; r.b = z.b > 0 ? z.b : 0; r.nl = z.nl > 0 ? z.nl : 1;
    r.bw = BW[r.nl] != null ? BW[r.nl] : (1 + 0.5 * (r.nl - 1)) / r.nl;
    r.m = z.m > 0 ? z.m : tab(MREL, z.V); r.mTab = !(z.m > 0);
    r.Lt = r.a * r.e / r.m * r.nl * r.bw;
    r.N = r.a * r.b / r.m * r.nl * r.bw;
    r.pct = ok(z.pct) ? Math.min(100, Math.max(0, z.pct)) / 100 : 0.7;
    // curva y abscisas
    const D = parseAng(z.delta), A = parseAbs(z.abs);
    if (D != null && isFinite(D) && D > 0 && D < 180) {
      r.D = D; r.T = r.R * tan(D / 2); r.L = Math.PI * r.R * D / 180;
      if (A != null && isFinite(A)) {
        r.PI = A; r.PC = A - r.T; r.PT = r.PC + r.L;
        const p = r.pct, Lt = r.Lt, N = r.N;
        const en = [
          { id: 'A', x: r.PC - p * Lt - N, lab: 'termina el bombeo normal', ext: -r.b, int: -r.b },
          { id: 'B', x: r.PC - p * Lt, lab: 'el carril exterior queda a nivel', ext: 0, int: -r.b },
          { id: 'C', x: r.PC - p * Lt + N, lab: 'peralte igual al bombeo', ext: r.b, int: -r.b },
          { id: 'PC', x: r.PC, lab: 'principio de la curva', ext: p * r.e, int: -Math.max(p * r.e, r.b) },
          { id: 'D', x: r.PC + (1 - p) * Lt, lab: 'peralte completo', ext: r.e, int: -r.e },
        ];
        const sa = [
          { id: 'D′', x: r.PT - (1 - p) * Lt, lab: 'empieza a perder el peralte', ext: r.e, int: -r.e },
          { id: 'PT', x: r.PT, lab: 'principio de la tangente', ext: p * r.e, int: -Math.max(p * r.e, r.b) },
          { id: 'C′', x: r.PT + p * Lt - N, lab: 'peralte igual al bombeo', ext: r.b, int: -r.b },
          { id: 'B′', x: r.PT + p * Lt, lab: 'el carril exterior queda a nivel', ext: 0, int: -r.b },
          { id: 'A′', x: r.PT + p * Lt + N, lab: 'vuelve el bombeo normal', ext: -r.b, int: -r.b },
        ];
        r.secs = en.concat(sa);
        r.secs.forEach(s => { s.hExt = s.ext / 100 * r.a; s.hInt = s.int / 100 * r.a; });
        const full = r.L - 2 * (1 - p) * Lt;
        r.full = full;
        if (full < r.L / 3 - 1e-6) r.warnings.push(`El peralte completo cubre ${num(full, 2)} m, menos de la tercera parte central de la curva (${num(r.L / 3, 2)} m).`);
        if (en[4].x > sa[0].x + 1e-6) r.warnings.push('Las transiciones de entrada y salida se cruzan: la curva es muy corta para su peralte.');
      }
    }
    return r;
  }
  function pFigure(W, H, cls) {
    const z = pModel(), r = peralte(z);
    if (r.errors.length) return { svg: svgWrap(W, H, '', cls), [r.incomplete ? 'hint' : 'msg']: r.errors.join('<br>') };
    if (!r.secs) return { svg: svgWrap(W, H, tx(W / 2, H / 2, `R mín = ${num(r.Rmin, 0)} m · Lt = ${num(r.Lt)} m · N = ${num(r.N)} m`, 'vi-big'), cls), hint: 'Escribe Δ y la abscisa del PI para ver la transición del peralte a lo largo de la vía.' };
    const s = r.secs, xs = s.map(q => q.x), x0 = Math.min(...xs) - 0.08 * (Math.max(...xs) - Math.min(...xs)), x1 = Math.max(...xs) + 0.08 * (Math.max(...xs) - Math.min(...xs));
    const hmax = Math.max(r.e, r.b) / 100 * r.a;
    const ml = 56, mr = 24, mt = 50, mb = 130, kx = (W - ml - mr) / (x1 - x0), ky = (H - mt - mb) / (2.6 * hmax);
    const X = x => ml + (x - x0) * kx, Y = h => mt + (H - mt - mb) / 2 - h * ky;
    let g = `<line x1="${ml}" y1="${f1(Y(0))}" x2="${W - mr}" y2="${f1(Y(0))}" class="vi-axis"/>` + tx(W - mr, Y(0) - 6, 'eje (rotación)', 'vi-ax', 'end');
    const lineOf = (key, cl) => `<polyline points="${[[x0, s[0][key]]].concat(s.map(q => [q.x, q[key]]), [[x1, s[s.length - 1][key]]]).map(([x, hh]) => `${f1(X(x))},${f1(Y(hh))}`).join(' ')}" class="${cl}"/>`;
    g += lineOf('hExt', 'vi-edge ext') + lineOf('hInt', 'vi-edge int');
    // curva circular
    g += `<rect x="${f1(X(r.PC))}" y="${mt - 26}" width="${f1(X(r.PT) - X(r.PC))}" height="10" class="vi-curvebar"/>` + tx((X(r.PC) + X(r.PT)) / 2, mt - 30, `curva circular L = ${num(r.L)} m`, 'vi-ax');
    s.forEach((q, i) => {
      g += `<line x1="${f1(X(q.x))}" y1="${mt - 12}" x2="${f1(X(q.x))}" y2="${H - mb + 8}" class="vi-sec"/>`;
      g += tx(X(q.x), H - mb + 22, q.id, 'vi-pl') + `<text class="vi-ax" x="${f1(X(q.x) + 4)}" y="${f1(H - mb + 30)}" transform="rotate(90 ${f1(X(q.x) + 4)} ${f1(H - mb + 30)})">${absK(q.x)}</text>`;
      void i;
    });
    g += tx(ml, H - 4, `borde exterior (azul) e interior (rojo) respecto al eje, en m · e = ${trim(r.e, 2)} %, bombeo ${trim(r.b, 2)} %, m = ${trim(r.m, 3)} %`, 'vi-ax', 'start');
    g += tx(ml - 6, Y(hmax) + 4, `+${num(hmax, 3)}`, 'vi-ax', 'end') + tx(ml - 6, Y(-hmax) + 4, `−${num(hmax, 3)}`, 'vi-ax', 'end');
    return { svg: svgWrap(W, H, g, cls) };
  }
  function pPanel() {
    const z = pModel(), h = ARM.soilUI.h, r = peralte(z);
    let x = `<div class="card"><h3>Velocidad, radio y peralte</h3><div class="grid2">
      ${numField('Velocidad específica V', 'V', z.V, 'km/h')}${numField('Peralte máximo emáx', 'emax', z.emax, '%', '8 primarias · 6 terciarias')}
      ${numField('Radio R', 'R', z.R, 'm', r.Rmin ? `vacío = R mín (${r.Rmin})` : 'vacío = R mín')}${numField('Peralte de la curva e', 'e', z.e, '%', 'vacío = emáx')}
      ${numField('Fricción transversal máx. fT', 'f', z.f, '', r.f && r.fTab ? `tabla: ${r.f.toFixed(2)}` : 'según V')}<span></span></div></div>`;
    x += `<div class="card"><h3>Transición del peralte</h3><div class="grid2">
      ${numField('Ancho del carril a', 'a', z.a, 'm')}${numField('Bombeo normal', 'b', z.b, '%')}
      ${numField('Carriles que rotan nl', 'nl', z.nl, '', '1')}${numField('Pendiente relativa de bordes m', 'm', z.m, '%', r.m && r.mTab ? `tabla: ${trim(r.m, 3)}` : 'según V')}
      ${numField('Transición en la recta', 'pct', z.pct, '%', '60 a 80')}<span></span></div>
      <p class="rnote">La calzada rota alrededor de su eje. En el PC y el PT se tiene el porcentaje del peralte indicado (60 % a 80 %).</p></div>`;
    x += `<div class="card"><h3>Curva <small>para las abscisas</small></h3>${h.seg('dir', z.dir, [['D', 'Derecha'], ['I', 'Izquierda']])}<div class="grid2">${txtField('Deflexión Δ', 'delta', z.delta, "106°30'")}${txtField('Abscisa del PI', 'abs', z.abs, 'K6+582.930')}</div></div>`;
    if (r.errors.length) return x + msgCard(r.errors, r.incomplete);
    x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
      <tr><td>fT máx</td><td>${trim(r.f, 3)}</td></tr><tr><td>R mín = V²/(127(e + f))</td><td><b>${num(r.Rcalc, 1)} → ${r.Rmin} m</b></td></tr>
      <tr><td>Radio usado R</td><td>${num(r.R, 2)} m</td></tr><tr><td>Fricción necesaria</td><td class="${r.fNeed > r.f + 1e-6 ? 'badv' : ''}">${trim(r.fNeed, 4)}</td></tr>
      ${r.Lt != null ? `<tr><td>m (pendiente relativa)</td><td>${trim(r.m, 3)} %</td></tr><tr><td>Longitud de transición Lt</td><td><b>${num(r.Lt)} m</b></td></tr><tr><td>Longitud de aplanamiento N</td><td><b>${num(r.N)} m</b></td></tr>` : ''}
      ${r.T != null ? `<tr><td>T / L de la curva</td><td>${num(r.T)} / ${num(r.L)} m</td></tr>` : ''}
      ${r.PC != null ? `<tr><td>PC / PT</td><td>${absK(r.PC)} / ${absK(r.PT)}</td></tr>` : ''}</table>
      ${r.secs ? `<h4 class="nf-h">Secciones de la transición</h4><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Sección</th><th>Abscisa</th><th>Borde ext.</th><th>Borde int.</th></tr>${r.secs.map(s => `<tr><td><b>${s.id}</b></td><td>${absK(s.x)}</td><td>${s.hExt >= 0 ? '+' : ''}${num(s.hExt)}</td><td>${s.hInt >= 0 ? '+' : ''}${num(s.hInt)}</td></tr>`).join('')}</table></div><p class="rnote">Altura de los bordes respecto al eje, en m (borde exterior: el de fuera de la curva).</p>` : ''}
      ${r.warnings.map(w => `<p class="rnote badv">${esc(w)}</p>`).join('')}
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function pChange(t) {
    const z = pModel(), k = t.dataset.k;
    if (!k) return false;
    if (k === 'delta' || k === 'abs') { z[k] = t.value.trim(); return true; }
    const v = readNum(t, 0);
    if (v !== undefined) z[k] = v;
    return true;
  }
  function pClick(act, b) {
    const z = pModel();
    if (act.indexOf('seg:') === 0) { z[act.slice(4)] = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(pBuild); return false; }
    return false;
  }
  function pBuild() {
    const z = pModel(), r = peralte(z);
    const doc = { name: 'Peralte y transición', sub: `V = ${trim(z.V, 0)} km/h · emáx = ${trim(z.emax, 2)} %`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = pFigure(900, 420, 'fig').svg; doc.caption = 'Posición de los bordes de la calzada respecto al eje a lo largo de la transición del peralte.';
    let h = eq('Fricción transversal máxima:', `f<sub>T máx</sub> = ${trim(r.f, 3)}${r.fTab ? ` (tabla para ${trim(z.V, 0)} km/h)` : ''}`, '');
    h += eq('Radio mínimo:', `R<sub>mín</sub> = V²/(127(e<sub>máx</sub> + f<sub>T máx</sub>)) = ${trim(z.V, 2)}²/(127(${trim(z.emax / 100, 3)} + ${trim(r.f, 3)})) = ${num(r.Rcalc, 2)} m → <b>${r.Rmin} m</b>`, '');
    h += eq('Radio de la curva:', `R = <b>${num(r.R, 2)} m</b>${r.Rgiven ? '' : ' (el radio mínimo)'}; peralte e = <b>${trim(r.e, 2)} %</b>${r.eGiven ? '' : ' (emáx)'}`, '');
    h += eq('Fricción necesaria:', `f = V²/(127R) − e = ${trim(z.V, 2)}²/(127·${num(r.R, 2)}) − ${trim(r.e / 100, 3)} = <b>${trim(r.fNeed, 4)}</b> ${r.fNeed <= r.f + 1e-6 ? `≤ ${trim(r.f, 3)} ✓` : `> ${trim(r.f, 3)} ✗`}`, '');
    doc.steps.push({ title: 'Velocidad, radio y peralte', html: h });
    if (r.Lt != null) {
      let t = eq('Pendiente relativa de los bordes:', `m = <b>${trim(r.m, 3)} %</b>${r.mTab ? ` (máxima de la tabla para ${trim(z.V, 0)} km/h)` : ''}`, '');
      const fac = r.nl !== 1 ? `·n<sub>l</sub>·b<sub>w</sub>` : '', facN = r.nl !== 1 ? `·${trim(r.nl, 2)}·${trim(r.bw, 2)}` : '';
      if (r.nl !== 1) t += eq('Factor por carriles que rotan:', `n<sub>l</sub> = ${trim(r.nl, 2)} → b<sub>w</sub> = ${trim(r.bw, 2)}`, '');
      t += eq('Longitud de transición:', `L<sub>t</sub> = (a·e/m)${fac} = (${trim(r.a, 3)}·${trim(r.e, 2)}/${trim(r.m, 3)})${facN} = <b>${num(r.Lt)} m</b>`, '');
      t += eq('Longitud de aplanamiento:', `N = (a·b/m)${fac} = (${trim(r.a, 3)}·${trim(r.b, 2)}/${trim(r.m, 3)})${facN} = <b>${num(r.N)} m</b>`, '');
      doc.steps.push({ title: 'Longitudes de transición', html: t });
    }
    if (r.secs) {
      let c = eq('Curva:', `T = R·tan(Δ/2) = ${num(r.R, 2)}·tan(${dms(r.D / 2)}) = ${num(r.T)} m; L = πRΔ/180 = ${num(r.L)} m`, '');
      c += eq('', `PC = ${absK(r.PI)} − ${num(r.T)} = <b>${absK(r.PC)}</b>; PT = ${absK(r.PC)} + ${num(r.L)} = <b>${absK(r.PT)}</b>`, '');
      const p = r.pct, ptxt = trim(p, 2), qtxt = trim(1 - p, 2);
      const rows = [
        ['A', `PC − ${ptxt}L<sub>t</sub> − N`], ['B', `PC − ${ptxt}L<sub>t</sub>`], ['C', `PC − ${ptxt}L<sub>t</sub> + N`], ['PC', 'PC'], ['D', `PC + ${qtxt}L<sub>t</sub>`],
        ['D′', `PT − ${qtxt}L<sub>t</sub>`], ['PT', 'PT'], ['C′', `PT + ${ptxt}L<sub>t</sub> − N`], ['B′', `PT + ${ptxt}L<sub>t</sub>`], ['A′', `PT + ${ptxt}L<sub>t</sub> + N`]];
      c += `<p>Con el ${trim(p * 100, 1)} % de la transición en la recta (la calzada rota alrededor del eje):</p><div class="tblwrap"><table class="rtbl"><thead><tr><th>Sección</th><th>Qué ocurre</th><th>Abscisa</th><th>Borde exterior (m)</th><th>Borde interior (m)</th></tr></thead><tbody>${r.secs.map((s, i) => `<tr><td><b>${s.id}</b></td><td class="lt">${s.lab}<br><small>${rows[i][1]}</small></td><td>${absK(s.x)}</td><td>${trim(s.ext, 3)} % × ${trim(r.a, 3)} = ${num(s.hExt)}</td><td>${trim(s.int, 3)} % × ${trim(r.a, 3)} = ${num(s.hInt)}</td></tr>`).join('')}</tbody></table></div>`;
      c += `<p class="rnote">El peralte completo cubre ${num(r.full, 2)} m de la curva (${r.full >= r.L / 3 - 1e-6 ? 'al menos' : 'menos de'} la tercera parte central, ${num(r.L / 3, 2)} m).</p>`;
      doc.steps.push({ title: 'Abscisas y bordes en la transición', html: c });
    }
    if (r.warnings.length) doc.steps.push({ title: 'Observaciones', html: r.warnings.map(w => `<p class="rwarn">${esc(w)}</p>`).join('') });
    return doc;
  }

  /* ================= curva con espirales de transición ================= */
  function eDefaults() { return { dir: 'D', delta: '', Rc: null, Le: null, c: 10, abs: '', V: null, e: null, a: 3.65, m: null }; }
  const eModel = () => V.model('esp', eDefaults);
  const E_EX = [
    { name: 'Espiral–circular–espiral: Δ = 106° D, Rc = 80 m, Le = 100 m, c = 10 m, PI en K2+482.370', data: { dir: 'D', delta: '106', Rc: 80, Le: 100, c: 10, abs: 'K2+482.370' } },
    { name: 'Diseño a 60 km/h: Δ = 52°40′ I, Rc = 150 m, Le = 50 m, e = 8 %, carril 3.65 m (revisa la longitud mínima)', data: { dir: 'I', delta: "52°40'", Rc: 150, Le: 50, c: 10, abs: 'K4+315.80', V: 60, e: 8, a: 3.65 } },
  ];
  /** coordenadas de la clotoide a la distancia l (radianes y metros) */
  function clot(l, Rc, Le) {
    const th = l * l / (2 * Rc * Le);
    const x = l * (1 - th ** 2 / 10 + th ** 4 / 216 - th ** 6 / 9360), y = l * (th / 3 - th ** 3 / 42 + th ** 5 / 1320 - th ** 7 / 75600);
    return { th, x, y };
  }
  function spiral(z) {
    const r = { errors: [], warnings: [] };
    const miss = m => { r.errors.push(m); r.incomplete = true; };
    const D = parseAng(z.delta);
    if (D == null) miss('Indica la deflexión Δ.'); else if (!(D > 0 && D < 180)) r.errors.push('Δ debe estar entre 0° y 180°.');
    if (!(z.Rc > 0)) miss('Indica el radio de la curva circular Rc.');
    if (!(z.Le > 0)) miss('Indica la longitud de la espiral Le.');
    if (!(z.c > 0)) miss('Indica la cuerda unidad c.');
    if (r.errors.length) return r;
    const Rc = z.Rc, Le = z.Le;
    Object.assign(r, { D, Rc, Le, c: z.c });
    r.K = Math.sqrt(Rc * Le);
    r.thR = Le / (2 * Rc); r.th = r.thR / D2R;
    r.Dc = D - 2 * r.th;
    if (r.Dc < 0) { r.errors.push(`Las espirales no caben: 2θe = ${dms(2 * r.th)} es mayor que Δ. Reduce Le o aumenta Rc.`); return r; }
    const cc = clot(Le, Rc, Le);
    r.Xc = cc.x; r.Yc = cc.y;
    r.p = r.Yc - Rc * (1 - Math.cos(r.thR));
    r.k = r.Xc - Rc * Math.sin(r.thR);
    r.Te = r.k + (Rc + r.p) * tan(D / 2);
    r.Ee = (Rc + r.p) / cos(D / 2) - Rc;
    r.TL = r.Xc - r.Yc / Math.tan(r.thR);
    r.TC = r.Yc / Math.sin(r.thR);
    r.G = gradeOf(Rc, z.c);
    r.Lc = r.Dc > 0 ? z.c * r.Dc / r.G : 0;
    const A = parseAbs(z.abs);
    if (A != null && isFinite(A)) {
      r.PI = A; r.TE = A - r.Te; r.EC = r.TE + Le; r.CE = r.EC + r.Lc; r.ET = r.CE + Le;
      // cartera de la espiral de entrada: estaciones redondas cada c
      const rows = [{ st: 'TE', l: 0 }];
      let x = Math.ceil((r.TE + 1e-6) / z.c) * z.c;
      while (x < r.EC - 1e-6) { rows.push({ st: '', l: x - r.TE }); x += z.c; }
      rows.push({ st: 'EC', l: Le });
      r.spCart = rows.map(q => { const c2 = clot(q.l, Rc, Le); return Object.assign(q, { x: r.TE + q.l, th: c2.th / D2R, X: c2.x, Y: c2.y, phi: q.l > 0 ? Math.atan2(c2.y, c2.x) / D2R : 0 }); });
      if (r.Lc > 0) r.cCart = cartera(r.EC, r.Lc, z.c, r.Dc, 0, ['EC', 'CE']);
    } else if (z.abs) r.warnings.push('La abscisa no es válida (escríbela como K2+482.370).');
    // longitudes mínima y máxima
    if (z.V > 0) {
      r.V = z.V; r.J = tab(JTAB, z.V);
      const e = z.e > 0 ? z.e / 100 : 0;
      r.Lsm = z.V / (46.656 * r.J) * (z.V * z.V / Rc - 127 * e);
      if (z.e > 0 && z.a > 0) { r.mm = z.m > 0 ? z.m : tab(MREL, z.V); r.Lpe = z.a * z.e / r.mm; }
      r.Lcmin = 0.556 * z.V;
    }
    r.Lperc = Math.sqrt(6 * Rc); r.Lest = Rc / 9; r.Lmax = 1.21 * Rc;
    const mins = [r.Lsm, r.Lpe, r.Lperc, r.Lest].filter(v => ok(v));
    r.Lmin = Math.max(...mins);
    if (Le < r.Lmin - 1e-6) r.warnings.push(`Le = ${num(Le, 2)} m es menor que la longitud mínima (${num(r.Lmin, 2)} m).`);
    if (Le > r.Lmax + 1e-6) r.warnings.push(`Le = ${num(Le, 2)} m supera la longitud máxima 1.21·Rc = ${num(r.Lmax, 2)} m.`);
    if (r.Lcmin && r.Lc < r.Lcmin - 1e-6) r.warnings.push(`La curva circular central (${num(r.Lc, 2)} m) es más corta que 0.556·V = ${num(r.Lcmin, 2)} m.`);
    return r;
  }
  function eFigure(W, H, cls) {
    const z = eModel(), r = spiral(z);
    if (r.errors.length) return { svg: svgWrap(W, H, '', cls), [r.incomplete ? 'hint' : 'msg']: r.errors.join('<br>') };
    const sg = z.dir === 'D' ? -1 : 1;
    // local: TE en el origen, tangente de entrada hacia +x, giro a la izquierda (sg = 1) o derecha (sg = −1)
    const sp = [];
    for (let i = 0; i <= 40; i++) { const c = clot(r.Le * i / 40, r.Rc, r.Le); sp.push([c.x, sg * c.y]); }
    const O = [r.k, sg * (r.Rc + r.p)], PI = [r.Te, 0];
    // curva circular del EC al CE
    const aEC = Math.atan2(sp[40][1] - O[1], sp[40][0] - O[0]), circ = [];
    for (let i = 0; i <= 40; i++) { const a = aEC + sg * (r.Dc * D2R) * i / 40; circ.push([O[0] + r.Rc * Math.cos(a), O[1] + r.Rc * Math.sin(a)]); }
    // espiral de salida: simétrica respecto a la bisectriz (recta PI–O)
    const bx = O[0] - PI[0], by = O[1] - PI[1], bl = Math.hypot(bx, by), ux = bx / bl, uy = by / bl;
    const refl = ([x, y]) => { const dx = x - PI[0], dy = y - PI[1], d = dx * ux + dy * uy; return [PI[0] + 2 * d * ux - dx, PI[1] + 2 * d * uy - dy]; };
    const sp2 = sp.map(refl).reverse();
    const ET = sp2[sp2.length - 1], ext = 0.25 * r.Te;
    const P0 = [-ext, 0], P1 = [PI[0] + (r.Te + ext) * cos(r.D), sg * (r.Te + ext) * sin(r.D)];
    const B = fitBox(sp.concat(circ, sp2, [PI, O, P0, P1]), W, H, 60, 50, 50);
    const pl = (pts, c) => `<polyline points="${pts.map(p => `${f1(B.X(p[0]))},${f1(B.Y(p[1]))}`).join(' ')}" class="${c}"/>`;
    const L = (a, b, c) => `<line x1="${f1(B.X(a[0]))}" y1="${f1(B.Y(a[1]))}" x2="${f1(B.X(b[0]))}" y2="${f1(B.Y(b[1]))}" class="${c}"/>`;
    let g = L(P0, PI, 'vi-tan') + L(PI, P1, 'vi-tan');
    g += L(sp[40], O, 'vi-rad') + L(circ[40], O, 'vi-rad');
    g += pl(sp, 'vi-spiral') + pl(circ, 'vi-curve') + pl(sp2, 'vi-spiral');
    const dot = (p, lab, dy = 18) => `<circle cx="${f1(B.X(p[0]))}" cy="${f1(B.Y(p[1]))}" r="4" class="vi-pt"/>` + tx(B.X(p[0]), B.Y(p[1]) + dy, lab, 'vi-pl');
    g += dot(PI, 'PI', -12) + dot([0, 0], 'TE') + dot(sp[40], 'EC') + dot(circ[40], 'CE') + dot(ET, 'ET') + dot(O, 'O');
    if (r.TE != null) { g += tx(B.X(0), B.Y(0) + 32, absK(r.TE), 'vi-ax') + tx(B.X(ET[0]), B.Y(ET[1]) + 32, absK(r.ET), 'vi-ax'); }
    g += tx(B.X(PI[0] / 2), B.Y(0) - 8, `Te = ${num(r.Te)}`, 'vi-dim');
    g += tx(W / 2, 24, `Δ = ${dms(r.D)} ${z.dir === 'D' ? 'derecha' : 'izquierda'} · Δc = ${dms(r.Dc)}`, 'vi-big');
    g += tx((B.X(sp[40][0]) + B.X(O[0])) / 2 + 6, (B.Y(sp[40][1]) + B.Y(O[1])) / 2, `Rc = ${num(r.Rc)}`, 'vi-dim', 'start');
    g += tx(B.X(sp[20][0]), B.Y(sp[20][1]) - sg * 14, `Le = ${num(r.Le, 2)}`, 'vi-dim');
    return { svg: svgWrap(W, H, g, cls) };
  }
  function ePanel() {
    const z = eModel(), h = ARM.soilUI.h, r = spiral(z);
    let x = `<div class="card"><h3>Curva espiral–circular–espiral <small>clotoides iguales</small></h3>
      ${h.seg('dir', z.dir, [['D', 'Derecha'], ['I', 'Izquierda']])}
      <div class="grid2">${txtField('Deflexión Δ', 'delta', z.delta, 'p. ej. 106')}${numField('Radio circular Rc', 'Rc', z.Rc, 'm')}
      ${numField('Longitud de la espiral Le', 'Le', z.Le, 'm')}${numField('Cuerda unidad c', 'c', z.c, 'm')}
      ${txtField('Abscisa del PI', 'abs', z.abs, 'K2+482.370')}<span></span></div></div>`;
    x += `<div class="card"><h3>Longitud mínima de la espiral <small>opcional</small></h3><div class="grid2">
      ${numField('Velocidad específica V', 'V', z.V, 'km/h')}${numField('Peralte e', 'e', z.e, '%')}
      ${numField('Ancho del carril a', 'a', z.a, 'm')}${numField('Pendiente relativa m', 'm', z.m, '%', 'según V')}</div></div>`;
    if (r.errors.length) return x + msgCard(r.errors, r.incomplete);
    x += `<div class="card"><h3>Elementos</h3><table class="rtbl soil-res">
      <tr><td>Parámetro K = √(Rc·Le)</td><td>${num(r.K)} m</td></tr><tr><td>θe</td><td><b>${dms(r.th)}</b> (${trim(r.thR, 5)} rad)</td></tr><tr><td>Δc = Δ − 2θe</td><td>${dms(r.Dc)}</td></tr>
      <tr><td>Xc / Yc</td><td>${num(r.Xc)} / ${num(r.Yc)} m</td></tr><tr><td>p (disloque) / k</td><td>${num(r.p)} / ${num(r.k)} m</td></tr>
      <tr><td>Tangente Te</td><td><b>${num(r.Te)} m</b></td></tr><tr><td>Externa Ee</td><td>${num(r.Ee)} m</td></tr><tr><td>TL / TC</td><td>${num(r.TL)} / ${num(r.TC)} m</td></tr>
      <tr><td>Gc / Lc circular</td><td>${dms(r.G)} / ${num(r.Lc)} m</td></tr>
      ${r.TE != null ? `<tr><td>TE · EC</td><td><b>${absK(r.TE)}</b> · ${absK(r.EC)}</td></tr><tr><td>CE · ET</td><td>${absK(r.CE)} · <b>${absK(r.ET)}</b></td></tr>` : ''}
      <tr><td>Le mínima / máxima</td><td>${num(r.Lmin, 2)} / ${num(r.Lmax, 2)} m</td></tr></table>
      ${r.warnings.map(w => `<p class="rnote badv">${esc(w)}</p>`).join('')}
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function eChange(t) {
    const z = eModel(), k = t.dataset.k;
    if (!k) return false;
    if (k === 'delta' || k === 'abs') { z[k] = t.value.trim(); return true; }
    const v = readNum(t, 0);
    if (v !== undefined) z[k] = v;
    return true;
  }
  function eClick(act, b) {
    const z = eModel();
    if (act.indexOf('seg:') === 0) { z[act.slice(4)] = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(eBuild); return false; }
    return false;
  }
  function eBuild() {
    const z = eModel(), r = spiral(z);
    const doc = { name: 'Curva con espirales de transición', sub: `Espiral–circular–espiral · Δ = ${ok(r.D) ? dms(r.D) : '—'}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = eFigure(900, 460, 'fig').svg; doc.caption = 'Curva circular con espirales de entrada y salida.';
    const th = trim(r.thR, 6);
    let h = eq('Parámetro:', `K = √(R<sub>c</sub>·L<sub>e</sub>) = √(${num(r.Rc)}·${num(r.Le)}) = <b>${num(r.K)} m</b>`, '');
    h += eq('Deflexión de la espiral:', `θ<sub>e</sub> = L<sub>e</sub>/(2R<sub>c</sub>) = ${num(r.Le)}/(2·${num(r.Rc)}) = ${th} rad = <b>${dms(r.th)}</b>`, '');
    h += eq('Ángulo central circular:', `Δ<sub>c</sub> = Δ − 2θ<sub>e</sub> = ${dms(r.D)} − 2(${dms(r.th)}) = <b>${dms(r.Dc)}</b>`, '');
    h += eq('Coordenadas del EC:', `X<sub>c</sub> = L<sub>e</sub>(1 − θ²/10 + θ⁴/216 − θ⁶/9360) = ${num(r.Le)}(1 − ${th}²/10 + ${th}⁴/216 − ${th}⁶/9360) = <b>${num(r.Xc)} m</b>`, '');
    h += eq('', `Y<sub>c</sub> = L<sub>e</sub>(θ/3 − θ³/42 + θ⁵/1320 − θ⁷/75600) = ${num(r.Le)}(${th}/3 − ${th}³/42 + ${th}⁵/1320 − ${th}⁷/75600) = <b>${num(r.Yc)} m</b>`, '');
    h += eq('Disloque:', `p = Y<sub>c</sub> − R<sub>c</sub>(1 − cos θ<sub>e</sub>) = ${num(r.Yc)} − ${num(r.Rc)}(1 − cos ${dms(r.th)}) = <b>${num(r.p)} m</b>`, '');
    h += eq('Abscisa del PC desplazado:', `k = X<sub>c</sub> − R<sub>c</sub>·sen θ<sub>e</sub> = ${num(r.Xc)} − ${num(r.Rc)}·sen ${dms(r.th)} = <b>${num(r.k)} m</b>`, '');
    h += eq('Tangente:', `T<sub>e</sub> = k + (R<sub>c</sub> + p)·tan(Δ/2) = ${num(r.k)} + (${num(r.Rc)} + ${num(r.p)})·tan(${dms(r.D / 2)}) = <b>${num(r.Te)} m</b>`, '');
    h += eq('Externa:', `E<sub>e</sub> = (R<sub>c</sub> + p)/cos(Δ/2) − R<sub>c</sub> = <b>${num(r.Ee)} m</b>`, '');
    h += eq('Tangentes de la espiral:', `T<sub>L</sub> = X<sub>c</sub> − Y<sub>c</sub>/tan θ<sub>e</sub> = <b>${num(r.TL)} m</b>; T<sub>C</sub> = Y<sub>c</sub>/sen θ<sub>e</sub> = <b>${num(r.TC)} m</b>`, '');
    h += eq('Curva circular:', `G<sub>c</sub> = 2·arcsen(c/2R<sub>c</sub>) = ${dms(r.G)}; L<sub>c</sub> = c·Δ<sub>c</sub>/G<sub>c</sub> = ${trim(r.c, 3)}(${dms(r.Dc)})/${dms(r.G)} = <b>${num(r.Lc)} m</b>`, '');
    doc.steps.push({ title: 'Elementos de la curva', html: h });
    if (r.TE != null) {
      let a = eq('TE =', `PI − T<sub>e</sub> = ${absK(r.PI)} − ${num(r.Te)} = <b>${absK(r.TE)}</b>`, '') + eq('EC =', `TE + L<sub>e</sub> = <b>${absK(r.EC)}</b>`, '') + eq('CE =', `EC + L<sub>c</sub> = <b>${absK(r.CE)}</b>`, '') + eq('ET =', `CE + L<sub>e</sub> = <b>${absK(r.ET)}</b>`, '');
      a += `<h4>Espiral de entrada (desde el TE)</h4><p class="rnote">Para cada estación: l = distancia desde el TE, θ = l²/(2R<sub>c</sub>L<sub>e</sub>), x e y con las mismas series, y la deflexión desde el TE φ = arctan(y/x).</p>`;
      a += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Estación</th><th>Abscisa</th><th>l (m)</th><th>θ</th><th>x (m)</th><th>y (m)</th><th>Deflexión φ</th></tr></thead><tbody>${r.spCart.map(q => `<tr${q.st ? ' class="sum"' : ''}><td>${q.st}</td><td>${absK(q.x)}</td><td>${num(q.l)}</td><td>${dms(q.th)}</td><td>${num(q.X)}</td><td>${num(q.Y)}</td><td>${dms(q.phi)}</td></tr>`).join('')}</tbody></table></div>`;
      if (r.cCart) a += `<h4>Curva circular (desde el EC)</h4>` + carteraHtml(r.cCart);
      a += `<p class="rnote">La espiral de salida se localiza igual desde el ET, en sentido contrario.</p>`;
      doc.steps.push({ title: 'Abscisas y localización', html: a });
    }
    let m = '';
    if (r.Lsm != null) m += eq('Variación de la aceleración centrífuga:', `L<sub>e</sub> ≥ V/(46.656 J)·(V²/R<sub>c</sub> − 127e) = ${trim(r.V, 0)}/(46.656·${trim(r.J, 2)})·(${trim(r.V, 0)}²/${num(r.Rc)} − 127·${trim((z.e || 0) / 100, 3)}) = <b>${num(r.Lsm, 2)} m</b>`, '');
    if (r.Lpe != null) m += eq('Transición del peralte:', `L<sub>e</sub> ≥ a·e/m = ${trim(z.a, 3)}·${trim(z.e, 2)}/${trim(r.mm, 3)} = <b>${num(r.Lpe, 2)} m</b>`, '');
    m += eq('Percepción (disloque 0.25 m):', `L<sub>e</sub> ≥ √(6R<sub>c</sub>) = √(6·${num(r.Rc)}) = <b>${num(r.Lperc, 2)} m</b>`, '');
    m += eq('Estética (θe ≥ 3°):', `L<sub>e</sub> ≥ R<sub>c</sub>/9 = <b>${num(r.Lest, 2)} m</b>`, '');
    m += eq('Longitud mínima:', `el mayor de los anteriores = <b>${num(r.Lmin, 2)} m</b> ${r.Le >= r.Lmin - 1e-6 ? `≤ L<sub>e</sub> = ${num(r.Le, 2)} ✓` : `> L<sub>e</sub> = ${num(r.Le, 2)} ✗`}`, '');
    m += eq('Longitud máxima:', `L<sub>e</sub> ≤ 1.21·R<sub>c</sub> = <b>${num(r.Lmax, 2)} m</b> ${r.Le <= r.Lmax + 1e-6 ? '✓' : '✗'}`, '');
    if (r.Lcmin) m += eq('Curva circular mínima:', `L<sub>c</sub> ≥ 0.556·V = ${num(r.Lcmin, 2)} m ${r.Lc >= r.Lcmin - 1e-6 ? '✓' : '✗'}`, '');
    if (!r.Lsm) m += '<p class="rnote">Con la velocidad específica (y el peralte) se revisan también los criterios dinámico y de transición del peralte.</p>';
    doc.steps.push({ title: 'Longitudes mínima y máxima de la espiral', html: m });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  const reg = (id, key, def, ex, o) => {
    ARM.soilTopics[id] = Object.assign({ reset() { ARM.soil.model.vias[key] = def(); }, examples: ex.map(e => ({ name: e.name, apply() { ARM.soil.model.vias = ARM.soil.model.vias || {}; ARM.soil.model.vias[key] = Object.assign(def(), JSON.parse(JSON.stringify(e.data))); } })) }, o);
  };
  reg('vper', 'per', pDefaults, P_EX, { panel: pPanel, change: pChange, click: pClick, svg: (w, h) => pFigure(w, h, 'soil-canvas') });
  reg('vesp', 'esp', eDefaults, E_EX, { panel: ePanel, change: eChange, click: eClick, svg: (w, h) => eFigure(w, h, 'soil-canvas') });
  ARM.viasPeralte = { peralte, spiral, clot, tab };
})(window.ARM = window.ARM || {});
