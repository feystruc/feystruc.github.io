/* FEYStruc — modo Obras: rentabilidad del proyecto.
   Utilidad bruta, operativa y neta, márgenes y sensibilidad; simulación de Monte Carlo con
   distribución triangular por costo, escenarios y fondo de contingencia. */
(function (ARM) {
  'use strict';
  const S = ARM.soil, F = ARM.fmt;
  const Hh = () => ARM.soilUI.h;
  const MO = () => ARM.obrasMO;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = v => v != null && isFinite(v);
  const fmtN = (v, d = 2) => (ok(v) ? v.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: d }) : '—');
  const SUF = { cop: '', miles: ' mil', mill: ' millones' };
  let suf = '';
  const $$ = (v, d = 2) => (ok(v) ? (v < 0 ? '−$ ' : '$ ') + fmtN(Math.abs(v), d) + suf : '—');
  const pc = (v, d = 2) => (ok(v) ? fmtN(v, d) + ' %' : '—');
  const parseMoney = t => MO().parseMoney(t);
  const moneyInp = v => (ok(v) ? v.toLocaleString('es-CO', { maximumFractionDigits: 4 }) : '');
  const numInp = v => (ok(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '');

  /* ---------- datos ---------- */
  const GROUPS = [
    ['cd', 'Costos directos de construcción', 'Materiales, mano de obra, maquinaria, subcontratos…'],
    ['ca', 'Costos administrativos e indirectos', 'Personal administrativo, oficinas, seguros, trámites…'],
    ['ci', 'Impuestos y gastos financieros', 'Impuesto de renta, intereses bancarios…'],
  ];
  function defaults() {
    return {
      mode: 'util', unit: 'mill',
      u: { name: '', V: null, meses: null, cd: [], ca: [], ci: [], sens: [] },
      mc: { name: '', V: null, items: [], N: 10000, seed: 12345, conf: 90 },
    };
  }
  function model() {
    if (!S.model.rent) S.model.rent = defaults();
    const d = defaults(), m = S.model.rent;
    ['mode', 'unit'].forEach(k => { if (m[k] == null) m[k] = d[k]; });
    ['u', 'mc'].forEach(k => { if (!m[k]) m[k] = d[k]; Object.keys(d[k]).forEach(q => { if (!(q in m[k])) m[k][q] = d[k][q]; }); });
    return m;
  }
  const rows = a => a.map(([c, v]) => ({ c, v }));
  const EXAMPLES = [
    { name: 'Edificio de oficinas en Medellín: contrato de $8.000 millones, 12 meses', data: { mode: 'util', unit: 'mill', u: { name: 'Edificio de oficinas, Medellín', V: 8000, meses: 12,
      cd: rows([['Materiales', 3200], ['Mano de obra', 1800], ['Maquinaria y equipos', 600], ['Subcontratos (instalaciones eléctricas y sanitarias)', 500]]),
      ca: rows([['Sueldos del personal administrativo', 400], ['Alquiler de oficinas y servicios', 100], ['Seguros y trámites legales', 200]]),
      ci: rows([['Impuesto de renta y otras obligaciones tributarias', 500], ['Intereses bancarios por financiamiento', 200]]),
      sens: [{ ref: 'cd:0', p: 10 }, { ref: 'g:ca', p: -15 }] } } },
    { name: 'Carretera de 10 km en Antioquia: contrato de $12.000 millones, 14 meses', data: { mode: 'util', unit: 'mill', u: { name: 'Carretera de 10 km, Antioquia', V: 12000, meses: 14,
      cd: rows([['Materiales (asfalto, agregados, concreto)', 4500], ['Mano de obra (ingenieros, operarios, técnicos)', 3000], ['Maquinaria y equipos (alquiler y mantenimiento)', 1000], ['Subcontratos (señalización, drenaje, iluminación)', 1200]]),
      ca: rows([['Sueldos del personal administrativo', 800], ['Oficinas, servicios y permisos legales', 300]]),
      ci: rows([['Impuesto de renta y otras obligaciones fiscales', 700], ['Intereses bancarios por financiamiento', 500]]),
      sens: [{ ref: 'cd:1', p: 8 }, { ref: 'g:ca', p: -10 }] } } },
    { name: 'Monte Carlo: edificio de 10 pisos en Bogotá, presupuesto de $10.000 millones (rangos de variación supuestos)', data: { mode: 'mc', unit: 'mill', mc: { name: 'Edificio de 10 pisos, Bogotá', V: 10000, N: 10000, seed: 12345, conf: 90,
      items: [{ c: 'Materiales', min: 3800, mp: 4000, max: 4600 }, { c: 'Mano de obra', min: 2400, mp: 2500, max: 2900 }, { c: 'Equipos y maquinaria', min: 1400, mp: 1500, max: 1800 }, { c: 'Costos de administración', min: 780, mp: 800, max: 880 }] } } },
  ];

  /* ---------- cálculo: utilidades ---------- */
  const sum = a => a.reduce((s, x) => s + (ok(x.v) ? x.v : 0), 0);
  function refName(u, ref) {
    if (!ref) return '—';
    const [k, i] = ref.split(':');
    if (k === 'g') return GROUPS.find(g => g[0] === i)[1].toLowerCase();
    const r = u[k] && u[k][+i];
    return r ? (r.c || `${k === 'cd' ? 'costo directo' : k === 'ca' ? 'costo administrativo' : 'impuesto'} ${+i + 1}`) : '—';
  }
  function refValue(u, ref) {
    if (!ref) return null;
    const [k, i] = ref.split(':');
    if (k === 'g') return sum(u[i]);
    const r = u[k] && u[k][+i];
    return r && ok(r.v) ? r.v : null;
  }
  function refGroup(ref) { const [k, i] = (ref || '').split(':'); return k === 'g' ? i : k; }
  function utilities(u) {
    const r = { errors: [], warnings: [] };
    if (!(u.V > 0)) { r.errors.push('Indica el valor del contrato.'); r.incomplete = true; }
    if (!u.cd.length) { r.errors.push('Agrega los costos directos de construcción.'); r.incomplete = true; }
    if (r.errors.length) return r;
    const bad = ['cd', 'ca', 'ci'].some(k => u[k].some(x => !ok(x.v)));
    if (bad) r.warnings.push('Hay conceptos sin valor: se toman como cero.');
    r.V = u.V;
    r.CD = sum(u.cd); r.CA = sum(u.ca); r.CI = sum(u.ci);
    r.UB = r.V - r.CD; r.UO = r.UB - r.CA; r.UN = r.UO - r.CI;
    r.CT = r.CD + r.CA + r.CI;
    r.mB = 100 * r.UB / r.V; r.mO = 100 * r.UO / r.V; r.mN = 100 * r.UN / r.V;
    r.rC = r.CT > 0 ? 100 * r.UN / r.CT : null; // utilidad neta sobre el costo total
    r.sens = u.sens.map(s => {
      const base = refValue(u, s.ref);
      if (!ok(base) || !ok(s.p)) return { s, incomplete: true };
      const d = base * s.p / 100, g = refGroup(s.ref);
      const UB = r.UB - (g === 'cd' ? d : 0), UO = UB - r.CA - (g === 'ca' ? d : 0), UN = UO - r.CI - (g === 'ci' ? d : 0);
      return { s, base, d, g, UB, UO, UN, mN: 100 * UN / r.V, dUN: UN - r.UN, name: refName(u, s.ref) };
    });
    return r;
  }

  /* ---------- cálculo: Monte Carlo ---------- */
  function rng(seed) { // mulberry32: números aleatorios repetibles
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function tri(u, a, c, b) {
    if (b <= a) return c;
    const Fc = (c - a) / (b - a);
    return u < Fc ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c));
  }
  const quant = (sorted, q) => { const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
  let mcCache = { key: null, r: null };
  function montecarlo(mc) {
    const r = { errors: [], warnings: [] };
    if (!(mc.V > 0)) { r.errors.push('Indica el presupuesto (valor del contrato).'); r.incomplete = true; }
    if (!mc.items.length) { r.errors.push('Agrega los costos con su valor mínimo, más probable y máximo.'); r.incomplete = true; }
    mc.items.forEach((it, i) => {
      if (!ok(it.mp)) { r.errors.push(`Indica el valor más probable del costo ${i + 1}.`); r.incomplete = true; }
      else if ((ok(it.min) && it.min > it.mp) || (ok(it.max) && it.max < it.mp)) r.errors.push(`Costo ${i + 1}: debe cumplirse mínimo ≤ más probable ≤ máximo.`);
    });
    if (r.errors.length) return r;
    const key = JSON.stringify(mc);
    if (mcCache.key === key) return mcCache.r;
    const items = mc.items.map(it => ({ c: it.c, a: ok(it.min) ? it.min : it.mp, m: it.mp, b: ok(it.max) ? it.max : it.mp }));
    items.forEach(it => { it.mean = (it.a + it.m + it.b) / 3; it.vr = (it.a * it.a + it.m * it.m + it.b * it.b - it.a * it.m - it.a * it.b - it.m * it.b) / 18; });
    const N = Math.max(100, Math.min(100000, Math.round(mc.N || 10000))), rand = rng(mc.seed || 1);
    const tot = new Float64Array(N);
    for (let k = 0; k < N; k++) { let s = 0; for (const it of items) s += tri(rand(), it.a, it.m, it.b); tot[k] = s; }
    const sorted = Array.from(tot).sort((x, y) => x - y);
    const util = sorted.map(c => mc.V - c).reverse(); // utilidad ascendente
    const mean = sorted.reduce((s, x) => s + x, 0) / N, sd = Math.sqrt(sorted.reduce((s, x) => s + (x - mean) ** 2, 0) / (N - 1));
    const loss = sorted.filter(c => c > mc.V).length / N;
    const conf = Math.max(50, Math.min(99.9, mc.conf || 90)) / 100;
    const costMP = items.reduce((s, it) => s + it.m, 0), costMin = items.reduce((s, it) => s + it.a, 0), costMax = items.reduce((s, it) => s + it.b, 0);
    const pConf = quant(sorted, conf);
    Object.assign(r, {
      V: mc.V, N, items, sorted, util, mean, sd, loss, conf,
      meanTh: items.reduce((s, it) => s + it.mean, 0), sdTh: Math.sqrt(items.reduce((s, it) => s + it.vr, 0)),
      p5: quant(sorted, 0.05), p50: quant(sorted, 0.5), p95: quant(sorted, 0.95), pConf,
      scen: [
        { name: 'Optimista (todos los costos en su mínimo)', cost: costMin },
        { name: 'Más probable', cost: costMP },
        { name: 'Pesimista (todos los costos en su máximo)', cost: costMax },
      ].map(s => Object.assign(s, { U: mc.V - s.cost, pU: 100 * (mc.V - s.cost) / mc.V, pUc: 100 * (mc.V - s.cost) / s.cost })),
      contConf: Math.max(0, pConf - costMP), contWorst: Math.max(0, costMax - costMP), costMP,
    });
    mcCache = { key, r };
    return r;
  }
  function run(m) { suf = SUF[m.unit] || ''; return m.mode === 'mc' ? montecarlo(m.mc) : utilities(m.u); }

  /* ---------- panel ---------- */
  const fMoney = (label, attr, v, ph) => `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" ${attr} value="${moneyInp(v)}" placeholder="${ph || ''}"></label>`;
  const fNum = (label, attr, v, unit, ph) => `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attr} value="${numInp(v)}" placeholder="${ph || ''}"></label>`;
  const sel = (label, attr, cur, items) => `<label class="field"><span>${label}</span><select ${attr}>${items.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const unitTxt = m => ({ cop: 'pesos', miles: 'miles de pesos', mill: 'millones de pesos' }[m.unit]);
  function panel() {
    const m = model(), h = Hh(), r = run(m);
    let x = h.seg('mode', m.mode, [['util', 'Utilidades y sensibilidad'], ['mc', 'Monte Carlo']]);
    x += `<div class="card">${sel('Los valores se escriben en', 'data-rt="unit"', m.unit, [['cop', 'Pesos (COP)'], ['miles', 'Miles de pesos'], ['mill', 'Millones de pesos']])}</div>`;
    if (m.mode === 'util') {
      const u = m.u;
      x += `<div class="card"><h3>Contrato</h3><div class="grid2">
        <label class="field"><span>Proyecto</span><input type="text" data-ru="name" value="${esc(u.name)}" placeholder="opcional"></label>${fNum('Duración', 'data-ru="meses"', u.meses, 'meses', 'opcional')}
        ${fMoney(`Valor del contrato (${unitTxt(m)})`, 'data-ru="V"', u.V)}<span></span></div></div>`;
      GROUPS.forEach(([k, title, ph]) => {
        x += `<div class="card"><h3>${title} <small>${$$(sum(u[k]))}</small></h3>`;
        if (!u[k].length) x += `<p class="empty-note">${ph}</p>`;
        u[k].forEach((it, i) => {
          x += `<div class="rt-row"><input type="text" data-rr="${k}:${i}" data-f="c" value="${esc(it.c)}" placeholder="Concepto"><input type="text" inputmode="decimal" data-rr="${k}:${i}" data-f="v" value="${moneyInp(it.v)}" placeholder="Valor" class="num"><button class="tbtn icon sm" data-act="rtDel" data-k="${k}" data-i="${i}" title="Quitar">✕</button></div>`;
        });
        x += `<button class="btn block" data-act="rtAdd" data-k="${k}">+ Agregar concepto</button></div>`;
      });
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res mo-res">
          <tr><td>Valor del contrato</td><td>${$$(r.V)}</td></tr>
          <tr><td>− Costos directos</td><td>${$$(r.CD)}</td></tr>
          <tr class="tot"><td><b>Utilidad bruta</b></td><td><b>${$$(r.UB)}</b></td></tr>
          <tr><td>− Costos administrativos e indirectos</td><td>${$$(r.CA)}</td></tr>
          <tr class="tot"><td><b>Utilidad operativa</b></td><td><b>${$$(r.UO)}</b></td></tr>
          <tr><td>− Impuestos y gastos financieros</td><td>${$$(r.CI)}</td></tr>
          <tr class="tot"><td><b>Utilidad neta</b></td><td><b class="${r.UN < 0 ? 'badv' : r.UN > 0 ? 'okv' : ''}">${$$(r.UN)}</b></td></tr>
          <tr><td>Margen bruto · operativo · neto</td><td>${pc(r.mB)} · ${pc(r.mO)} · <b>${pc(r.mN)}</b></td></tr>
          ${ok(r.rC) ? `<tr><td>Utilidad neta sobre el costo total</td><td>${pc(r.rC)}</td></tr>` : ''}</table>
          ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}</div>`;
      }
      // sensibilidad
      const opts = [['', 'Elige un costo…']];
      GROUPS.forEach(([k, title]) => { if (u[k].length) { opts.push([`g:${k}`, `Todos: ${title.toLowerCase()}`]); u[k].forEach((it, i) => opts.push([`${k}:${i}`, `  ${it.c || 'Concepto ' + (i + 1)}`])); } });
      x += `<div class="card"><h3>Sensibilidad <small>¿qué pasa si un costo cambia?</small></h3>`;
      if (!u.sens.length) x += `<p class="empty-note">Agrega un caso: elige un costo (o un grupo completo) y el cambio en %, positivo si aumenta y negativo si se reduce.</p>`;
      u.sens.forEach((s, i) => {
        const q = r.sens && r.sens[i];
        x += `<div class="rt-row sens"><select data-rs="${i}" data-f="ref">${opts.map(([v, t]) => `<option value="${v}"${v === (s.ref || '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select><input type="text" inputmode="decimal" data-rs="${i}" data-f="p" value="${numInp(s.p)}" placeholder="± %" class="num sm"><button class="tbtn icon sm" data-act="rtDelS" data-i="${i}" title="Quitar">✕</button></div>`;
        if (q && !q.incomplete) x += `<p class="rt-sres">${esc(q.name)} ${s.p >= 0 ? '+' : '−'}${fmtN(Math.abs(s.p))} % → costo ${q.d >= 0 ? '+' : '−'}${$$(Math.abs(q.d))} · utilidad neta <b class="${q.UN < 0 ? 'badv' : ''}">${$$(q.UN)}</b> (${q.dUN >= 0 ? '+' : '−'}${$$(Math.abs(q.dUN))}), margen ${pc(q.mN)}</p>`;
      });
      x += `<button class="btn block" data-act="rtAddS">+ Agregar caso</button>${r.errors.length ? '' : '<button class="btn primary block" data-act="report">Ver paso a paso</button>'}</div>`;
      return x;
    }
    // Monte Carlo
    const mc = m.mc;
    x += `<div class="card"><h3>Proyecto</h3><div class="grid2">
      <label class="field"><span>Proyecto</span><input type="text" data-rm="name" value="${esc(mc.name)}" placeholder="opcional"></label>${fMoney(`Presupuesto (${unitTxt(m)})`, 'data-rm="V"', mc.V)}
      ${fNum('Número de simulaciones', 'data-rm="N"', mc.N, '')}${fNum('Confianza para la contingencia', 'data-rm="conf"', mc.conf, '%')}
      ${fNum('Semilla aleatoria', 'data-rm="seed"', mc.seed, '', '12345')}<span></span></div>
      <p class="rnote">Cada costo varía entre su mínimo y su máximo con una distribución triangular (más probable en el pico). La semilla fija hace que la simulación sea repetible.</p></div>`;
    x += `<div class="card"><h3>Costos <small>mínimo · más probable · máximo</small></h3>`;
    if (!mc.items.length) x += `<p class="empty-note">Agrega cada costo con su valor más probable y su rango de variación.</p>`;
    mc.items.forEach((it, i) => {
      x += `<div class="sec-item"><div class="sl-head"><input type="text" class="rt-name" data-ri="${i}" data-f="c" value="${esc(it.c)}" placeholder="Concepto"><span class="sp"></span><button class="tbtn icon sm" data-act="rtDelI" data-i="${i}" title="Quitar">✕</button></div>
        <div class="grid3">${fMoney('Mínimo', `data-ri="${i}" data-f="min"`, it.min)}${fMoney('Más probable', `data-ri="${i}" data-f="mp"`, it.mp)}${fMoney('Máximo', `data-ri="${i}" data-f="max"`, it.max)}</div></div>`;
    });
    x += `<button class="btn block" data-act="rtAddI">+ Agregar costo</button></div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      x += `<div class="card"><h3>Escenarios</h3><table class="rtbl soil-res"><tr><th>Escenario</th><th>Costo</th><th>Utilidad</th><th>%</th></tr>
        ${r.scen.map(s => `<tr><td>${s.name.replace(/ \(.*/, '')}</td><td>${$$(s.cost, 0)}</td><td class="${s.U < 0 ? 'badv' : ''}">${$$(s.U, 0)}</td><td>${pc(s.pU, 1)}</td></tr>`).join('')}</table></div>
        <div class="card"><h3>Simulación (${fmtN(r.N, 0)} casos)</h3><table class="rtbl soil-res mo-res">
        <tr><td>Costo promedio · desviación</td><td>${$$(r.mean, 1)} · ${$$(r.sd, 1)}</td></tr>
        <tr><td>Costo P5 · P50 · P95</td><td>${$$(r.p5, 0)} · ${$$(r.p50, 0)} · ${$$(r.p95, 0)}</td></tr>
        <tr><td>Utilidad promedio</td><td>${$$(r.V - r.mean, 1)} (${pc(100 * (r.V - r.mean) / r.V, 1)})</td></tr>
        <tr><td>Probabilidad de pérdida</td><td><b class="${r.loss > 0 ? 'badv' : 'okv'}">${pc(100 * r.loss, 2)}</b></td></tr>
        <tr class="tot"><td><b>Contingencia (${fmtN(100 * r.conf, 1)} % de confianza)</b></td><td><b>${$$(r.contConf, 1)}</b></td></tr>
        <tr><td>Contingencia para el peor escenario</td><td>${$$(r.contWorst, 1)}</td></tr></table>
        <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }

  function change(t) {
    const m = model(), u = m.u, mc = m.mc;
    if (t.dataset.rt) { m.unit = t.value; return true; }
    const num = () => { const v = parseMoney(t.value); return v === null ? null : isFinite(v) ? v : undefined; };
    if (t.dataset.ru) { const k = t.dataset.ru; if (k === 'name') { u.name = t.value; return true; } const v = num(); if (v !== undefined) u[k] = v; return true; }
    if (t.dataset.rr) { const [k, i] = t.dataset.rr.split(':'), it = u[k][+i]; if (t.dataset.f === 'c') { it.c = t.value; return true; } const v = num(); if (v !== undefined) it.v = v; return true; }
    if (t.dataset.rs != null) { const s = u.sens[+t.dataset.rs]; if (t.dataset.f === 'ref') { s.ref = t.value; return true; } const v = num(); if (v !== undefined) s.p = v; return true; }
    if (t.dataset.rm) { const k = t.dataset.rm; if (k === 'name') { mc.name = t.value; return true; } const v = num(); if (v !== undefined) mc[k] = v; return true; }
    if (t.dataset.ri != null) { const it = mc.items[+t.dataset.ri]; if (t.dataset.f === 'c') { it.c = t.value; return true; } const v = num(); if (v !== undefined) it[t.dataset.f] = v; return true; }
    return false;
  }
  function click(act, b) {
    const m = model(), u = m.u, mc = m.mc, i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'rtAdd': u[b.dataset.k].push({ c: '', v: null }); return true;
      case 'rtDel': {
        const k = b.dataset.k;
        u[k].splice(i, 1);
        // los casos de sensibilidad que apuntaban a filas de este grupo se reajustan
        u.sens.forEach(s => { const [g, j] = (s.ref || '').split(':'); if (g === k) { if (+j === i) s.ref = ''; else if (+j > i) s.ref = `${k}:${+j - 1}`; } });
        return true;
      }
      case 'rtAddS': u.sens.push({ ref: '', p: null }); return true;
      case 'rtDelS': u.sens.splice(i, 1); return true;
      case 'rtAddI': mc.items.push({ c: '', min: null, mp: null, max: null }); return true;
      case 'rtDelI': mc.items.splice(i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- dibujo ---------- */
  const C = { pos: '#3b82f6', neg: '#ef4444', cost: '#f59e0b', ok: '#10b981' };
  function wrap(W, H, g, cls) { return `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`; }
  function figure(m, W, H, cls) {
    const r = run(m);
    if (r.errors.length) {
      const svg = wrap(W, H, `<text class="mo-ph" x="${W / 2}" y="${H / 2}" text-anchor="middle">${m.mode === 'mc' ? 'Indica el presupuesto y los costos con su rango' : 'Indica el valor del contrato y los costos'}</text>`, cls);
      return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    }
    return { svg: wrap(W, H, m.mode === 'mc' ? figMC(m, r, W, H) : figUtil(m, r, W, H), cls) };
  }
  function figUtil(m, r, W, H) {
    // cascada: contrato → − CD → UB → − CA → UO → − CI → UN
    const bars = [['Contrato', r.V, 'tot'], ['Costos directos', -r.CD, 'cost'], ['Utilidad bruta', r.UB, 'sub'], ['Administrativos', -r.CA, 'cost'], ['Utilidad operativa', r.UO, 'sub'], ['Impuestos y financieros', -r.CI, 'cost'], ['Utilidad neta', r.UN, 'sub']];
    const ml = 70, mr = 30, mt = 104, mb = 70, cw = W - ml - mr, ch = H - mt - mb;
    const lo = Math.min(0, r.UN, r.UO, r.UB), hi = r.V, Y = v => mt + (hi - v) / (hi - lo) * ch;
    const n = bars.length, bw = Math.min(90, cw / n * 0.62);
    let g = `<text class="mo-tt" x="${ml}" y="${mt - 72}">${esc(m.u.name || 'Proyecto')}: del contrato a la utilidad neta</text>`;
    g += `<text class="mo-l" x="${ml}" y="${mt - 50}">valores en ${unitTxt(m)} · utilidad neta ${$$(r.UN, 0)} · margen neto <tspan class="mo-v">${pc(r.mN, 2)}</tspan></text>`;
    g += `<line x1="${ml}" y1="${Y(0)}" x2="${ml + cw}" y2="${Y(0)}" class="sp-ax"/>`;
    let level = r.V;
    bars.forEach(([name, v, kind], i) => {
      const x = ml + (i + 0.5) * cw / n - bw / 2;
      let y0, y1, col;
      if (kind === 'cost') { y0 = level; y1 = level + v; level = y1; col = C.cost; }
      else { y0 = 0; y1 = v; level = v; col = kind === 'tot' ? '#64748b' : v < 0 ? C.neg : C.pos; }
      const top = Y(Math.max(y0, y1)), hgt = Math.max(1, Math.abs(Y(y0) - Y(y1)));
      g += `<rect x="${x}" y="${top}" width="${bw}" height="${hgt}" rx="3" fill="${col}"/>`;
      if (i < n - 1) g += `<line x1="${x + bw}" y1="${Y(level)}" x2="${x + cw / n}" y2="${Y(level)}" class="rt-link"/>`;
      g += `<text class="mo-v sm" x="${x + bw / 2}" y="${top - 7}" text-anchor="middle">${kind === 'cost' ? '−' : ''}${fmtN(Math.abs(v), 0)}</text>`;
      g += `<text class="mo-l" x="${x + bw / 2}" y="${H - mb + 20}" text-anchor="middle">${name.split(' ')[0]}</text><text class="mo-l" x="${x + bw / 2}" y="${H - mb + 36}" text-anchor="middle">${name.split(' ').slice(1).join(' ')}</text>`;
      if (kind === 'sub' && i > 0) g += `<text class="mo-l" x="${x + bw / 2}" y="${top - 24}" text-anchor="middle">${pc(100 * v / r.V, 1)}</text>`;
    });
    return g;
  }
  function figMC(m, r, W, H) {
    const ml = 60, mr = 30, mt = 84, mb = 70, cw = W - ml - mr, ch = H - mt - mb;
    const U = r.util, umin = U[0], umax = U[U.length - 1], nb = 40, span = Math.max(umax - umin, 1e-9), bwid = span / nb;
    const counts = new Array(nb).fill(0);
    U.forEach(v => { counts[Math.min(nb - 1, Math.floor((v - umin) / bwid))]++; });
    const cmax = Math.max(...counts), X = v => ml + (v - umin) / span * cw, Yc = c => mt + ch - c / cmax * ch;
    let g = `<text class="mo-tt" x="${ml}" y="${mt - 58}">${esc(m.mc.name || 'Proyecto')}: utilidad en ${fmtN(r.N, 0)} simulaciones</text>`;
    g += `<text class="mo-l" x="${ml}" y="${mt - 38}">probabilidad de pérdida <tspan class="mo-v">${pc(100 * r.loss, 1)}</tspan> · utilidad promedio ${$$(r.V - r.mean, 0)}</text>`;
    counts.forEach((c, i) => {
      const v0 = umin + i * bwid, x = X(v0), w = cw / nb - 1;
      g += `<rect x="${x}" y="${Yc(c)}" width="${Math.max(1, w)}" height="${mt + ch - Yc(c)}" fill="${v0 + bwid <= 0 ? C.neg : v0 < 0 ? '#f97316' : C.pos}" opacity="0.85"/>`;
    });
    g += `<line x1="${ml}" y1="${mt + ch}" x2="${ml + cw}" y2="${mt + ch}" class="sp-ax"/>`;
    const mark = (v, txt, cls2, dy) => { if (v < umin || v > umax) return ''; const x = X(v); return `<line x1="${x}" y1="${mt - 6}" x2="${x}" y2="${mt + ch}" class="${cls2}"/><text class="mo-l" x="${x}" y="${mt - 12 + (dy || 0)}" text-anchor="middle">${txt}</text>`; };
    g += mark(0, 'utilidad 0', 'rt-zero', 0);
    g += mark(r.V - r.p50, 'P50', 'rt-p', 14);
    g += mark(r.V - r.p95, 'P5', 'rt-p', 14);
    g += mark(r.V - r.p5, 'P95', 'rt-p', 14);
    const ticks = 5;
    for (let k = 0; k <= ticks; k++) { const v = umin + span * k / ticks; g += `<text class="sp-tk" x="${X(v)}" y="${mt + ch + 16}" text-anchor="middle">${fmtN(v, 0)}</text>`; }
    g += `<text class="mo-l" x="${ml + cw}" y="${H - mb + 40}" text-anchor="end">utilidad${suf ? ` (${suf.trim()} de pesos)` : ' (pesos)'} →</text>`;
    g += `<text class="mo-l" x="${ml}" y="${H - mb + 40}">contingencia al ${fmtN(100 * r.conf, 1)} %: ${$$(r.contConf, 1)} · peor escenario: ${$$(r.contWorst, 1)}</text>`;
    return g;
  }

  /* ---------- paso a paso ---------- */
  const eq = (l, b) => F.eqLine(l, b, '');
  function build() {
    const m = model(), r = run(m);
    const isMC = m.mode === 'mc';
    const doc = { name: isMC ? 'Rentabilidad · simulación de Monte Carlo' : 'Rentabilidad del proyecto', sub: `${esc((isMC ? m.mc.name : m.u.name) || 'Proyecto')} · valores en ${unitTxt(m)}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(m, 900, 440, 'fig').svg;
    const P = doc.steps;
    if (!isMC) {
      const u = m.u;
      doc.caption = 'Cascada de costos: del valor del contrato a la utilidad neta.';
      let h = '';
      GROUPS.forEach(([k, title]) => {
        if (!u[k].length) return;
        h += eq(title, `${u[k].map(it => fmtN(ok(it.v) ? it.v : 0)).join(' + ')} = <b>${$$(sum(u[k]))}</b>`);
      });
      P.push({ title: 'Costos por grupo', html: h + `<p class="rnote">Valor del contrato: ${$$(r.V)}${u.meses ? `; duración ${fmtN(u.meses)} meses` : ''}.</p>` });
      P.push({ title: 'Utilidad bruta', html: eq('UB', `valor del contrato − costos directos = ${$$(r.V)} − ${$$(r.CD)} = <b>${$$(r.UB)}</b>`) + '<p class="rnote">Lo que queda después de pagar la construcción en sí.</p>' });
      P.push({ title: 'Utilidad operativa', html: eq('UO', `UB − costos administrativos e indirectos = ${$$(r.UB)} − ${$$(r.CA)} = <b>${$$(r.UO)}</b>`) });
      P.push({ title: 'Utilidad neta', html: eq('UN', `UO − impuestos y gastos financieros = ${$$(r.UO)} − ${$$(r.CI)} = <b>${$$(r.UN)}</b>`) + (r.UN < 0 ? '<p class="rwarn">El proyecto da pérdida.</p>' : r.UN === 0 ? '<p class="rwarn">El proyecto no deja utilidad: apenas cubre sus costos.</p>' : '') });
      h = eq('Margen bruto', `UB ÷ contrato × 100 = ${$$(r.UB)} ÷ ${$$(r.V)} × 100 = <b>${pc(r.mB)}</b>`);
      h += eq('Margen operativo', `UO ÷ contrato × 100 = ${$$(r.UO)} ÷ ${$$(r.V)} × 100 = <b>${pc(r.mO)}</b>`);
      h += eq('Margen neto', `UN ÷ contrato × 100 = ${$$(r.UN)} ÷ ${$$(r.V)} × 100 = <b>${pc(r.mN)}</b>`);
      if (ok(r.rC)) h += eq('Sobre el costo total', `UN ÷ (CD + CA + CI) × 100 = ${$$(r.UN)} ÷ ${$$(r.CT)} × 100 = <b>${pc(r.rC)}</b>`);
      P.push({ title: 'Márgenes de utilidad', html: h });
      const ss = r.sens.filter(q => !q.incomplete);
      if (ss.length) {
        h = '';
        ss.forEach(q => {
          h += `<h4>${esc(q.name)}: ${q.s.p >= 0 ? 'aumenta' : 'se reduce'} ${fmtN(Math.abs(q.s.p))} %</h4>`;
          h += eq('Cambio del costo', `${fmtN(q.s.p)} % × ${$$(q.base)} = <b>${q.d >= 0 ? '+' : '−'}${$$(Math.abs(q.d))}</b>`);
          h += eq('Nueva utilidad neta', `${$$(r.UN)} ${q.d >= 0 ? '−' : '+'} ${$$(Math.abs(q.d))} = <b>${$$(q.UN)}</b> (margen neto ${pc(q.mN)})`);
          h += `<p class="rnote">La utilidad neta ${q.dUN >= 0 ? 'aumenta' : 'disminuye'} ${$$(Math.abs(q.dUN))}${r.UN !== 0 ? ` (${fmtN(Math.abs(100 * q.dUN / r.UN), 1)} % de la utilidad neta original)` : ''}${q.UN < 0 ? '; el proyecto pasa a dar pérdida' : ''}.</p>`;
        });
        P.push({ title: 'Sensibilidad', html: h });
      }
      return doc;
    }
    doc.caption = 'Histograma de la utilidad simulada; en rojo, los casos con pérdida.';
    let h = `<p>Presupuesto: ${$$(r.V)}. Cada costo se modela con una distribución triangular (mínimo a, más probable m, máximo b).</p><table class="rtbl"><tr><th>Costo</th><th>a</th><th>m</th><th>b</th><th>Media (a + m + b)/3</th></tr>`;
    r.items.forEach(it => { h += `<tr><td>${esc(it.c || '—')}</td><td>${fmtN(it.a)}</td><td>${fmtN(it.m)}</td><td>${fmtN(it.b)}</td><td>${fmtN(it.mean, 2)}</td></tr>`; });
    h += `</table>` + eq('Costo medio teórico', `Σ (a + m + b)/3 = <b>${$$(r.meanTh, 2)}</b>; desviación teórica √Σ σ² = ${$$(r.sdTh, 2)}`);
    P.push({ title: 'Datos y modelo de cada costo', html: h });
    h = '';
    r.scen.forEach(s => { h += eq(s.name, `costo ${$$(s.cost)} → utilidad = ${$$(r.V)} − ${$$(s.cost)} = <b>${$$(s.U)}</b> (${pc(s.pU)} del presupuesto; ${pc(s.pUc)} sobre el costo)`); });
    P.push({ title: 'Escenarios', html: h });
    h = `<p>En cada una de las ${fmtN(r.N, 0)} simulaciones se sortea un valor de cada costo (con la inversa de la distribución triangular) y se suman. La utilidad de cada caso es presupuesto − costo total.</p>`;
    h += eq('Costo promedio simulado', `<b>${$$(r.mean, 2)}</b> (teórico ${$$(r.meanTh, 2)}); desviación ${$$(r.sd, 2)}`);
    h += eq('Percentiles del costo', `P5 = ${$$(r.p5, 2)}; P50 = ${$$(r.p50, 2)}; P95 = ${$$(r.p95, 2)}`);
    h += eq('Utilidad promedio', `${$$(r.V)} − ${$$(r.mean, 2)} = <b>${$$(r.V - r.mean, 2)}</b> (${pc(100 * (r.V - r.mean) / r.V)})`);
    h += eq('Probabilidad de pérdida', `casos con costo > presupuesto ÷ ${fmtN(r.N, 0)} = <b>${pc(100 * r.loss, 2)}</b>`);
    P.push({ title: 'Simulación', html: h });
    h = eq(`Contingencia al ${fmtN(100 * r.conf, 1)} %`, `P${fmtN(100 * r.conf, 1)} del costo − costo más probable = ${$$(r.pConf, 2)} − ${$$(r.costMP, 2)} = <b>${$$(r.contConf, 2)}</b>`);
    h += eq('Para el peor escenario', `costo pesimista − costo más probable = ${$$(r.scen[2].cost)} − ${$$(r.costMP)} = <b>${$$(r.contWorst)}</b>`);
    h += `<p class="rnote">Con el fondo al ${fmtN(100 * r.conf, 1)} %, el costo real queda por debajo de lo previsto en ese porcentaje de los casos. ${r.scen[2].U < 0 ? `En el peor escenario el proyecto pierde ${$$(-r.scen[2].U)}: para no perder habría que cubrir al menos esa cantidad.` : 'Aun en el peor escenario el presupuesto cubre los costos.'}</p>`;
    P.push({ title: 'Fondo de contingencia', html: h });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.rentab = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const md = model().mode, un = model().unit; S.model.rent = defaults(); S.model.rent.mode = md; S.model.rent.unit = un; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = defaults(); d.mode = ex.data.mode; d.unit = ex.data.unit; if (ex.data.u) Object.assign(d.u, JSON.parse(JSON.stringify(ex.data.u))); if (ex.data.mc) Object.assign(d.mc, JSON.parse(JSON.stringify(ex.data.mc))); S.model.rent = d; } })),
  };
  ARM.obrasRent = { utilities, montecarlo, run, model };
})(window.ARM = window.ARM || {});
