/* FEYStruc — modo Obras: análisis de precios unitarios (APU) y presupuesto de obra por ítems.
   APU (por unidad de la actividad):
     equipo = tarifa ÷ rendimiento;  herramienta menor = % de la mano de obra;
     materiales = cantidad × (1 + desperdicio) × precio;  transporte = cantidad × distancia × tarifa;
     mano de obra = (Σ personas × jornal básico × factor prestacional) ÷ rendimiento de la cuadrilla;
     costo directo = suma;  precio unitario = CD (+ AIU opcional, + IVA sobre la utilidad).
   Presupuesto de obra: Σ cantidad × costo directo unitario de cada ítem + AIU. */
(function (ARM) {
  'use strict';
  const S = ARM.soil, F = ARM.fmt;
  const Hh = () => ARM.soilUI.h;
  const MO = () => ARM.obrasMO;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = v => v != null && isFinite(v);
  const fmtN = (v, d = 2) => (ok(v) ? v.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: d }) : '—');
  const $$ = (v, d = 2) => (ok(v) ? (v < 0 ? '−$ ' : '$ ') + fmtN(Math.abs(v), d) : '—');
  const pc = (v, d = 2) => (ok(v) ? fmtN(v, d) + ' %' : '—');
  const parseMoney = t => MO().parseMoney(t);
  const moneyInp = v => (ok(v) ? v.toLocaleString('es-CO', { maximumFractionDigits: 4 }) : '');
  const numInp = v => (ok(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '');

  /* ---------- datos ---------- */
  let nextId = 1;
  function newApu(name) {
    return { id: nextId++, name: name || '', unit: 'm³', eq: [], herr: 5, mat: [], tr: [], mo: { rend: null, factor: null, rows: [] }, aiu: { on: false, A: null, I: null, U: null, iva: false } };
  }
  function defaults() {
    return { mode: 'apu', list: [newApu()], cur: 0, pres: { name: '', items: [], A: null, I: null, U: null, iva: false } };
  }
  function model() {
    if (!S.model.apu) S.model.apu = defaults();
    const m = S.model.apu, d = defaults();
    if (m.mode == null) m.mode = 'apu';
    if (!Array.isArray(m.list) || !m.list.length) m.list = d.list;
    if (!m.pres) m.pres = d.pres;
    m.list.forEach(a => { nextId = Math.max(nextId, (a.id || 0) + 1); });
    m.list.forEach(a => { if (!a.id) a.id = nextId++; ['eq', 'mat', 'tr'].forEach(k => { if (!Array.isArray(a[k])) a[k] = []; }); if (!a.mo) a.mo = { rend: null, factor: null, rows: [] }; if (!a.aiu) a.aiu = { on: false }; if (a.herr == null) a.herr = 5; });
    if (!(m.cur >= 0 && m.cur < m.list.length)) m.cur = 0;
    return m;
  }
  const SMLMV = 1750905;
  const EXAMPLES = [
    { name: 'APU de concreto de 3.000 psi (21 MPa) para placa, por m³ (precios supuestos, solo de ejemplo)', make: () => {
      const a = newApu('Concreto 3.000 psi (21 MPa) para placa, preparado en obra'); a.unit = 'm³';
      a.eq = [{ c: 'Mezcladora de 1 bulto', u: 'día', tar: 90000, rend: 6 }, { c: 'Vibrador de concreto', u: 'día', tar: 45000, rend: 6 }];
      a.mat = [{ c: 'Cemento gris (bulto de 50 kg)', u: 'bulto', q: 7, desp: 3, pr: 34000 }, { c: 'Arena de río', u: 'm³', q: 0.56, desp: 5, pr: 90000 }, { c: 'Grava de 3/4"', u: 'm³', q: 0.84, desp: 5, pr: 95000 }, { c: 'Agua', u: 'm³', q: 0.18, desp: 0, pr: 5000 }];
      a.tr = [{ c: 'Transporte de agregados', u: 'm³·km', q: 1.4, d: 12, tar: 2500 }];
      a.mo = { rend: 6, factor: 1.58, rows: [{ c: 'Oficial', n: 1, jornal: Math.round(2 * SMLMV / 30) }, { c: 'Ayudante', n: 4, jornal: Math.round(SMLMV / 30) }] };
      return { mode: 'apu', list: [a], cur: 0 };
    } },
    { name: 'Presupuesto de una placa: excavación, concreto y acero (APU y precios supuestos)', make: () => {
      const ex = newApu('Excavación manual en material común'); ex.unit = 'm³'; ex.herr = 10;
      ex.mo = { rend: 3, factor: 1.58, rows: [{ c: 'Ayudante', n: 2, jornal: Math.round(SMLMV / 30) }] };
      const co = EXAMPLES[0].make().list[0];
      const ac = newApu('Acero de refuerzo de 60.000 psi, figurado y colocado'); ac.unit = 'kg';
      ac.mat = [{ c: 'Acero corrugado de 60.000 psi', u: 'kg', q: 1, desp: 5, pr: 4800 }, { c: 'Alambre negro calibre 18', u: 'kg', q: 0.02, desp: 0, pr: 7500 }];
      ac.mo = { rend: 250, factor: 1.58, rows: [{ c: 'Oficial', n: 1, jornal: Math.round(2 * SMLMV / 30) }, { c: 'Ayudante', n: 1, jornal: Math.round(SMLMV / 30) }] };
      return { mode: 'pres', list: [ex, co, ac], cur: 1, pres: { name: 'Placa de cimentación', A: 10, I: 3, U: 5, iva: true,
        items: [{ cap: 'Preliminares', apu: ex.id, qty: 45 }, { cap: 'Estructura', apu: co.id, qty: 32 }, { cap: 'Estructura', apu: ac.id, qty: 2600 }] } };
    } },
  ];

  /* ---------- cálculo ---------- */
  function calc(a) {
    const r = { errors: [], warnings: [] };
    const has = a.eq.length || a.mat.length || a.tr.length || a.mo.rows.length;
    if (!has) { r.errors.push('Agrega los recursos de la actividad: equipo, materiales, transporte o mano de obra.'); r.incomplete = true; return r; }
    r.eq = a.eq.map(x => ({ ...x, v: ok(x.tar) && x.rend > 0 ? x.tar / x.rend : null }));
    r.mat = a.mat.map(x => ({ ...x, qd: ok(x.q) ? x.q * (1 + (x.desp || 0) / 100) : null, v: ok(x.q) && ok(x.pr) ? x.q * (1 + (x.desp || 0) / 100) * x.pr : null }));
    r.tr = a.tr.map(x => ({ ...x, v: ok(x.q) && ok(x.tar) ? x.q * (x.d > 0 ? x.d : 1) * x.tar : null }));
    const fDef = a.mo.factor > 0 ? a.mo.factor : 1;
    r.moRows = a.mo.rows.map(x => { const f = x.factor > 0 ? x.factor : fDef; return { ...x, f, dia: ok(x.jornal) && x.n > 0 ? x.n * x.jornal * f : null }; });
    r.moDia = r.moRows.reduce((s, x) => s + (ok(x.dia) ? x.dia : 0), 0);
    if (a.mo.rows.length && !(a.mo.rend > 0)) { r.errors.push('Indica el rendimiento de la cuadrilla (unidades de la actividad por día).'); r.incomplete = true; return r; }
    if (a.mo.rows.length && !(a.mo.factor > 0) && a.mo.rows.some(x => !(x.factor > 0))) r.warnings.push('Sin factor prestacional: los jornales se toman tal cual (factor 1).');
    r.mo = a.mo.rows.length ? r.moDia / a.mo.rend : 0;
    r.herr = (a.herr || 0) / 100 * r.mo;
    const sum = l => l.reduce((s, x) => s + (ok(x.v) ? x.v : 0), 0);
    r.tEq = sum(r.eq); r.tMat = sum(r.mat); r.tTr = sum(r.tr);
    if ([...r.eq, ...r.mat, ...r.tr].some(x => !ok(x.v))) r.warnings.push('Hay recursos incompletos (sin precio, tarifa o rendimiento): no se suman.');
    r.CD = r.tEq + r.herr + r.tMat + r.tTr + r.mo;
    const ai = a.aiu || {};
    r.aiuOn = !!ai.on;
    r.A = ai.on && ai.A > 0 ? r.CD * ai.A / 100 : 0;
    r.I = ai.on && ai.I > 0 ? r.CD * ai.I / 100 : 0;
    r.U = ai.on && ai.U > 0 ? r.CD * ai.U / 100 : 0;
    r.iva = ai.on && ai.iva ? r.U * 0.19 : 0;
    r.PU = r.CD + r.A + r.I + r.U + r.iva;
    return r;
  }
  function budget(m) {
    const p = m.pres, r = { errors: [], warnings: [] };
    if (!p.items.length) { r.errors.push('Agrega los ítems del presupuesto: elige el APU de cada uno y su cantidad de obra.'); r.incomplete = true; return r; }
    r.items = p.items.map((it, i) => {
      const a = m.list.find(x => x.id === it.apu);
      const c = a ? calc(a) : null;
      const vu = c && !c.errors.length ? c.CD : (ok(it.pu) ? it.pu : null);
      return { i, cap: it.cap || '', name: a ? (a.name || 'APU sin nombre') : (it.desc || `Ítem ${i + 1}`), unit: a ? a.unit : (it.unit || ''), qty: it.qty, vu, v: ok(vu) && ok(it.qty) ? vu * it.qty : null, apu: a };
    });
    if (r.items.some(x => !ok(x.v))) r.warnings.push('Hay ítems sin cantidad o sin APU completo: no se suman.');
    r.CD = r.items.reduce((s, x) => s + (ok(x.v) ? x.v : 0), 0);
    if (!(r.CD > 0)) { r.errors.push('El costo directo del presupuesto es cero: revisa las cantidades y los APU.'); r.incomplete = true; return r; }
    r.items.forEach(x => { x.inc = ok(x.v) ? 100 * x.v / r.CD : null; });
    const caps = new Map();
    r.items.forEach(x => { const k = x.cap || 'Sin capítulo'; caps.set(k, (caps.get(k) || 0) + (ok(x.v) ? x.v : 0)); });
    r.caps = [...caps].map(([k, v]) => ({ k, v, inc: 100 * v / r.CD }));
    r.A = p.A > 0 ? r.CD * p.A / 100 : 0; r.I = p.I > 0 ? r.CD * p.I / 100 : 0; r.U = p.U > 0 ? r.CD * p.U / 100 : 0;
    r.iva = p.iva ? r.U * 0.19 : 0;
    r.total = r.CD + r.A + r.I + r.U + r.iva;
    if (m.list.some(a => a.aiu && a.aiu.on) && (p.A || p.I || p.U)) r.warnings.push('Algún APU tiene su propio AIU: en el presupuesto se usa su costo directo para no cobrar el AIU dos veces.');
    return r;
  }
  function run(m) { return m.mode === 'pres' ? budget(m) : calc(m.list[m.cur]); }

  /* ---------- panel ---------- */
  const fMoney = (label, attr, v, ph) => `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" ${attr} value="${moneyInp(v)}" placeholder="${ph || ''}"></label>`;
  const fNum = (label, attr, v, unit, ph) => `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attr} value="${numInp(v)}" placeholder="${ph || ''}"></label>`;
  const inT = (attr, v, ph, cls) => `<input type="text" ${attr} value="${esc(v)}" placeholder="${ph}"${cls ? ` class="${cls}"` : ''}>`;
  const inN = (attr, v, ph, money) => `<input type="text" inputmode="decimal" class="num" ${attr} value="${money ? moneyInp(v) : numInp(v)}" placeholder="${ph}" title="${ph}">`;
  function apuPanel(m, r) {
    const a = m.list[m.cur], u = a.unit || 'unidad';
    let x = `<div class="card"><div class="card-head"><h3>APU</h3><select data-ap="cur">${m.list.map((q, i) => `<option value="${i}"${i === m.cur ? ' selected' : ''}>${i + 1}. ${esc(q.name || 'Sin nombre')}</option>`).join('')}</select></div>
      <div class="btn-row"><button class="btn" data-act="apNew">+ Nuevo APU</button><button class="btn" data-act="apDup">Duplicar</button><button class="btn danger" data-act="apDel"${m.list.length < 2 ? ' disabled' : ''}>Eliminar</button></div>
      <div class="grid2"><label class="field"><span>Actividad</span>${inT('data-ap="name"', a.name, 'p. ej. Concreto de 3.000 psi para placa')}</label><label class="field"><span>Unidad</span>${inT('data-ap="unit"', a.unit, 'm³, m², ml, kg, und')}</label></div></div>`;
    // equipo
    x += `<div class="card"><h3>1. Equipo y herramienta <small>tarifa ÷ rendimiento</small></h3>`;
    a.eq.forEach((q, i) => { x += `<div class="ap-row"><span class="ap-c">${inT(`data-ae="${i}" data-f="c"`, q.c, 'Equipo')}</span>${inT(`data-ae="${i}" data-f="u"`, q.u, 'día/h', 'sm')}${inN(`data-ae="${i}" data-f="tar"`, q.tar, 'Tarifa', true)}${inN(`data-ae="${i}" data-f="rend"`, q.rend, `${u} por día/h`)}<button class="tbtn icon sm" data-act="apDelR" data-k="eq" data-i="${i}">✕</button></div>`; });
    x += `<button class="btn block" data-act="apAddR" data-k="eq">+ Agregar equipo</button>${fNum('Herramienta menor', 'data-ap="herr"', a.herr, '% de la mano de obra')}</div>`;
    // materiales
    x += `<div class="card"><h3>2. Materiales <small>cantidad × (1 + desperdicio) × precio</small></h3>`;
    a.mat.forEach((q, i) => { x += `<div class="ap-row m"><span class="ap-c">${inT(`data-am="${i}" data-f="c"`, q.c, 'Material')}</span>${inT(`data-am="${i}" data-f="u"`, q.u, 'unidad', 'sm')}${inN(`data-am="${i}" data-f="q"`, q.q, `cantidad por ${u}`)}${inN(`data-am="${i}" data-f="desp"`, q.desp, '% desp.')}${inN(`data-am="${i}" data-f="pr"`, q.pr, 'Precio', true)}<button class="tbtn icon sm" data-act="apDelR" data-k="mat" data-i="${i}">✕</button></div>`; });
    x += `<button class="btn block" data-act="apAddR" data-k="mat">+ Agregar material</button></div>`;
    // transporte
    x += `<div class="card"><h3>3. Transporte <small>cantidad × distancia × tarifa</small></h3>`;
    a.tr.forEach((q, i) => { x += `<div class="ap-row m"><span class="ap-c">${inT(`data-at="${i}" data-f="c"`, q.c, 'Material transportado')}</span>${inT(`data-at="${i}" data-f="u"`, q.u, 'm³·km', 'sm')}${inN(`data-at="${i}" data-f="q"`, q.q, `cantidad por ${u}`)}${inN(`data-at="${i}" data-f="d"`, q.d, 'km (vacío = 1)')}${inN(`data-at="${i}" data-f="tar"`, q.tar, 'Tarifa', true)}<button class="tbtn icon sm" data-act="apDelR" data-k="tr" data-i="${i}">✕</button></div>`; });
    x += `<button class="btn block" data-act="apAddR" data-k="tr">+ Agregar transporte</button></div>`;
    // mano de obra
    x += `<div class="card"><h3>4. Mano de obra <small>cuadrilla por día ÷ rendimiento</small></h3>`;
    a.mo.rows.forEach((q, i) => { x += `<div class="ap-row w"><span class="ap-c">${inT(`data-aw="${i}" data-f="c"`, q.c, 'Cargo')}</span>${inN(`data-aw="${i}" data-f="n"`, q.n, 'personas')}${inN(`data-aw="${i}" data-f="jornal"`, q.jornal, 'Jornal básico diario', true)}${inN(`data-aw="${i}" data-f="factor"`, q.factor, 'factor (vacío = el general)')}<button class="tbtn icon sm" data-act="apDelR" data-k="mo" data-i="${i}">✕</button></div>`; });
    x += `<div class="btn-row"><button class="btn" data-act="apAddR" data-k="mo">+ Agregar cargo</button><button class="btn" data-act="apCrew" title="Usa la cuadrilla del tema «Costo de mano de obra» (jornal = salario ÷ 30 y su factor prestacional)">Traer la cuadrilla</button></div>
      <div class="grid2">${fNum('Factor prestacional general', 'data-ap="factor"', a.mo.factor, '', 'p. ej. 1,58')}${fNum('Rendimiento de la cuadrilla', 'data-ap="rend"', a.mo.rend, `${u} por día`)}</div></div>`;
    // AIU
    const ai = a.aiu;
    x += `<div class="card"><label class="check"><input type="checkbox" data-aa="on"${ai.on ? ' checked' : ''}> Incluir AIU en el precio unitario</label>`;
    if (ai.on) x += `<div class="grid3">${fNum('Administración', 'data-aa="A"', ai.A, '%')}${fNum('Imprevistos', 'data-aa="I"', ai.I, '%')}${fNum('Utilidad', 'data-aa="U"', ai.U, '%')}</div><label class="check"><input type="checkbox" data-aa="iva"${ai.iva ? ' checked' : ''}> IVA del 19 % sobre la utilidad</label>`;
    x += `<p class="rnote">Lo usual es dejar el APU en costo directo y aplicar el AIU al total del presupuesto.</p></div>`;
    if (r.errors.length) return x + Hh().msgCard(r);
    x += `<div class="card"><h3>Precio unitario <small>por ${esc(u)}</small></h3><table class="rtbl soil-res mo-res">
      <tr><td>Equipo</td><td>${$$(r.tEq)}</td></tr><tr><td>Herramienta menor (${fmtN(a.herr)} % de la MO)</td><td>${$$(r.herr)}</td></tr>
      <tr><td>Materiales</td><td>${$$(r.tMat)}</td></tr><tr><td>Transporte</td><td>${$$(r.tTr)}</td></tr><tr><td>Mano de obra</td><td>${$$(r.mo)}</td></tr>
      <tr class="tot"><td><b>Costo directo</b></td><td><b>${$$(r.CD)}</b></td></tr>
      ${r.aiuOn ? `<tr><td>A + I + U${r.iva ? ' + IVA' : ''}</td><td>${$$(r.A + r.I + r.U + r.iva)}</td></tr><tr class="tot"><td><b>Precio unitario total</b></td><td><b>${$$(r.PU)}</b></td></tr>` : ''}</table>
      ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function presPanel(m, r) {
    const p = m.pres;
    let x = `<div class="card"><h3>Presupuesto de obra</h3><label class="field"><span>Proyecto</span>${inT('data-pp="name"', p.name, 'opcional')}</label></div>`;
    x += `<div class="card"><h3>Ítems <small>capítulo · APU · cantidad</small></h3>`;
    if (!p.items.length) x += `<p class="empty-note">Primero arma los APU en la otra pestaña; luego agrega aquí cada ítem con su cantidad de obra. El valor unitario es el costo directo del APU.</p>`;
    p.items.forEach((it, i) => {
      const a = m.list.find(q => q.id === it.apu);
      x += `<div class="ap-row it"><span class="ap-c">${inT(`data-pi="${i}" data-f="cap"`, it.cap, 'Capítulo (opcional)')}</span>
        <select data-pi="${i}" data-f="apu"><option value="">Elige el APU…</option>${m.list.map(q => `<option value="${q.id}"${q.id === it.apu ? ' selected' : ''}>${esc(q.name || 'Sin nombre')} (${esc(q.unit || '')})</option>`).join('')}</select>
        ${inN(`data-pi="${i}" data-f="qty"`, it.qty, `cantidad${a ? ' (' + (a.unit || '') + ')' : ''}`)}<button class="tbtn icon sm" data-act="ppDel" data-i="${i}">✕</button></div>`;
    });
    x += `<button class="btn block" data-act="ppAdd">+ Agregar ítem</button></div>`;
    x += `<div class="card"><h3>AIU del presupuesto</h3><div class="grid3">${fNum('Administración', 'data-pp="A"', p.A, '%')}${fNum('Imprevistos', 'data-pp="I"', p.I, '%')}${fNum('Utilidad', 'data-pp="U"', p.U, '%')}</div>
      <label class="check"><input type="checkbox" data-pp="iva"${p.iva ? ' checked' : ''}> IVA del 19 % sobre la utilidad</label></div>`;
    if (r.errors.length) return x + Hh().msgCard(r);
    x += `<div class="card"><h3>Resumen</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Ítem</th><th>Cant.</th><th>V. unit.</th><th>Valor</th></tr>
      ${r.items.map(q => `<tr><td>${esc(q.name)}</td><td>${fmtN(q.qty)} ${esc(q.unit)}</td><td>${$$(q.vu, 0)}</td><td>${$$(q.v, 0)}</td></tr>`).join('')}</table></div>
      <table class="rtbl soil-res mo-res"><tr class="tot"><td><b>Costo directo</b></td><td><b>${$$(r.CD, 0)}</b></td></tr>
      <tr><td>Administración ${pc(p.A || 0)}</td><td>${$$(r.A, 0)}</td></tr><tr><td>Imprevistos ${pc(p.I || 0)}</td><td>${$$(r.I, 0)}</td></tr><tr><td>Utilidad ${pc(p.U || 0)}</td><td>${$$(r.U, 0)}</td></tr>
      ${r.iva ? `<tr><td>IVA (19 % de la utilidad)</td><td>${$$(r.iva, 0)}</td></tr>` : ''}
      <tr class="tot"><td><b>Valor total</b></td><td><b>${$$(r.total, 0)}</b></td></tr></table>
      ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function panel() {
    const m = model(), r = run(m);
    return Hh().seg('mode', m.mode, [['apu', 'APU'], ['pres', 'Presupuesto de obra']]) + (m.mode === 'pres' ? presPanel(m, r) : apuPanel(m, r));
  }

  function change(t) {
    const m = model(), a = m.list[m.cur], p = m.pres;
    const num = () => { const v = parseMoney(t.value); return v === null ? null : isFinite(v) ? v : undefined; };
    const setRow = (row, f, text) => { if (text.indexOf(f) >= 0) { row[f] = t.value; return true; } const v = num(); if (v !== undefined) row[f] = v; return true; };
    if (t.dataset.ap) {
      const k = t.dataset.ap;
      if (k === 'cur') { m.cur = +t.value; return true; }
      if (k === 'name' || k === 'unit') { a[k] = t.value; return true; }
      const v = num();
      if (v === undefined) return true;
      if (k === 'herr') a.herr = v == null ? 0 : v; else a.mo[k] = v;
      return true;
    }
    if (t.dataset.ae != null) return setRow(a.eq[+t.dataset.ae], t.dataset.f, ['c', 'u']);
    if (t.dataset.am != null) return setRow(a.mat[+t.dataset.am], t.dataset.f, ['c', 'u']);
    if (t.dataset.at != null) return setRow(a.tr[+t.dataset.at], t.dataset.f, ['c', 'u']);
    if (t.dataset.aw != null) return setRow(a.mo.rows[+t.dataset.aw], t.dataset.f, ['c']);
    if (t.dataset.aa) { const k = t.dataset.aa; if (k === 'on' || k === 'iva') { a.aiu[k] = t.checked; return true; } const v = num(); if (v !== undefined) a.aiu[k] = v; return true; }
    if (t.dataset.pp) { const k = t.dataset.pp; if (k === 'name') { p.name = t.value; return true; } if (k === 'iva') { p.iva = t.checked; return true; } const v = num(); if (v !== undefined) p[k] = v; return true; }
    if (t.dataset.pi != null) {
      const it = p.items[+t.dataset.pi], f = t.dataset.f;
      if (f === 'cap') { it.cap = t.value; return true; }
      if (f === 'apu') { it.apu = t.value ? +t.value : null; return true; }
      const v = num(); if (v !== undefined) it.qty = v; return true;
    }
    return false;
  }
  function click(act, b) {
    const m = model(), a = m.list[m.cur], i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'apNew': m.list.push(newApu()); m.cur = m.list.length - 1; return true;
      case 'apDup': { const c = JSON.parse(JSON.stringify(a)); c.id = nextId++; c.name = (a.name || 'APU') + ' (copia)'; m.list.splice(m.cur + 1, 0, c); m.cur++; return true; }
      case 'apDel': if (m.list.length > 1) { const id = a.id; m.list.splice(m.cur, 1); m.cur = Math.max(0, m.cur - 1); m.pres.items.forEach(it => { if (it.apu === id) it.apu = null; }); } return true;
      case 'apAddR': {
        const k = b.dataset.k;
        if (k === 'eq') a.eq.push({ c: '', u: 'día', tar: null, rend: null });
        else if (k === 'mat') a.mat.push({ c: '', u: '', q: null, desp: null, pr: null });
        else if (k === 'tr') a.tr.push({ c: '', u: 'm³·km', q: null, d: null, tar: null });
        else a.mo.rows.push({ c: '', n: 1, jornal: null, factor: null });
        return true;
      }
      case 'apDelR': { const k = b.dataset.k; (k === 'mo' ? a.mo.rows : a[k]).splice(i, 1); return true; }
      case 'apCrew': {
        const L = MO(), mm = L.model(), cr = L.crew(mm.p, mm.crew, mm.p.arl);
        if (cr.errors.length) { ARM.app.toast('Primero arma la cuadrilla en el tema «Costo de mano de obra».'); return false; }
        a.mo.rows = cr.rows.map(q => ({ c: q.cargo, n: q.n, jornal: Math.round(q.sal / 30 * 100) / 100, factor: Math.round(q.w.factor * 10000) / 10000 }));
        ARM.app.toast(`Cuadrilla traída: ${cr.rows.map(q => `${fmtN(q.n)} ${q.cargo}`).join(', ')}. Indica su rendimiento.`);
        return true;
      }
      case 'ppAdd': m.pres.items.push({ cap: '', apu: null, qty: null }); return true;
      case 'ppDel': m.pres.items.splice(i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- dibujo ---------- */
  const COL = { eq: '#14b8a6', herr: '#94a3b8', mat: '#3b82f6', tr: '#64748b', mo: '#f59e0b', aiu: '#10b981' };
  const wrap = (W, H, g, cls) => `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
  function figure(m, W, H, cls) {
    const r = run(m);
    if (r.errors.length) {
      const svg = wrap(W, H, `<text class="mo-ph" x="${W / 2}" y="${H / 2}" text-anchor="middle">${m.mode === 'pres' ? 'Agrega los ítems del presupuesto' : 'Agrega los recursos de la actividad'}</text>`, cls);
      return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    }
    const ml = 40, mr = 40, bw = W - ml - mr;
    let g = '';
    if (m.mode === 'apu') {
      const a = m.list[m.cur];
      const parts = [['Equipo', r.tEq, COL.eq], ['Herramienta menor', r.herr, COL.herr], ['Materiales', r.tMat, COL.mat], ['Transporte', r.tTr, COL.tr], ['Mano de obra', r.mo, COL.mo]];
      if (r.aiuOn) parts.push(['AIU' + (r.iva ? ' + IVA' : ''), r.A + r.I + r.U + r.iva, COL.aiu]);
      const y = 118, bh = 54;
      g += `<text class="mo-tt" x="${ml}" y="${y - 66}">${esc(a.name || 'Actividad')}</text>`;
      g += `<text class="mo-l" x="${ml}" y="${y - 44}">precio unitario por ${esc(a.unit || 'unidad')}: <tspan class="mo-v">${$$(r.PU, 0)}</tspan>${r.aiuOn ? ` (costo directo ${$$(r.CD, 0)})` : ''}</text>`;
      let x = ml;
      parts.forEach(([n, v, c]) => { const w = r.PU > 0 ? v / r.PU * bw : 0; if (w <= 0) return; g += `<rect x="${x}" y="${y}" width="${w}" height="${bh}" fill="${c}"/>`; if (w > 52) g += `<text class="mo-in" x="${x + w / 2}" y="${y + bh / 2 + 5}" text-anchor="middle">${fmtN(100 * v / r.PU, 1)} %</text>`; x += w; });
      const ly = y + bh + 40, colW = bw / 3;
      parts.forEach(([n, v, c], i) => { const cx = ml + (i % 3) * colW, cy = ly + Math.floor(i / 3) * 46; g += `<rect x="${cx}" y="${cy - 11}" width="14" height="14" rx="3" fill="${c}"/><text class="mo-l" x="${cx + 22}" y="${cy}">${n}</text><text class="mo-v" x="${cx + 22}" y="${cy + 18}">${$$(v, 0)}</text>`; });
      // detalle de recursos
      const rows = [].concat(r.eq.map(q => [q.c || 'Equipo', q.v, COL.eq]), r.mat.map(q => [q.c || 'Material', q.v, COL.mat]), r.tr.map(q => [q.c || 'Transporte', q.v, COL.tr]), r.moRows.length ? [[`Cuadrilla (${r.moRows.map(q => `${fmtN(q.n)} ${q.c || ''}`).join(' + ')})`, r.mo, COL.mo]] : []).filter(q => ok(q[1]));
      const ty = ly + Math.ceil(parts.length / 3) * 46 + 26, rowH = 24, max = Math.max(1, ...rows.map(q => q[1]));
      if (ty + rowH < H) {
        g += `<text class="mo-tt sm" x="${ml}" y="${ty}">Aporte de cada recurso por ${esc(a.unit || 'unidad')}</text>`;
        rows.forEach(([n, v, c], i) => {
          const yy = ty + 16 + i * rowH;
          if (yy + rowH > H) return;
          const w = v / max * (bw * 0.42);
          g += `<text class="mo-d" x="${ml}" y="${yy + 14}">${esc(n.length > 44 ? n.slice(0, 43) + '…' : n)}</text><rect x="${ml + bw * 0.45}" y="${yy + 3}" width="${Math.max(2, w)}" height="14" rx="2" fill="${c}"/><text class="mo-d v" x="${ml + bw * 0.45 + Math.max(2, w) + 8}" y="${yy + 14}">${$$(v, 0)}</text>`;
        });
      }
      return { svg: wrap(W, H, g, cls) };
    }
    // presupuesto: incidencia de cada ítem
    g += `<text class="mo-tt" x="${ml}" y="40">${esc(m.pres.name || 'Presupuesto de obra')}</text><text class="mo-l" x="${ml}" y="62">costo directo ${$$(r.CD, 0)} + AIU ${$$(r.A + r.I + r.U, 0)}${r.iva ? ` + IVA ${$$(r.iva, 0)}` : ''} = <tspan class="mo-v">${$$(r.total, 0)}</tspan></text>`;
    const items = r.items.filter(q => ok(q.v)).sort((p1, p2) => p2.v - p1.v), lw = Math.min(300, bw * 0.4), rowH = Math.min(44, (H - 110) / Math.max(items.length, 1));
    const max = Math.max(1, ...items.map(q => q.v));
    items.forEach((q, i) => {
      const y = 92 + i * rowH, w = q.v / max * (bw - lw - 150);
      g += `<text class="mo-l" x="${ml}" y="${y + rowH / 2}">${esc(q.name.length > 40 ? q.name.slice(0, 39) + '…' : q.name)}</text><text class="mo-d" x="${ml}" y="${y + rowH / 2 + 15}">${esc(q.cap)}${q.cap ? ' · ' : ''}${fmtN(q.qty)} ${esc(q.unit)} × ${$$(q.vu, 0)}</text>`;
      g += `<rect x="${ml + lw}" y="${y + 6}" width="${Math.max(2, w)}" height="${rowH - 16}" rx="3" fill="${COL.mat}"/><text class="mo-v sm" x="${ml + lw + Math.max(2, w) + 8}" y="${y + rowH / 2 + 4}">${$$(q.v, 0)} · ${pc(q.inc, 1)}</text>`;
    });
    return { svg: wrap(W, H, g, cls) };
  }

  /* ---------- paso a paso ---------- */
  const eq = (l, b) => F.eqLine(l, b, '');
  function apuSteps(a, r, P) {
    const u = esc(a.unit || 'unidad');
    if (r.eq.length || a.herr) {
      let h = '';
      if (r.eq.length) {
        h += `<table class="rtbl"><tr><th>Equipo</th><th>Unidad</th><th>Tarifa</th><th>Rendimiento</th><th>Valor por ${u}</th></tr>${r.eq.map(q => `<tr><td>${esc(q.c)}</td><td>${esc(q.u || '')}</td><td>${$$(q.tar, 0)}</td><td>${fmtN(q.rend)} ${u}/${esc(q.u || '')}</td><td>${$$(q.v)}</td></tr>`).join('')}</table>`;
        r.eq.forEach(q => { if (ok(q.v)) h += eq(q.c || 'Equipo', `tarifa ÷ rendimiento = ${$$(q.tar)} ÷ ${fmtN(q.rend)} = <b>${$$(q.v)}</b>`); });
      }
      h += eq('Herramienta menor', `${fmtN(a.herr || 0)} % × mano de obra = ${fmtN(a.herr || 0)} % × ${$$(r.mo)} = <b>${$$(r.herr)}</b>`);
      h += eq('Subtotal equipo y herramienta', `<b>${$$(r.tEq + r.herr)}</b>`);
      P.push({ title: '1. Equipo y herramienta', html: h });
    }
    if (r.mat.length) {
      let h = `<table class="rtbl"><tr><th>Material</th><th>Unidad</th><th>Cantidad</th><th>Desperdicio</th><th>Cantidad con desp.</th><th>Precio</th><th>Valor</th></tr>${r.mat.map(q => `<tr><td>${esc(q.c)}</td><td>${esc(q.u || '')}</td><td>${fmtN(q.q, 4)}</td><td>${pc(q.desp || 0)}</td><td>${fmtN(q.qd, 4)}</td><td>${$$(q.pr, 0)}</td><td>${$$(q.v)}</td></tr>`).join('')}</table>`;
      r.mat.forEach(q => { if (ok(q.v)) h += eq(q.c || 'Material', `${fmtN(q.q, 4)} × (1 + ${fmtN(q.desp || 0)} %) × ${$$(q.pr)} = ${fmtN(q.qd, 4)} × ${$$(q.pr)} = <b>${$$(q.v)}</b>`); });
      h += eq('Subtotal materiales', `<b>${$$(r.tMat)}</b>`);
      P.push({ title: '2. Materiales', html: h });
    }
    if (r.tr.length) {
      let h = '';
      r.tr.forEach(q => { if (ok(q.v)) h += eq(q.c || 'Transporte', `${fmtN(q.q, 4)} ${esc(q.u || '')} × ${fmtN(q.d > 0 ? q.d : 1)} km × ${$$(q.tar)} = <b>${$$(q.v)}</b>`); });
      h += eq('Subtotal transporte', `<b>${$$(r.tTr)}</b>`);
      P.push({ title: '3. Transporte', html: h });
    }
    if (r.moRows.length) {
      let h = `<table class="rtbl"><tr><th>Cargo</th><th>Personas</th><th>Jornal básico</th><th>Factor prestacional</th><th>Costo por día</th></tr>${r.moRows.map(q => `<tr><td>${esc(q.c)}</td><td>${fmtN(q.n)}</td><td>${$$(q.jornal, 0)}</td><td>${fmtN(q.f, 4)}</td><td>${$$(q.dia, 0)}</td></tr>`).join('')}</table>`;
      h += eq('Cuadrilla por día', `${r.moRows.map(q => `${fmtN(q.n)} × ${$$(q.jornal)} × ${fmtN(q.f, 4)}`).join(' + ')} = <b>${$$(r.moDia)}</b>`);
      h += eq('Mano de obra por ' + u, `cuadrilla por día ÷ rendimiento = ${$$(r.moDia)} ÷ ${fmtN(a.mo.rend)} ${u}/día = <b>${$$(r.mo)}</b>`);
      h += '<p class="rnote">El factor prestacional convierte el jornal básico en el costo real para el empleador (prestaciones, seguridad social y parafiscales); se calcula en el tema «Costo de mano de obra».</p>';
      P.push({ title: '4. Mano de obra', html: h });
    }
    let h = eq('Costo directo', `equipo + herramienta + materiales + transporte + mano de obra = ${$$(r.tEq)} + ${$$(r.herr)} + ${$$(r.tMat)} + ${$$(r.tTr)} + ${$$(r.mo)} = <b>${$$(r.CD)}</b> por ${u}`);
    if (r.aiuOn) {
      h += eq('AIU', `A ${fmtN(a.aiu.A || 0)} % + I ${fmtN(a.aiu.I || 0)} % + U ${fmtN(a.aiu.U || 0)} % del CD = ${$$(r.A)} + ${$$(r.I)} + ${$$(r.U)}`);
      if (r.iva) h += eq('IVA', `19 % × ${$$(r.U)} = ${$$(r.iva)}`);
      h += eq('Precio unitario', `<b>${$$(r.PU)}</b> por ${u}`);
    }
    P.push({ title: 'Precio unitario', html: h });
  }
  function build() {
    const m = model(), r = run(m);
    const isP = m.mode === 'pres', a = m.list[m.cur];
    const doc = { name: isP ? 'Presupuesto de obra' : 'Análisis de precio unitario (APU)', sub: `${esc(isP ? (m.pres.name || 'Proyecto') : (a.name || 'Actividad') + ' · por ' + (a.unit || 'unidad'))} · valores en pesos colombianos (COP)`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(m, 900, 440, 'fig').svg;
    if (!isP) { doc.caption = 'Composición del precio unitario.'; apuSteps(a, r, doc.steps); return doc; }
    doc.caption = 'Valor e incidencia de cada ítem en el costo directo.';
    const P = doc.steps, p = m.pres;
    let h = `<table class="rtbl"><tr><th>Capítulo</th><th>Ítem</th><th>Unidad</th><th>Cantidad</th><th>Valor unitario</th><th>Valor parcial</th><th>Incidencia</th></tr>${r.items.map(q => `<tr><td>${esc(q.cap)}</td><td>${esc(q.name)}</td><td>${esc(q.unit)}</td><td>${fmtN(q.qty)}</td><td>${$$(q.vu, 0)}</td><td>${$$(q.v, 0)}</td><td>${pc(q.inc, 2)}</td></tr>`).join('')}</table>`;
    r.items.forEach(q => { if (ok(q.v)) h += eq(q.name, `${fmtN(q.qty)} ${esc(q.unit)} × ${$$(q.vu)} = <b>${$$(q.v)}</b>`); });
    P.push({ title: 'Cantidades por valor unitario', html: h + '<p class="rnote">El valor unitario de cada ítem es el costo directo de su APU.</p>' });
    h = r.caps.map(c => eq(c.k, `<b>${$$(c.v)}</b> (${pc(c.inc)} del costo directo)`)).join('');
    h += eq('Costo directo', `Σ valores parciales = <b>${$$(r.CD)}</b>`);
    P.push({ title: 'Costo directo por capítulo', html: h });
    h = eq('Administración', `${fmtN(p.A || 0)} % × ${$$(r.CD)} = <b>${$$(r.A)}</b>`) + eq('Imprevistos', `${fmtN(p.I || 0)} % × ${$$(r.CD)} = <b>${$$(r.I)}</b>`) + eq('Utilidad', `${fmtN(p.U || 0)} % × ${$$(r.CD)} = <b>${$$(r.U)}</b>`);
    if (r.iva) h += eq('IVA sobre la utilidad', `19 % × ${$$(r.U)} = <b>${$$(r.iva)}</b>`);
    h += eq('Valor total', `${$$(r.CD)} + ${$$(r.A)} + ${$$(r.I)} + ${$$(r.U)}${r.iva ? ` + ${$$(r.iva)}` : ''} = <b>${$$(r.total)}</b>`);
    P.push({ title: 'AIU y valor total', html: h });
    m.list.filter(q => r.items.some(it => it.apu === q)).forEach(q => {
      const c = calc(q);
      if (c.errors.length) return;
      P.push({ title: `APU: ${q.name || 'sin nombre'} (por ${q.unit || 'unidad'})`, html: `<p>Costo directo unitario: <b>${$$(c.CD)}</b> = equipo ${$$(c.tEq)} + herramienta ${$$(c.herr)} + materiales ${$$(c.tMat)} + transporte ${$$(c.tTr)} + mano de obra ${$$(c.mo)}.</p>` });
    });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.apu = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { S.model.apu = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = Object.assign(defaults(), ex.make()); S.model.apu = d; } })),
  };
  ARM.obrasAPU = { calc, budget, run, model };
})(window.ARM = window.ARM || {});
