/* FEYStruc — modo Obras: presupuesto.
   1) Clasificación de gastos en costos directos (materiales, mano de obra, equipo, transporte, subcontratos)
      e indirectos (administración, imprevistos, utilidad → AIU), con IVA opcional sobre la utilidad.
   2) Cantidades: maquinaria (tarifa × horas) y materiales por dosificación (cantidad por unidad × cantidad de obra × precio). */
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
  const CLASSES = [
    ['mat', 'Materiales', 'D'], ['mo', 'Mano de obra', 'D'], ['eq', 'Equipo y herramienta', 'D'], ['tr', 'Transporte', 'D'], ['sub', 'Subcontratos', 'D'],
    ['adm', 'Administración', 'A'], ['imp', 'Imprevistos', 'I'], ['uti', 'Utilidad', 'U'],
  ];
  const clsOf = k => CLASSES.find(c => c[0] === k) || CLASSES[0];
  function defaults() {
    return {
      mode: 'aiu',
      a: { name: '', V: null, rows: [], impPct: null, utiPct: null, admPct: null, iva: false, ivaPct: 19 },
      q: { name: '', machines: [], qty: null, qtyUnit: 'm³', mats: [] },
    };
  }
  function model() {
    if (!S.model.pres) S.model.pres = defaults();
    const d = defaults(), m = S.model.pres;
    if (m.mode == null) m.mode = d.mode;
    ['a', 'q'].forEach(k => { if (!m[k]) m[k] = d[k]; Object.keys(d[k]).forEach(q => { if (!(q in m[k])) m[k][q] = d[k][q]; }); });
    return m;
  }
  const EXAMPLES = [
    { name: 'Constructora SOLVIAL: muro de contención ciclópeo de 30 m (valor $35.000.000)', data: { mode: 'aiu', a: { name: 'Muro de contención en concreto ciclópeo, 30 m', V: 35000000, impPct: 5,
      rows: [{ c: 'Compra de cemento, grava, arena y agua', v: 12000000, k: 'mat' }, { c: 'Pago a 4 obreros durante 10 días', v: 8000000, k: 'mo' }, { c: 'Alquiler de mezcladora y vibrador por 10 días', v: 3000000, k: 'eq' },
        { c: 'Seguro de responsabilidad civil del proyecto', v: 1200000, k: 'adm' }, { c: 'Viáticos del residente de obra (transporte y hotel)', v: 1800000, k: 'adm' }, { c: 'Mano de obra del oficial de obra', v: 2500000, k: 'mo' }, { c: 'Utilidad esperada del contratista', v: 4000000, k: 'uti' }] } } },
    { name: 'Edificación de 4 pisos × 400 m²: maquinaria y materiales para 150 m³ de concreto', data: { mode: 'cant', q: { name: 'Edificación residencial de 4 pisos', qty: 150, qtyUnit: 'm³',
      machines: [{ c: 'Excavadora', tar: 230000, h: 100 }, { c: 'Mezcladora de cemento', tar: 138000, h: 200 }, { c: 'Grúa', tar: 322000, h: 120 }],
      mats: [{ c: 'Cemento', u: 'bolsas', per: 10, pr: null }, { c: 'Arena', u: 'm³', per: 0.5, pr: null }, { c: 'Grava', u: 'm³', per: 0.5, pr: null }] } } },
  ];

  /* ---------- cálculo ---------- */
  function aiu(a) {
    const r = { errors: [], warnings: [] };
    if (!a.rows.length) { r.errors.push('Agrega los gastos del proyecto y su clase (material, mano de obra, administración…).'); r.incomplete = true; return r; }
    const by = {};
    CLASSES.forEach(([k]) => { by[k] = 0; });
    a.rows.forEach(x => { if (ok(x.v)) by[x.k || 'mat'] += x.v; });
    if (a.rows.some(x => !ok(x.v))) r.warnings.push('Hay gastos sin valor: se toman como cero.');
    r.by = by;
    r.CD = CLASSES.filter(c => c[2] === 'D').reduce((s, [k]) => s + by[k], 0);
    if (!(r.CD > 0)) { r.errors.push('No hay costos directos (materiales, mano de obra, equipo, transporte o subcontratos).'); r.incomplete = true; return r; }
    const part = (key, pct, label) => {
      const listed = by[key], fromPct = ok(pct) ? r.CD * pct / 100 : 0;
      return { listed, fromPct, v: listed + fromPct, pct: ok(pct) ? pct : null, label };
    };
    r.A = part('adm', a.admPct, 'Administración');
    r.I = part('imp', a.impPct, 'Imprevistos');
    r.U = part('uti', a.utiPct, 'Utilidad');
    r.AIU = r.A.v + r.I.v + r.U.v;
    r.pA = 100 * r.A.v / r.CD; r.pI = 100 * r.I.v / r.CD; r.pU = 100 * r.U.v / r.CD; r.pAIU = 100 * r.AIU / r.CD;
    r.iva = a.iva ? r.U.v * (a.ivaPct || 19) / 100 : 0;
    r.total = r.CD + r.AIU + r.iva;
    r.V = a.V > 0 ? a.V : null;
    if (r.V) { r.diff = r.V - r.total; }
    return r;
  }
  function quantities(q) {
    const r = { errors: [], warnings: [] };
    if (!q.machines.length && !q.mats.length) { r.errors.push('Agrega la maquinaria (tarifa por hora y horas) o los materiales por unidad de obra.'); r.incomplete = true; return r; }
    r.machines = q.machines.map(x => ({ c: x.c, tar: x.tar, h: x.h, v: ok(x.tar) && ok(x.h) ? x.tar * x.h : null }));
    r.mach = r.machines.reduce((s, x) => s + (ok(x.v) ? x.v : 0), 0);
    if (q.mats.length && !(q.qty > 0)) { r.errors.push('Indica la cantidad de obra (por ejemplo, los m³ de concreto) para calcular los materiales.'); r.incomplete = true; return r; }
    r.mats = q.mats.map(x => { const n = ok(x.per) && q.qty > 0 ? x.per * q.qty : null; return { c: x.c, u: x.u, per: x.per, pr: x.pr, n, v: ok(n) && ok(x.pr) ? n * x.pr : null }; });
    r.mat = r.mats.reduce((s, x) => s + (ok(x.v) ? x.v : 0), 0);
    r.missingPrice = r.mats.some(x => ok(x.n) && !ok(x.pr));
    if (r.missingPrice) r.warnings.push('Faltan precios unitarios de algunos materiales: se muestran sus cantidades, pero su costo no se suma.');
    if (r.machines.some(x => !ok(x.v))) r.warnings.push('Hay maquinaria sin tarifa u horas: no se suma.');
    r.total = r.mach + r.mat;
    return r;
  }
  function run(m) { return m.mode === 'cant' ? quantities(m.q) : aiu(m.a); }

  /* ---------- panel ---------- */
  const fMoney = (label, attr, v, ph) => `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" ${attr} value="${moneyInp(v)}" placeholder="${ph || ''}"></label>`;
  const fNum = (label, attr, v, unit, ph) => `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attr} value="${numInp(v)}" placeholder="${ph || ''}"></label>`;
  function panel() {
    const m = model(), h = Hh(), r = run(m);
    let x = h.seg('mode', m.mode, [['aiu', 'Clasificación y AIU'], ['cant', 'Maquinaria y materiales']]);
    if (m.mode === 'aiu') {
      const a = m.a;
      x += `<div class="card"><h3>Proyecto</h3><div class="grid2">
        <label class="field"><span>Proyecto</span><input type="text" data-pa="name" value="${esc(a.name)}" placeholder="opcional"></label>${fMoney('Valor del proyecto (para comparar)', 'data-pa="V"', a.V, 'opcional')}</div></div>`;
      x += `<div class="card"><h3>Gastos <small>concepto · valor · clase</small></h3>`;
      if (!a.rows.length) x += `<p class="empty-note">Agrega cada gasto y elige su clase: los materiales, la mano de obra, el equipo, el transporte y los subcontratos son costos directos; la administración, los imprevistos y la utilidad forman el AIU.</p>`;
      a.rows.forEach((row, i) => {
        x += `<div class="pr-row"><input type="text" data-pr="${i}" data-f="c" value="${esc(row.c)}" placeholder="Concepto"><input type="text" inputmode="decimal" class="num" data-pr="${i}" data-f="v" value="${moneyInp(row.v)}" placeholder="Valor">
          <select data-pr="${i}" data-f="k">${CLASSES.map(([k, n, g]) => `<option value="${k}"${k === (row.k || 'mat') ? ' selected' : ''}>${n}${g === 'D' ? '' : ` (${g})`}</option>`).join('')}</select>
          <button class="tbtn icon sm" data-act="prDel" data-i="${i}" title="Quitar">✕</button></div>`;
      });
      x += `<button class="btn block" data-act="prAdd">+ Agregar gasto</button></div>`;
      x += `<div class="card"><h3>Porcentajes sobre el costo directo <small>opcional</small></h3><div class="grid3">
        ${fNum('Administración', 'data-pa="admPct"', a.admPct, '%', '—')}${fNum('Imprevistos', 'data-pa="impPct"', a.impPct, '%', '—')}${fNum('Utilidad', 'data-pa="utiPct"', a.utiPct, '%', '—')}</div>
        <p class="rnote">Se suman a los valores de la lista de esa clase. Úsalos cuando el dato venga como porcentaje (por ejemplo, imprevistos del 5 %).</p>
        <label class="check"><input type="checkbox" data-pa="iva"${a.iva ? ' checked' : ''}> IVA sobre la utilidad</label>
        ${a.iva ? fNum('IVA', 'data-pa="ivaPct"', a.ivaPct, '%') : ''}</div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Presupuesto</h3><table class="rtbl soil-res mo-res">
          ${CLASSES.filter(c => c[2] === 'D' && r.by[c[0]]).map(([k, n]) => `<tr><td>${n}</td><td>${$$(r.by[k])}</td></tr>`).join('')}
          <tr class="tot"><td><b>Costo directo (CD)</b></td><td><b>${$$(r.CD)}</b></td></tr>
          <tr><td>Administración (A) · ${pc(r.pA)}</td><td>${$$(r.A.v)}</td></tr>
          <tr><td>Imprevistos (I) · ${pc(r.pI)}</td><td>${$$(r.I.v)}</td></tr>
          <tr><td>Utilidad (U) · ${pc(r.pU)}</td><td>${$$(r.U.v)}</td></tr>
          <tr><td>AIU · ${pc(r.pAIU)}</td><td>${$$(r.AIU)}</td></tr>
          ${r.iva ? `<tr><td>IVA sobre la utilidad</td><td>${$$(r.iva)}</td></tr>` : ''}
          <tr class="tot"><td><b>Valor total del presupuesto</b></td><td><b>${$$(r.total)}</b></td></tr>
          ${r.V ? `<tr><td>Valor del proyecto</td><td>${$$(r.V)}</td></tr><tr><td>${r.diff >= 0 ? 'Margen sin asignar' : 'Faltante'}</td><td><b class="${r.diff < 0 ? 'badv' : 'okv'}">${$$(r.diff)}</b></td></tr>` : ''}</table>
          ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
      return x;
    }
    const q = m.q;
    x += `<div class="card"><h3>Proyecto</h3><label class="field"><span>Proyecto</span><input type="text" data-pq="name" value="${esc(q.name)}" placeholder="opcional"></label></div>`;
    x += `<div class="card"><h3>Maquinaria <small>tarifa por hora × horas</small></h3>`;
    if (!q.machines.length) x += `<p class="empty-note">Agrega cada máquina con su tarifa por hora y las horas estimadas de trabajo.</p>`;
    q.machines.forEach((row, i) => {
      x += `<div class="pr-row q"><input type="text" data-pm="${i}" data-f="c" value="${esc(row.c)}" placeholder="Máquina"><input type="text" inputmode="decimal" class="num" data-pm="${i}" data-f="tar" value="${moneyInp(row.tar)}" placeholder="$/hora"><input type="text" inputmode="decimal" class="num sm" data-pm="${i}" data-f="h" value="${numInp(row.h)}" placeholder="horas"><button class="tbtn icon sm" data-act="pqDelM" data-i="${i}" title="Quitar">✕</button></div>`;
    });
    x += `<button class="btn block" data-act="pqAddM">+ Agregar máquina</button></div>`;
    x += `<div class="card"><h3>Materiales por unidad de obra</h3><div class="grid2">${fNum('Cantidad de obra', 'data-pq="qty"', q.qty, '', 'p. ej. 150')}<label class="field"><span>Unidad de la obra</span><input type="text" data-pq="qtyUnit" value="${esc(q.qtyUnit)}" placeholder="m³"></label></div>`;
    if (!q.mats.length) x += `<p class="empty-note">Agrega cada material con su cantidad por unidad de obra (por ejemplo, 10 bolsas de cemento por m³; 1 m³ de arena por cada 2 m³ es 0,5) y su precio unitario.</p>`;
    q.mats.forEach((row, i) => {
      x += `<div class="pr-row m"><input type="text" data-pt="${i}" data-f="c" value="${esc(row.c)}" placeholder="Material"><input type="text" inputmode="decimal" class="num sm" data-pt="${i}" data-f="per" value="${numInp(row.per)}" placeholder="por ${esc(q.qtyUnit || 'unidad')}" title="Cantidad por ${esc(q.qtyUnit || 'unidad')} de obra"><input type="text" class="sm" data-pt="${i}" data-f="u" value="${esc(row.u || '')}" placeholder="unidad"><input type="text" inputmode="decimal" class="num" data-pt="${i}" data-f="pr" value="${moneyInp(row.pr)}" placeholder="$/unidad"><button class="tbtn icon sm" data-act="pqDelT" data-i="${i}" title="Quitar">✕</button></div>`;
    });
    x += `<button class="btn block" data-act="pqAddT">+ Agregar material</button></div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Concepto</th><th>Cantidad</th><th>Costo</th></tr>
        ${r.machines.map(y => `<tr><td>${esc(y.c || 'Máquina')}</td><td>${fmtN(y.h)} h</td><td>${$$(y.v, 0)}</td></tr>`).join('')}
        ${r.mats.map(y => `<tr><td>${esc(y.c || 'Material')}</td><td>${fmtN(y.n, 3)} ${esc(y.u || '')}</td><td>${ok(y.v) ? $$(y.v, 0) : '<em>sin precio</em>'}</td></tr>`).join('')}</table></div>
        <table class="rtbl soil-res mo-res"><tr><td>Maquinaria</td><td>${$$(r.mach, 0)}</td></tr><tr><td>Materiales</td><td>${$$(r.mat, 0)}</td></tr>
        <tr class="tot"><td><b>Costo total</b></td><td><b>${$$(r.total, 0)}</b></td></tr></table>
        ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }

  function change(t) {
    const m = model(), a = m.a, q = m.q;
    const num = () => { const v = parseMoney(t.value); return v === null ? null : isFinite(v) ? v : undefined; };
    if (t.dataset.pa) {
      const k = t.dataset.pa;
      if (k === 'name') { a.name = t.value; return true; }
      if (k === 'iva') { a.iva = t.checked; return true; }
      const v = num(); if (v !== undefined) a[k] = v; return true;
    }
    if (t.dataset.pr != null) {
      const row = a.rows[+t.dataset.pr], f = t.dataset.f;
      if (f === 'c' || f === 'k') { row[f] = t.value; return true; }
      const v = num(); if (v !== undefined) row.v = v; return true;
    }
    if (t.dataset.pq) { const k = t.dataset.pq; if (k === 'name' || k === 'qtyUnit') { q[k] = t.value; return true; } const v = num(); if (v !== undefined) q[k] = v; return true; }
    if (t.dataset.pm != null) { const row = q.machines[+t.dataset.pm], f = t.dataset.f; if (f === 'c') { row.c = t.value; return true; } const v = num(); if (v !== undefined) row[f] = v; return true; }
    if (t.dataset.pt != null) { const row = q.mats[+t.dataset.pt], f = t.dataset.f; if (f === 'c' || f === 'u') { row[f] = t.value; return true; } const v = num(); if (v !== undefined) row[f] = v; return true; }
    return false;
  }
  function click(act, b) {
    const m = model(), i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'prAdd': m.a.rows.push({ c: '', v: null, k: 'mat' }); return true;
      case 'prDel': m.a.rows.splice(i, 1); return true;
      case 'pqAddM': m.q.machines.push({ c: '', tar: null, h: null }); return true;
      case 'pqDelM': m.q.machines.splice(i, 1); return true;
      case 'pqAddT': m.q.mats.push({ c: '', u: '', per: null, pr: null }); return true;
      case 'pqDelT': m.q.mats.splice(i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- dibujo ---------- */
  const COL = { mat: '#3b82f6', mo: '#0ea5e9', eq: '#14b8a6', tr: '#64748b', sub: '#6366f1', adm: '#f59e0b', imp: '#ef4444', uti: '#10b981', iva: '#a855f7' };
  const wrap = (W, H, g, cls) => `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
  function figure(m, W, H, cls) {
    const r = run(m);
    if (r.errors.length) {
      const svg = wrap(W, H, `<text class="mo-ph" x="${W / 2}" y="${H / 2}" text-anchor="middle">${m.mode === 'cant' ? 'Agrega la maquinaria y los materiales' : 'Agrega los gastos del proyecto'}</text>`, cls);
      return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    }
    let g = '';
    const ml = 40, mr = 40, bw = W - ml - mr;
    if (m.mode === 'aiu') {
      const parts = CLASSES.filter(c => c[2] === 'D' && r.by[c[0]]).map(([k, n]) => [n, r.by[k], COL[k]]);
      parts.push(['Administración', r.A.v, COL.adm], ['Imprevistos', r.I.v, COL.imp], ['Utilidad', r.U.v, COL.uti]);
      if (r.iva) parts.push(['IVA', r.iva, COL.iva]);
      const top = Math.max(r.total, r.V || 0), y = 120, bh = 56;
      g += `<text class="mo-tt" x="${ml}" y="${y - 64}">${esc(m.a.name || 'Proyecto')}: estructura del presupuesto</text>`;
      g += `<text class="mo-l" x="${ml}" y="${y - 42}">CD ${$$(r.CD, 0)} + AIU ${$$(r.AIU, 0)} (${pc(r.pAIU, 2)} del CD)${r.iva ? ` + IVA ${$$(r.iva, 0)}` : ''} = <tspan class="mo-v">${$$(r.total, 0)}</tspan></text>`;
      let x = ml;
      parts.forEach(([n, v, c]) => { const w = v / top * bw; if (w <= 0) return; g += `<rect x="${x}" y="${y}" width="${w}" height="${bh}" fill="${c}"/>`; if (w > 56) g += `<text class="mo-in" x="${x + w / 2}" y="${y + bh / 2 + 5}" text-anchor="middle">${fmtN(100 * v / r.total, 1)} %</text>`; x += w; });
      // llave del costo directo y del AIU
      const xCD = ml + r.CD / top * bw, xT = ml + r.total / top * bw;
      g += `<path d="M${ml} ${y + bh + 10}v8H${xCD}v-8" class="pr-brace"/><text class="mo-l" x="${(ml + xCD) / 2}" y="${y + bh + 34}" text-anchor="middle">costo directo</text>`;
      g += `<path d="M${xCD} ${y + bh + 10}v8H${xT}v-8" class="pr-brace"/><text class="mo-l" x="${(xCD + xT) / 2}" y="${y + bh + 34}" text-anchor="middle">AIU</text>`;
      if (r.V) { const xv = ml + r.V / top * bw; g += `<line x1="${xv}" y1="${y - 14}" x2="${xv}" y2="${y + bh + 6}" class="mo-mark"/><text class="mo-l" x="${xv}" y="${y - 18}" text-anchor="${xv > W - 140 ? 'end' : 'middle'}">valor del proyecto ${$$(r.V, 0)}</text>`; }
      const ly = y + bh + 74, colW = bw / 3;
      parts.forEach(([n, v, c], i) => { const cx = ml + (i % 3) * colW, cy = ly + Math.floor(i / 3) * 46; g += `<rect x="${cx}" y="${cy - 11}" width="14" height="14" rx="3" fill="${c}"/><text class="mo-l" x="${cx + 22}" y="${cy}">${n}</text><text class="mo-v" x="${cx + 22}" y="${cy + 18}">${$$(v, 0)}</text>`; });
      return { svg: wrap(W, H, g, cls) };
    }
    // cantidades: barras horizontales de costo
    const items = r.machines.filter(y => ok(y.v)).map(y => [y.c || 'Máquina', y.v, '#14b8a6', `${fmtN(y.h)} h × ${$$(y.tar, 0)}`])
      .concat(r.mats.map(y => [y.c || 'Material', ok(y.v) ? y.v : 0, '#3b82f6', `${fmtN(y.n, 2)} ${y.u || ''}${ok(y.pr) ? ` × ${$$(y.pr, 0)}` : ' (sin precio)'}`]));
    const max = Math.max(1, ...items.map(z => z[1]));
    g += `<text class="mo-tt" x="${ml}" y="40">${esc(m.q.name || 'Proyecto')}: maquinaria y materiales</text><text class="mo-l" x="${ml}" y="62">maquinaria ${$$(r.mach, 0)} + materiales ${$$(r.mat, 0)} = <tspan class="mo-v">${$$(r.total, 0)}</tspan></text>`;
    const lw = 170, rowH = Math.min(46, (H - 110) / Math.max(items.length, 1));
    items.forEach(([n, v, c, det], i) => {
      const y = 92 + i * rowH, w = v / max * (bw - lw - 120);
      g += `<text class="mo-l" x="${ml}" y="${y + rowH / 2}">${esc(n)}</text><rect x="${ml + lw}" y="${y + 4}" width="${Math.max(2, w)}" height="${rowH - 14}" rx="3" fill="${c}"/>`;
      g += `<text class="mo-v sm" x="${ml + lw + Math.max(2, w) + 8}" y="${y + rowH / 2}">${v ? $$(v, 0) : '—'}</text><text class="mo-d" x="${ml + lw + Math.max(2, w) + 8}" y="${y + rowH / 2 + 15}">${esc(det)}</text>`;
    });
    return { svg: wrap(W, H, g, cls) };
  }

  /* ---------- paso a paso ---------- */
  const eq = (l, b) => F.eqLine(l, b, '');
  function build() {
    const m = model(), r = run(m);
    const doc = { name: m.mode === 'cant' ? 'Presupuesto · maquinaria y materiales' : 'Presupuesto · clasificación de costos y AIU', sub: `${esc((m.mode === 'cant' ? m.q.name : m.a.name) || 'Proyecto')} · valores en pesos colombianos (COP)`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(m, 900, 420, 'fig').svg;
    const P = doc.steps;
    if (m.mode === 'aiu') {
      const a = m.a;
      doc.caption = 'Estructura del presupuesto: costo directo y AIU.';
      let h = `<table class="rtbl"><tr><th>Concepto</th><th>Clase</th><th>Tipo</th><th>Valor</th></tr>`;
      a.rows.forEach(row => { const c = clsOf(row.k); h += `<tr><td>${esc(row.c)}</td><td>${c[1]}</td><td>${c[2] === 'D' ? 'Costo directo' : 'Costo indirecto (' + c[2] + ')'}</td><td>${$$(row.v, 0)}</td></tr>`; });
      h += `</table><p class="rnote">Costos directos: los que se consumen en la obra misma (materiales, mano de obra, equipo, transporte, subcontratos). Costos indirectos: los que sostienen la organización y el negocio: administración (A), imprevistos (I) y utilidad (U).</p>`;
      P.push({ title: 'Clasificación de cada gasto', html: h });
      h = CLASSES.filter(c => c[2] === 'D' && r.by[c[0]]).map(([k, n]) => eq(n, `${a.rows.filter(x => (x.k || 'mat') === k).map(x => fmtN(x.v || 0)).join(' + ')} = <b>${$$(r.by[k])}</b>`)).join('');
      h += eq('Costo directo', `CD = ${CLASSES.filter(c => c[2] === 'D' && r.by[c[0]]).map(([k]) => fmtN(r.by[k])).join(' + ')} = <b>${$$(r.CD)}</b>`);
      P.push({ title: 'Costo directo', html: h });
      const one = (p, letter) => {
        let s;
        if (p.listed && p.pct != null) s = `${$$(p.listed)} (gastos de la lista) + ${fmtN(p.pct)} % × ${$$(r.CD)} = ${$$(p.listed)} + ${$$(p.fromPct)} = <b>${$$(p.v)}</b>`;
        else if (p.pct != null) s = `${fmtN(p.pct)} % × ${$$(r.CD)} = <b>${$$(p.v)}</b>`;
        else if (p.listed) s = `gastos de la lista = <b>${$$(p.v)}</b>`;
        else s = '<b>$ 0</b>';
        return eq(`${p.label} (${letter})`, `${s}; equivale al ${pc(100 * p.v / r.CD)} del costo directo`);
      };
      h = one(r.A, 'A') + one(r.I, 'I') + one(r.U, 'U');
      h += eq('AIU', `${$$(r.A.v)} + ${$$(r.I.v)} + ${$$(r.U.v)} = <b>${$$(r.AIU)}</b> = ${pc(r.pAIU)} del costo directo`);
      if (r.iva) h += eq('IVA sobre la utilidad', `${fmtN(a.ivaPct)} % × ${$$(r.U.v)} = <b>${$$(r.iva)}</b>`);
      P.push({ title: 'Administración, imprevistos y utilidad (AIU)', html: h });
      h = eq('Valor del presupuesto', `CD + AIU${r.iva ? ' + IVA' : ''} = ${$$(r.CD)} + ${$$(r.AIU)}${r.iva ? ` + ${$$(r.iva)}` : ''} = <b>${$$(r.total)}</b>`);
      if (r.V) h += eq('Frente al valor del proyecto', `${$$(r.V)} − ${$$(r.total)} = <b>${$$(r.diff)}</b>`) + `<p class="rnote">${r.diff >= 0 ? `El valor del proyecto cubre el presupuesto y quedan ${$$(r.diff)} sin asignar (podrían sumarse a la utilidad o a los imprevistos).` : `El presupuesto supera el valor del proyecto en ${$$(-r.diff)}: hay que reducir costos o renegociar.`}</p>`;
      P.push({ title: 'Valor total del presupuesto', html: h });
      return doc;
    }
    const q = m.q;
    doc.caption = 'Costo de cada máquina y de cada material.';
    if (r.machines.length) {
      let h = r.machines.map(y => eq(y.c || 'Máquina', ok(y.v) ? `${$$(y.tar)}/h × ${fmtN(y.h)} h = <b>${$$(y.v)}</b>` : 'falta la tarifa o las horas')).join('');
      h += eq('Total maquinaria', `<b>${$$(r.mach)}</b>`);
      P.push({ title: 'Costo de la maquinaria', html: h });
    }
    if (r.mats.length) {
      let h = `<p>Cantidad de obra: ${fmtN(q.qty)} ${esc(q.qtyUnit)}.</p>`;
      r.mats.forEach(y => { h += eq(y.c || 'Material', `${fmtN(y.per, 4)} ${esc(y.u || '')} por ${esc(q.qtyUnit)} × ${fmtN(q.qty)} ${esc(q.qtyUnit)} = <b>${fmtN(y.n, 3)} ${esc(y.u || '')}</b>`); });
      P.push({ title: 'Cantidad de materiales', html: h + '<p class="rnote">Una proporción «1 m³ de arena por cada 2 m³ de concreto» equivale a 1/2 = 0,5 m³ por m³.</p>' });
      h = r.mats.map(y => eq(y.c || 'Material', ok(y.v) ? `${fmtN(y.n, 3)} ${esc(y.u || '')} × ${$$(y.pr)} = <b>${$$(y.v)}</b>` : `${fmtN(y.n, 3)} ${esc(y.u || '')} × (falta el precio unitario)`)).join('');
      h += eq('Total materiales', `<b>${$$(r.mat)}</b>`) + (r.missingPrice ? '<p class="rwarn">Faltan precios unitarios: el total de materiales no los incluye.</p>' : '');
      P.push({ title: 'Costo de los materiales', html: h });
    }
    P.push({ title: 'Costo total', html: eq('Total', `maquinaria + materiales = ${$$(r.mach)} + ${$$(r.mat)} = <b>${$$(r.total)}</b>`) });
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.presup = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const md = model().mode; S.model.pres = defaults(); S.model.pres.mode = md; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = defaults(); d.mode = ex.data.mode; if (ex.data.a) Object.assign(d.a, JSON.parse(JSON.stringify(ex.data.a))); if (ex.data.q) Object.assign(d.q, JSON.parse(JSON.stringify(ex.data.q))); S.model.pres = d; } })),
  };
  ARM.obrasPres = { aiu, quantities, run, model };
})(window.ARM = window.ARM || {});
