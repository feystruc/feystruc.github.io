/* FEYStruc — modo Hidrología: hidrograma unitario.
   Convolución discreta Q_n = Σ P_m·U_(n−m+1) (+ flujo base), deducción del hidrograma unitario a partir de un exceso de
   lluvia y un hidrograma de escorrentía directa, hidrogramas sintéticos de Snyder (coeficientes Ct y Cp o hidrograma
   requerido) y SCS (triangular y adimensional), y curva S para cambiar la duración. */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  const DIM = [[0, 0], [0.1, 0.03], [0.2, 0.1], [0.3, 0.19], [0.4, 0.31], [0.5, 0.47], [0.6, 0.66], [0.7, 0.82], [0.8, 0.93], [0.9, 0.99], [1, 1], [1.1, 0.99], [1.2, 0.93], [1.3, 0.86], [1.4, 0.78], [1.5, 0.68], [1.6, 0.56], [1.7, 0.46], [1.8, 0.39], [1.9, 0.33], [2, 0.28], [2.2, 0.207], [2.4, 0.147], [2.6, 0.107], [2.8, 0.077], [3, 0.055], [3.2, 0.04], [3.4, 0.029], [3.6, 0.021], [3.8, 0.015], [4, 0.011], [4.5, 0.005], [5, 0]];
  const defaults = () => ({ u: 'SI', m: 'conv',
    conv: { dt: null, uh: [], exc: [], base: null, A: null },
    deduc: { dt: null, exc: [], drh: [], A: null },
    snyder: { mode: 'uh', L: null, Lc: null, A: null, Ct: null, Cp: null, tR: null, tpR: null, QpR: null },
    scs: { A: null, Tc: null, tr: null },
    scurve: { dt: null, uh: [], dt2: null } });
  const model = () => H.model('hu', defaults);
  const UH741 = [404, 1079, 2343, 2506, 1460, 453, 381, 274, 173];
  const EXAMPLES = [
    { name: 'Ejemplo 7.4.1: deducción del hidrograma unitario de media hora (exceso y escorrentía directa del ejemplo 5.3.1)', data: { u: 'US', m: 'deduc', deduc: { dt: 0.5, A: 7.03, exc: [1.06, 1.93, 1.81], drh: [428, 1923, 5297, 9131, 10625, 7834, 3921, 1846, 1402, 830, 313] } } },
    { name: 'Ejemplo 7.5.1: convolución con 2, 3 y 1 pulg de exceso cada media hora, flujo base de 500 cfs', data: { u: 'US', m: 'conv', conv: { dt: 0.5, A: 7.03, base: 500, uh: UH741.slice(), exc: [2, 3, 1] } } },
    { name: 'Ejemplo 7.7.1: coeficientes de Snyder Ct y Cp de una cuenca instrumentada (3 500 km²)', data: { u: 'SI', m: 'snyder', snyder: { mode: 'coef', L: 150, Lc: 75, A: 3500, tR: 12, tpR: 34, QpR: 157.5 } } },
    { name: 'Ejemplo 7.7.2: hidrograma unitario sintético de Snyder de 6 h (2 500 km², Ct = 2.64, Cp = 0.56)', data: { u: 'SI', m: 'snyder', snyder: { mode: 'uh', L: 100, Lc: 50, A: 2500, Ct: 2.64, Cp: 0.56, tR: 6 } } },
    { name: 'Ejemplo 7.7.3: hidrograma unitario SCS de 10 min (3.0 km², Tc = 1.25 h)', data: { u: 'SI', m: 'scs', scs: { A: 3, Tc: 1.25, tr: 10 / 60 } } },
    { name: 'Ejemplo 7.8.1: curva S y hidrograma unitario de 1.5 h a partir del de 0.5 h', data: { u: 'US', m: 'scurve', scurve: { dt: 0.5, uh: UH741.slice(), dt2: 1.5 } } },
  ];

  /* ---------- cálculo ---------- */
  const depthOf = (Q, dt, A, US) => (US ? Q.reduce((a, b) => a + b, 0) * dt * 3600 / (A * 5280 * 5280) * 12 : Q.reduce((a, b) => a + b, 0) * dt * 3600 / (A * 1e6) * 100);
  function run() {
    const z = model(), out = { z, errors: [] }, US = z.u === 'US';
    if (z.m === 'conv') {
      const c = z.conv, U = c.uh.filter(ok), P = c.exc.filter(ok);
      if (!(c.dt > 0) || !U.length || !P.length) { out.errors.push('Escribe Δt, las ordenadas del hidrograma unitario y el exceso de lluvia de cada intervalo.'); out.incomplete = true; return out; }
      const N = U.length + P.length - 1, Q = [], terms = [];
      for (let n = 1; n <= N; n++) { let s = 0; const tt = []; for (let m = 1; m <= Math.min(n, P.length); m++) { const j = n - m + 1; if (j <= U.length) { s += P[m - 1] * U[j - 1]; tt.push([m, j]); } } Q.push(s); terms.push(tt); }
      Object.assign(out, { U, P, Q, terms, N, Qt: Q.map(q => q + (ok(c.base) ? c.base : 0)), rd: c.A > 0 ? depthOf(Q, c.dt, c.A, US) : null, Ptot: P.reduce((a, b) => a + b, 0) });
      return out;
    }
    if (z.m === 'deduc') {
      const d = z.deduc, P = d.exc.filter(ok), Q = d.drh.filter(ok), M = P.length, N = Q.length;
      if (!(d.dt > 0) || !M || N < M) { out.errors.push('Escribe Δt, el exceso de lluvia (M pulsos) y la escorrentía directa (N ≥ M ordenadas).'); out.incomplete = true; return out; }
      const n = N - M + 1, U = [];
      // cada ordenada se redondea (como en el cálculo a mano) antes de usarla en la siguiente
      const rnd = v => (Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 1 ? Math.round(v * 100) / 100 : Math.round(v * 1e4) / 1e4);
      for (let k = 1; k <= n; k++) { let s = Q[k - 1]; for (let m = 2; m <= Math.min(k, M); m++) s -= P[m - 1] * U[k - m]; U.push(rnd(s / P[0])); }
      Object.assign(out, { P, Q, M, N, n, U, depth: d.A > 0 ? depthOf(U, d.dt, d.A, US) : null });
      return out;
    }
    if (z.m === 'scurve') {
      const s = z.scurve, U = s.uh.filter(ok);
      if (!(s.dt > 0) || !(s.dt2 > 0) || !U.length) { out.errors.push('Escribe Δt del hidrograma unitario conocido, sus ordenadas y la nueva duración Δt′.'); out.incomplete = true; return out; }
      const n = U.length, steps = n + Math.ceil(s.dt2 / s.dt) + 1, g = [0];
      for (let k = 1; k <= steps; k++) { let sum = 0; for (let j = Math.max(0, k - n); j < k; j++) sum += U[k - 1 - j]; g.push(s.dt * sum); }
      const gAt = t => { if (t <= 0) return 0; const x = t / s.dt, k = Math.floor(x), fr = x - k; return k >= g.length - 1 ? g[g.length - 1] : g[k] + fr * (g[k + 1] - g[k]); };
      const ts = []; for (let k = 0; k <= steps; k++) ts.push(k * s.dt);
      const h2 = ts.map(t => (gAt(t) - gAt(t - s.dt2)) / s.dt2);
      Object.assign(out, { U, g, ts, gl: ts.map(t => gAt(t - s.dt2)), h2, gAt });
      return out;
    }
    if (z.m === 'scs') {
      const s = z.scs;
      if (!(s.A > 0) || !(s.Tc > 0) || !(s.tr > 0)) { out.errors.push('Escribe el área, el tiempo de concentración Tc y la duración tr del exceso de lluvia.'); out.incomplete = true; return out; }
      const C = US ? 483.4 : 2.08, tp = 0.6 * s.Tc, Tp = s.tr / 2 + tp, qp = C * s.A / Tp, tb = 2.67 * Tp;
      Object.assign(out, { C, tp, Tp, qp, tb, dim: DIM.map(([a, b]) => [a * Tp, b * qp]) });
      return out;
    }
    // Snyder
    const s = z.snyder, C1 = US ? 1.0 : 0.75, C2 = US ? 640 : 2.75, C3 = US ? 1290 : 5.56, C75 = US ? 440 : 1.22, C50 = US ? 770 : 2.14;
    Object.assign(out, { C1, C2, C3, C75, C50 });
    if (!(s.L > 0) || !(s.Lc > 0) || !(s.A > 0) || !(s.tR > 0)) { out.errors.push('Escribe L, Lc, el área y la duración tR.'); out.incomplete = true; return out; }
    if (s.mode === 'coef') {
      if (!(s.tpR > 0) || !(s.QpR > 0)) { out.errors.push('Escribe el retardo tpR y el caudal pico del hidrograma unitario deducido.'); out.incomplete = true; return out; }
      let tp, tr, std = Math.abs(s.tpR - 5.5 * s.tR) / s.tpR < 0.05;
      if (std) { tp = s.tpR; tr = s.tR; } else { tp = (s.tpR - s.tR / 4) / (1 - 1 / 22); tr = tp / 5.5; }
      const Ct = tp / (C1 * Math.pow(s.L * s.Lc, 0.3)), qpR = s.QpR / s.A, Cp = qpR * s.tpR / C2;
      Object.assign(out, { tp, tr, std, Ct, qpR, Cp });
      return out;
    }
    if (!(s.Ct > 0) || !(s.Cp > 0)) { out.errors.push('Escribe los coeficientes Ct y Cp.'); out.incomplete = true; return out; }
    const tp = C1 * s.Ct * Math.pow(s.L * s.Lc, 0.3), tr = tp / 5.5, tpR = tp - (tr - s.tR) / 4, qp = C2 * s.Cp / tp, qpR = qp * tp / tpR, QpR = qpR * s.A;
    const W75 = C75 * Math.pow(qpR, -1.08), W50 = C50 * Math.pow(qpR, -1.08), tb = C3 / qpR, tpk = s.tR / 2 + tpR;
    const shape = [[0, 0], [tpk - W50 / 3, 0.5 * QpR], [tpk - W75 / 3, 0.75 * QpR], [tpk, QpR], [tpk + 2 * W75 / 3, 0.75 * QpR], [tpk + 2 * W50 / 3, 0.5 * QpR], [tb, 0]];
    Object.assign(out, { tp, tr, tpR, qp, qpR, QpR, W75, W50, tb, tpk, shape });
    return out;
  }

  /* ---------- gráfica ---------- */
  function figure(W, Hh, cls, R) {
    R = R || run();
    const z = R.z, US = z.u === 'US', uq = H.unit(z.u, 'Q'), uh = H.unit(z.u, 'head'), uqd = `${uq}/${uh}`;
    if (R.errors.length) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 1, label: 'Tiempo (h)' }, yL: { lo: 0, hi: 1, label: 'Caudal' } }, cls).svg, hint: R.errors.join('<br>') };
    if (z.m === 'conv') {
      const dt = z.conv.dt, Tn = R.N * dt, steps = R.P.map((p, m) => ({ x0: m * dt, x1: (m + 1) * dt, v: p }));
      const lines = [{ pts: [[0, 0]].concat(R.Q.map((q, i) => [(i + 1) * dt, q])), cls: 'hy-line', dots: true }, { pts: [[0, 0]].concat(R.U.map((u, i) => [(i + 1) * dt, u])), cls: 'hy-pot', dots: true }];
      if (ok(z.conv.base)) lines.push({ pts: [[0, z.conv.base]].concat(R.Qt.map((q, i) => [(i + 1) * dt, q])), cls: 'hy-cum', dots: true });
      return { svg: H.chart(W, Hh, { x: { lo: 0, hi: Tn + dt, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: Math.max(...R.Qt, ...R.Q) * 1.1, label: `Caudal (${uq})` }, yR: { lo: 0, hi: Math.max(...R.P) * 4, label: `Exceso de lluvia (${uh})` },
        bars: steps.map(b => Object.assign(b, { v: b.v * (Math.max(...R.Qt, ...R.Q) * 1.1) / (Math.max(...R.P) * 4), cls: 'hy-bar exc' })), lines,
        legend: [['hy-line-l', 'Escorrentía directa'], ['hy-pot-l', `Hidrograma unitario (${uqd})`], ...(ok(z.conv.base) ? [['hy-cum-l', 'Caudal total']] : []), ['hy-bar exc', 'Exceso']] }, cls).svg };
    }
    if (z.m === 'deduc') {
      const dt = z.deduc.dt;
      return { svg: H.chart(W, Hh, { x: { lo: 0, hi: (R.N + 1) * dt, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: Math.max(...R.Q) * 1.1, label: `Caudal (${uq})` },
        lines: [{ pts: [[0, 0]].concat(R.Q.map((q, i) => [(i + 1) * dt, q])), cls: 'hy-line', dots: true }, { pts: [[0, 0]].concat(R.U.map((u, i) => [(i + 1) * dt, u])), cls: 'hy-pot', dots: true }],
        legend: [['hy-line-l', 'Escorrentía directa observada'], ['hy-pot-l', `Hidrograma unitario deducido (${uqd})`]] }, cls).svg };
    }
    if (z.m === 'scurve') {
      const T = R.ts[R.ts.length - 1];
      return { svg: H.chart(W, Hh, { x: { lo: 0, hi: T, label: 'Tiempo (h)', exact: true }, yL: { lo: 0, hi: Math.max(...R.g) * 1.1, label: `Caudal (${uq})` },
        lines: [{ pts: R.ts.map((t, k) => [t, R.g[k]]), cls: 'hy-cum', dots: true }, { pts: R.ts.map((t, k) => [t, R.gl[k]]), cls: 'hy-grid2', dots: true }, { pts: [[0, 0]].concat(R.U.map((u, i) => [(i + 1) * z.scurve.dt, u])), cls: 'hy-pot', dots: true }, { pts: R.ts.map((t, k) => [t, R.h2[k]]), cls: 'hy-line', dots: true }],
        legend: [['hy-cum-l', 'Curva S'], ['hy-grid2-l', `Curva S retardada ${trim(z.scurve.dt2, 3)} h`], ['hy-pot-l', `HU de ${trim(z.scurve.dt, 3)} h`], ['hy-line-l', `HU de ${trim(z.scurve.dt2, 3)} h`]] }, cls).svg };
    }
    if (z.m === 'scs') {
      return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 5 * R.Tp, label: 'Tiempo (h)' }, yL: { lo: 0, hi: R.qp * 1.15, label: `Caudal (${uqd})` },
        lines: [{ pts: R.dim, cls: 'hy-line', dots: true }, { pts: [[0, 0], [R.Tp, R.qp], [R.tb, 0]], cls: 'hy-pot' }],
        marks: [{ x: R.Tp, y: R.qp, t: `qp = ${num(R.qp, 2)} en Tp = ${num(R.Tp, 3)} h` }], legend: [['hy-line-l', 'Hidrograma adimensional SCS'], ['hy-pot-l', `Triangular, tb = ${num(R.tb, 2)} h`]] }, cls).svg };
    }
    if (z.snyder.mode === 'coef') return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 1, label: '' }, yL: { lo: 0, hi: 1, label: '' } }, cls).svg, hint: `Ct = ${num(R.Ct, 2)} · Cp = ${num(R.Cp, 2)}` };
    return { svg: H.chart(W, Hh, { x: { lo: 0, hi: R.tb * 1.05, label: 'Tiempo (h)' }, yL: { lo: 0, hi: R.QpR * 1.15, label: `Caudal (${uqd})` },
      lines: [{ pts: R.shape, cls: 'hy-line', dots: true }], marks: [{ x: R.tpk, y: R.QpR, t: `Qp = ${num(R.QpR, 1)} en ${num(R.tpk, 1)} h` }, { x: R.tpk - R.W50 / 3, y: 0.5 * R.QpR, t: `W50 = ${num(R.W50, 1)} h`, dx: -40 }, { x: R.tpk - R.W75 / 3, y: 0.75 * R.QpR, t: `W75 = ${num(R.W75, 1)} h`, dx: -40 }] }, cls).svg };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), h = ARM.soilUI.h, US = z.u === 'US', uq = H.unit(z.u, 'Q'), uh = H.unit(z.u, 'head'), ua = H.unit(z.u, 'area'), ul = H.unit(z.u, 'lenK');
    let x = H.sysSeg(z.u) + h.seg('hm', z.m, [['conv', 'Convolución'], ['deduc', 'Deducción'], ['snyder', 'Snyder'], ['scs', 'SCS'], ['scurve', 'Curva S']]);
    const col = (name, arr, lab) => H.table(name, arr.map(v => ({ v })), [{ k: 'v', label: lab, w: 90 }], { idx: true, addLabel: 'Agregar' });
    if (z.m === 'conv') x += `<div class="card"><h3>Hidrograma unitario y exceso</h3><div class="grid2">${numField('Intervalo Δt', 'conv.dt', z.conv.dt, 'h')}${numField('Área (para comprobar)', 'conv.A', z.conv.A, ua)}${numField('Flujo base', 'conv.base', z.conv.base, uq)}<span></span></div>
      <div class="grid2"><div>${col('cuh', z.conv.uh, `U (${uq}/${uh})`)}</div><div>${col('cexc', z.conv.exc, `Exceso P (${uh})`)}</div></div></div>`;
    if (z.m === 'deduc') x += `<div class="card"><h3>Exceso de lluvia y escorrentía directa</h3><div class="grid2">${numField('Intervalo Δt', 'deduc.dt', z.deduc.dt, 'h')}${numField('Área (para comprobar)', 'deduc.A', z.deduc.A, ua)}</div>
      <div class="grid2"><div>${col('dexc', z.deduc.exc, `Exceso P (${uh})`)}</div><div>${col('ddrh', z.deduc.drh, `Q directo (${uq})`)}</div></div></div>`;
    if (z.m === 'scurve') x += `<div class="card"><h3>Hidrograma unitario conocido</h3><div class="grid2">${numField('Duración Δt', 'scurve.dt', z.scurve.dt, 'h')}${numField('Nueva duración Δt′', 'scurve.dt2', z.scurve.dt2, 'h')}</div>${col('suh', z.scurve.uh, `U (${uq}/${uh})`)}</div>`;
    if (z.m === 'scs') x += `<div class="card"><h3>Hidrograma unitario SCS</h3><div class="grid2">${numField('Área A', 'scs.A', z.scs.A, ua)}${numField('Tiempo de concentración Tc', 'scs.Tc', z.scs.Tc, 'h')}${numField('Duración tr del exceso', 'scs.tr', z.scs.tr, 'h')}<span></span></div>
      <p class="rnote">t<sub>p</sub> = 0.6·Tc · Tp = tr/2 + t<sub>p</sub> · qp = ${US ? '483.4' : '2.08'}·A/Tp · tb = 2.67·Tp</p><button class="btn block sm" data-act="tcfromcuenca">Usar Tc y A de «Cuenca en planta»</button></div>`;
    if (z.m === 'snyder') {
      const s = z.snyder;
      x += `<div class="card"><h3>Método de Snyder</h3>${h.seg('smode', s.mode, [['coef', 'Calcular Ct y Cp (cuenca instrumentada)'], ['uh', 'Hidrograma requerido']])}
        <div class="grid2">${numField('Longitud del cauce L', 'snyder.L', s.L, ul)}${numField('Hasta el centroide Lc', 'snyder.Lc', s.Lc, ul)}${numField('Área A', 'snyder.A', s.A, ua)}${numField('Duración tR', 'snyder.tR', s.tR, 'h')}
        ${s.mode === 'coef' ? numField('Retardo tpR del HU deducido', 'snyder.tpR', s.tpR, 'h') + numField('Caudal pico del HU deducido', 'snyder.QpR', s.QpR, `${uq}/${uh}`) : numField('Coeficiente Ct', 'snyder.Ct', s.Ct, '') + numField('Coeficiente Cp', 'snyder.Cp', s.Cp, '')}</div>
        <button class="btn block sm" data-act="snyfromcuenca">Usar L, Lc y A de «Cuenca en planta»</button></div>`;
    }
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    x += '<div class="card"><h3>Resultados</h3>';
    if (z.m === 'conv') x += `<p class="rvals">Caudal pico de escorrentía directa: <b>${num(Math.max(...R.Q), 0)} ${uq}</b>${ok(z.conv.base) ? ` · caudal total máximo <b>${num(Math.max(...R.Qt), 0)} ${uq}</b>` : ''}</p>${R.rd != null ? `<p class="rvals">Comprobación: escorrentía directa ${num(R.rd, 2)} ${uh} = exceso ${num(R.Ptot, 2)} ${uh}</p>` : ''}`;
    if (z.m === 'deduc') x += `<p class="rvals">${R.n} ordenadas: ${R.U.map(u => num(u, 0)).join(', ')} ${uq}/${uh}</p>${R.depth != null ? `<p class="rvals">Comprobación: profundidad del hidrograma unitario = <b>${num(R.depth, 2)} ${uh}</b> (debe ser 1)</p>` : ''}`;
    if (z.m === 'scurve') x += `<p class="rvals">HU de ${trim(z.scurve.dt2, 3)} h: ${R.h2.filter((v, i) => i > 0).map(v => num(v, 0)).join(', ')}</p>`;
    if (z.m === 'scs') x += `<p class="rvals">t<sub>p</sub> = ${num(R.tp, 3)} h · Tp = <b>${num(R.Tp, 3)} h</b> · qp = <b>${num(R.qp, 2)} ${uq}/${uh}</b> · tb = ${num(R.tb, 2)} h</p>`;
    if (z.m === 'snyder') x += z.snyder.mode === 'coef' ? `<p class="rvals">t<sub>r</sub> = ${num(R.tr, 1)} h · t<sub>p</sub> = ${num(R.tp, 1)} h · <b>Ct = ${num(R.Ct, 2)}</b> · <b>Cp = ${num(R.Cp, 2)}</b></p>` : `<p class="rvals">t<sub>p</sub> = ${num(R.tp, 1)} h · t<sub>pR</sub> = ${num(R.tpR, 1)} h · Qp = <b>${num(R.QpR, 1)} ${uq}/${uh}</b> · W75 = ${num(R.W75, 1)} h · W50 = ${num(R.W50, 1)} h · tb = ${num(R.tb, 0)} h</p>`;
    x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  const ARR = { cuh: ['conv', 'uh'], cexc: ['conv', 'exc'], dexc: ['deduc', 'exc'], ddrh: ['deduc', 'drh'], suh: ['scurve', 'uh'] };
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (t.dataset.ht && ARR[t.dataset.ht]) { const [g, f] = ARR[t.dataset.ht], v = H.readNum(t); if (v !== undefined) z[g][f][+t.dataset.hr] = v; return true; }
    if (k && k.includes('.')) { const [g, f] = k.split('.'); const v = H.readNum(t, 0); if (v !== undefined) z[g][f] = v; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') {
      const to = b.dataset.segv;
      if (to !== z.u) {
        const fq = H.conv('Q', z.u, to) / H.conv('head', z.u, to), fd = H.conv('head', z.u, to), cv = (arr, f) => arr.map(v => (ok(v) ? Math.round(v * f * 1e6) / 1e6 : v));
        z.conv.uh = cv(z.conv.uh, fq); z.conv.exc = cv(z.conv.exc, fd); H.convObj(z.conv, { A: 'area', base: 'Q' }, z.u, to);
        z.deduc.exc = cv(z.deduc.exc, fd); z.deduc.drh = cv(z.deduc.drh, H.conv('Q', z.u, to)); H.convObj(z.deduc, { A: 'area' }, z.u, to);
        z.scurve.uh = cv(z.scurve.uh, fq); H.convObj(z.scs, { A: 'area' }, z.u, to); H.convObj(z.snyder, { L: 'lenK', Lc: 'lenK', A: 'area' }, z.u, to);
        if (ok(z.snyder.QpR)) z.snyder.QpR = Math.round(z.snyder.QpR * fq * 1e6) / 1e6;
        z.u = to;
      }
      return true;
    }
    if (act === 'seg:hm') { z.m = b.dataset.segv; return true; }
    if (act === 'seg:smode') { z.snyder.mode = b.dataset.segv; return true; }
    if (act === 'hadd') { const [g, f] = ARR[b.dataset.ht]; z[g][f].push(null); return true; }
    if (act === 'hdel') { const [g, f] = ARR[b.dataset.ht]; z[g][f].splice(+b.dataset.hr, 1); return true; }
    if (act === 'tcfromcuenca' || act === 'snyfromcuenca') {
      const C = ARM.hidroCuenca && ARM.hidroCuenca.summary();
      if (!C) { ARM.app.toast('Primero delimita la cuenca en «Cuenca en planta».'); return false; }
      const fa = z.u === 'US' ? 1 / 2.589988 : 1, fl = z.u === 'US' ? 1 / 1.609344 : 1, rd = v => Math.round(v * 1e4) / 1e4;
      if (act === 'tcfromcuenca') { z.scs.A = rd(C.Akm2 * fa); if (C.tc) z.scs.Tc = rd(C.tc); }
      else { z.snyder.A = rd(C.Akm2 * fa); if (C.Lkm) z.snyder.L = rd(C.Lkm * fl); if (C.Lckm) z.snyder.Lc = rd(C.Lckm * fl); }
      ARM.app.toast('Datos traídos de «Cuenca en planta».');
      return true;
    }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, US = z.u === 'US', uq = H.unit(z.u, 'Q'), uh = H.unit(z.u, 'head'), ua = H.unit(z.u, 'area'), ul = H.unit(z.u, 'lenK');
    const doc = { name: 'Hidrograma unitario', sub: { conv: 'Convolución discreta', deduc: 'Deducción del hidrograma unitario', snyder: 'Método de Snyder', scs: 'Hidrograma unitario SCS', scurve: 'Método de la curva S' }[z.m], steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    if (!(z.m === 'snyder' && z.snyder.mode === 'coef')) doc.fig = figure(860, 400, 'fig', R).svg;
    if (z.m === 'conv') {
      const dt = z.conv.dt;
      let hh = `<p>Q<sub>n</sub> = Σ P<sub>m</sub>·U<sub>n−m+1</sub>, sumando los productos de cada pulso de exceso por las ordenadas del hidrograma unitario corridas un intervalo por pulso.</p>`;
      R.Q.slice(0, 3).forEach((q, i) => { hh += F.eqLine(`Q<sub>${i + 1}</sub> =`, `${R.terms[i].map(([m, j]) => `P<sub>${m}</sub>U<sub>${j}</sub>`).join(' + ')} = ${R.terms[i].map(([m, j]) => `${trim(R.P[m - 1], 3)} × ${trim(R.U[j - 1], 3)}`).join(' + ')} = <b>${num(q, 0)} ${uq}</b>`, ''); });
      hh += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>n</th><th>t (h)</th>${R.P.map((p, m) => `<th>P${m + 1}·U</th>`).join('')}<th>Q directo (${uq})</th>${ok(z.conv.base) ? `<th>Q total (${uq})</th>` : ''}</tr></thead><tbody>${R.Q.map((q, i) => `<tr><td>${i + 1}</td><td>${trim((i + 1) * dt, 3)}</td>${R.P.map((p, m) => { const j = i + 1 - m; return `<td>${j >= 1 && j <= R.U.length ? num(p * R.U[j - 1], 0) : ''}</td>`; }).join('')}<td><b>${num(q, 0)}</b></td>${ok(z.conv.base) ? `<td>${num(R.Qt[i], 0)}</td>` : ''}</tr>`).join('')}<tr class="sum"><td>Total</td><td></td>${R.P.map(() => '<td></td>').join('')}<td>${num(R.Q.reduce((a, b) => a + b, 0), 0)}</td>${ok(z.conv.base) ? '<td></td>' : ''}</tr></tbody></table></div>`;
      if (R.rd != null) hh += F.eqLine('r<sub>d</sub> =', `ΣQ·Δt / A = ${num(R.Q.reduce((a, b) => a + b, 0), 0)} × ${trim(dt, 3)} × 3600 / (${trim(z.conv.A, 3)} × ${US ? '5280²' : '10⁶'}) = <b>${num(R.rd, 2)} ${uh}</b> = ΣP = ${num(R.Ptot, 2)} ${uh} ✓`, '');
      doc.steps.push({ title: 'Convolución', html: hh });
    } else if (z.m === 'deduc') {
      let hh = `<p>Con M = ${R.M} pulsos de exceso y N = ${R.N} ordenadas de escorrentía directa, el hidrograma unitario tiene N − M + 1 = ${R.n} ordenadas. De Q<sub>n</sub> = Σ P<sub>m</sub>U<sub>n−m+1</sub> se despeja cada U de arriba hacia abajo:</p>`;
      R.U.forEach((u, k) => { const parts = []; for (let m = 2; m <= Math.min(k + 1, R.M); m++) parts.push(`${trim(R.P[m - 1], 3)} × ${num(R.U[k + 1 - m], 0)}`); hh += F.eqLine(`U<sub>${k + 1}</sub> =`, `(Q<sub>${k + 1}</sub>${parts.length ? ' − ' + parts.map((_, i) => `P<sub>${i + 2}</sub>U<sub>${k + 1 - i - 1}</sub>`).join(' − ') : ''}) / P<sub>1</sub> = (${num(R.Q[k], 0)}${parts.length ? ' − ' + parts.join(' − ') : ''}) / ${trim(R.P[0], 3)} = <b>${num(u, 0)} ${uq}/${uh}</b>`, ''); });
      if (R.depth != null) hh += F.eqLine('Profundidad =', `ΣU·Δt / A = <b>${num(R.depth, 2)} ${uh}</b> (debe ser 1)`, '');
      doc.steps.push({ title: 'Ordenadas del hidrograma unitario', html: hh });
    } else if (z.m === 'scurve') {
      const s = z.scurve;
      let hh = `<p>Curva S: g(t) = Δt·Σ h(t − kΔt), la respuesta a una lluvia continua de 1 ${uh}/h. El hidrograma de duración Δt′ es h′(t) = [g(t) − g(t − Δt′)]/Δt′.</p>` +
        F.eqLine('g(Δt) =', `${trim(s.dt, 3)} × ${trim(R.U[0], 3)} = ${num(R.g[1], 0)}`, '') + (R.U.length > 1 ? F.eqLine('g(2Δt) =', `${trim(s.dt, 3)} × (${trim(R.U[1], 3)} + ${trim(R.U[0], 3)}) = ${num(R.g[2], 0)}`, '') : '');
      hh += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>t (h)</th><th>h(t)</th><th>g(t)</th><th>g(t − ${trim(s.dt2, 3)})</th><th>h′(t)</th></tr></thead><tbody>${R.ts.map((t, k) => `<tr><td>${trim(t, 3)}</td><td>${k >= 1 && k <= R.U.length ? num(R.U[k - 1], 0) : ''}</td><td>${num(R.g[k], 0)}</td><td>${R.gl[k] > 0 ? num(R.gl[k], 0) : ''}</td><td>${k ? `<b>${num(R.h2[k], 0)}</b>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      doc.steps.push({ title: 'Curva S', html: hh });
    } else if (z.m === 'scs') {
      const s = z.scs;
      doc.steps.push({ title: 'Hidrograma unitario SCS', html: F.eqLine('t<sub>p</sub> =', `0.6·Tc = 0.6 × ${trim(s.Tc, 3)} = ${num(R.tp, 3)} h`, '') + F.eqLine('T<sub>p</sub> =', `t<sub>r</sub>/2 + t<sub>p</sub> = ${num(s.tr, 3)}/2 + ${num(R.tp, 3)} = <b>${num(R.Tp, 3)} h</b>`, '') +
        F.eqLine('q<sub>p</sub> =', `C·A/T<sub>p</sub> = ${trim(R.C, 4)} × ${trim(s.A, 3)} / ${num(R.Tp, 3)} = <b>${num(R.qp, 2)} ${uq}/${uh}</b>`, '') + F.eqLine('t<sub>b</sub> =', `2.67·T<sub>p</sub> = <b>${num(R.tb, 2)} h</b>`, '') +
        `<p>Ordenadas del hidrograma adimensional multiplicadas por T<sub>p</sub> y q<sub>p</sub>:</p><div class="tblwrap"><table class="rtbl"><thead><tr><th>t/Tp</th><th>q/qp</th><th>t (h)</th><th>q (${uq}/${uh})</th></tr></thead><tbody>${DIM.map(([a, b2], i) => `<tr><td>${a}</td><td>${b2}</td><td>${num(R.dim[i][0], 3)}</td><td>${num(R.dim[i][1], 2)}</td></tr>`).join('')}</tbody></table></div>` });
    } else {
      const s = z.snyder;
      if (s.mode === 'coef') doc.steps.push({ title: 'Coeficientes de Snyder', html: (R.std ? `<p>t<sub>pR</sub> ≈ 5.5t<sub>R</sub>: es un hidrograma estándar, t<sub>p</sub> = t<sub>pR</sub>.</p>` : `<p>5.5·t<sub>R</sub> = ${num(5.5 * s.tR, 1)} h es muy diferente de t<sub>pR</sub> = ${trim(s.tpR, 3)} h; se resuelven t<sub>p</sub> = t<sub>pR</sub> + (t<sub>r</sub> − t<sub>R</sub>)/4 y t<sub>r</sub> = t<sub>p</sub>/5.5:</p>` +
        F.eqLine('t<sub>p</sub> =', `(t<sub>pR</sub> − t<sub>R</sub>/4) / (1 − 1/22) = (${trim(s.tpR, 3)} − ${trim(s.tR, 3)}/4) / 0.9545 = <b>${num(R.tp, 1)} h</b>; t<sub>r</sub> = ${num(R.tp, 1)}/5.5 = ${num(R.tr, 1)} h`, '')) +
        F.eqLine('C<sub>t</sub> =', `t<sub>p</sub> / [C<sub>1</sub>(L·L<sub>c</sub>)<sup>0.3</sup>] = ${num(R.tp, 2)} / [${R.C1}(${trim(s.L, 3)} × ${trim(s.Lc, 3)})<sup>0.3</sup>] = <b>${num(R.Ct, 2)}</b>`, '') +
        F.eqLine('q<sub>pR</sub> =', `Q<sub>pR</sub>/A = ${trim(s.QpR, 4)} / ${trim(s.A, 3)} = ${num(R.qpR, 4)}`, '') + F.eqLine('C<sub>p</sub> =', `q<sub>pR</sub>·t<sub>pR</sub>/C<sub>2</sub> = ${num(R.qpR, 4)} × ${trim(s.tpR, 3)} / ${R.C2} = <b>${num(R.Cp, 2)}</b>`, '') });
      else doc.steps.push({ title: 'Hidrograma sintético de Snyder', html: F.eqLine('t<sub>p</sub> =', `C<sub>1</sub>C<sub>t</sub>(L·L<sub>c</sub>)<sup>0.3</sup> = ${R.C1} × ${trim(s.Ct, 3)} × (${trim(s.L, 3)} × ${trim(s.Lc, 3)})<sup>0.3</sup> = <b>${num(R.tp, 1)} h</b>`, '') +
        F.eqLine('t<sub>r</sub> =', `t<sub>p</sub>/5.5 = ${num(R.tr, 2)} h`, '') + F.eqLine('t<sub>pR</sub> =', `t<sub>p</sub> − (t<sub>r</sub> − t<sub>R</sub>)/4 = ${num(R.tp, 2)} − (${num(R.tr, 2)} − ${trim(s.tR, 3)})/4 = <b>${num(R.tpR, 1)} h</b>`, '') +
        F.eqLine('q<sub>p</sub> =', `C<sub>2</sub>C<sub>p</sub>/t<sub>p</sub> = ${R.C2} × ${trim(s.Cp, 3)} / ${num(R.tp, 2)} = ${num(R.qp, 4)}`, '') + F.eqLine('q<sub>pR</sub> =', `q<sub>p</sub>·t<sub>p</sub>/t<sub>pR</sub> = ${num(R.qp, 4)} × ${num(R.tp, 2)} / ${num(R.tpR, 2)} = ${num(R.qpR, 4)}`, '') +
        F.eqLine('Q<sub>p</sub> =', `q<sub>pR</sub>·A = ${num(R.qpR, 4)} × ${trim(s.A, 3)} = <b>${num(R.QpR, 1)} ${uq}/${uh}</b>`, '') +
        F.eqLine('W<sub>75</sub> =', `${R.C75}·q<sub>pR</sub><sup>−1.08</sup> = <b>${num(R.W75, 1)} h</b>; W<sub>50</sub> = ${R.C50}·q<sub>pR</sub><sup>−1.08</sup> = <b>${num(R.W50, 1)} h</b>`, '') + F.eqLine('t<sub>b</sub> =', `${R.C3}/q<sub>pR</sub> = <b>${num(R.tb, 0)} h</b>`, '') +
        `<p>El pico ocurre en t<sub>R</sub>/2 + t<sub>pR</sub> = ${num(R.tpk, 1)} h; un tercio de cada ancho va antes del pico y dos tercios después.</p>` });
    }
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hhu = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.hu = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; const d = defaults(), e = JSON.parse(JSON.stringify(ex.data)); Object.keys(e).forEach(k => { d[k] = typeof e[k] === 'object' && !Array.isArray(e[k]) && e[k] ? Object.assign(d[k], e[k]) : e[k]; }); ARM.soil.model.hidro.hu = d; } })),
  };
})(window.ARM = window.ARM || {});
