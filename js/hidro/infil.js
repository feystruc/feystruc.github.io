/* FEYStruc — modo Hidrología: infiltración.
   Horton f = fc + (f0 − fc)e^(−kt); Philip F = S·t^½ + K·t; Green-Ampt F − ψΔθ·ln(1 + F/ψΔθ) = K·t (sustituciones
   sucesivas) con la tabla de parámetros por clase de suelo; tiempo de encharcamiento con lluvia de intensidad constante
   tp = Kψ∆θ / i(i − K) y la infiltración después del encharcamiento. */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  // clase de suelo: porosidad η, porosidad efectiva θe, cabeza de succión ψ (cm), conductividad K (cm/h)
  const SOILS = [['Arena', 0.437, 0.417, 4.95, 11.78], ['Arena margosa', 0.437, 0.401, 6.13, 2.99], ['Marga arenosa', 0.453, 0.412, 11.01, 1.09], ['Marga', 0.463, 0.434, 8.89, 0.34], ['Marga limosa', 0.501, 0.486, 16.68, 0.65],
    ['Marga arenoarcillosa', 0.398, 0.330, 21.85, 0.15], ['Marga arcillosa', 0.464, 0.309, 20.88, 0.10], ['Marga limo-arcillosa', 0.471, 0.432, 27.30, 0.10], ['Arcilla arenosa', 0.430, 0.321, 23.90, 0.06], ['Arcilla limosa', 0.479, 0.423, 29.22, 0.05], ['Arcilla', 0.475, 0.385, 31.63, 0.03]];
  const defaults = () => ({ u: 'SI', m: 'ga', times: null,
    hor: { f0: null, fc: null, k: null }, phi: { S: null, K: null, F0: null, t0: null, t: null }, ga: { soil: '', te: null, Se: null, psi: null, K: null, t: null }, pond: { i: null, t: null } });
  const model = () => H.model('infil', defaults);
  const SCH = { hor: { f0: 'cond', fc: 'cond' }, phi: { K: 'cond', F0: 'head' }, ga: { psi: 'head', K: 'cond' }, pond: { i: 'cond' } };
  const EXAMPLES = [
    { name: 'Problema 4.2.1: Horton con f0 = 3.0 pulg/h, fc = 0.53 pulg/h y k = 4.182 h⁻¹, de 0 a 2 h', data: { u: 'US', m: 'horton', times: [0, 0.5, 1, 1.5, 2], hor: { f0: 3.0, fc: 0.53, k: 4.182 } } },
    { name: 'Ejemplo 4.2.1: Philip, S de una columna horizontal (2.5 cm en 15 min), K = 0.4 cm/h, F a los 30 min', data: { u: 'SI', m: 'philip', times: [0, 0.25, 0.5, 1], phi: { S: null, K: 0.4, F0: 2.5, t0: 0.25, t: 0.5 } } },
    { name: 'Ejemplo 4.3.1: Green-Ampt en marga limosa, Se = 30 %, F y f después de 1 h', data: { u: 'SI', m: 'ga', times: [0, 0.25, 0.5, 1, 1.5, 2], ga: { soil: 'Marga limosa', te: 0.486, Se: 0.3, psi: 16.7, K: 0.65, t: 1 } } },
    { name: 'Ejemplos 4.4.1 y 4.4.2: tiempo de encharcamiento con lluvia de 5 cm/h en marga limosa y F después de 1 h', data: { u: 'SI', m: 'pond', ga: { soil: 'Marga limosa', te: 0.486, Se: 0.3, psi: 16.7, K: 0.65, t: 1 }, pond: { i: 5, t: 1 } } },
    { name: 'Ejemplo 4.4.1 a): encharcamiento con lluvia de 1 cm/h en marga limosa', data: { u: 'SI', m: 'pond', ga: { soil: 'Marga limosa', te: 0.486, Se: 0.3, psi: 16.7, K: 0.65, t: 12 }, pond: { i: 1, t: 12 } } },
  ];

  /* ---------- cálculo ---------- */
  /** Green-Ampt: F − Fp − ψΔθ·ln((ψΔθ + F)/(ψΔθ + Fp)) = K·Δt, por sustituciones sucesivas desde F = Fp + KΔt */
  function gaSolve(K, sd, dt, Fp = 0) {
    let Fv = Math.max(Fp + K * dt, 1e-9);
    const it = [Fv];
    for (let k = 0; k < 200; k++) {
      const nx = Fp + K * dt + sd * Math.log((sd + Fv) / (sd + Fp));
      it.push(nx);
      if (Math.abs(nx - Fv) < 1e-7) { Fv = nx; break; }
      Fv = nx;
    }
    return { F: Fv, it };
  }
  const gaF = (K, sd, t) => (t > 0 ? gaSolve(K, sd, t).F : 0);
  function run() {
    const z = model(), out = { z, errors: [] }, m = z.m;
    const times = (z.times && z.times.length ? z.times : null);
    if (m === 'horton') {
      const { f0, fc, k } = z.hor;
      if (!(f0 > 0) || !(fc >= 0) || !(k > 0)) { out.errors.push('Escribe f0, fc y k de la ecuación de Horton.'); out.incomplete = true; return out; }
      if (fc > f0) out.errors.push('fc debe ser menor que f0.');
      const f = t => fc + (f0 - fc) * Math.exp(-k * t), Fn = t => fc * t + (f0 - fc) / k * (1 - Math.exp(-k * t));
      const T = times || [0, 0.5, 1, 1.5, 2];
      Object.assign(out, { f, F: Fn, T, tmax: Math.max(...T, 3 / k), rows: T.map(t => ({ t, f: f(t), F: Fn(t) })) });
      return out;
    }
    if (m === 'philip') {
      const p = z.phi;
      let S = p.S;
      if (!(S > 0) && p.F0 > 0 && p.t0 > 0) { S = p.F0 / Math.sqrt(p.t0); out.Sfrom = true; }
      if (!(S > 0) || !(p.K >= 0)) { out.errors.push('Escribe la adsorción S (o la infiltración F0 de una columna horizontal en t0) y K.'); out.incomplete = true; return out; }
      const f = t => (t > 0 ? 0.5 * S / Math.sqrt(t) + p.K : Infinity), Fn = t => S * Math.sqrt(t) + p.K * t;
      const T = times || [0, 0.25, 0.5, 1, 2];
      Object.assign(out, { S, K: p.K, f, F: Fn, T, tmax: Math.max(...T, 1), rows: T.map(t => ({ t, f: f(t), F: Fn(t) })), tq: p.t > 0 ? p.t : null });
      return out;
    }
    // Green-Ampt (y encharcamiento)
    const g = z.ga;
    if (!(g.psi > 0) || !(g.K > 0) || !(g.te > 0) || !(g.Se >= 0 && g.Se <= 1)) { out.errors.push('Escribe θe, Se, ψ y K (o elige una clase de suelo).'); out.incomplete = true; return out; }
    const dth = (1 - g.Se) * g.te, sd = g.psi * dth;
    Object.assign(out, { dth, sd, K: g.K });
    if (m === 'ga') {
      const f = Fv => g.K * (sd / Fv + 1), T = times || [0, 0.25, 0.5, 1, 2];
      const sol = g.t > 0 ? gaSolve(g.K, sd, g.t) : null;
      Object.assign(out, { fF: f, f: t => (t > 0 ? f(gaF(g.K, sd, t)) : Infinity), F: t => gaF(g.K, sd, t), T, tmax: Math.max(...T, g.t || 1), sol, rows: T.map(t => { const Fv = gaF(g.K, sd, t); return { t, F: Fv, f: t > 0 ? f(Fv) : Infinity }; }) });
      if (sol) { out.Ft = sol.F; out.ft = f(sol.F); }
      return out;
    }
    // encharcamiento bajo lluvia constante i
    const i = z.pond.i;
    if (!(i > 0)) { out.errors.push('Escribe la intensidad de la lluvia i.'); out.incomplete = true; return out; }
    out.i = i;
    if (i <= g.K) { out.noPond = true; return out; }
    const tp = g.K * sd / (i * (i - g.K)), Fp = i * tp;
    Object.assign(out, { tp, Fp });
    const tq = z.pond.t;
    if (tq > tp) { const s = gaSolve(g.K, sd, tq - tp, Fp); out.Fq = s.F; out.fq = g.K * (sd / s.F + 1); out.itq = s.it; out.tq = tq; }
    // curvas: antes de tp, F = i·t; después, la solución desde (tp, Fp)
    out.F = t => (t <= tp ? i * t : gaSolve(g.K, sd, t - tp, Fp).F);
    out.f = t => (t <= tp ? i : g.K * (sd / out.F(t) + 1));
    out.fpot = t => { const Fv = gaF(g.K, sd, t); return t > 0 ? g.K * (sd / Fv + 1) : Infinity; };
    out.tmax = Math.max(tq || 0, tp * 2.5, 0.5);
    return out;
  }

  /* ---------- gráfica ---------- */
  function figure(W, Hh, cls, R) {
    R = R || run();
    const z = R.z, ur = H.unit(z.u, 'cond'), uh = H.unit(z.u, 'head');
    if (R.errors.length || R.noPond) return { svg: H.chart(W, Hh, { x: { lo: 0, hi: 2, label: 'Tiempo (h)' }, yL: { lo: 0, hi: 1, label: `Tasa de infiltración f (${ur})` } }, cls).svg, hint: R.noPond ? `La intensidad de la lluvia (${num(R.i, 2)} ${ur}) no supera la conductividad K: no ocurre encharcamiento y toda la lluvia se infiltra.` : R.errors.join('<br>') };
    const N = 120, t1 = R.tmax, ts = []; for (let k = 0; k <= N; k++) ts.push(t1 * k / N);
    const fpts = ts.filter(t => t > 0).map(t => [t, R.f(t)]), Fpts = ts.map(t => [t, R.F(t)]);
    const fcap = Math.max(...fpts.filter(p => p[0] >= t1 * 0.04).map(p => p[1]), R.i || 0) * 1.15;
    const fp = fpts.map(p => [p[0], Math.min(p[1], fcap)]);
    const o = { x: { lo: 0, hi: t1, label: 'Tiempo (h)' }, yL: { lo: 0, hi: fcap, label: `Tasa de infiltración f (${ur})` }, yR: { lo: 0, hi: Math.max(...Fpts.map(p => p[1])) * 1.1, label: `Infiltración acumulada F (${uh})` },
      lines: [{ pts: fp, cls: 'hy-line' }, { pts: Fpts, cls: 'hy-cum', axis: 'R' }], legend: [['hy-line-l', 'Tasa f'], ['hy-cum-l', 'Acumulada F']], marks: [] };
    if (z.m === 'pond') {
      o.lines.push({ pts: [[0, R.i], [t1, R.i]], cls: 'hy-rain' });
      o.lines.push({ pts: ts.filter(t => t > 0).map(t => [t, Math.min(R.fpot(t), fcap)]), cls: 'hy-pot' });
      o.legend.push(['hy-rain-l', 'Lluvia i'], ['hy-pot-l', 'f potencial (encharcado desde t = 0)']);
      o.marks.push({ x: R.tp, y: R.i, t: `tp = ${num(R.tp, 2)} h` });
    }
    if (z.m === 'ga' && R.sol) o.marks.push({ x: z.ga.t, y: R.Ft, axis: 'R', t: `F = ${num(R.Ft, 2)} ${uh}` });
    if (z.m === 'philip' && R.tq) o.marks.push({ x: R.tq, y: R.F(R.tq), axis: 'R', t: `F = ${num(R.F(R.tq), 2)} ${uh}` });
    return { svg: H.chart(W, Hh, o, cls).svg };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), h = ARM.soilUI.h, ur = H.unit(z.u, 'cond'), uh = H.unit(z.u, 'head');
    let x = H.sysSeg(z.u) + h.seg('im', z.m, [['horton', 'Horton'], ['philip', 'Philip'], ['ga', 'Green-Ampt'], ['pond', 'Encharcamiento']]);
    const timesF = `<label class="field"><span>Tiempos para la tabla <em>(h, separados por comas)</em></span><input type="text" data-k="times" value="${esc((z.times || []).join(', '))}" placeholder="0, 0.5, 1, 1.5, 2"></label>`;
    if (z.m === 'horton') x += `<div class="card"><h3>Ecuación de Horton</h3><p class="rnote">f(t) = fc + (f0 − fc)·e<sup>−kt</sup> · F(t) = fc·t + (f0 − fc)(1 − e<sup>−kt</sup>)/k (encharcamiento continuo)</p>
      <div class="grid2">${numField('Tasa inicial f0', 'hor.f0', z.hor.f0, ur)}${numField('Tasa final fc', 'hor.fc', z.hor.fc, ur)}${numField('Constante de decaimiento k', 'hor.k', z.hor.k, 'h⁻¹')}<span></span></div>${timesF}</div>`;
    else if (z.m === 'philip') x += `<div class="card"><h3>Ecuación de Philip</h3><p class="rnote">F(t) = S·t<sup>½</sup> + K·t · f(t) = ½·S·t<sup>−½</sup> + K. En una columna horizontal solo actúa la succión: F = S·t<sup>½</sup>.</p>
      <div class="grid2">${numField('Adsorción S', 'phi.S', z.phi.S, z.u === 'US' ? 'pulg/h½' : 'cm/h½', R.Sfrom ? trim(R.S, 4) : '')}${numField('Conductividad K', 'phi.K', z.phi.K, ur)}${numField('o: F0 en columna horizontal', 'phi.F0', z.phi.F0, uh)}${numField('en el tiempo t0', 'phi.t0', z.phi.t0, 'h')}${numField('Tiempo de consulta t', 'phi.t', z.phi.t, 'h')}<span></span></div>${timesF}</div>`;
    else {
      x += `<div class="card"><h3>Parámetros de Green-Ampt</h3>
        <label class="field"><span>Clase de suelo</span><select data-k="soil"><option value="">— escribir los parámetros —</option>${SOILS.map(s => `<option${z.ga.soil === s[0] ? ' selected' : ''}>${s[0]}</option>`).join('')}</select></label>
        <div class="grid2">${numField('Porosidad efectiva θe', 'ga.te', z.ga.te, '')}${numField('Saturación efectiva inicial Se', 'ga.Se', z.ga.Se, '0 a 1')}${numField('Cabeza de succión ψ', 'ga.psi', z.ga.psi, uh)}${numField('Conductividad K', 'ga.K', z.ga.K, ur)}
        ${z.m === 'ga' ? numField('Tiempo de consulta t', 'ga.t', z.ga.t, 'h') + '<span></span>' : numField('Intensidad de la lluvia i', 'pond.i', z.pond.i, ur) + numField('Tiempo de consulta t', 'pond.t', z.pond.t, 'h')}</div>
        <p class="rnote">Δθ = (1 − Se)·θe. Al elegir una clase de suelo se toman θe, ψ y K de la tabla de parámetros promedio.</p>${z.m === 'ga' ? timesF : ''}</div>`;
    }
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    x += '<div class="card"><h3>Resultados</h3>';
    if (z.m === 'pond') {
      x += `<p class="rvals">Δθ = ${num(R.dth, 3)} · ψΔθ = ${num(R.sd, 2)} ${uh}</p>`;
      if (R.noPond) x += `<p class="rvals">i ≤ K: <b>no hay encharcamiento</b>; toda la lluvia se infiltra.</p>`;
      else x += `<p class="rvals">Tiempo de encharcamiento t<sub>p</sub> = <b>${num(R.tp, 2)} h</b> (${num(R.tp * 60, 1)} min) · F<sub>p</sub> = <b>${num(R.Fp, 2)} ${uh}</b></p>${R.Fq != null ? `<p class="rvals">En t = ${trim(R.tq, 3)} h: F = <b>${num(R.Fq, 2)} ${uh}</b> · f = <b>${num(R.fq, 2)} ${ur}</b></p>` : z.pond.t > 0 ? `<p class="rnote">En t = ${trim(z.pond.t, 3)} h todavía no hay encharcamiento: F = i·t = ${num(R.i * z.pond.t, 2)} ${uh}.</p>` : ''}`;
    } else {
      if (z.m === 'ga') x += `<p class="rvals">Δθ = ${num(R.dth, 3)} · ψΔθ = ${num(R.sd, 2)} ${uh}${R.sol ? ` · en t = ${trim(z.ga.t, 3)} h: F = <b>${num(R.Ft, 2)} ${uh}</b>, f = <b>${num(R.ft, 2)} ${ur}</b>` : ''}</p>`;
      if (z.m === 'philip') x += `<p class="rvals">S = ${num(R.S, 3)}${R.tq ? ` · en t = ${trim(R.tq, 3)} h: F = <b>${num(R.F(R.tq), 2)} ${uh}</b>, f = <b>${num(R.f(R.tq), 2)} ${ur}</b>` : ''}</p>`;
      x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>t (h)</th><th>f (${ur})</th><th>F (${uh})</th></tr>${R.rows.map(r => `<tr><td>${trim(r.t, 3)}</td><td>${isFinite(r.f) ? num(r.f, 3) : '∞'}</td><td>${num(r.F, 3)}</td></tr>`).join('')}</table></div>`;
    }
    x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (!k) return null;
    if (k === 'times') { z.times = String(t.value).split(/[;,\s]+/).filter(s => s !== '').map(s => Number(s.replace(',', '.'))).filter(n => isFinite(n) && n >= 0); return true; }
    if (k === 'soil') { z.ga.soil = t.value; const s = SOILS.find(q => q[0] === t.value); if (s) { const fh = H.conv('head', 'SI', z.u), fk = H.conv('cond', 'SI', z.u); z.ga.te = s[2]; z.ga.psi = Math.round(s[3] * fh * 1e4) / 1e4; z.ga.K = Math.round(s[4] * fk * 1e4) / 1e4; } return true; }
    const [g, f] = k.split('.');
    if (f && z[g]) { const v = H.readNum(t); if (v !== undefined) z[g][f] = v; if (g === 'ga' && f !== 't' && f !== 'Se') z.ga.soil = ''; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') { const to = b.dataset.segv; if (to !== z.u) { Object.keys(SCH).forEach(g => H.convObj(z[g], SCH[g], z.u, to)); if (z.phi.S > 0) z.phi.S = Math.round(z.phi.S * H.conv('head', z.u, to) * 1e6) / 1e6; z.u = to; } return true; }
    if (act === 'seg:im') { z.m = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, ur = H.unit(z.u, 'cond'), uh = H.unit(z.u, 'head');
    const doc = { name: 'Infiltración', sub: { horton: 'Ecuación de Horton', philip: 'Ecuación de Philip', ga: 'Método de Green-Ampt', pond: 'Tiempo de encharcamiento (Green-Ampt)' }[z.m], steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(860, 400, 'fig', R).svg;
    doc.caption = 'Tasa de infiltración (eje izquierdo) e infiltración acumulada (eje derecho) en función del tiempo.';
    const tbl = rows => `<div class="tblwrap"><table class="rtbl"><thead><tr><th>t (h)</th><th>f (${ur})</th><th>F (${uh})</th></tr></thead><tbody>${rows.map(r => `<tr><td>${trim(r.t, 3)}</td><td>${isFinite(r.f) ? num(r.f, 3) : '∞'}</td><td>${num(r.F, 3)}</td></tr>`).join('')}</tbody></table></div>`;
    if (z.m === 'horton') {
      const { f0, fc, k } = z.hor, t = R.rows.find(r => r.t > 0) || R.rows[0];
      doc.steps.push({ title: 'Ecuación de Horton', html: F.eqLine('f(t) =', `fc + (f0 − fc)·e<sup>−kt</sup> = ${trim(fc, 4)} + (${trim(f0, 4)} − ${trim(fc, 4)})·e<sup>−${trim(k, 4)}t</sup>`, '') + F.eqLine('F(t) =', `fc·t + (f0 − fc)(1 − e<sup>−kt</sup>)/k = ${trim(fc, 4)}·t + ${num((f0 - fc) / k, 4)}·(1 − e<sup>−${trim(k, 4)}t</sup>)`, '') +
        F.eqLine(`Para t = ${trim(t.t, 3)} h:`, `f = ${trim(fc, 4)} + ${trim(f0 - fc, 4)}·e<sup>−${trim(k * t.t, 4)}</sup> = <b>${num(t.f, 3)} ${ur}</b>; F = ${trim(fc, 4)}(${trim(t.t, 3)}) + ${num((f0 - fc) / k, 4)}(1 − e<sup>−${trim(k * t.t, 4)}</sup>) = <b>${num(t.F, 3)} ${uh}</b>`, '') + tbl(R.rows) });
    } else if (z.m === 'philip') {
      let hh = '';
      if (R.Sfrom) hh += `<p>En la columna horizontal solo actúa la succión, F = S·t<sup>½</sup>:</p>` + F.eqLine('S =', `F0 / t0<sup>½</sup> = ${trim(z.phi.F0, 4)} / ${trim(z.phi.t0, 4)}<sup>½</sup> = <b>${num(R.S, 3)}</b>`, '');
      if (R.tq) hh += F.eqLine(`F(${trim(R.tq, 3)} h) =`, `S·t<sup>½</sup> + K·t = ${num(R.S, 3)}(${trim(R.tq, 3)})<sup>½</sup> + ${trim(R.K, 4)}(${trim(R.tq, 3)}) = <b>${num(R.F(R.tq), 2)} ${uh}</b>`, '') + F.eqLine('f =', `½·S·t<sup>−½</sup> + K = ${num(R.f(R.tq), 3)} ${ur}`, '');
      doc.steps.push({ title: 'Ecuación de Philip', html: hh + tbl(R.rows) });
    } else {
      const g = z.ga;
      let hh = (g.soil ? `<p>Parámetros de la tabla para ${esc(g.soil.toLowerCase())}: θe = ${trim(g.te, 3)}, ψ = ${trim(g.psi, 3)} ${uh}, K = ${trim(g.K, 3)} ${ur}.</p>` : '') +
        F.eqLine('Δθ =', `(1 − Se)·θe = (1 − ${trim(g.Se, 3)})(${trim(g.te, 3)}) = <b>${num(R.dth, 3)}</b>`, '') + F.eqLine('ψΔθ =', `${trim(g.psi, 3)} × ${num(R.dth, 3)} = <b>${num(R.sd, 2)} ${uh}</b>`, '');
      if (z.m === 'ga' && R.sol) {
        hh += `<p>La ecuación F = K·t + ψΔθ·ln(1 + F/ψΔθ) se resuelve por sustituciones sucesivas empezando con F = K·t:</p>` +
          `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Iteración</th><th>F (${uh})</th></tr></thead><tbody>${R.sol.it.slice(0, 12).map((v, i) => `<tr><td>${i}</td><td>${num(v, 3)}</td></tr>`).join('')}${R.sol.it.length > 12 ? `<tr><td>…</td><td>${num(R.Ft, 3)}</td></tr>` : ''}</tbody></table></div>` +
          F.eqLine(`F(${trim(g.t, 3)} h) =`, `<b>${num(R.Ft, 2)} ${uh}</b>`, '') + F.eqLine('f =', `K(ψΔθ/F + 1) = ${trim(g.K, 3)}(${num(R.sd, 2)}/${num(R.Ft, 2)} + 1) = <b>${num(R.ft, 2)} ${ur}</b>`, '') + tbl(R.rows);
      }
      if (z.m === 'pond') {
        if (R.noPond) hh += `<p>i = ${trim(R.i, 3)} ${ur} ≤ K = ${trim(g.K, 3)} ${ur}: no ocurre encharcamiento.</p>`;
        else {
          hh += `<p>Antes del encharcamiento toda la lluvia se infiltra; el encharcamiento empieza cuando la tasa potencial iguala a la intensidad (f = i, F = i·t<sub>p</sub>):</p>` +
            F.eqLine('t<sub>p</sub> =', `K·ψΔθ / [i(i − K)] = ${trim(g.K, 3)} × ${num(R.sd, 2)} / [${trim(R.i, 3)}(${trim(R.i, 3)} − ${trim(g.K, 3)})] = <b>${num(R.tp, 3)} h</b> (${num(R.tp * 60, 1)} min)`, '') +
            F.eqLine('F<sub>p</sub> =', `i·t<sub>p</sub> = ${trim(R.i, 3)} × ${num(R.tp, 3)} = <b>${num(R.Fp, 2)} ${uh}</b>`, '');
          if (R.Fq != null) hh += `<p>Después del encharcamiento: F − F<sub>p</sub> − ψΔθ·ln[(ψΔθ + F)/(ψΔθ + F<sub>p</sub>)] = K(t − t<sub>p</sub>) = ${trim(g.K, 3)}(${trim(R.tq, 3)} − ${num(R.tp, 3)}) = ${num(g.K * (R.tq - R.tp), 3)} ${uh}, por sustituciones sucesivas:</p>` +
            `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Iteración</th><th>F (${uh})</th></tr></thead><tbody>${R.itq.slice(0, 10).map((v, i) => `<tr><td>${i}</td><td>${num(v, 3)}</td></tr>`).join('')}</tbody></table></div>` +
            F.eqLine(`F(${trim(R.tq, 3)} h) =`, `<b>${num(R.Fq, 2)} ${uh}</b>`, '') + F.eqLine('f =', `K(ψΔθ/F + 1) = ${trim(g.K, 3)}(${num(R.sd, 2)}/${num(R.Fq, 2)} + 1) = <b>${num(R.fq, 2)} ${ur}</b>`, '');
        }
      }
      doc.steps.push({ title: z.m === 'ga' ? 'Green-Ampt' : 'Tiempo de encharcamiento', html: hh });
    }
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hinfil = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.infil = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; const d = defaults(), e = JSON.parse(JSON.stringify(ex.data)); Object.keys(e).forEach(k => { d[k] = typeof e[k] === 'object' && !Array.isArray(e[k]) && e[k] ? Object.assign(d[k] || {}, e[k]) : e[k]; }); ARM.soil.model.hidro.infil = d; } })),
  };
  ARM.hidroInfil = { SOILS, gaSolve };
})(window.ARM = window.ARM || {});
