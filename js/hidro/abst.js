/* FEYStruc — modo Hidrología: abstracciones y escorrentía.
   Índice φ (con hidrograma observado: flujo base constante, escorrentía directa, profundidad r_d, exceso de lluvia y
   coeficiente de escorrentía), Green-Ampt con lluvia de intensidad variable (encharcamiento intervalo a intervalo) y
   método SCS del número de curva (CN compuesto, condición de humedad AMC, Pe y su distribución en el tiempo). */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  // números de curva (AMC II): uso de la tierra → grupos A, B, C, D
  const CNT = [['Tierra cultivada sin tratamientos de conservación', 72, 81, 88, 91], ['Tierra cultivada con tratamientos de conservación', 62, 71, 78, 81], ['Pastizales en condiciones pobres', 68, 79, 86, 89], ['Pastizales en condiciones óptimas', 39, 61, 74, 80],
    ['Vegas de ríos en condiciones óptimas', 30, 58, 71, 78], ['Bosques con troncos delgados y cubierta pobre', 45, 66, 77, 83], ['Bosques con cubierta buena', 25, 55, 70, 77], ['Áreas abiertas con cubierta de pasto ≥ 75 %', 39, 61, 74, 80], ['Áreas abiertas con cubierta de pasto del 50 al 75 %', 49, 69, 79, 84],
    ['Áreas comerciales (85 % impermeables)', 89, 92, 94, 95], ['Distritos industriales (72 % impermeables)', 81, 88, 91, 93], ['Residencial, lote ≤ 1/8 acre (65 % impermeable)', 77, 85, 90, 92], ['Residencial, lote de 1/4 acre (38 %)', 61, 75, 83, 87], ['Residencial, lote de 1/3 acre (30 %)', 57, 72, 81, 86],
    ['Residencial, lote de 1/2 acre (25 %)', 54, 70, 80, 85], ['Residencial, lote de 1 acre (20 %)', 51, 68, 79, 84], ['Parqueaderos pavimentados, techos, accesos', 98, 98, 98, 98], ['Calles pavimentadas con cunetas y alcantarillado', 98, 98, 98, 98], ['Calles en grava', 76, 85, 89, 91], ['Calles en tierra', 72, 82, 87, 89]];
  const GR = ['A', 'B', 'C', 'D'];
  const defaults = () => ({ u: 'SI', m: 'phi',
    phi: { dt: null, A: null, base: null, rows: [] },
    gav: { dt: null, soil: '', te: null, Se: null, psi: null, K: null, rain: [] },
    scs: { P: null, amc: 'II', cn: null, rows: [], cum: [], dt: null } });
  const model = () => H.model('abst', defaults);
  const r = (t, P, Q) => ({ t, P, Q });
  const scsRows = [['Residencial (30 % impermeable)', 20, 13, 'B'], ['Residencial (30 % impermeable)', 20, 13, 'C'], ['Residencial (65 % impermeable)', 6, 11, 'B'], ['Residencial (65 % impermeable)', 6, 11, 'C'], ['Carreteras pavimentadas con cunetas', 9, 17, 'B'], ['Carreteras pavimentadas con cunetas', 9, 17, 'C'],
    ['Área abierta, buena cubierta de pasto', 4, 7, 'B'], ['Área abierta, buena cubierta de pasto', 4, 7, 'C'], ['Área abierta, cubierta aceptable', 4, 8, 'B'], ['Área abierta, cubierta aceptable', 4, 8, 'C'], ['Parqueaderos, plazas, colegios', 7, 16, 'B'], ['Parqueaderos, plazas, colegios', 7, 16, 'C']]
    .map(([desc, pct, use, g]) => ({ desc: `${desc} · grupo ${g}`, pct, use, g, cn: CNT[use][1 + GR.indexOf(g)] }));
  const EXAMPLES = [
    { name: 'Ejemplo 5.3.1: índice φ e hietograma de exceso, tormenta del 24 al 25 de mayo (7.03 mi², flujo base 400 cfs)', data: { u: 'US', m: 'phi', phi: { dt: 0.5, A: 7.03, base: 400, rows: [
      r('8:30 p.m.', null, 203), r('9:00', 0.15, 246), r('9:30', 0.26, 283), r('10:00', 1.33, 828), r('10:30', 2.20, 2323), r('11:00', 2.08, 5697), r('11:30', 0.20, 9531), r('12:00 a.m.', 0.09, 11025), r('12:30', null, 8234), r('1:00', null, 4321), r('1:30', null, 2246), r('2:00', null, 1802), r('2:30', null, 1230), r('3:00', null, 713), r('3:30', null, 394), r('4:00', null, 354), r('4:30', null, 303)] } } },
    { name: 'Ejemplo 5.4.1: Green-Ampt con lluvia variable cada 10 min en marga arenosa, Se = 40 %', data: { u: 'SI', m: 'gav', gav: { dt: 10, soil: 'Marga arenosa', te: 0.412, Se: 0.4, psi: 11.01, K: 1.09, rain: [0.18, 0.21, 0.26, 0.32, 0.37, 0.43, 0.64, 1.14, 3.18, 1.65, 0.81, 0.52, 0.42, 0.36, 0.28, 0.24, 0.19, 0.17] } } },
    { name: 'Ejemplo 5.5.1: CN compuesto (grupos B y C, uso urbano), lluvia de 5 pulg, AMC II', data: { u: 'US', m: 'scs', scs: { P: 5, amc: 'II', rows: scsRows } } },
    { name: 'Ejemplo 5.5.2: la misma cuenca con condición de humedad AMC III', data: { u: 'US', m: 'scs', scs: { P: 5, amc: 'III', rows: scsRows } } },
    { name: 'Ejemplo 5.5.3: antes de urbanizar, áreas abiertas con cubierta aceptable (CN 69 y 79), lluvia de 5 pulg', data: { u: 'US', m: 'scs', scs: { P: 5, amc: 'II', rows: [{ desc: 'Área abierta, cubierta aceptable · grupo B', pct: 50, use: 8, g: 'B', cn: 69 }, { desc: 'Área abierta, cubierta aceptable · grupo C', pct: 50, use: 8, g: 'C', cn: 79 }] } } },
    { name: 'Ejemplo 5.5.4: abstracciones e hietograma de exceso por el método SCS, CN = 80, lluvia acumulada hora a hora', data: { u: 'US', m: 'scs', scs: { P: null, amc: 'II', cn: 80, rows: [], dt: 1, cum: [0.20, 0.90, 1.27, 2.31, 4.65, 5.29, 5.36] } } },
  ];

  /* ---------- cálculo ---------- */
  function runPhi(z, out) {
    const p = z.phi, rows = p.rows;
    if (!(p.dt > 0) || !(p.A > 0) || !ok(p.base) || rows.length < 2 || rows.some(x => !ok(x.Q))) { out.errors.push('Escribe Δt, el área de la cuenca, el flujo base y el caudal observado de cada instante (la lluvia es la del intervalo que termina en ese instante).'); out.incomplete = true; return out; }
    const drh = rows.map(x => Math.max(0, x.Q - p.base));
    const first = drh.findIndex(v => v > 0), last = drh.length - 1 - [...drh].reverse().findIndex(v => v > 0);
    if (first < 0) { out.errors.push('Ningún caudal supera el flujo base.'); return out; }
    const sumQ = drh.reduce((a, b) => a + b, 0);
    // volumen y profundidad de escorrentía directa
    const US = z.u === 'US', Vd = sumQ * p.dt * 3600, rd = US ? Vd / (p.A * 5280 * 5280) * 12 : Vd / (p.A * 1e6) * 1000;
    const R = rows.map((x, i) => ({ i, t: x.t, P: ok(x.P) ? x.P : 0 })).filter(x => x.P > 0);
    // φ: Σ max(Rm − φΔt, 0) = rd, probando M = 1, 2, … pulsos más grandes
    const sorted = R.slice().sort((a, b) => b.P - a.P), trials = [];
    let phi = null, M = 0;
    for (let m = 1; m <= sorted.length; m++) {
      const top = sorted.slice(0, m), ph = (top.reduce((a, q) => a + q.P, 0) - rd) / (m * p.dt);
      const okv = ph > 0 && top.every(q => q.P >= ph * p.dt - 1e-9) && sorted.slice(m).every(q => q.P <= ph * p.dt + 1e-9);
      trials.push({ m, top, ph, ok: okv });
      if (okv) { phi = ph; M = m; break; }
    }
    if (phi == null) { out.errors.push('No se encontró un índice φ válido: la lluvia es menor que la escorrentía directa.'); return out; }
    const exc = rows.map(x => (ok(x.P) ? Math.max(0, x.P - phi * p.dt) : 0));
    // coeficiente de escorrentía: lluvia caída después del inicio de la escorrentía directa (último instante con DRH = 0)
    const start = Math.max(0, first - 1), Pafter = rows.slice(start + 1).reduce((a, x) => a + (ok(x.P) ? x.P : 0), 0);
    Object.assign(out, { drh, first, last, sumQ, Vd, rd, phi, M, trials, exc, Pafter, C: rd / Pafter, start });
    return out;
  }
  function runGav(z, out) {
    const g = z.gav, rain = g.rain;
    if (!(g.dt > 0) || !(g.psi > 0) || !(g.K > 0) || !(g.te > 0) || !(g.Se >= 0 && g.Se <= 1) || !rain.length || rain.some(v => !ok(v))) { out.errors.push('Escribe Δt, los parámetros de Green-Ampt y la lluvia de cada intervalo.'); out.incomplete = true; return out; }
    const dth = (1 - g.Se) * g.te, sd = g.psi * dth, K = g.K, dt = g.dt / 60, gs = ARM.hidroInfil.gaSolve;
    const fOf = Fv => (Fv > 0 ? K * (sd / Fv + 1) : Infinity);
    const rows = [{ t: 0, inc: null, P: 0, F: 0, f: Infinity, case: '' }];
    let Fv = 0, Pc = 0, tp = null, Fp0 = null;
    rain.forEach((d, n) => {
      const i = d / dt, ft = fOf(Fv);
      let Fn, cs;
      if (ft <= i) { Fn = gs(K, sd, dt, Fv).F; cs = 1; }
      else {
        const Ft = Fv + i * dt;
        if (fOf(Ft) > i) { Fn = Ft; cs = 2; }
        else { const Fp = K * sd / (i - K), dtp = (Fp - Fv) / i; Fn = gs(K, sd, dt - dtp, Fp).F; cs = 3; if (tp == null) { tp = (n * dt + dtp); Fp0 = Fp; } }
      }
      if (cs === 1 && tp == null) { tp = n * dt; Fp0 = Fv; }
      Fn = Math.min(Fn, Pc + d);
      Pc += d; rows[n].i = i; Fv = Fn;
      rows.push({ t: (n + 1) * g.dt, inc: d, P: Pc, F: Fv, f: fOf(Fv), case: cs });
    });
    rows[rows.length - 1].i = null;
    rows.forEach((x, k) => { x.Ecum = Math.max(0, x.P - x.F); x.Einc = k ? Math.max(0, x.Ecum - rows[k - 1].Ecum) : 0; });
    const Ftot = Fv, Ia = Fp0 != null ? Fp0 : Ftot;
    Object.assign(out, { dth, sd, rows, Ptot: Pc, Ftot, Etot: Pc - Ftot, Ia, Fa: Ftot - Ia, tp });
    return out;
  }
  function runScs(z, out) {
    const s = z.scs, US = z.u === 'US';
    let CN2 = null, rowsOk = s.rows.filter(x => ok(x.pct) && ok(x.cn));
    // el CN compuesto se redondea a un decimal, como se hace en la práctica
    if (rowsOk.length) { const tot = rowsOk.reduce((a, x) => a + x.pct, 0); CN2 = Math.round(rowsOk.reduce((a, x) => a + x.pct * x.cn, 0) / tot * 10) / 10; out.comp = { rows: rowsOk, tot }; }
    else if (s.cn > 0) CN2 = s.cn;
    const cum = s.cum.filter(ok), P = s.P > 0 ? s.P : cum.length ? cum[cum.length - 1] : null;
    if (!(CN2 > 0) || !(P > 0)) { out.errors.push('Escribe el número de curva (o la tabla de usos del suelo) y la lluvia total P (o la lluvia acumulada en el tiempo).'); out.incomplete = true; return out; }
    if (CN2 > 100) out.errors.push('CN no puede pasar de 100.');
    const CN = s.amc === 'I' ? Math.round(4.2 * CN2 / (10 - 0.058 * CN2) * 10) / 10 : s.amc === 'III' ? Math.round(23 * CN2 / (10 + 0.13 * CN2) * 10) / 10 : CN2;
    const S = US ? 1000 / CN - 10 : 25400 / CN - 254, Ia = 0.2 * S;
    const Pe = P > Ia ? (P - Ia) ** 2 / (P + 0.8 * S) : 0;
    Object.assign(out, { CN2, CN, S, Ia, P, Pe, C: Pe / P });
    if (cum.length && s.dt > 0) {
      out.series = [{ t: 0, P: 0, Ia: 0, Fa: 0, Pe: 0, inc: 0 }].concat(cum.map((Pc, k) => {
        const ia = Math.min(Pc, Ia), fa = Pc > Ia ? S * (Pc - Ia) / (Pc - Ia + S) : 0, pe = Math.max(0, Pc - ia - fa);
        return { t: (k + 1) * s.dt, P: Pc, Ia: ia, Fa: fa, Pe: pe };
      }));
      out.series.forEach((x, k) => { x.inc = k ? x.Pe - out.series[k - 1].Pe : 0; });
    }
    return out;
  }
  function run() {
    const z = model(), out = { z, errors: [] };
    if (z.m === 'phi') return runPhi(z, out);
    if (z.m === 'gav') return runGav(z, out);
    return runScs(z, out);
  }

  /* ---------- gráficas ---------- */
  const inner = s => s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  function stack(W, Hh, a, b, frac, cls) {
    const h1 = Math.round(Hh * frac);
    return `<svg viewBox="0 0 ${W} ${Hh}" class="${cls || 'fig'} soilfig vifig hyfig" xmlns="http://www.w3.org/2000/svg"><g>${inner(a(W, h1))}</g><g transform="translate(0 ${h1})">${inner(b(W, Hh - h1))}</g></svg>`;
  }
  function figure(W, Hh, cls, R) {
    R = R || run();
    const z = R.z;
    if (R.errors.length) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 1, label: 'Tiempo' }, yL: { lo: 0, hi: 1, label: '' } }, cls).svg, hint: R.errors.join('<br>') };
    if (z.m === 'phi') {
      const p = z.phi, n = p.rows.length, ud = H.unit(z.u, 'depth'), uq = H.unit(z.u, 'Q');
      const top = (w, h) => H.chart(w, h, { x: { lo: 0, hi: (n - 1) * p.dt, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: Math.max(...p.rows.map(x => x.P || 0)) * 1.25, label: `Lluvia (${ud})` },
        bars: p.rows.flatMap((x, i) => (ok(x.P) && i > 0 ? [{ x0: (i - 1) * p.dt, x1: i * p.dt, v: x.P, cls: 'hy-bar', tip: `${x.t}: ${x.P} ${ud}` }, ...(R.exc[i] > 0 ? [{ x0: (i - 1) * p.dt, x1: i * p.dt, v: R.exc[i], cls: 'hy-bar exc', tip: `exceso ${num(R.exc[i], 2)}` }] : [])] : [])),
        lines: [{ pts: [[0, R.phi * p.dt], [(n - 1) * p.dt, R.phi * p.dt]], cls: 'hy-phi' }], legend: [['hy-bar', 'Lluvia observada'], ['hy-bar exc', 'Exceso de lluvia'], ['hy-phi-l', `φΔt = ${num(R.phi * p.dt, 2)} ${ud}`]] }).svg;
      const bot = (w, h) => H.chart(w, h, { x: { lo: 0, hi: (n - 1) * p.dt, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: Math.max(...p.rows.map(x => x.Q)) * 1.1, label: `Caudal (${uq})` },
        lines: [{ pts: p.rows.map((x, i) => [i * p.dt, x.Q]), cls: 'hy-line', dots: true }, { pts: [[0, p.base], [(n - 1) * p.dt, p.base]], cls: 'hy-base' }, { pts: p.rows.map((x, i) => [i * p.dt, R.drh[i]]), cls: 'hy-cum' }],
        legend: [['hy-line-l', 'Caudal observado'], ['hy-base-l', 'Flujo base'], ['hy-cum-l', 'Escorrentía directa']] }).svg;
      return { svg: stack(W, Hh, top, bot, 0.38, cls) };
    }
    if (z.m === 'gav') {
      const rows = R.rows, uh = H.unit(z.u, 'head'), ur = H.unit(z.u, 'cond'), T = rows[rows.length - 1].t;
      const imax = Math.max(...rows.filter(x => ok(x.i)).map(x => x.i));
      const top = (w, h) => H.chart(w, h, { x: { lo: 0, hi: T, label: 'Tiempo (min)', exact: true }, yL: { lo: 0, hi: imax * 1.15, label: `Intensidad y tasa (${ur})` },
        bars: rows.slice(0, -1).map((x, k) => ({ x0: x.t, x1: rows[k + 1].t, v: x.i, cls: rows[k + 1].case === 1 || rows[k + 1].case === 3 ? 'hy-bar exc' : 'hy-bar', tip: `${x.t}–${rows[k + 1].t} min: i = ${num(x.i, 2)}` })),
        lines: [{ pts: rows.filter(x => isFinite(x.f) && x.t > 0).map(x => [x.t, Math.min(x.f, imax * 1.15)]), cls: 'hy-pot', dots: true }], legend: [['hy-bar', 'Lluvia sin encharcamiento'], ['hy-bar exc', 'Con encharcamiento'], ['hy-pot-l', 'Infiltración potencial f']] }).svg;
      const bot = (w, h) => H.chart(w, h, { x: { lo: 0, hi: T, label: 'Tiempo (min)', exact: true }, yL: { lo: 0, hi: R.Ptot * 1.08, label: `Acumulado (${uh})` },
        lines: [{ pts: rows.map(x => [x.t, x.P]), cls: 'hy-line', dots: true }, { pts: rows.map(x => [x.t, x.F]), cls: 'hy-cum', dots: true }, { pts: rows.map(x => [x.t, x.Ecum]), cls: 'hy-exc' }],
        legend: [['hy-line-l', `Lluvia ${num(R.Ptot, 2)}`], ['hy-cum-l', `Infiltración ${num(R.Ftot, 2)}`], ['hy-exc-l', `Exceso ${num(R.Etot, 2)}`]] }).svg;
      return { svg: stack(W, Hh, top, bot, 0.5, cls) };
    }
    // SCS
    const ud = H.unit(z.u, 'depth');
    if (R.series) {
      const sr = R.series, T = sr[sr.length - 1].t;
      return { svg: H.chart(W, Hh, { x: { lo: 0, hi: T, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: R.P * 1.1, label: `Lluvia acumulada (${ud})` }, yR: { lo: 0, hi: Math.max(...sr.map(x => x.inc)) * 1.3 || 1, label: `Exceso por intervalo (${ud})` },
        bars: sr.slice(1).map((x, k) => ({ x0: sr[k].t, x1: x.t, v: x.inc * (R.P * 1.1) / (Math.max(...sr.map(q => q.inc)) * 1.3 || 1), cls: 'hy-bar exc', tip: `exceso ${num(x.inc, 2)} ${ud}` })),
        lines: [{ pts: sr.map(x => [x.t, x.P]), cls: 'hy-line', dots: true }, { pts: sr.map(x => [x.t, x.Ia + x.Fa]), cls: 'hy-cum', dots: true }, { pts: sr.map(x => [x.t, x.Pe]), cls: 'hy-exc', dots: true }],
        legend: [['hy-line-l', 'Lluvia P'], ['hy-cum-l', 'Abstracciones Ia + Fa'], ['hy-exc-l', 'Exceso Pe'], ['hy-bar exc', 'Hietograma de exceso']] }, cls).svg };
    }
    // curvas Pe(P) para varios CN, con la del problema resaltada
    const Pm = Math.max(R.P * 1.6, z.u === 'US' ? 6 : 150), US = z.u === 'US';
    const curve = cn => { const S = US ? 1000 / cn - 10 : 25400 / cn - 254, pts = []; for (let k = 0; k <= 60; k++) { const P = Pm * k / 60; pts.push([P, P > 0.2 * S ? (P - 0.2 * S) ** 2 / (P + 0.8 * S) : 0]); } return pts; };
    const lines = [40, 50, 60, 70, 80, 90, 95].map(cn => ({ pts: curve(cn), cls: 'hy-grid2' }));
    lines.push({ pts: curve(R.CN), cls: 'hy-cum' });
    return { svg: H.chart(W, Hh, { title: `Escorrentía directa SCS: CN = ${num(R.CN, 1)}`, x: { lo: 0, hi: Pm, label: `Lluvia acumulada P (${ud})` }, yL: { lo: 0, hi: Pm, label: `Escorrentía directa Pe (${ud})` }, lines, marks: [{ x: R.P, y: R.Pe, t: `Pe = ${num(R.Pe, 2)} ${ud}` }] }, cls).svg };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), h = ARM.soilUI.h;
    let x = H.sysSeg(z.u) + h.seg('am', z.m, [['phi', 'Índice φ'], ['gav', 'Green-Ampt (lluvia variable)'], ['scs', 'Número de curva SCS']]);
    const ud = H.unit(z.u, 'depth'), uq = H.unit(z.u, 'Q'), ua = H.unit(z.u, 'area'), uh = H.unit(z.u, 'head'), ur = H.unit(z.u, 'cond');
    if (z.m === 'phi') {
      const p = z.phi;
      x += `<div class="card"><h3>Lluvia y caudal observados</h3><div class="grid2">${numField('Intervalo Δt', 'phi.dt', p.dt, 'h')}${numField('Área de la cuenca', 'phi.A', p.A, ua)}${numField('Flujo base (constante)', 'phi.base', p.base, uq)}<span></span></div>
        ${H.table('phi', p.rows, [{ k: 't', label: 'Tiempo', txt: true, w: 76 }, { k: 'P', label: `Lluvia (${ud})`, w: 62 }, { k: 'Q', label: `Caudal (${uq})`, w: 70 }], { addLabel: 'Agregar instante' })}
        <p class="rnote">La lluvia de cada fila es la caída en el intervalo Δt que termina en ese instante; el caudal es el leído en ese instante.</p></div>`;
    } else if (z.m === 'gav') {
      const g = z.gav, SO = ARM.hidroInfil.SOILS;
      x += `<div class="card"><h3>Suelo y lluvia</h3><label class="field"><span>Clase de suelo</span><select data-k="gsoil"><option value="">— escribir los parámetros —</option>${SO.map(s => `<option${g.soil === s[0] ? ' selected' : ''}>${s[0]}</option>`).join('')}</select></label>
        <div class="grid2">${numField('Porosidad efectiva θe', 'gav.te', g.te, '')}${numField('Saturación efectiva inicial Se', 'gav.Se', g.Se, '0 a 1')}${numField('Cabeza de succión ψ', 'gav.psi', g.psi, uh)}${numField('Conductividad K', 'gav.K', g.K, ur)}${numField('Intervalo Δt', 'gav.dt', g.dt, 'min')}<span></span></div>
        ${H.table('rain', g.rain.map(v => ({ v })), [{ k: 'v', label: `Lluvia del intervalo (${uh})`, w: 90 }], { idx: true, addLabel: 'Agregar intervalo' })}</div>`;
    } else {
      const s = z.scs;
      x += `<div class="card"><h3>Número de curva</h3>${h.seg('amc', s.amc, [['I', 'AMC I (seca)'], ['II', 'AMC II (normal)'], ['III', 'AMC III (húmeda)']])}
        <div class="grid2">${numField('CN (si no hay tabla de usos)', 'scs.cn', s.cn, 'AMC II')}${numField('Lluvia total P', 'scs.P', s.P, ud)}</div>
        <h4 class="nf-h">CN compuesto por uso del suelo</h4>
        <div class="tblwrap"><table class="rtbl hy-in"><thead><tr><th>Uso de la tierra</th><th>Grupo</th><th>% del área</th><th>CN</th><th></th></tr></thead><tbody>${s.rows.map((q, i) => `<tr><td><select data-scsr="${i}" data-f="use"><option value="">— otro —</option>${CNT.map((c, j) => `<option value="${j}"${q.use === j ? ' selected' : ''}>${c[0]}</option>`).join('')}</select></td><td><select data-scsr="${i}" data-f="g">${GR.map(g => `<option${q.g === g ? ' selected' : ''}>${g}</option>`).join('')}</select></td><td><input type="text" inputmode="decimal" data-scsr="${i}" data-f="pct" value="${ok(q.pct) ? q.pct : ''}" style="width:56px"></td><td><input type="text" inputmode="decimal" data-scsr="${i}" data-f="cn" value="${ok(q.cn) ? q.cn : ''}" style="width:48px"></td><td><button class="tbtn icon sm" data-act="scsdel" data-i="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>
        <button class="btn block sm" data-act="scsadd">+ Agregar uso del suelo</button>
        <p class="rnote">Grupos de suelo: A arena profunda; B marga arenosa; C margas arcillosas y suelos con mucha arcilla; D arcillas expansivas. El CN se toma de la tabla al elegir el uso y el grupo.</p>
        <h4 class="nf-h">Distribución en el tiempo <small>(opcional)</small></h4><div class="grid2">${numField('Intervalo Δt', 'scs.dt', s.dt, 'h')}<span></span></div>
        ${H.table('cum', s.cum.map(v => ({ v })), [{ k: 'v', label: `Lluvia acumulada (${ud})`, w: 90 }], { idx: true, addLabel: 'Agregar instante' })}</div>`;
    }
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    x += '<div class="card"><h3>Resultados</h3>';
    if (z.m === 'phi') x += `<p class="rvals">Escorrentía directa r<sub>d</sub> = <b>${num(R.rd, 2)} ${ud}</b> · φ = <b>${num(R.phi, 2)} ${ud}/h</b> (φΔt = ${num(R.phi * z.phi.dt, 2)} ${ud}) · M = ${R.M} pulsos</p><p class="rvals">Coeficiente de escorrentía C = r<sub>d</sub>/P = ${num(R.rd, 2)}/${num(R.Pafter, 2)} = <b>${num(R.C, 2)}</b></p>`;
    if (z.m === 'gav') x += `<p class="rvals">Lluvia ${num(R.Ptot, 2)} ${uh} = abstracción inicial ${num(R.Ia, 2)} + continuada ${num(R.Fa, 2)} + exceso <b>${num(R.Etot, 2)} ${uh}</b></p><p class="rvals">Δθ = ${num(R.dth, 3)} · ψΔθ = ${num(R.sd, 2)} ${uh}${R.tp != null ? ` · encharcamiento desde ${num(R.tp * 60, 1)} min` : ' · no hay encharcamiento'}</p>`;
    if (z.m === 'scs') x += `<p class="rvals">${R.comp ? `CN compuesto = <b>${num(R.CN2, 1)}</b>` : `CN = ${num(R.CN2, 1)}`}${z.scs.amc !== 'II' ? ` → AMC ${z.scs.amc}: CN = <b>${num(R.CN, 1)}</b>` : ''}</p><p class="rvals">S = ${num(R.S, 2)} ${ud} · I<sub>a</sub> = ${num(R.Ia, 2)} ${ud} · P<sub>e</sub> = <b>${num(R.Pe, 2)} ${ud}</b> (${num(R.C * 100, 1)} % de la lluvia)</p>`;
    x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (t.dataset.ht === 'phi') return H.tableChange(t, () => z.phi.rows, ['t']);
    if (t.dataset.ht === 'rain' || t.dataset.ht === 'cum') { const arr = t.dataset.ht === 'rain' ? z.gav.rain : z.scs.cum, v = H.readNum(t); if (v !== undefined) arr[+t.dataset.hr] = v; return true; }
    if (t.dataset.scsr != null) {
      const q = z.scs.rows[+t.dataset.scsr], f = t.dataset.f;
      if (f === 'use') { q.use = t.value === '' ? null : +t.value; if (q.use != null) { q.cn = CNT[q.use][1 + GR.indexOf(q.g || 'B')]; q.desc = CNT[q.use][0]; } }
      else if (f === 'g') { q.g = t.value; if (q.use != null) q.cn = CNT[q.use][1 + GR.indexOf(q.g)]; }
      else { const v = H.readNum(t, 0); if (v !== undefined) { q[f] = v; if (f === 'cn') q.use = null; } }
      return true;
    }
    if (k === 'gsoil') { const g = z.gav, s = ARM.hidroInfil.SOILS.find(q => q[0] === t.value); g.soil = t.value; if (s) { g.te = s[2]; g.psi = Math.round(s[3] * H.conv('head', 'SI', z.u) * 1e4) / 1e4; g.K = Math.round(s[4] * H.conv('cond', 'SI', z.u) * 1e4) / 1e4; } return true; }
    if (k && k.includes('.')) { const [g, f] = k.split('.'); const v = H.readNum(t); if (v !== undefined) { z[g][f] = v; if (g === 'gav' && ['te', 'psi', 'K'].includes(f)) z.gav.soil = ''; } return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') {
      const to = b.dataset.segv;
      if (to !== z.u) {
        z.phi.rows.forEach(q => H.convObj(q, { P: 'depth', Q: 'Q' }, z.u, to)); H.convObj(z.phi, { A: 'area', base: 'Q' }, z.u, to);
        H.convObj(z.gav, { psi: 'head', K: 'cond' }, z.u, to); z.gav.rain = z.gav.rain.map(v => (ok(v) ? Math.round(v * H.conv('head', z.u, to) * 1e6) / 1e6 : v));
        H.convObj(z.scs, { P: 'depth' }, z.u, to); z.scs.cum = z.scs.cum.map(v => (ok(v) ? Math.round(v * H.conv('depth', z.u, to) * 1e6) / 1e6 : v));
        z.u = to;
      }
      return true;
    }
    if (act === 'seg:am') { z.m = b.dataset.segv; return true; }
    if (act === 'seg:amc') { z.scs.amc = b.dataset.segv; return true; }
    if (act === 'hadd') { const t = b.dataset.ht; if (t === 'phi') z.phi.rows.push({ t: '', P: null, Q: null }); else if (t === 'rain') z.gav.rain.push(null); else if (t === 'cum') z.scs.cum.push(null); return true; }
    if (act === 'hdel') { const t = b.dataset.ht, i = +b.dataset.hr; if (t === 'phi') z.phi.rows.splice(i, 1); else if (t === 'rain') z.gav.rain.splice(i, 1); else if (t === 'cum') z.scs.cum.splice(i, 1); return true; }
    if (act === 'scsadd') { z.scs.rows.push({ desc: '', pct: null, use: null, g: 'B', cn: null }); return true; }
    if (act === 'scsdel') { z.scs.rows.splice(+b.dataset.i, 1); return true; }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, ud = H.unit(z.u, 'depth'), uq = H.unit(z.u, 'Q'), uh = H.unit(z.u, 'head'), ur = H.unit(z.u, 'cond'), ua = H.unit(z.u, 'area');
    const doc = { name: 'Abstracciones y escorrentía', sub: { phi: 'Índice φ', gav: 'Green-Ampt con lluvia variable', scs: 'Método SCS del número de curva' }[z.m], steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(860, 460, 'fig', R).svg;
    if (z.m === 'phi') {
      const p = z.phi, US = z.u === 'US';
      doc.caption = 'Arriba: lluvia observada, exceso y φΔt. Abajo: caudal observado, flujo base y escorrentía directa.';
      doc.steps.push({ title: 'Hidrograma de escorrentía directa', html: `<p>Escorrentía directa = caudal observado − flujo base (${trim(p.base, 3)} ${uq}).</p><div class="tblwrap"><table class="rtbl"><thead><tr><th>Tiempo</th><th>Lluvia (${ud})</th><th>Caudal (${uq})</th><th>Escorrentía directa (${uq})</th><th>Exceso (${ud})</th></tr></thead><tbody>${p.rows.map((q, i) => `<tr><td>${esc(q.t)}</td><td>${ok(q.P) ? trim(q.P, 3) : ''}</td><td>${trim(q.Q, 3)}</td><td>${R.drh[i] ? num(R.drh[i], 0) : ''}</td><td>${R.exc[i] > 0 ? num(R.exc[i], 2) : ''}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td></td><td>${num(R.sumQ, 0)}</td><td>${num(R.exc.reduce((a, b) => a + b, 0), 2)}</td></tr></tbody></table></div>` +
        F.eqLine('V<sub>d</sub> =', `ΣQ·Δt = ${num(R.sumQ, 0)} × ${trim(p.dt, 3)} h × 3600 s/h = <b>${R.Vd.toExponential(3)} ${US ? 'pie³' : 'm³'}</b>`, '') +
        F.eqLine('r<sub>d</sub> =', `V<sub>d</sub> / A = ${R.Vd.toExponential(3)} / (${trim(p.A, 3)} × ${US ? '5280² pie²' : '10⁶ m²'}) = <b>${num(R.rd, 2)} ${ud}</b>`, '') });
      let hh = `<p>Se busca φ tal que Σ(R<sub>m</sub> − φΔt) = r<sub>d</sub> sobre los M pulsos de lluvia que producen escorrentía, probando M = 1, 2, …</p>`;
      R.trials.forEach(tr => { hh += F.eqLine(`M = ${tr.m}:`, `${num(R.rd, 2)} = (${tr.top.map(q => trim(q.P, 3)).join(' + ')}) − φ × ${tr.m} × ${trim(p.dt, 3)} → φ = <b>${num(tr.ph, 2)} ${ud}/h</b> ${tr.ok ? '✓ (φΔt = ' + num(tr.ph * p.dt, 2) + ' es menor que los pulsos usados y mayor que los demás)' : tr.ph <= 0 ? '✗ imposible' : '✗ no concuerda con los pulsos'}`, ''); });
      hh += F.eqLine('C =', `r<sub>d</sub> / P = ${num(R.rd, 2)} / ${num(R.Pafter, 2)} = <b>${num(R.C, 2)}</b> (lluvia caída desde el inicio de la escorrentía directa)`, '');
      doc.steps.push({ title: 'Índice φ y coeficiente de escorrentía', html: hh });
    } else if (z.m === 'gav') {
      const g = z.gav;
      doc.caption = 'Arriba: intensidad de lluvia e infiltración potencial (encharcamiento en naranja). Abajo: lluvia, infiltración y exceso acumulados.';
      doc.steps.push({ title: 'Parámetros', html: F.eqLine('Δθ =', `(1 − Se)θe = (1 − ${trim(g.Se, 3)})(${trim(g.te, 3)}) = ${num(R.dth, 3)}`, '') + F.eqLine('ψΔθ =', `${trim(g.psi, 3)} × ${num(R.dth, 3)} = <b>${num(R.sd, 2)} ${uh}</b>`, '') +
        `<p>En cada intervalo: 1) si f<sub>t</sub> ≤ i hay encharcamiento todo el intervalo y F<sub>t+Δt</sub> sale de la ecuación de Green-Ampt; 2) si no, se prueba F′ = F<sub>t</sub> + iΔt: si f(F′) > i no hay encharcamiento; 3) si f(F′) ≤ i el encharcamiento empieza dentro del intervalo con F<sub>p</sub> = Kψ∆θ/(i − K).</p>` });
      doc.steps.push({ title: 'Infiltración y exceso intervalo a intervalo', html: `<div class="tblwrap"><table class="rtbl"><thead><tr><th>t (min)</th><th>Lluvia (${uh})</th><th>Acumulada</th><th>i (${ur})</th><th>f (${ur})</th><th>F (${uh})</th><th>Exceso acum.</th><th>Exceso</th><th>Caso</th></tr></thead><tbody>${R.rows.map(q => `<tr><td>${trim(q.t, 2)}</td><td>${q.inc != null ? num(q.inc, 2) : ''}</td><td>${num(q.P, 2)}</td><td>${q.i != null ? num(q.i, 2) : ''}</td><td>${isFinite(q.f) ? num(q.f, 2) : ''}</td><td>${num(q.F, 2)}</td><td>${q.Ecum > 0 ? num(q.Ecum, 2) : ''}</td><td>${q.Einc > 0 ? num(q.Einc, 2) : ''}</td><td>${q.case || ''}</td></tr>`).join('')}</tbody></table></div>` +
        `<p>Lluvia total ${num(R.Ptot, 2)} ${uh} = abstracción inicial ${num(R.Ia, 2)} + abstracción continuada ${num(R.Fa, 2)} + exceso <b>${num(R.Etot, 2)} ${uh}</b>.</p>` });
    } else {
      const s = z.scs, US = z.u === 'US';
      doc.caption = R.series ? 'Lluvia acumulada, abstracciones, exceso acumulado e hietograma de exceso.' : 'Curvas de escorrentía SCS para varios CN; la del problema resaltada.';
      let hh = '';
      if (R.comp) hh += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Uso del suelo</th><th>% del área</th><th>CN</th><th>% × CN</th></tr></thead><tbody>${R.comp.rows.map(q => `<tr><td>${esc(q.desc || '')}</td><td>${trim(q.pct, 3)}</td><td>${trim(q.cn, 2)}</td><td>${num(q.pct * q.cn, 0)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td>${trim(R.comp.tot, 3)}</td><td></td><td>${num(R.comp.rows.reduce((a, q) => a + q.pct * q.cn, 0), 0)}</td></tr></tbody></table></div>` + F.eqLine('CN =', `Σ(%·CN) / Σ% = ${num(R.comp.rows.reduce((a, q) => a + q.pct * q.cn, 0), 0)} / ${trim(R.comp.tot, 3)} = <b>${num(R.CN2, 1)}</b>`, '');
      if (s.amc === 'III') hh += F.eqLine('CN(III) =', `23·CN(II) / (10 + 0.13·CN(II)) = 23 × ${num(R.CN2, 1)} / (10 + 0.13 × ${num(R.CN2, 1)}) = <b>${num(R.CN, 1)}</b>`, '');
      if (s.amc === 'I') hh += F.eqLine('CN(I) =', `4.2·CN(II) / (10 − 0.058·CN(II)) = 4.2 × ${num(R.CN2, 1)} / (10 − 0.058 × ${num(R.CN2, 1)}) = <b>${num(R.CN, 1)}</b>`, '');
      hh += F.eqLine('S =', `${US ? '1000/CN − 10' : '25400/CN − 254'} = ${US ? '1000' : '25400'}/${num(R.CN, 1)} − ${US ? '10' : '254'} = <b>${num(R.S, 2)} ${ud}</b>`, '') + F.eqLine('I<sub>a</sub> =', `0.2·S = <b>${num(R.Ia, 2)} ${ud}</b>`, '') +
        F.eqLine('P<sub>e</sub> =', `(P − 0.2S)² / (P + 0.8S) = (${trim(R.P, 3)} − 0.2 × ${num(R.S, 2)})² / (${trim(R.P, 3)} + 0.8 × ${num(R.S, 2)}) = <b>${num(R.Pe, 2)} ${ud}</b>`, '');
      doc.steps.push({ title: 'Escorrentía directa', html: hh });
      if (R.series) doc.steps.push({ title: 'Distribución en el tiempo', html: `<p>La abstracción inicial absorbe toda la lluvia hasta P = I<sub>a</sub> = ${num(R.Ia, 2)} ${ud}; después F<sub>a</sub> = S(P − I<sub>a</sub>)/(P − I<sub>a</sub> + S) y P<sub>e</sub> = P − I<sub>a</sub> − F<sub>a</sub>.</p><div class="tblwrap"><table class="rtbl"><thead><tr><th>t (h)</th><th>P acumulada</th><th>I<sub>a</sub></th><th>F<sub>a</sub></th><th>P<sub>e</sub> acumulado</th><th>Hietograma de exceso</th></tr></thead><tbody>${R.series.map(q => `<tr><td>${trim(q.t, 3)}</td><td>${num(q.P, 2)}</td><td>${num(q.Ia, 2)}</td><td>${num(q.Fa, 2)}</td><td>${num(q.Pe, 2)}</td><td>${q.inc > 0 ? num(q.inc, 2) : ''}</td></tr>`).join('')}</tbody></table></div>` });
    }
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.habst = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.abst = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; const d = defaults(), e = JSON.parse(JSON.stringify(ex.data)); Object.keys(e).forEach(k => { d[k] = typeof e[k] === 'object' && !Array.isArray(e[k]) && e[k] ? Object.assign(d[k], e[k]) : e[k]; }); ARM.soil.model.hidro.abst = d; } })),
  };
  ARM.hidroAbst = { run, CNT };
})(window.ARM = window.ARM || {});
