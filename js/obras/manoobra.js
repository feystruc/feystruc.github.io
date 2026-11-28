/* FEYStruc — modo Obras: costo de la mano de obra (Colombia).
   Del salario al costo real para el empleador: horas extra y recargos, prestaciones sociales,
   seguridad social y parafiscales; factor prestacional, costo por día y por hora, y cuadrillas. */
(function (ARM) {
  'use strict';
  const S = ARM.soil, F = ARM.fmt;
  const Hh = () => ARM.soilUI.h;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = v => v != null && isFinite(v);

  /* ---------- dinero ---------- */
  const fmtN = (v, d = 2) => (ok(v) ? v.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: d }) : '—');
  const $$ = (v, d = 2) => (ok(v) ? (v < 0 ? '−$ ' : '$ ') + fmtN(Math.abs(v), d) : '—');
  const pct = v => fmtN(v, 3) + ' %';
  /** Lee un valor en pesos: acepta 5.000.000, 5000000, 1.750.905,50, $ 2.500.000 o expresiones (2*1750905). */
  function parseMoney(txt) {
    let s = String(txt == null ? '' : txt).replace(/[$\s]/g, '');
    if (s === '') return null;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    const v = ARM.panels.parseExpr(s);
    return isFinite(v) ? v : NaN;
  }
  const moneyInp = v => (ok(v) ? v.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : '');
  const numInp = v => (ok(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '');

  /* ---------- datos ---------- */
  const ARL = [['I', 0.522], ['II', 1.044], ['III', 2.436], ['IV', 4.350], ['V', 6.960]];
  function defaultParams() {
    return {
      smlmv: 1750905, horas: 210, aux: null,
      ces: 8.33, int: 1, prima: 8.33, vac: 4.17,
      salud: 8.5, pension: 12, arl: 'V',
      caja: 4, icbf: 3, sena: 2, exon: false,
      rn: 35, red: 25, ren: 75, rdom: 90, rfes: 90,
      base: 'ley',
    };
  }
  function defaults() {
    return {
      mode: 'trab',
      p: defaultParams(),
      w: { name: '', sal: null, smlmvN: null, hed: null, hen: null, hn: null, hdom: null, hfes: null, arl: null },
      crew: { name: '', rows: [] },
    };
  }
  function model() {
    if (!S.model.mo) S.model.mo = defaults();
    const d = defaults(), m = S.model.mo;
    ['mode'].forEach(k => { if (m[k] == null) m[k] = d[k]; });
    ['p', 'w', 'crew'].forEach(k => { if (!m[k]) m[k] = d[k]; Object.keys(d[k]).forEach(q => { if (!(q in m[k])) m[k][q] = d[k][q]; }); });
    return m;
  }
  const EXAMPLES = [
    { name: 'Ingeniero Juan Martínez: $5.000.000, 12 horas extra diurnas, riesgo III', data: { mode: 'trab', w: { name: 'Ingeniero civil residente', sal: 5000000, hed: 12, arl: 'III' } } },
    { name: 'Obrero con salario mínimo, riesgo V (factor prestacional)', data: { mode: 'trab', w: { name: 'Obrero', smlmvN: 1, arl: 'V' } } },
    { name: 'Cuadrilla de un oficial y dos ayudantes, riesgo V', data: { mode: 'crew', crew: { name: 'Cuadrilla 1:2', rows: [{ cargo: 'Oficial', sal: 2500000, n: 1 }, { cargo: 'Ayudante', smlmvN: 1, n: 2 }] } } },
  ];

  /* ---------- cálculo ---------- */
  const arlPct = (p, cls) => { const c = ARL.find(a => a[0] === (cls || p.arl)); return c ? c[1] : 0; };
  /** Costo mensual de un trabajador. w: { sal | smlmvN, hed, hen, hn, hdom, hfes, arl } */
  function worker(p, w) {
    const r = { errors: [], warnings: [] };
    const miss = t => { r.errors.push(t); r.incomplete = true; };
    if (!(p.smlmv > 0)) miss('Indica el salario mínimo mensual (SMLMV).');
    if (!(p.horas > 0)) miss('Indica las horas ordinarias del mes.');
    const sal = w.sal > 0 ? w.sal : (w.smlmvN > 0 && p.smlmv > 0 ? w.smlmvN * p.smlmv : null);
    if (!(sal > 0)) miss('Indica el salario básico mensual del trabajador (en pesos o en número de SMLMV).');
    if (r.errors.length) return r;
    r.sal = sal; r.fromSmlmv = !(w.sal > 0);
    r.hora = sal / p.horas;
    r.dia = sal / 30;
    // horas extra y recargos (valor de la hora ordinaria × (1 + recargo))
    const items = [
      ['hed', 'Horas extra diurnas', p.red, true],
      ['hen', 'Horas extra nocturnas', p.ren, true],
      ['hn', 'Horas ordinarias nocturnas (recargo)', p.rn, false],
      ['hdom', 'Horas en domingo o descanso (recargo)', p.rdom, false],
      ['hfes', 'Horas en festivo (recargo)', p.rfes, false],
    ];
    r.extras = [];
    items.forEach(([k, name, rec, full]) => {
      const h = w[k];
      if (!(h > 0)) return;
      // hora extra: se paga la hora completa con su recargo; recargo nocturno/dominical: solo el recargo
      const f = full ? 1 + rec / 100 : rec / 100;
      r.extras.push({ k, name, h, rec, full, f, valor: h * r.hora * f });
    });
    r.extrasTot = r.extras.reduce((s, e) => s + e.valor, 0);
    r.devSal = sal + r.extrasTot; // devengado salarial (base de seguridad social y parafiscales)
    // auxilio de transporte: hasta 2 SMLMV
    r.auxApplies = sal <= 2 * p.smlmv + 1e-6;
    r.aux = r.auxApplies && p.aux > 0 ? p.aux : 0;
    if (r.auxApplies && !(p.aux > 0)) r.warnings.push('El salario es de hasta 2 SMLMV: le corresponde auxilio de transporte. Indica su valor en los parámetros para incluirlo (entra en la base de cesantías y prima).');
    const same = p.base === 'igual';
    r.bCes = same ? r.devSal : r.devSal + r.aux;   // cesantías, intereses y prima
    r.bVac = same ? r.devSal : sal;                // vacaciones: salario ordinario
    r.bSS = r.devSal;                              // seguridad social y parafiscales: sin auxilio
    r.arlCls = w.arl || p.arl; r.arlP = arlPct(p, r.arlCls);
    const exo = p.exon && sal < 10 * p.smlmv;
    r.exo = exo;
    const line = (key, name, base, pc, group, bname) => ({ key, name, base, pc, v: base * pc / 100, group, bname });
    r.prest = [
      line('ces', 'Cesantías', r.bCes, p.ces, 'P', 'salario + extras' + (r.aux && !same ? ' + auxilio' : '')),
      line('int', 'Intereses sobre cesantías', r.bCes, p.int, 'P', 'salario + extras' + (r.aux && !same ? ' + auxilio' : '')),
      line('prima', 'Prima de servicios', r.bCes, p.prima, 'P', 'salario + extras' + (r.aux && !same ? ' + auxilio' : '')),
      line('vac', 'Vacaciones', r.bVac, p.vac, 'P', same ? 'salario + extras' : 'salario básico'),
    ];
    r.ss = [
      line('salud', 'Salud (empleador)', r.bSS, exo ? 0 : p.salud, 'S', 'salario + extras'),
      line('pension', 'Pensión (empleador)', r.bSS, p.pension, 'S', 'salario + extras'),
      line('arl', `ARL clase ${r.arlCls}`, r.bSS, r.arlP, 'S', 'salario + extras'),
    ];
    r.para = [
      line('caja', 'Caja de compensación', r.bSS, p.caja, 'F', 'salario + extras'),
      line('icbf', 'ICBF', r.bSS, exo ? 0 : p.icbf, 'F', 'salario + extras'),
      line('sena', 'SENA', r.bSS, exo ? 0 : p.sena, 'F', 'salario + extras'),
    ];
    const sum = a => a.reduce((s, x) => s + x.v, 0);
    r.tPrest = sum(r.prest); r.tSS = sum(r.ss); r.tPara = sum(r.para);
    r.total = r.devSal + r.aux + r.tPrest + r.tSS + r.tPara;
    r.carga = r.tPrest + r.tSS + r.tPara;
    r.factor = r.total / r.sal;            // respecto al salario básico
    r.factorDev = (r.total - r.aux) / r.devSal; // respecto al devengado salarial, sin auxilio
    r.costDia = r.total / 30;
    r.costHora = r.total / p.horas;
    return r;
  }
  /** Factor prestacional de un salario sin extras (para cuadrillas). */
  function factorFor(p, sal, arlCls) { return worker(p, { sal, arl: arlCls }); }
  function crew(p, c, arlCls) {
    const r = { errors: [], warnings: [], rows: [] };
    if (!c.rows.length) { r.errors.push('Agrega los integrantes de la cuadrilla (cargo, salario y cantidad).'); r.incomplete = true; return r; }
    c.rows.forEach((row, i) => {
      const sal = row.sal > 0 ? row.sal : (row.smlmvN > 0 && p.smlmv > 0 ? row.smlmvN * p.smlmv : null);
      if (!(sal > 0) || !(row.n > 0)) { r.errors.push(`Completa el salario y la cantidad del integrante ${i + 1}.`); r.incomplete = true; return; }
      const w = factorFor(p, sal, arlCls);
      if (w.errors.length) { r.errors.push(...w.errors); r.incomplete = true; return; }
      r.rows.push({ i, cargo: row.cargo || `Integrante ${i + 1}`, n: row.n, sal, w, dia: w.costDia * row.n, hora: w.costHora * row.n });
      w.warnings.forEach(x => { if (r.warnings.indexOf(x) < 0) r.warnings.push(x); });
    });
    if (r.errors.length) return r;
    r.dia = r.rows.reduce((s, x) => s + x.dia, 0);
    r.hora = r.rows.reduce((s, x) => s + x.hora, 0);
    r.mes = r.rows.reduce((s, x) => s + x.w.total * x.n, 0);
    r.personas = r.rows.reduce((s, x) => s + x.n, 0);
    return r;
  }
  function run(m) { return m.mode === 'crew' ? crew(m.p, m.crew, m.p.arl) : worker(m.p, m.w); }

  /* ---------- panel ---------- */
  const fieldMoney = (label, attr, v, ph) => `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" ${attr} value="${moneyInp(v)}" placeholder="${ph || ''}"></label>`;
  const fieldNum = (label, attr, v, unit, ph) => `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attr} value="${numInp(v)}" placeholder="${ph || ''}"></label>`;
  const sel = (label, attr, cur, items) => `<label class="field"><span>${label}</span><select ${attr}>${items.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  let showParams = false;
  function paramsCard(p) {
    let h = `<div class="card"><div class="card-head"><h3>Parámetros 2026 <small>editables</small></h3><button class="link" data-act="moParams">${showParams ? 'Ocultar' : 'Ver y editar'}</button></div>
      <p class="rnote">SMLMV ${$$(p.smlmv, 0)} · ${fmtN(p.horas)} h/mes · prestaciones ${pct(p.ces + p.int + p.prima + p.vac)} · seguridad social ${pct(p.salud + p.pension)} + ARL · parafiscales ${pct(p.caja + p.icbf + p.sena)}${p.exon ? ' · con exoneración' : ''}</p>`;
    if (showParams) {
      h += `<div class="mgroup">Salario y jornada</div><div class="grid2">
        ${fieldMoney('SMLMV', 'data-mp="smlmv"', p.smlmv)}${fieldNum('Horas ordinarias al mes', 'data-mp="horas"', p.horas, 'h')}
        ${fieldMoney('Auxilio de transporte', 'data-mp="aux"', p.aux, 'si aplica (≤ 2 SMLMV)')}${sel('Base de prestaciones', 'data-mp="base"', p.base, [['ley', 'Según la ley (detallada)'], ['igual', 'La misma para todo']])}</div>
        <div class="mgroup">Recargos (% sobre la hora ordinaria)</div><div class="grid3">
        ${fieldNum('Nocturno', 'data-mp="rn"', p.rn, '%')}${fieldNum('Extra diurna', 'data-mp="red"', p.red, '%')}${fieldNum('Extra nocturna', 'data-mp="ren"', p.ren, '%')}
        ${fieldNum('Dominical', 'data-mp="rdom"', p.rdom, '%')}${fieldNum('Festivo', 'data-mp="rfes"', p.rfes, '%')}<span></span></div>
        <div class="mgroup">Prestaciones sociales (%)</div><div class="grid2">
        ${fieldNum('Cesantías', 'data-mp="ces"', p.ces, '%')}${fieldNum('Intereses sobre cesantías', 'data-mp="int"', p.int, '%')}
        ${fieldNum('Prima de servicios', 'data-mp="prima"', p.prima, '%')}${fieldNum('Vacaciones', 'data-mp="vac"', p.vac, '%')}</div>
        <div class="mgroup">Seguridad social y parafiscales del empleador (%)</div><div class="grid2">
        ${fieldNum('Salud', 'data-mp="salud"', p.salud, '%')}${fieldNum('Pensión', 'data-mp="pension"', p.pension, '%')}
        ${sel('ARL (clase de riesgo por defecto)', 'data-mp="arl"', p.arl, ARL.map(([c, v]) => [c, `Clase ${c} · ${fmtN(v, 3)} %`]))}<span></span>
        ${fieldNum('Caja de compensación', 'data-mp="caja"', p.caja, '%')}${fieldNum('ICBF', 'data-mp="icbf"', p.icbf, '%')}
        ${fieldNum('SENA', 'data-mp="sena"', p.sena, '%')}<span></span></div>
        <label class="check"><input type="checkbox" data-mp="exon"${p.exon ? ' checked' : ''}> Exonerar salud del empleador, ICBF y SENA (salarios menores de 10 SMLMV, art. 114-1 E.T.)</label>
        <button class="btn" data-act="moReset">Restablecer valores 2026</button>`;
    }
    return h + '</div>';
  }
  function panel() {
    const m = model(), p = m.p, h = Hh(), r = run(m);
    let x = h.seg('mode', m.mode, [['trab', 'Un trabajador'], ['crew', 'Cuadrilla']]);
    x += paramsCard(p);
    if (m.mode === 'trab') {
      const w = m.w;
      x += `<div class="card"><h3>Trabajador</h3><div class="grid2">
        <label class="field"><span>Cargo</span><input type="text" data-mw="name" value="${esc(w.name)}" placeholder="opcional"></label>
        ${sel('Clase de riesgo (ARL)', 'data-mw="arl"', w.arl || '', [['', `La de los parámetros (${p.arl})`]].concat(ARL.map(([c, v]) => [c, `Clase ${c} · ${fmtN(v, 3)} %`])))}
        ${fieldMoney('Salario básico mensual', 'data-mw="sal"', w.sal, 'en pesos')}${fieldNum('o en número de SMLMV', 'data-mw="smlmvN"', w.smlmvN, '', 'p. ej. 1')}</div>
        <div class="mgroup">Horas con recargo en el mes</div><div class="grid2">
        ${fieldNum('Extra diurnas', 'data-mw="hed"', w.hed, 'h')}${fieldNum('Extra nocturnas', 'data-mw="hen"', w.hen, 'h')}
        ${fieldNum('Ordinarias nocturnas', 'data-mw="hn"', w.hn, 'h')}${fieldNum('Dominicales', 'data-mw="hdom"', w.hdom, 'h')}
        ${fieldNum('Festivas', 'data-mw="hfes"', w.hfes, 'h')}<span></span></div></div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados mensuales</h3><table class="rtbl soil-res mo-res">
          <tr><td>Salario básico</td><td>${$$(r.sal)}</td></tr>
          ${r.extrasTot ? `<tr><td>Horas extra y recargos</td><td>${$$(r.extrasTot)}</td></tr>` : ''}
          ${r.aux ? `<tr><td>Auxilio de transporte</td><td>${$$(r.aux)}</td></tr>` : ''}
          <tr><td>Prestaciones sociales</td><td>${$$(r.tPrest)}</td></tr>
          <tr><td>Seguridad social</td><td>${$$(r.tSS)}</td></tr>
          <tr><td>Parafiscales</td><td>${$$(r.tPara)}</td></tr>
          <tr class="tot"><td><b>Costo total para la empresa</b></td><td><b>${$$(r.total)}</b></td></tr>
          <tr><td>Factor prestacional (costo ÷ salario básico)</td><td><b>${fmtN(r.factor, 4)}</b></td></tr>
          <tr><td>Costo por día (÷ 30)</td><td>${$$(r.costDia)}</td></tr>
          <tr><td>Costo por hora (÷ ${fmtN(p.horas)})</td><td>${$$(r.costHora)}</td></tr></table>
          ${r.warnings.map(w2 => `<p class="rnote">${w2}</p>`).join('')}
          <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    } else {
      const c = m.crew;
      x += `<div class="card"><h3>Cuadrilla</h3><label class="field"><span>Nombre</span><input type="text" data-mc="name" value="${esc(c.name)}" placeholder="p. ej. Cuadrilla 1:2"></label>`;
      if (!c.rows.length) x += `<p class="empty-note">Agrega los integrantes: cargo, salario mensual (o número de SMLMV) y cantidad. Se usa la clase de riesgo de los parámetros (${p.arl}).</p>`;
      c.rows.forEach((row, i) => {
        x += `<div class="sec-item mo-row"><div class="sl-head"><b>Integrante ${i + 1}</b><span class="sp"></span><button class="tbtn icon sm" data-act="moDelRow" data-i="${i}" title="Quitar">✕</button></div><div class="grid2">
          <label class="field"><span>Cargo</span><input type="text" data-mr="${i}" data-f="cargo" value="${esc(row.cargo || '')}" placeholder="Oficial, ayudante…"></label>
          ${fieldNum('Cantidad', `data-mr="${i}" data-f="n"`, row.n, '')}
          ${fieldMoney('Salario mensual', `data-mr="${i}" data-f="sal"`, row.sal, 'en pesos')}${fieldNum('o en SMLMV', `data-mr="${i}" data-f="smlmvN"`, row.smlmvN, '', 'p. ej. 1')}</div></div>`;
      });
      x += `<button class="btn block" data-act="moAddRow">+ Agregar integrante</button></div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Cargo</th><th>Cant.</th><th>Factor</th><th>Costo día</th></tr>
          ${r.rows.map(q => `<tr><td>${esc(q.cargo)}</td><td>${fmtN(q.n)}</td><td>${fmtN(q.w.factor, 4)}</td><td>${$$(q.dia)}</td></tr>`).join('')}</table></div>
          <table class="rtbl soil-res mo-res"><tr class="tot"><td><b>Costo de la cuadrilla por día</b></td><td><b>${$$(r.dia)}</b></td></tr>
          <tr><td>Por hora</td><td>${$$(r.hora)}</td></tr><tr><td>Por mes</td><td>${$$(r.mes)}</td></tr></table>
          ${r.warnings.map(w2 => `<p class="rnote">${w2}</p>`).join('')}
          <p class="rnote">Este valor por día es el que se divide entre el rendimiento en el APU.</p>
          <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    }
    return x;
  }

  function change(t) {
    const m = model(), p = m.p;
    if (t.dataset.mp) {
      const k = t.dataset.mp;
      if (k === 'exon') { p.exon = t.checked; return true; }
      if (k === 'arl' || k === 'base') { p[k] = t.value; return true; }
      const v = k === 'smlmv' || k === 'aux' ? parseMoney(t.value) : parseMoney(t.value);
      if (v === null) { p[k] = k === 'aux' ? null : defaultParams()[k]; return true; }
      if (isFinite(v) && v >= 0) p[k] = v;
      return true;
    }
    if (t.dataset.mw) {
      const k = t.dataset.mw, w = m.w;
      if (k === 'name') { w.name = t.value; return true; }
      if (k === 'arl') { w.arl = t.value || null; return true; }
      const v = parseMoney(t.value);
      if (v === null) { w[k] = null; return true; }
      if (isFinite(v) && v >= 0) {
        w[k] = v;
        if (k === 'sal') w.smlmvN = null;
        if (k === 'smlmvN') w.sal = null;
      }
      return true;
    }
    if (t.dataset.mc) { m.crew.name = t.value; return true; }
    if (t.dataset.mr != null) {
      const row = m.crew.rows[+t.dataset.mr], f = t.dataset.f;
      if (f === 'cargo') { row.cargo = t.value; return true; }
      const v = parseMoney(t.value);
      if (v === null) { row[f] = null; return true; }
      if (isFinite(v) && v >= 0) { row[f] = v; if (f === 'sal') row.smlmvN = null; if (f === 'smlmvN') row.sal = null; }
      return true;
    }
    return false;
  }
  function click(act, b) {
    const m = model();
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'moParams': showParams = !showParams; ARM.soilUI.refresh(); return false;
      case 'moReset': m.p = defaultParams(); return true;
      case 'moAddRow': m.crew.rows.push({ cargo: '', sal: null, smlmvN: null, n: 1 }); return true;
      case 'moDelRow': m.crew.rows.splice(+b.dataset.i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- dibujo: composición del costo ---------- */
  const COLORS = { sal: '#3b82f6', ext: '#0ea5e9', aux: '#94a3b8', P: '#f59e0b', S: '#10b981', F: '#a855f7' };
  function figure(m, W, H, cls) {
    const r = run(m);
    let g = '';
    if (r.errors.length) {
      g += `<text class="mo-ph" x="${W / 2}" y="${H / 2}" text-anchor="middle">${m.mode === 'crew' ? 'Agrega los integrantes de la cuadrilla' : 'Indica el salario del trabajador'}</text>`;
      const svg = `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
      return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    }
    if (m.mode === 'crew') {
      // barras por integrante: salario vs costo con carga
      const mt = 70, mb = 60, ml = 70, mr = 40, cw = W - ml - mr, chh = H - mt - mb;
      const max = Math.max(...r.rows.map(q => q.dia)) * 1.15;
      const bw = Math.min(110, cw / (r.rows.length * 1.6));
      g += `<text class="mo-tt" x="${ml}" y="${mt - 34}">Costo por día de cada grupo de la cuadrilla</text>`;
      g += `<line x1="${ml}" y1="${mt + chh}" x2="${ml + cw}" y2="${mt + chh}" class="sp-ax"/>`;
      r.rows.forEach((q, i) => {
        const x = ml + (i + 0.5) * cw / r.rows.length - bw / 2, base = q.sal / 30 * q.n, hT = q.dia / max * chh, hB = base / max * chh;
        g += `<rect x="${x}" y="${mt + chh - hT}" width="${bw}" height="${hT - hB}" fill="${COLORS.P}" opacity="0.85"/><rect x="${x}" y="${mt + chh - hB}" width="${bw}" height="${hB}" fill="${COLORS.sal}"/>`;
        g += `<text class="mo-v" x="${x + bw / 2}" y="${mt + chh - hT - 8}" text-anchor="middle">${$$(q.dia, 0)}</text>`;
        g += `<text class="mo-l" x="${x + bw / 2}" y="${mt + chh + 18}" text-anchor="middle">${esc(q.cargo)} × ${fmtN(q.n)}</text>`;
      });
      g += `<rect x="${ml}" y="${H - 26}" width="12" height="12" fill="${COLORS.sal}"/><text class="mo-l" x="${ml + 18}" y="${H - 16}">salario</text><rect x="${ml + 90}" y="${H - 26}" width="12" height="12" fill="${COLORS.P}"/><text class="mo-l" x="${ml + 108}" y="${H - 16}">prestaciones, seguridad social y parafiscales</text>`;
      g += `<text class="mo-big" x="${W - mr}" y="${mt - 34}" text-anchor="end">${$$(r.dia, 0)} / día</text>`;
    } else {
      // barra apilada horizontal: del salario al costo total
      const parts = [['Salario básico', r.sal, COLORS.sal]];
      if (r.extrasTot) parts.push(['Extras y recargos', r.extrasTot, COLORS.ext]);
      if (r.aux) parts.push(['Auxilio de transporte', r.aux, COLORS.aux]);
      parts.push(['Prestaciones sociales', r.tPrest, COLORS.P], ['Seguridad social', r.tSS, COLORS.S], ['Parafiscales', r.tPara, COLORS.F]);
      const ml = 40, mr = 40, bw = W - ml - mr, y = Math.max(110, H * 0.28), bh = 54;
      g += `<text class="mo-tt" x="${ml}" y="${y - 54}">${esc(m.w.name || 'Trabajador')}: costo mensual para la empresa</text>`;
      g += `<text class="mo-big" x="${W - mr}" y="${y - 50}" text-anchor="end">${$$(r.total, 0)}</text>`;
      g += `<text class="mo-l" x="${W - mr}" y="${y - 26}" text-anchor="end">factor prestacional ${fmtN(r.factor, 4)} · ${$$(r.costDia, 0)} por día · ${$$(r.costHora, 0)} por hora</text>`;
      let x = ml;
      parts.forEach(([name, v, c]) => {
        const w = v / r.total * bw;
        g += `<rect x="${x}" y="${y}" width="${Math.max(0, w)}" height="${bh}" fill="${c}"/>`;
        if (w > 60) g += `<text class="mo-in" x="${x + w / 2}" y="${y + bh / 2 + 5}" text-anchor="middle">${fmtN(100 * v / r.total, 1)} %</text>`;
        x += w;
      });
      // marca del salario
      const xs = ml + r.sal / r.total * bw;
      g += `<line x1="${xs}" y1="${y - 8}" x2="${xs}" y2="${y + bh + 8}" class="mo-mark"/>`;
      // leyenda con valores
      const ly = y + bh + 40, colW = Math.max(220, bw / 3);
      parts.forEach(([name, v, c], i) => {
        const cx = ml + (i % 3) * colW, cy = ly + Math.floor(i / 3) * 44;
        g += `<rect x="${cx}" y="${cy - 11}" width="14" height="14" rx="3" fill="${c}"/><text class="mo-l" x="${cx + 22}" y="${cy}">${name}</text><text class="mo-v" x="${cx + 22}" y="${cy + 18}">${$$(v, 0)}</text>`;
      });
      // detalle de cada concepto
      const items = r.prest.concat(r.ss, r.para).filter(q => q.v > 0);
      const ty = ly + Math.ceil(parts.length / 3) * 44 + 30, rowH = 22;
      if (ty + rowH * 3 < H) {
        g += `<text class="mo-tt sm" x="${ml}" y="${ty}">Detalle</text>`;
        const per = Math.max(1, Math.floor((H - ty - 20) / rowH)), cols = Math.ceil(items.length / per), cwid = bw / Math.max(cols, 1);
        items.forEach((q, i) => {
          const col = Math.floor(i / per), row = i % per, cx = ml + col * cwid, cy = ty + 24 + row * rowH;
          if (cy > H - 8) return;
          g += `<circle cx="${cx + 5}" cy="${cy - 4}" r="4" fill="${COLORS[q.group]}"/><text class="mo-d" x="${cx + 16}" y="${cy}">${q.name} ${pct(q.pc)}</text><text class="mo-d v" x="${cx + cwid - 16}" y="${cy}" text-anchor="end">${$$(q.v, 0)}</text>`;
        });
      }
    }
    return { svg: `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>` };
  }

  /* ---------- paso a paso ---------- */
  const eq = (l, b) => F.eqLine(l, b, '');
  function workerSteps(p, r, P, title) {
    let h = `<p>SMLMV 2026 = ${$$(p.smlmv)}; jornada de ${fmtN(p.horas)} horas al mes (42 h por semana).</p>`;
    h += eq('Salario básico', r.fromSmlmv ? `${fmtN(r.sal / p.smlmv, 4)} × ${$$(p.smlmv)} = <b>${$$(r.sal)}</b>` : `<b>${$$(r.sal)}</b>`);
    h += eq('Valor del día', `salario ÷ 30 = ${$$(r.sal)} ÷ 30 = <b>${$$(r.dia)}</b>`);
    h += eq('Valor de la hora ordinaria', `salario ÷ ${fmtN(p.horas)} = ${$$(r.sal)} ÷ ${fmtN(p.horas)} = <b>${$$(r.hora)}</b>`);
    P.push({ title: title ? `${title}: salario, día y hora` : 'Salario, valor del día y de la hora', html: h });
    if (r.extras.length) {
      h = '<p class="rnote">Los recargos se liquidan sobre el valor de la hora ordinaria. La hora extra se paga completa con su recargo (× (1 + recargo)); el recargo nocturno, dominical o festivo de una hora ordinaria es solo el porcentaje adicional.</p>';
      r.extras.forEach(e => { h += eq(e.name, `${fmtN(e.h)} h × ${$$(r.hora)} × ${e.full ? `(1 + ${fmtN(e.rec)} %)` : `${fmtN(e.rec)} %`} = ${fmtN(e.h)} × ${$$(r.hora * e.f)} = <b>${$$(e.valor)}</b>`); });
      h += eq('Total extras y recargos', `<b>${$$(r.extrasTot)}</b>`);
      P.push({ title: 'Horas extra y recargos', html: h });
    }
    h = eq('Devengado salarial', `salario + extras = ${$$(r.sal)}${r.extrasTot ? ` + ${$$(r.extrasTot)}` : ''} = <b>${$$(r.devSal)}</b>`);
    if (r.auxApplies) h += r.aux ? eq('Auxilio de transporte', `${$$(r.aux)} (salario ≤ 2 SMLMV = ${$$(2 * p.smlmv)})`) : '<p class="rwarn">Salario de hasta 2 SMLMV: le corresponde auxilio de transporte, pero no se indicó su valor en los parámetros.</p>';
    else h += `<p class="rnote">Salario mayor que 2 SMLMV (${$$(2 * p.smlmv)}): no recibe auxilio de transporte.</p>`;
    h += `<p class="rnote">${p.base === 'igual' ? 'Se usa la misma base (devengado salarial) para todos los porcentajes.' : 'Bases según la ley: cesantías, intereses y prima sobre el salario más extras' + (r.aux ? ' más el auxilio de transporte' : '') + '; vacaciones sobre el salario básico; seguridad social y parafiscales sobre el salario más extras, sin el auxilio.'}</p>`;
    P.push({ title: 'Devengado y bases de liquidación', html: h });
    const block = (list, tot, name) => {
      let s = '';
      list.forEach(q => { s += eq(q.name, q.pc ? `${pct(q.pc)} × ${$$(q.base)} = <b>${$$(q.v)}</b>` : `0 % (exonerado) = <b>$ 0</b>`); });
      s += eq('Total ' + name, `<b>${$$(tot)}</b>`);
      return s;
    };
    P.push({ title: 'Prestaciones sociales', html: block(r.prest, r.tPrest, 'prestaciones') + '<p class="rnote">Cesantías: un mes de salario por año (8,33 %). Intereses: 12 % anual de las cesantías (≈ 1 % del salario). Prima: 15 días por semestre (8,33 %). Vacaciones: 15 días hábiles por año (4,17 %).</p>' });
    P.push({ title: 'Seguridad social (aportes del empleador)', html: block(r.ss, r.tSS, 'seguridad social') + `<p class="rnote">El trabajador aporta además 4 % a salud y 4 % a pensión, que se le descuentan de su salario: no son costo de la empresa.${r.exo ? ' Exoneración del art. 114-1 E.T.: salud del empleador en 0 %.' : ''}</p>` });
    P.push({ title: 'Aportes parafiscales', html: block(r.para, r.tPara, 'parafiscales') + (r.exo ? '<p class="rnote">ICBF y SENA exonerados (salario menor de 10 SMLMV).</p>' : '') });
    h = eq('Costo total mensual', `${$$(r.devSal)}${r.aux ? ` + ${$$(r.aux)}` : ''} + ${$$(r.tPrest)} + ${$$(r.tSS)} + ${$$(r.tPara)} = <b>${$$(r.total)}</b>`);
    h += eq('Factor prestacional', `costo total ÷ salario básico = ${$$(r.total)} ÷ ${$$(r.sal)} = <b>${fmtN(r.factor, 4)}</b>`);
    if (r.extrasTot) h += `<p class="rnote">Sin contar el auxilio, la carga sobre el devengado salarial es ${fmtN(r.factorDev, 4)} (cada peso de salario devengado le cuesta ${$$(r.factorDev, 4)} a la empresa).</p>`;
    h += eq('Costo por día', `${$$(r.total)} ÷ 30 = <b>${$$(r.costDia)}</b>`);
    h += eq('Costo por hora', `${$$(r.total)} ÷ ${fmtN(p.horas)} = <b>${$$(r.costHora)}</b>`);
    P.push({ title: 'Costo real para la empresa', html: h });
  }
  function build() {
    const m = model(), p = m.p, r = run(m);
    const doc = { name: m.mode === 'crew' ? 'Costo de una cuadrilla' : 'Costo de la mano de obra', sub: `${m.mode === 'crew' ? esc(m.crew.name || 'Cuadrilla') : esc(m.w.name || 'Trabajador')} · valores en pesos colombianos (COP)`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(m, 900, 460, 'fig').svg;
    doc.caption = m.mode === 'crew' ? 'Costo por día de cada grupo de la cuadrilla: salario y carga prestacional.' : 'Composición del costo mensual del trabajador para la empresa.';
    const P = doc.steps;
    if (m.mode === 'crew') {
      let h = `<p>Cada integrante se liquida sin horas extra, con la ARL clase ${p.arl} (${pct(arlPct(p))}). El costo por día es el costo mensual total ÷ 30.</p><table class="rtbl"><tr><th>Cargo</th><th>Salario</th><th>Factor</th><th>Costo mes</th><th>Costo día</th><th>Cant.</th><th>Subtotal día</th></tr>`;
      r.rows.forEach(q => { h += `<tr><td>${esc(q.cargo)}</td><td>${$$(q.sal, 0)}</td><td>${fmtN(q.w.factor, 4)}</td><td>${$$(q.w.total, 0)}</td><td>${$$(q.w.costDia, 0)}</td><td>${fmtN(q.n)}</td><td>${$$(q.dia, 0)}</td></tr>`; });
      h += `</table>` + eq('Costo de la cuadrilla por día', `${r.rows.map(q => `${fmtN(q.n)} × ${$$(q.w.costDia)}`).join(' + ')} = <b>${$$(r.dia)}</b>`);
      h += eq('Por hora', `${$$(r.dia)} × 30 ÷ ${fmtN(p.horas)} = <b>${$$(r.hora)}</b>`);
      P.push({ title: 'Costo de la cuadrilla', html: h });
      r.rows.forEach(q => workerSteps(p, q.w, P, q.cargo));
    } else workerSteps(p, r, P);
    return doc;
  }

  ARM.obrasMO = { worker, crew, run, defaults, defaultParams, parseMoney, money: $$, fmtN, model };
  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.manoobra = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const keep = model().p; S.model.mo = defaults(); S.model.mo.p = keep; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = defaults(); d.p = model().p; d.mode = ex.data.mode; if (ex.data.w) Object.assign(d.w, ex.data.w); if (ex.data.crew) d.crew = JSON.parse(JSON.stringify(ex.data.crew)); S.model.mo = d; } })),
  };
})(window.ARM = window.ARM || {});
