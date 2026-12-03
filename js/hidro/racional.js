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
  const defaults = () => ({ met: 'idf', tab: { I: null, zones: [] }, u: 'SI', idf: { a: null, m: null, b: null, n: 1, T: null }, iFix: null, tcFix: null, subs: [], pipes: [], nM: 0.015 });
  const model = () => H.model('racional', defaults);
  const SUBS = [['I', 2, 0.7, 5], ['II', 3, 0.7, 7], ['III', 4, 0.6, 10], ['IV', 4, 0.6, 10], ['V', 5, 0.5, 15], ['VI', 4.5, 0.5, 15], ['VII', 4.5, 0.5, 15]].map(([name, A, C, te]) => ({ name, A, C, te }));
  const EXAMPLES = [
    { name: 'Ejemplo 15.1.1: tubo EB que drena la subcuenca III (4 acres, C = 0.6, entrada de 10 min), T = 5 años', data: { u: 'US', idf: { a: 120, m: 0.175, b: 27, n: 1, T: 5 }, nM: 0.015, subs: [SUBS[2]], pipes: [{ name: 'EB', subs: 'III', up: '', L: 450, S: 0.0064 }] } },
    { name: 'Ejemplo 15.1.2: alcantarillado de 7 subcuencas (27 acres): tubos EB, AB, BC y CD', data: { u: 'US', idf: { a: 120, m: 0.175, b: 27, n: 1, T: 5 }, nM: 0.015, subs: SUBS.map(s => Object.assign({}, s)),
      pipes: [{ name: 'EB', subs: 'III', up: '', L: 450, S: 0.0064 }, { name: 'AB', subs: 'I, II', up: '', L: 550, S: 0.0081 }, { name: 'BC', subs: 'IV, V', up: 'AB, EB', L: 400, S: 0.0064 }, { name: 'CD', subs: 'VI, VII', up: 'BC', L: 450, S: 0.0064 }] } },
    { name: 'Cuenca pequeña con C = Us·Ts·Pt (ejemplo ilustrativo, 3 zonas, 2.1 km², I = 85 mm/h)', data: { met: 'tabla', tab: { I: 85, zones: [
      { name: 'Bosque', uso: 0, us: null, ts: 1, S: 14, A: 1.2 }, { name: 'Potreros', uso: 1, us: null, ts: 2, S: 7, A: 0.6 }, { name: 'Vereda', uso: 4, us: 0.35, ts: 1, S: 4, A: 0.3 }] } } },
  ];

  /* ---------- coeficiente C por tabla: C = Us·Ts·Pt (cuencas de hasta 300 ha = 3 km²) ---------- */
  const USO = [['Vegetación densa, bosques, cafetal con sombras, pastos', 0.04], ['Malezas, arbustos, solar baldío, cultivos perennes, parques, cementerios, campos deportivos', 0.06],
    ['Sin vegetación o con cultivos anuales', 0.10], ['Zonas suburbanas (viviendas, negocios)', 0.20], ['Casco urbano y zonas industriales', null, 0.30, 0.50]];
  const TIPO = [['Permeable (terreno arenoso, ceniza volcánica, pómez)', 1.00], ['Semipermeable (terreno arcilloso arenoso)', 1.25], ['Impermeable (terreno arcilloso, limoso, marga)', 1.50]];
  const PEND = [[3, 1.00, '0.0 – 3.0'], [5, 1.50, '3.1 – 5.0'], [10, 2.00, '5.1 – 10.0'], [20, 2.50, '10.1 – 20.0'], [Infinity, 3.0, '20.1 y más']];
  const ptOf = S => PEND.find(r => S <= r[0] + 1e-9);
  const usOf = zn => { const u = USO[zn.uso]; return !u ? null : u[1] != null ? u[1] : ok(zn.us) ? zn.us : null; };
  function runTab(z, out) {
    const zs = z.tab.zones.map((zn, i) => ({ zn, i })).filter(({ zn }) => ok(zn.A) && zn.A > 0);
    if (!zs.length) { out.errors.push('Agrega las zonas de la cuenca con su uso del suelo, tipo de suelo, pendiente y área (km²).'); out.incomplete = true; return out; }
    const rows = [];
    for (const { zn } of zs) {
      const Us = usOf(zn), Ts = TIPO[zn.ts] ? TIPO[zn.ts][1] : null, pr = ok(zn.S) ? ptOf(zn.S) : null;
      if (Us == null) { out.errors.push(`Zona «${zn.name || '?'}»: escribe Us entre 0.30 y 0.50 para casco urbano y zonas industriales.`); continue; }
      if (Ts == null || !pr) { out.errors.push(`Zona «${zn.name || '?'}»: falta el tipo de suelo o la pendiente.`); continue; }
      const C = Us * Ts * pr[1];
      rows.push({ name: zn.name, uso: USO[zn.uso][0], tipo: TIPO[zn.ts][0], S: zn.S, rango: pr[2], Us, Ts, Pt: pr[1], C, A: zn.A, CA: C * zn.A });
    }
    if (out.errors.length) { out.incomplete = true; return out; }
    const A = rows.reduce((a, r) => a + r.A, 0), sumCA = rows.reduce((a, r) => a + r.CA, 0), C = sumCA / A;
    let I = z.tab.I, Isrc = 'dato';
    if (!(I > 0)) { const it = z.tcFix > 0 ? intensity(z, z.tcFix) : null; if (it) { I = it.i; Isrc = 'idf'; } }
    if (!(I > 0)) { out.errors.push('Escribe la intensidad de la lluvia I (mm/h), o la curva IDF con el tiempo de concentración.'); out.incomplete = true; return out; }
    out.tab = { rows, A, sumCA, C, I, Isrc, Q: 0.2778 * C * I * A };
    if (A > 3 + 1e-9) out.warn = [`El área total (${num(A, 3)} km²) supera 3 km² (300 ha): el método racional es para cuencas iguales o menores.`];
    if (rows.some(r => r.C > 1)) (out.warn = out.warn || []).push('Alguna zona da C mayor que 1: revisa la combinación de uso, tipo de suelo y pendiente.');
    return out;
  }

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
    if (z.met === 'tabla') return runTab(z, out);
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
    if (R.tab) {
      let x = 0;
      const T = R.tab, bars = T.rows.map(r => { const b = { x0: x, x1: x + r.A, v: r.C, lab: esc(r.name || ''), tip: `${r.name}: C = ${num(r.Us, 2)} × ${num(r.Ts, 2)} × ${num(r.Pt, 2)} = ${num(r.C, 3)}` }; x += r.A; return b; });
      return { svg: H.chart(W, Hh, { title: `Q = 0.2778·C·I·A = 0.2778 × ${num(T.C, 3)} × ${num(T.I, 2)} × ${num(T.A, 3)} = ${num(T.Q, 3)} m³/s`, x: { lo: 0, hi: x, label: 'Área acumulada (km²)', exact: true }, yL: { lo: 0, hi: Math.max(1, ...T.rows.map(r => r.C)) * 1.1, label: 'C = Us·Ts·Pt' }, bars, lines: [{ pts: [[0, T.C], [x, T.C]], cls: 'hy-mean' }], marks: [{ x: x / 2, y: T.C, t: `C ponderado = ${num(T.C, 3)}` }] }, cls).svg };
    }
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
    let x = ARM.soilUI.h.seg('rmet', z.met, [['idf', 'Áreas compuestas (IDF)'], ['tabla', 'C = Us·Ts·Pt']]);
    if (z.met === 'tabla') return x + panelTab(z, R);
    x += H.sysSeg(z.u);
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
  function panelTab(z, R) {
    const T = z.tab, opt = (L, v) => L.map((o, i) => `<option value="${i}"${+v === i ? ' selected' : ''}>${esc(o[0])}${o[1] != null ? ` (${trim(o[1], 2)})` : ` (${trim(o[2], 2)} – ${trim(o[3], 2)})`}</option>`).join('');
    let x = `<div class="card"><h3>Método racional <small>cuencas ≤ 300 ha (3 km²)</small></h3><p class="rnote">Q = 0.2778·C·I·A, con Q en m³/s, I en mm/h y A en km². El coeficiente de escorrentía de cada zona es C = Us·Ts·Pt (uso del suelo × tipo de suelo × pendiente del terreno).</p>
      <div class="grid2">${numField('Intensidad de la lluvia I', 'tab.I', T.I, 'mm/h')}<span></span></div>
      <p class="rnote">Si no tienes I, déjala vacía y escribe la curva IDF y el tiempo de concentración en «Áreas compuestas»: I sale con Td = tc.</p></div>`;
    x += `<div class="card"><h3>Zonas de la cuenca</h3>${T.zones.map((zn, i) => `<div class="rz-zone"><div class="grid2">
        <label class="field"><span>Nombre</span><input type="text" data-rz="${i}" data-rf="name" value="${esc(zn.name || '')}"></label>
        <label class="field"><span>Área <em>(km²)</em></span><input type="text" inputmode="decimal" autocomplete="off" data-rz="${i}" data-rf="A" value="${ok(zn.A) ? zn.A : ''}"></label></div>
        <label class="field"><span>Uso del suelo (Us)</span><select data-rz="${i}" data-rf="uso">${opt(USO, zn.uso)}</select></label>
        ${USO[zn.uso] && USO[zn.uso][1] == null ? `<label class="field"><span>Us (0.30 – 0.50)</span><input type="text" inputmode="decimal" data-rz="${i}" data-rf="us" value="${ok(zn.us) ? zn.us : ''}" placeholder="0.30 – 0.50"></label>` : ''}
        <label class="field"><span>Tipo de suelo (Ts)</span><select data-rz="${i}" data-rf="ts">${opt(TIPO, zn.ts)}</select></label>
        <div class="grid2"><label class="field"><span>Pendiente del terreno <em>(%)</em></span><input type="text" inputmode="decimal" autocomplete="off" data-rz="${i}" data-rf="S" value="${ok(zn.S) ? zn.S : ''}"></label>
        <span class="rnote">${ok(zn.S) ? `Pt = ${trim(ptOf(zn.S)[1], 2)} (${ptOf(zn.S)[2]} %)` : ''}</span></div>
        <button class="btn sm" data-act="rzdel" data-rz="${i}">Quitar zona</button></div>`).join('')}
      <button class="btn block sm" data-act="rzadd">+ Agregar zona</button></div>`;
    if (R.errors.length) return x + H.msgCard(R.errors, R.incomplete);
    const t = R.tab;
    x += `<div class="card"><h3>Resultados</h3>${(R.warn || []).map(w => `<p class="rnote badv">${esc(w)}</p>`).join('')}
      <div class="tblwrap"><table class="rtbl soil-res"><tr><th>Zona</th><th>Us</th><th>Ts</th><th>Pt</th><th>C</th><th>A (km²)</th><th>C·A</th></tr>${t.rows.map(r => `<tr><td>${esc(r.name || '')}</td><td>${trim(r.Us, 3)}</td><td>${trim(r.Ts, 3)}</td><td>${trim(r.Pt, 3)}</td><td><b>${num(r.C, 3)}</b></td><td>${trim(r.A, 4)}</td><td>${num(r.CA, 4)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td></td><td></td><td>${num(t.C, 3)}</td><td>${num(t.A, 4)}</td><td>${num(t.sumCA, 4)}</td></tr></table></div>
      <p class="rvals">C = ${num(t.C, 3)} · I = ${num(t.I, 2)} mm/h · A = ${num(t.A, 3)} km² · <b>Q = ${num(t.Q, 3)} m³/s</b></p>
      <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const z = model(), k = t.dataset.k;
    if (t.dataset.rz != null) {
      const zn = z.tab.zones[+t.dataset.rz], f = t.dataset.rf;
      if (!zn) return false;
      if (f === 'name') zn.name = t.value;
      else if (f === 'uso' || f === 'ts') zn[f] = +t.value;
      else { const v = H.readNum(t); if (v !== undefined) zn[f] = v; }
      return true;
    }
    if (k === 'tab.I') { const v = H.readNum(t, 0); if (v !== undefined) z.tab.I = v; return true; }
    if (H.tableChange(t, n => z[n], ['name', 'subs', 'up'])) return true;
    if (k === 'iFix' || k === 'tcFix' || k === 'nM') { const v = H.readNum(t, 0); if (v !== undefined) z[k] = v; return true; }
    if (k && k.startsWith('idf.')) { const v = H.readNum(t); if (v !== undefined) z.idf[k.slice(4)] = v; return true; }
    return null;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:rmet') { z.met = b.dataset.segv; return true; }
    if (act === 'rzadd') { z.tab.zones.push({ name: 'Zona ' + (z.tab.zones.length + 1), uso: 0, us: null, ts: 0, S: null, A: null }); return true; }
    if (act === 'rzdel') { z.tab.zones.splice(+b.dataset.rz, 1); return true; }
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
    if (z.met === 'tabla') return buildTab(R);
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

  function buildTab(R) {
    const doc = { name: 'Método racional', sub: 'Cuenca pequeña (≤ 3 km²): Q = 0.2778·C·I·A con C = Us·Ts·Pt', steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    const T = R.tab, z = R.z;
    doc.fig = figure(860, 380, 'fig', R).svg;
    doc.steps.push({ title: 'Coeficiente de escorrentía de cada zona', html: `<p>C = Us·Ts·Pt, donde Us depende del uso del suelo, Ts del tipo de suelo y Pt de la pendiente del terreno.</p>` +
      T.rows.map(r => `<p><b>${esc(r.name || '')}</b>: ${esc(r.uso)} → Us = ${trim(r.Us, 3)}; ${esc(r.tipo)} → Ts = ${trim(r.Ts, 3)}; pendiente ${trim(r.S, 3)} % (rango ${r.rango} %) → Pt = ${trim(r.Pt, 3)}</p>` + F.eqLine('C =', `Us·Ts·Pt = ${trim(r.Us, 3)} × ${trim(r.Ts, 3)} × ${trim(r.Pt, 3)} = <b>${num(r.C, 4)}</b>`, '')).join('') });
    if (T.rows.length > 1) doc.steps.push({ title: 'Coeficiente ponderado por área', html: `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Zona</th><th>C</th><th>A (km²)</th><th>C·A</th></tr></thead><tbody>${T.rows.map(r => `<tr><td>${esc(r.name || '')}</td><td>${num(r.C, 4)}</td><td>${trim(r.A, 4)}</td><td>${num(r.CA, 4)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td></td><td>${num(T.A, 4)}</td><td>${num(T.sumCA, 4)}</td></tr></tbody></table></div>` +
      F.eqLine('C =', `ΣC<sub>i</sub>A<sub>i</sub> / ΣA<sub>i</sub> = ${num(T.sumCA, 4)} / ${num(T.A, 4)} = <b>${num(T.C, 4)}</b>`, '') });
    const d = z.idf;
    doc.steps.push({ title: 'Caudal máximo', html: (T.Isrc === 'idf' ? F.eqLine('I =', `a·T<sup>m</sup>/(tc + b)<sup>n</sup> = ${trim(d.a, 4)}(${trim(d.T, 3)})<sup>${trim(d.m, 4)}</sup> / (${trim(z.tcFix, 3)} + ${trim(d.b, 3)})${d.n !== 1 ? `<sup>${trim(d.n, 4)}</sup>` : ''} = <b>${num(T.I, 2)} mm/h</b>`, '') : '') +
      `<p>Área de la cuenca A = ${num(T.A, 4)} km² ${T.A <= 3 + 1e-9 ? '≤ 3 km² (300 ha): aplica el método racional.' : '> 3 km²: el método racional no es aplicable a esta área.'}</p>` +
      F.eqLine('Q =', `0.2778·C·I·A = 0.2778 × ${num(T.C, 4)} × ${num(T.I, 2)} × ${num(T.A, 4)} = <b>${num(T.Q, 3)} m³/s</b>`, '') + '<p class="rnote">Q en m³/s, I en mm/h y A en km² (0.2778 = 1/3.6).</p>' });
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
