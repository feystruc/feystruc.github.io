/* FEYStruc — modo Hidrología: método racional.
   Q = C·i·A (áreas compuestas: Q = i·ΣC_jA_j), intensidad de la curva IDF i = a·T^m/(Td + b)^n con la duración igual al
   tiempo de concentración, y diseño de tubos de alcantarillado de aguas lluvias a tubo lleno con Manning: el tiempo de
   concentración de cada tubo es el mayor entre los tiempos de entrada de sus subcuencas y los de llegada por los tubos
   de aguas arriba (tiempo de entrada + tránsito). */
(function (ARM) {
  'use strict';
  const H = ARM.hidro, F = ARM.fmt;
  const { ok, esc, num, trim, numField, f1 } = H;
  const DUS = [8, 10, 12, 15, 16, 18, 21, 24, 27, 30, 33, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120].map(d => d / 12); // pies
  const DSI = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0]; // m
  const defaults = () => ({ u: 'SI', idf: { a: null, m: null, b: null, n: 1, T: null }, iFix: null, tcFix: null, subs: [], pipes: [], nM: 0.015 });
  const model = () => H.model('racional', defaults);
  const SUBS = [['I', 2, 0.7, 5], ['II', 3, 0.7, 7], ['III', 4, 0.6, 10], ['IV', 4, 0.6, 10], ['V', 5, 0.5, 15], ['VI', 4.5, 0.5, 15], ['VII', 4.5, 0.5, 15]].map(([name, A, C, te]) => ({ name, A, C, te }));
  const EXAMPLES = [
    { name: 'Ejemplo 15.1.1: tubo EB que drena la subcuenca III (4 acres, C = 0.6, entrada de 10 min), T = 5 años', data: { u: 'US', idf: { a: 120, m: 0.175, b: 27, n: 1, T: 5 }, nM: 0.015, subs: [SUBS[2]], pipes: [{ name: 'EB', subs: 'III', up: '', L: 450, S: 0.0064 }] } },
    { name: 'Ejemplo 15.1.2: alcantarillado de 7 subcuencas (27 acres): tubos EB, AB, BC y CD', data: { u: 'US', idf: { a: 120, m: 0.175, b: 27, n: 1, T: 5 }, nM: 0.015, subs: SUBS.map(s => Object.assign({}, s)),
      pipes: [{ name: 'EB', subs: 'III', up: '', L: 450, S: 0.0064 }, { name: 'AB', subs: 'I, II', up: '', L: 550, S: 0.0081 }, { name: 'BC', subs: 'IV, V', up: 'AB, EB', L: 400, S: 0.0064 }, { name: 'CD', subs: 'VI, VII', up: 'BC', L: 450, S: 0.0064 }] } },
  ];

  /* ---------- cálculo ---------- */
  const split = s => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  function intensity(z, Td) {
    if (z.iFix > 0) return { i: z.iFix, fixed: true };
    const d = z.idf;
    if (!(d.a > 0) || !(d.T > 0) || !ok(d.b) || !ok(d.m)) return null;
    return { i: d.a * Math.pow(d.T, d.m) / Math.pow(Td + d.b, d.n > 0 ? d.n : 1) };
  }
  function run() {
    const z = model(), out = { z, errors: [] }, US = z.u === 'US';
    const subs = z.subs.filter(s => s.name && ok(s.A) && ok(s.C));
    if (!subs.length) { out.errors.push('Agrega las subcuencas con su área, coeficiente de escorrentía C y tiempo de entrada.'); out.incomplete = true; return out; }
    if (!intensity(z, 10)) { out.errors.push('Escribe la intensidad de diseño i o los coeficientes de la curva IDF y el periodo de retorno T.'); out.incomplete = true; return out; }
    const byName = new Map(subs.map(s => [s.name.trim(), s]));
    // caudal de toda el área (sin tubos)
    const sumCA = subs.reduce((a, s) => a + s.C * s.A, 0), A = subs.reduce((a, s) => a + s.A, 0), tc = z.tcFix > 0 ? z.tcFix : Math.max(...subs.map(s => ok(s.te) ? s.te : 0));
    const it = intensity(z, tc), k = US ? 1 : 1 / 360; // SI: Q (m³/s) = C·i(mm/h)·A(ha)/360
    out.total = { sumCA, A, tc, i: it.i, Q: k * it.i * sumCA, C: sumCA / A };
    // tubos
    const res = new Map(), D = US ? DUS : DSI, cM = US ? 2.16 : 3.21;
    out.pipes = z.pipes.filter(p => p.name).map(p => {
      const own = split(p.subs).map(n => byName.get(n)).filter(Boolean), ups = split(p.up).map(n => res.get(n)).filter(Boolean);
      const errs = split(p.subs).filter(n => !byName.has(n)).map(n => `subcuenca «${n}» no existe`).concat(split(p.up).filter(n => !res.has(n)).map(n => `tubo «${n}» no está antes en la lista`));
      const ownCA = own.reduce((a, s) => a + s.C * s.A, 0), CA = ownCA + ups.reduce((a, u) => a + u.CA, 0), Ar = own.reduce((a, s) => a + s.A, 0) + ups.reduce((a, u) => a + u.A, 0);
      const cands = own.map(s => ({ t: ok(s.te) ? s.te : 0, lab: `entrada de ${s.name}` })).concat(ups.map(u => ({ t: u.tc + u.tf, lab: `${u.name}: ${trim(u.tc, 2)} + ${num(u.tf, 2)} de tránsito` })));
      const tcp = cands.length ? Math.max(...cands.map(c => c.t)) : 0, ip = intensity(z, tcp).i, Q = k * ip * CA;
      const r = { name: p.name, own, ups, ownCA, CA, A: Ar, cands, tc: tcp, i: ip, Q, L: p.L, S: p.S, errs };
      if (p.L > 0 && p.S > 0 && z.nM > 0) {
        r.Dc = Math.pow(cM * Q * z.nM / Math.sqrt(p.S), 3 / 8);
        r.Dn = D.find(d => d >= r.Dc - 1e-9) || r.Dc;
        r.V = Q / (Math.PI * r.Dn * r.Dn / 4);
        r.tf = p.L / r.V / 60;
      } else r.tf = 0;
      res.set(p.name, r);
      return r;
    });
    return out;
  }

  /* ---------- figura: esquema de la red ---------- */
  function figure(W, Hh, cls, R) {
    R = R || run();
    const z = R.z, uq = H.unit(z.u, 'Q');
    if (R.errors.length) return { svg: `<svg viewBox="0 0 ${W} ${Hh}" class="${cls || 'fig'} soilfig vifig hyfig"></svg>`, hint: R.errors.join('<br>') };
    if (!R.pipes.length) {
      // barras de C·A por subcuenca y el caudal total
      let x = 0;
      const bars = z.subs.filter(s => ok(s.A) && ok(s.C)).map(s => { const b = { x0: x, x1: x + s.A, v: s.C, lab: esc(s.name) }; x += s.A; return b; });
      const ch = H.chart(W, Hh, { title: `Q = i·ΣCA = ${num(R.total.i, 2)} × ${num(R.total.sumCA, 2)}${z.u === 'US' ? '' : ' / 360'} = ${num(R.total.Q, 2)} ${uq}`, x: { lo: 0, hi: x, label: `Área acumulada (${z.u === 'US' ? 'acres' : 'ha'})`, exact: true }, yL: { lo: 0, hi: 1, label: 'Coeficiente de escorrentía C' }, bars, lines: [{ pts: [[0, R.total.C], [x, R.total.C]], cls: 'hy-mean' }], marks: [{ x: x / 2, y: R.total.C, t: `C ponderado = ${num(R.total.C, 3)}` }] }, cls);
      return { svg: ch.svg };
    }
    // red: cada tubo en una columna según su profundidad en la red (de aguas arriba hacia la salida)
    const depth = new Map();
    R.pipes.forEach(p => depth.set(p.name, p.ups.length ? 1 + Math.max(...p.ups.map(u => depth.get(u.name) || 0)) : 0));
    const cols = Math.max(...depth.values()) + 1, colW = (W - 80) / cols, rowsIn = new Map(), pos = new Map();
    R.pipes.forEach(p => { const c = depth.get(p.name), r = rowsIn.get(c) || 0; rowsIn.set(c, r + 1); pos.set(p.name, { c, r }); });
    const maxRows = Math.max(...rowsIn.values()), rowH = Math.min(110, (Hh - 80) / maxRows);
    const P = n => { const q = pos.get(n), nr = rowsIn.get(q.c); return [40 + colW * (q.c + 0.5), Hh / 2 + (q.r - (nr - 1) / 2) * rowH]; };
    let g = '';
    R.pipes.forEach(p => { const [x, y] = P(p.name); p.ups.forEach(u => { const [x0, y0] = P(u.name); g += `<line x1="${f1(x0 + 50)}" y1="${f1(y0)}" x2="${f1(x - 50)}" y2="${f1(y)}" class="hr-link"/>`; }); });
    R.pipes.forEach(p => {
      const [x, y] = P(p.name);
      g += `<rect x="${f1(x - 50)}" y="${f1(y - 26)}" width="100" height="52" rx="8" class="hr-pipe"/>` + H.tx(x, y - 10, `Tubo ${esc(p.name)}`, 'hr-pn') + H.tx(x, y + 6, `Q = ${num(p.Q, 1)} ${uq}`, 'hr-pv') + H.tx(x, y + 20, p.Dn ? `D = ${z.u === 'US' ? `${trim(p.Dn * 12, 1)} pulg` : `${trim(p.Dn * 1000, 0)} mm`}` : `tc = ${num(p.tc, 1)} min`, 'hr-pv');
      if (p.own.length) g += H.tx(x, y - 34, p.own.map(s => esc(s.name)).join(' + '), 'hr-sub');
    });
    return { svg: `<svg viewBox="0 0 ${W} ${Hh}" class="${cls || 'fig'} soilfig vifig hyfig" xmlns="http://www.w3.org/2000/svg">${g}${H.tx(W / 2, 24, 'Red de alcantarillado: el flujo va de izquierda a derecha', 'hy-title')}</svg>` };
  }

  /* ---------- panel ---------- */
  function panel() {
    const z = model(), R = run(), US = z.u === 'US', ua = US ? 'acres' : 'ha', ur = H.unit(z.u, 'rate'), uq = H.unit(z.u, 'Q'), ul = H.unit(z.u, 'len');
    let x = H.sysSeg(z.u);
    x += `<div class="card"><h3>Intensidad de diseño</h3><p class="rnote">Curva IDF: i = a·T<sup>m</sup> / (Td + b)<sup>n</sup>, con Td en minutos (Td = tiempo de concentración).</p>
      <div class="grid2">${numField('a', 'idf.a', z.idf.a, '')}${numField('m', 'idf.m', z.idf.m, '')}${numField('b', 'idf.b', z.idf.b, 'min')}${numField('n', 'idf.n', z.idf.n, '')}${numField('Periodo de retorno T', 'idf.T', z.idf.T, 'años')}${numField('o intensidad fija i', 'iFix', z.iFix, ur)}</div></div>`;
    x += `<div class="card"><h3>Subcuencas</h3>${H.table('subs', z.subs, [{ k: 'name', label: 'Nombre', txt: true, w: 56 }, { k: 'A', label: `Área (${ua})`, w: 60 }, { k: 'C', label: 'C', w: 50 }, { k: 'te', label: 'Entrada (min)', w: 56 }], { addLabel: 'Agregar subcuenca' })}
      <div class="grid2">${numField('Tiempo de concentración (si no hay tubos)', 'tcFix', z.tcFix, 'min', 'el mayor de entrada')}<span></span></div></div>`;
    x += `<div class="card"><h3>Tubos de alcantarillado <small>opcional</small></h3>${H.table('pipes', z.pipes, [{ k: 'name', label: 'Tubo', txt: true, w: 44 }, { k: 'subs', label: 'Subcuencas', txt: true, w: 70, ph: 'I, II' }, { k: 'up', label: 'Tubos arriba', txt: true, w: 70, ph: 'AB' }, { k: 'L', label: `L (${ul})`, w: 52 }, { k: 'S', label: 'S₀', w: 56 }], { addLabel: 'Agregar tubo' })}
      <div class="grid2">${numField('n de Manning', 'nM', z.nM, '')}<span></span></div><p class="rnote">Escribe los tubos de aguas arriba hacia la salida. Cada tubo recibe sus subcuencas y el caudal de los tubos que llegan a él.</p></div>`;
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    x += `<div class="card"><h3>Resultados</h3><p class="rvals">Toda el área: ΣCA = ${num(R.total.sumCA, 2)} · tc = ${trim(R.total.tc, 2)} min · i = ${num(R.total.i, 2)} ${ur} · <b>Q = ${num(R.total.Q, 2)} ${uq}</b></p>`;
    if (R.pipes.length) x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>Tubo</th><th>ΣCA</th><th>tc (min)</th><th>i</th><th>Q (${uq})</th><th>D calc.</th><th>D comercial</th><th>V</th><th>t tránsito</th></tr>${R.pipes.map(p => `<tr><td><b>${esc(p.name)}</b>${p.errs.length ? ' ⚠' : ''}</td><td>${num(p.CA, 2)}</td><td>${num(p.tc, 2)}</td><td>${num(p.i, 2)}</td><td><b>${num(p.Q, 1)}</b></td><td>${p.Dc ? num(p.Dc, 2) : '—'}</td><td>${p.Dn ? (US ? `${trim(p.Dn, 2)} pie (${trim(p.Dn * 12, 1)}")` : `${trim(p.Dn * 1000, 0)} mm`) : '—'}</td><td>${p.V ? num(p.V, 2) : '—'}</td><td>${p.tf ? num(p.tf, 2) + ' min' : '—'}</td></tr>`).join('')}</table></div>${R.pipes.filter(p => p.errs.length).map(p => `<p class="rnote badv">${esc(p.name)}: ${esc(p.errs.join('; '))}</p>`).join('')}`;
    x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (H.tableChange(t, n => z[n], ['name', 'subs', 'up'])) return true;
    if (k === 'iFix' || k === 'tcFix' || k === 'nM') { const v = H.readNum(t, 0); if (v !== undefined) z[k] = v; return true; }
    if (k && k.startsWith('idf.')) { const v = H.readNum(t); if (v !== undefined) z.idf[k.slice(4)] = v; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:usys') {
      const to = b.dataset.segv;
      if (to !== z.u) { z.subs.forEach(s => H.convObj(s, { A: 'areaS' }, z.u, to)); z.pipes.forEach(p => H.convObj(p, { L: 'len' }, z.u, to)); if (z.iFix > 0) z.iFix = Math.round(z.iFix * H.conv('rate', z.u, to) * 1e6) / 1e6; z.u = to; }
      return true;
    }
    if (act === 'hadd') { if (b.dataset.ht === 'subs') z.subs.push({ name: String.fromCharCode(65 + z.subs.length), A: null, C: null, te: null }); else z.pipes.push({ name: '', subs: '', up: '', L: null, S: null }); return true; }
    if (act === 'hdel') { z[b.dataset.ht].splice(+b.dataset.hr, 1); return true; }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    return false;
  }

  /* ---------- paso a paso ---------- */
  function build() {
    const R = run(), z = R.z, US = z.u === 'US', ur = H.unit(z.u, 'rate'), uq = H.unit(z.u, 'Q'), ua = US ? 'acres' : 'ha', d = z.idf;
    const doc = { name: 'Método racional', sub: R.pipes && R.pipes.length ? 'Diseño de alcantarillado de aguas lluvias' : 'Caudal pico con áreas compuestas', steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(860, 380, 'fig', R).svg;
    const iEq = Td => (z.iFix > 0 ? `i = ${trim(z.iFix, 3)} ${ur} (fija)` : `i = a·T<sup>m</sup>/(Td + b)<sup>n</sup> = ${trim(d.a, 4)}(${trim(d.T, 3)})<sup>${trim(d.m, 4)}</sup> / (${num(Td, 2)} + ${trim(d.b, 3)})${d.n !== 1 ? `<sup>${trim(d.n, 4)}</sup>` : ''}`);
    const Qeq = (i, CA) => (US ? `Q = i·ΣCA = ${num(i, 2)} × ${num(CA, 2)}` : `Q = i·ΣCA/360 = ${num(i, 2)} × ${num(CA, 2)} / 360`);
    doc.steps.push({ title: 'Caudal de toda el área', html: `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Subcuenca</th><th>Área (${ua})</th><th>C</th><th>C·A</th><th>Entrada (min)</th></tr></thead><tbody>${z.subs.filter(s => ok(s.A) && ok(s.C)).map(s => `<tr><td>${esc(s.name)}</td><td>${trim(s.A, 3)}</td><td>${trim(s.C, 3)}</td><td>${num(s.C * s.A, 2)}</td><td>${ok(s.te) ? trim(s.te, 2) : ''}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td>${num(R.total.A, 2)}</td><td>${num(R.total.C, 3)}</td><td>${num(R.total.sumCA, 2)}</td><td></td></tr></tbody></table></div>` +
      F.eqLine('', `${iEq(R.total.tc)} = <b>${num(R.total.i, 2)} ${ur}</b>`, '') + F.eqLine('', `${Qeq(R.total.i, R.total.sumCA)} = <b>${num(R.total.Q, 2)} ${uq}</b>`, '') + (US ? '' : '<p class="rnote">En SI: Q (m³/s) = C·i (mm/h)·A (ha) / 360.</p>') });
    (R.pipes || []).forEach(p => {
      let h = `<p>Recibe ${[p.own.length ? `las subcuencas ${p.own.map(s => esc(s.name)).join(', ')}` : '', p.ups.length ? `los tubos ${p.ups.map(u => esc(u.name)).join(', ')}` : ''].filter(Boolean).join(' y ')}.</p>`;
      h += F.eqLine('ΣCA =', `${[...p.own.map(s => `${trim(s.C, 3)} × ${trim(s.A, 3)}`), ...p.ups.map(u => num(u.CA, 2))].join(' + ')} = <b>${num(p.CA, 2)}</b>`, '');
      h += F.eqLine('tc =', `máx(${p.cands.map(c => `${num(c.t, 2)} [${esc(c.lab)}]`).join('; ')}) = <b>${num(p.tc, 2)} min</b>`, '');
      h += F.eqLine('', `${iEq(p.tc)} = <b>${num(p.i, 2)} ${ur}</b>`, '') + F.eqLine('', `${Qeq(p.i, p.CA)} = <b>${num(p.Q, 2)} ${uq}</b>`, '');
      if (p.Dc) {
        h += F.eqLine('D =', `(${US ? '2.16' : '3.21'}·Q·n / S₀<sup>½</sup>)<sup>3/8</sup> = (${US ? '2.16' : '3.21'} × ${num(p.Q, 2)} × ${trim(z.nM, 4)} / ${trim(p.S, 5)}<sup>½</sup>)<sup>3/8</sup> = <b>${num(p.Dc, 2)} ${US ? 'pie' : 'm'}</b> → diámetro comercial <b>${US ? `${trim(p.Dn, 2)} pie (${trim(p.Dn * 12, 1)} pulg)` : `${trim(p.Dn * 1000, 0)} mm`}</b>`, '');
        h += F.eqLine('V =', `Q / (πD²/4) = ${num(p.Q, 2)} / (π × ${trim(p.Dn, 3)}² / 4) = ${num(p.V, 2)} ${H.unit(z.u, 'vel')}; tránsito = L/V = ${trim(p.L, 3)} / ${num(p.V, 2)} = ${num(p.tf * 60, 0)} s = <b>${num(p.tf, 2)} min</b>`, '');
      }
      doc.steps.push({ title: `Tubo ${p.name}`, html: h });
    });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.hracional = {
    panel, change, click,
    svg(w, h) { return figure(w, h, 'soil-canvas'); },
    reset() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.racional = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply() { ARM.soil.model.hidro = ARM.soil.model.hidro || {}; ARM.soil.model.hidro.racional = Object.assign(defaults(), JSON.parse(JSON.stringify(ex.data))); } })),
  };
})(window.ARM = window.ARM || {});
