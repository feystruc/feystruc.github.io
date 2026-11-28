/* FEYStruc — modo Hidrología: hietograma y curva masa.
   Lluvia por intervalo (o acumulada) en un pluviómetro: hietograma de barras (lluvia o intensidad), curva masa
   (lluvia acumulada en el eje derecho), totales corrientes para varias duraciones y profundidad e intensidad máximas. */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  const defaults = () => ({ u: 'SI', dt: null, t0: 0, mode: 'inc', yL: 'depth', rows: [], durs: [30, 60, 120] });
  const model = () => H.model('hieto', defaults);
  const SCHEMA_ROW = { v: 'depth' };
  const v = arr => arr.map(x => ({ v: x }));
  const EXAMPLES = [
    { name: 'Tabla 3.4.1: tormenta del 24 al 25 de mayo en el pluviómetro 1-Bee, lluvia cada 5 min (pulg)', data: { u: 'US', dt: 5, t0: 0, mode: 'inc', yL: 'depth', durs: [30, 60, 120],
      rows: v([0.02, 0.34, 0.10, 0.04, 0.19, 0.48, 0.50, 0.50, 0.51, 0.16, 0.31, 0.66, 0.36, 0.39, 0.36, 0.54, 0.76, 0.51, 0.44, 0.25, 0.25, 0.22, 0.15, 0.09, 0.09, 0.12, 0.03, 0.01, 0.02, 0.01]) } },
    { name: 'Tabla 5.4.2: hietograma de lluvia cada 10 min (cm) del ejemplo 5.4.1', data: { u: 'SI', dt: 10, t0: 0, mode: 'inc', yL: 'rate', durs: [30, 60, 120],
      rows: v([1.8, 2.1, 2.6, 3.2, 3.7, 4.3, 6.4, 11.4, 31.8, 16.5, 8.1, 5.2, 4.2, 3.6, 2.8, 2.4, 1.9, 1.7]) } },
    { name: 'Tabla 5.5.3: lluvia acumulada hora a hora (pulg) del ejemplo 5.5.4', data: { u: 'US', dt: 60, t0: 0, mode: 'cum', yL: 'depth', durs: [60, 120, 180],
      rows: v([0.20, 0.90, 1.27, 2.31, 4.65, 5.29, 5.36]) } },
  ];

  /* ---------- cálculo ---------- */
  function run() {
    const z = model(), out = { z, errors: [] };
    if (!(z.dt > 0)) out.errors.push('Escribe el intervalo de tiempo Δt de los registros (min).');
    const vals = z.rows.map(r => r.v);
    if (vals.length < 1 || vals.some(x => !ok(x))) { out.errors.push('Completa la lluvia de cada intervalo.'); out.incomplete = true; }
    if (out.errors.length) return out;
    const n = vals.length, dt = z.dt, t = [], P = [0], p = [];
    for (let k = 0; k <= n; k++) t.push(z.t0 + k * dt);
    if (z.mode === 'cum') { vals.forEach((c, k) => { P.push(c); p.push(c - P[k]); }); if (p.some(x => x < -1e-9)) out.errors.push('La lluvia acumulada no puede disminuir.'); }
    else vals.forEach((x, k) => { p.push(x); P.push(P[k] + x); });
    const ir = p.map(x => x / (dt / 60));
    // totales corrientes: lluvia en cada ventana de duración D que termina en t_k
    const durs = (z.durs || []).filter(d => d > 0).map(D => {
      const w = Math.round(D / dt), run = [];
      if (Math.abs(w * dt - D) > 1e-9 || w < 1) return { D, bad: true };
      for (let k = w; k <= n; k++) run.push({ k, v: P[k] - P[k - w] });
      if (!run.length) return { D, short: true };
      const mx = run.reduce((a, b) => (b.v > a.v + 1e-12 ? b : a));
      return { D, w, run, max: mx.v, kmax: mx.k, imax: mx.v / (D / 60) };
    });
    const pk = p.reduce((a, b, i) => (b > p[a] ? i : a), 0);
    Object.assign(out, { n, dt, t, P, p, ir, durs, total: P[n], pk, pmax: p[pk], imax: ir[pk], dur: n * dt });
    return out;
  }

  /* ---------- gráfica ---------- */
  function figure(W, H0, cls, R) {
    R = R || run();
    if (R.errors.length) return { svg: H.chart(W, H0, { x: { lo: 0, hi: 60, label: 'Tiempo (min)' }, yL: { lo: 0, hi: 1, label: 'Lluvia' } }, cls).svg, hint: R.errors.join('<br>') };
    const z = R.z, ud = H.unit(z.u, 'depth'), ur = H.unit(z.u, 'rate'), rate = z.yL === 'rate';
    const ys = rate ? R.ir : R.p, best = R.durs.filter(d => d.max != null);
    const bars = R.p.map((x, k) => ({ x0: R.t[k], x1: R.t[k + 1], v: ys[k], cls: 'hy-bar', tip: `${trim(R.t[k], 2)}–${trim(R.t[k + 1], 2)} min: ${num(x, 2)} ${ud} (${num(R.ir[k], 2)} ${ur})` }));
    const o = {
      x: { lo: R.t[0], hi: R.t[R.n], label: 'Tiempo (min)', exact: true, n: 10 },
      yL: { lo: 0, hi: Math.max(...ys) * 1.15, label: rate ? `Intensidad (${ur})` : `Lluvia por intervalo (${ud})` },
      yR: { lo: 0, hi: R.total * 1.08, label: `Lluvia acumulada (${ud})` },
      bars, lines: [{ pts: R.t.map((x, k) => [x, R.P[k]]), cls: 'hy-cum', axis: 'R', dots: R.n <= 60 }],
      legend: [['hy-bar', rate ? 'Intensidad de cada intervalo' : 'Lluvia de cada intervalo'], ['hy-cum-l', 'Curva masa (acumulada)']],
    };
    const ch = H.chart(W, H0, o, cls);
    // ventanas de lluvia máxima sobre la curva masa
    let g = '';
    best.forEach((d, i) => {
      const k1 = d.kmax, k0 = k1 - d.w, x0 = ch.X(R.t[k0]), x1 = ch.X(R.t[k1]), y0 = ch.YR(R.P[k0]), y1 = ch.YR(R.P[k1]);
      g += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y0)}" class="hy-win w${i}"/><line x1="${f1(x1)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" class="hy-win w${i}"/>`;
      g += H.tx(x1 + 4, (y0 + y1) / 2 + 4, `${num(d.max, 2)} ${ud} en ${trim(d.D, 2)} min`, `hy-winl w${i}`, 'start');
    });
    return { svg: ch.svg.replace('</svg>', g + '</svg>') };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), ud = H.unit(z.u, 'depth'), ur = H.unit(z.u, 'rate');
    let x = H.sysSeg(z.u);
    x += `<div class="card"><h3>Registro del pluviómetro</h3>
      <div class="grid2">${numField('Intervalo Δt', 'dt', z.dt, 'min', 'p. ej. 5')}${numField('Tiempo inicial', 't0', z.t0, 'min', '0')}</div>
      ${ARM.soilUI.h.seg('hmode', z.mode, [['inc', 'Lluvia de cada intervalo'], ['cum', 'Lluvia acumulada']])}
      <div class="tblwrap"><table class="rtbl hy-in"><thead><tr><th>Tiempo (min)</th><th>${z.mode === 'cum' ? 'Acumulada' : 'Lluvia'} (${ud})</th><th></th></tr></thead><tbody>
      <tr class="lt"><td>${trim(z.t0 || 0, 2)}</td><td>0</td><td></td></tr>
      ${z.rows.map((r, i) => `<tr><td>${z.dt > 0 ? trim((z.t0 || 0) + (i + 1) * z.dt, 2) : '—'}</td><td><input type="text" inputmode="decimal" data-ht="rows" data-hr="${i}" data-hc="v" value="${ok(r.v) ? r.v : ''}"></td><td><button class="tbtn icon sm" data-act="hdel" data-ht="rows" data-hr="${i}" title="Quitar">✕</button></td></tr>`).join('')}
      </tbody></table></div>
      <div class="btn-row"><button class="btn sm" data-act="hadd" data-ht="rows">+ Agregar intervalo</button><button class="btn sm" data-act="hpastebox">Pegar varios</button></div>
      ${z._paste ? `<label class="field"><span>Pega una columna de valores (desde Excel o separados por espacios)</span><textarea class="hy-paste" data-k="paste" rows="4" placeholder="0.02 0.34 0.10 …"></textarea></label><button class="btn block sm" data-act="hpaste">Agregar estos valores</button>` : ''}
      <label class="field"><span>Duraciones para la lluvia máxima <em>(min, separadas por comas)</em></span><input type="text" data-k="durs" value="${esc((z.durs || []).join(', '))}"></label>
      ${ARM.soilUI.h.seg('hyL', z.yL, [['depth', 'Eje: lluvia por intervalo'], ['rate', 'Eje: intensidad']])}</div>`;
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    x += `<div class="card"><h3>Resultados</h3>
      <p class="rvals">Lluvia total: <b>${num(R.total, 2)} ${ud}</b> en ${trim(R.dur, 2)} min</p>
      <div class="tblwrap"><table class="rtbl soil-res"><tr><th>Duración</th><th>Lluvia máxima (${ud})</th><th>Intensidad máx. (${ur})</th><th>Entre</th></tr>
      <tr><td>${trim(R.dt, 2)} min</td><td><b>${num(R.pmax, 2)}</b></td><td><b>${num(R.imax, 2)}</b></td><td>${trim(R.t[R.pk], 2)}–${trim(R.t[R.pk + 1], 2)} min</td></tr>
      ${R.durs.map(d => d.bad ? `<tr><td>${trim(d.D, 2)} min</td><td colspan="3" class="lt">no es múltiplo de Δt</td></tr>` : d.short ? `<tr><td>${trim(d.D, 2)} min</td><td colspan="3" class="lt">más larga que la tormenta</td></tr>` : `<tr><td>${trim(d.D, 2)} min</td><td><b>${num(d.max, 2)}</b></td><td><b>${num(d.imax, 2)}</b></td><td>${trim(R.t[d.kmax - d.w], 2)}–${trim(R.t[d.kmax], 2)} min</td></tr>`).join('')}
      </table></div><p class="rnote">A mayor duración, menor intensidad promedio: las ventanas de lluvia máxima se marcan sobre la curva masa.</p>
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (H.tableChange(t, n => z[n])) return true;
    if (k === 'dt' || k === 't0') { const val = H.readNum(t, k === 'dt' ? 0 : null); if (val !== undefined) z[k] = val; return true; }
    if (k === 'durs') { z.durs = String(t.value).split(/[;,\s]+/).map(Number).filter(n => n > 0); return true; }
    if (k === 'paste') return false;
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') { const to = b.dataset.segv; if (to !== z.u) { z.rows.forEach(r => H.convObj(r, SCHEMA_ROW, z.u, to)); z.u = to; } return true; }
    if (act === 'seg:hmode') {
      const to = b.dataset.segv;
      if (to !== z.mode && z.rows.every(r => ok(r.v))) { let c = 0; z.rows.forEach(r => { if (to === 'cum') { c += r.v; r.v = Math.round(c * 1e6) / 1e6; } else { const nv = r.v - c; c = r.v; r.v = Math.round(nv * 1e6) / 1e6; } }); }
      z.mode = to; return true;
    }
    if (act === 'seg:hyL') { z.yL = b.dataset.segv; return true; }
    if (act === 'hadd') { z.rows.push({ v: null }); return true; }
    if (act === 'hdel') { z.rows.splice(+b.dataset.hr, 1); return true; }
    if (act === 'hpastebox') { z._paste = !z._paste; return true; }
    if (act === 'hpaste') {
      const ta = document.querySelector('#soilPanelBody [data-k="paste"]'), vals = ta ? String(ta.value).trim().split(/[\s;\t]+/).map(s => Number(s.replace(',', '.'))).filter(n => isFinite(n)) : [];
      if (!vals.length) { ARM.app.toast('No se encontraron números para agregar.'); return false; }
      vals.forEach(n => z.rows.push({ v: n })); z._paste = false; return true;
    }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, ud = H.unit(z.u, 'depth'), ur = H.unit(z.u, 'rate');
    const doc = { name: 'Hietograma y curva masa', sub: 'Lluvia en un punto', steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(900, 400, 'fig', R).svg;
    doc.caption = `Hietograma (barras, eje izquierdo) y curva masa de lluvia acumulada (eje derecho) en función del tiempo.`;
    const head = `<th>Tiempo (min)</th><th>Lluvia (${ud})</th><th>Acumulada (${ud})</th><th>Intensidad (${ur})</th>${R.durs.filter(d => d.run).map(d => `<th>Total ${trim(d.D, 2)} min</th>`).join('')}`;
    const rows = R.t.map((tt, k) => `<tr><td>${trim(tt, 2)}</td><td>${k ? num(R.p[k - 1], 2) : ''}</td><td>${num(R.P[k], 2)}</td><td>${k ? num(R.ir[k - 1], 2) : ''}</td>${R.durs.filter(d => d.run).map(d => { const q = d.run.find(r => r.k === k); return `<td${q && k === d.kmax ? ' class="okv"' : ''}>${q ? num(q.v, 2) : ''}</td>`; }).join('')}</tr>`).join('');
    doc.steps.push({ title: 'Tabla de lluvia', html: `<p>La lluvia acumulada (curva masa) es la suma de la lluvia de los intervalos: P<sub>k</sub> = P<sub>k−1</sub> + p<sub>k</sub>. La intensidad de cada intervalo es i = p / Δt, con Δt = ${trim(R.dt, 2)} min = ${trim(R.dt / 60, 4)} h.</p>` +
      F.eqLine('i máx =', `${num(R.pmax, 2)} / ${trim(R.dt / 60, 4)} = <b>${num(R.imax, 2)} ${ur}</b>`, '') +
      `<div class="tblwrap"><table class="rtbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>` });
    let h = `<p>Para cada duración D se calculan los totales corrientes, la lluvia caída en los D minutos que terminan en cada instante, P<sub>k</sub> − P<sub>k−D/Δt</sub>, y se toma el mayor. La intensidad máxima es esa lluvia dividida por D.</p>`;
    R.durs.filter(d => d.run).forEach(d => {
      const k1 = d.kmax, k0 = k1 - d.w;
      h += F.eqLine(`D = ${trim(d.D, 2)} min:`, `P(${trim(R.t[k1], 2)}) − P(${trim(R.t[k0], 2)}) = ${num(R.P[k1], 2)} − ${num(R.P[k0], 2)} = <b>${num(d.max, 2)} ${ud}</b> → i = ${num(d.max, 2)} / ${trim(d.D / 60, 4)} h = <b>${num(d.imax, 2)} ${ur}</b>`, '');
    });
    doc.steps.push({ title: 'Lluvia e intensidad máximas', html: h });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hhieto = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.hieto = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.hieto = Object.assign(defaults(), JSON.parse(JSON.stringify(ex.data))); } })),
  };
  ARM.hidroHieto = { run };
})(window.ARM = window.ARM || {});
