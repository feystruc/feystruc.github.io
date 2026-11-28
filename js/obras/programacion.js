/* FEYStruc — modo Obras: programación de obra.
   Red de precedencias (actividad en el nodo) con enlaces FC, CC, FF y CF, traslapos (desfase negativo) y esperas;
   cálculo hacia adelante y hacia atrás, cuadro resumen (IA, IT, TA, TT, HT, HL, HI), ruta crítica,
   PERT (Te, varianza, Z y probabilidad), diagrama de Gantt e histograma de recursos. */
(function (ARM) {
  'use strict';
  const S = ARM.soil, F = ARM.fmt;
  const Hh = () => ARM.soilUI.h;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = v => v != null && isFinite(v);
  const fmtN = (v, d = 2) => (ok(v) ? v.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: d }) : '—');
  const num = v => fmtN(Math.abs(v) < 1e-9 ? 0 : v, 2);
  const EPS = 1e-9;
  const parseNum = t => { const v = ARM.obrasMO.parseMoney(t); return v === null ? null : isFinite(v) ? v : undefined; };
  const numInp = v => (ok(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '');

  /* ---------- datos ---------- */
  function defaults() {
    return { mode: 'cpm', rel: 'pred', durMode: 'dir', ceil: true, roundTe: false, view: 'gantt', name: '', acts: [], Ta: null, Pt: 99 };
  }
  function model() {
    if (!S.model.prog) S.model.prog = defaults();
    const d = defaults(), m = S.model.prog;
    Object.keys(d).forEach(k => { if (!(k in m)) m[k] = d[k]; });
    return m;
  }
  const act = (code, dur, links, extra) => Object.assign({ code, desc: '', dur, links: links || '', qty: null, rend: null, cuad: null, to: null, tm: null, tp: null, res: null }, extra || {});
  const EXAMPLES = [
    { name: 'Red CPM con 11 actividades y cuadro resumen de cálculo (ejercicio del manual)', data: { mode: 'cpm', rel: 'succ', name: 'Ejercicio de red CPM',
      acts: [act('A', 2, 'B, C'), act('B', 3, 'E'), act('C', 1, 'F, G'), act('D', 4, 'E'), act('E', 1, 'F, G'), act('F', 5, 'H, I'), act('G', 2, 'H, I'), act('H', 3, 'J, K'), act('I', 1, ''), act('J', 2, ''), act('K', 1, '')] } },
    { name: 'PERT: remodelación de un almacén, plazo de 40 días (ejercicio del manual)', data: { mode: 'pert', rel: 'succ', name: 'Remodelación de un almacén de artículos deportivos', Ta: 40, Pt: 99, roundTe: true,
      acts: [act('A', null, 'B, D', { to: 6, tm: 8, tp: 10 }), act('B', null, 'E', { to: 3, tm: 7, tp: 15 }), act('C', null, 'E', { to: 20, tm: 25, tp: 38 }), act('D', null, 'F', { to: 5, tm: 10, tp: 11 }), act('E', null, 'F', { to: 4, tm: 6, tp: 10 }), act('F', null, '', { to: 1, tm: 2, tp: 3 })] } },
    { name: 'Cimentación de una casa con traslapos y duraciones por rendimiento', data: { mode: 'cpm', rel: 'pred', durMode: 'rend', ceil: true, name: 'Cimentación de una casa',
      acts: [
        act('A', null, '', { desc: 'Localización y replanteo', qty: 120, rend: 60, cuad: 1, res: 3 }),
        act('B', null, 'A', { desc: 'Excavación de zapatas y vigas', qty: 45, rend: 3, cuad: 3, res: 6 }),
        act('C', null, 'B-1', { desc: 'Solado de limpieza', qty: 6, rend: 3, cuad: 1, res: 3 }),
        act('D', null, 'C', { desc: 'Acero de refuerzo de zapatas', qty: 1800, rend: 250, cuad: 2, res: 4 }),
        act('E', null, 'D-1', { desc: 'Concreto de zapatas', qty: 18, rend: 6, cuad: 1, res: 5 }),
        act('F', null, 'E', { desc: 'Vigas de cimentación', qty: 14, rend: 3.5, cuad: 1, res: 5 }),
        act('G', null, 'B CC+2', { desc: 'Instalaciones sanitarias enterradas', qty: 40, rend: 10, cuad: 1, res: 2 }),
        act('H', null, 'F, G', { desc: 'Relleno y compactación', qty: 30, rend: 10, cuad: 1, res: 4 }),
      ] } },
  ];

  /* ---------- enlaces ---------- */
  /** «A», «A-2» (traslapo de 2), «A+1» (espera de 1), «A CC», «A FF+2», «A CF-1». */
  function parseLinks(text) {
    const out = [], bad = [];
    String(text || '').split(/[;,]/).map(s => s.trim()).filter(Boolean).forEach(tok => {
      const t = tok.replace(/[()]/g, ' ').replace(/−/g, '-').replace(/\s+/g, ' ').trim();
      const mm = /^([A-Za-zÁÉÍÓÚÑáéíóúñ0-9_.]+)\s*(FC|CC|FF|CF)?\s*([+-]\s*\d+(?:[.,]\d+)?)?$/i.exec(t);
      if (!mm) { bad.push(tok); return; }
      out.push({ code: mm[1].toUpperCase(), type: (mm[2] || 'FC').toUpperCase(), lag: mm[3] ? parseFloat(mm[3].replace(/\s/g, '').replace(',', '.')) : 0 });
    });
    return { out, bad };
  }
  const linkTxt = l => `${l.type !== 'FC' ? l.type : ''}${l.lag ? (l.lag > 0 ? '+' : '−') + fmtN(Math.abs(l.lag)) : ''}`;

  /* ---------- normal estándar ---------- */
  function erf(x) { // Abramowitz y Stegun 7.1.26
    const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  }
  const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
  function PhiInv(p) { let lo = -8, hi = 8; for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (Phi(mid) < p) lo = mid; else hi = mid; } return (lo + hi) / 2; }

  /* ---------- cálculo ---------- */
  function calc(m) {
    const r = { errors: [], warnings: [] };
    const miss = t => { r.errors.push(t); r.incomplete = true; };
    if (!m.acts.length) { miss('Agrega las actividades con su duración y sus relaciones.'); return r; }
    const acts = m.acts.map((a, i) => ({ i, code: String(a.code || '').trim().toUpperCase(), desc: a.desc || '', src: a, res: ok(a.res) ? a.res : null }));
    const byCode = new Map();
    acts.forEach(a => {
      if (!a.code) miss(`Indica el código de la actividad ${a.i + 1}.`);
      else if (byCode.has(a.code)) r.errors.push(`El código ${a.code} está repetido.`);
      else byCode.set(a.code, a);
    });
    // duraciones
    acts.forEach(a => {
      const s = a.src;
      if (m.mode === 'pert') {
        if (!ok(s.to) || !ok(s.tm) || !ok(s.tp)) { miss(`Indica To, Tm y Tp de la actividad ${a.code || a.i + 1}.`); return; }
        if (!(s.to <= s.tm && s.tm <= s.tp)) r.errors.push(`Actividad ${a.code}: debe cumplirse To ≤ Tm ≤ Tp.`);
        a.to = s.to; a.tm = s.tm; a.tp = s.tp;
        a.Dexact = (s.to + 4 * s.tm + s.tp) / 6;
        a.D = m.roundTe ? Math.round(a.Dexact) : a.Dexact;
        a.v = Math.pow((s.tp - s.to) / 6, 2);
      } else if (m.durMode === 'rend') {
        if (!(s.qty > 0) || !(s.rend > 0)) { miss(`Indica la cantidad de obra y el rendimiento de la actividad ${a.code || a.i + 1}.`); return; }
        a.cuad = s.cuad > 0 ? s.cuad : 1;
        a.Dexact = s.qty / (s.rend * a.cuad);
        a.D = m.ceil ? Math.ceil(a.Dexact - 1e-9) : a.Dexact;
      } else {
        if (!ok(s.dur) || s.dur < 0) { miss(`Indica la duración de la actividad ${a.code || a.i + 1}.`); return; }
        a.D = s.dur;
      }
    });
    if (r.errors.length) return r;
    // enlaces
    const links = [];
    acts.forEach(a => {
      const p = parseLinks(a.src.links);
      p.bad.forEach(t => r.errors.push(`Actividad ${a.code}: no se entiende la relación «${t}». Usa por ejemplo «B», «B-2» (traslapo), «B+1» (espera) o «B CC».`));
      p.out.forEach(l => {
        const o = byCode.get(l.code);
        if (!o) { r.errors.push(`Actividad ${a.code}: la actividad ${l.code} no existe.`); return; }
        if (o === a) { r.errors.push(`La actividad ${a.code} no puede depender de sí misma.`); return; }
        const L = m.rel === 'succ' ? { from: a, to: o, type: l.type, lag: l.lag } : { from: o, to: a, type: l.type, lag: l.lag };
        if (!links.some(q => q.from === L.from && q.to === L.to)) links.push(L);
      });
    });
    if (r.errors.length) return r;
    acts.forEach(a => { a.pred = links.filter(l => l.to === a); a.succ = links.filter(l => l.from === a); });
    links.forEach(l => {
      if (l.type === 'FC' && l.lag < 0 && -l.lag >= Math.min(l.from.D, l.to.D) - 1e-9)
        r.warnings.push(`El traslapo de ${fmtN(-l.lag)} entre ${l.from.code} y ${l.to.code} debería ser menor que la menor de sus duraciones (${fmtN(Math.min(l.from.D, l.to.D))}).`);
    });
    // orden topológico
    const indeg = new Map(acts.map(a => [a, a.pred.length])), order = [], q = acts.filter(a => !a.pred.length);
    while (q.length) { const a = q.shift(); order.push(a); a.succ.forEach(l => { indeg.set(l.to, indeg.get(l.to) - 1); if (!indeg.get(l.to)) q.push(l.to); }); }
    if (order.length < acts.length) { r.errors.push('Las relaciones forman un ciclo (' + acts.filter(a => indeg.get(a) > 0).map(a => a.code).join(', ') + '): una actividad no puede depender, directa o indirectamente, de sí misma.'); return r; }
    // hacia adelante
    const fwd = (l) => { const p = l.from, D = l.to.D; return l.type === 'FC' ? p.TA + l.lag : l.type === 'CC' ? p.IA + l.lag : l.type === 'FF' ? p.TA + l.lag - D : p.IA + l.lag - D; };
    order.forEach(a => { a.IA = a.pred.length ? Math.max(0, ...a.pred.map(fwd)) : 0; a.TA = a.IA + a.D; });
    r.T = Math.max(...acts.map(a => a.TA));
    // hacia atrás
    const bwd = (l) => { const s = l.to, D = l.from.D; return l.type === 'FC' ? s.IT - l.lag : l.type === 'CC' ? s.IT - l.lag + D : l.type === 'FF' ? s.TT - l.lag : s.TT - l.lag + D; };
    order.slice().reverse().forEach(a => { a.TT = a.succ.length ? Math.min(r.T, ...a.succ.map(bwd)) : r.T; a.IT = a.TT - a.D; });
    // holguras
    const slack = (l) => { const s = l.to, p = l.from; return l.type === 'FC' ? s.IA - (p.TA + l.lag) : l.type === 'CC' ? s.IA - (p.IA + l.lag) : l.type === 'FF' ? s.TA - (p.TA + l.lag) : s.TA - (p.IA + l.lag); };
    links.forEach(l => { l.gap = slack(l); });
    acts.forEach(a => {
      a.HT = a.IT - a.IA;
      a.HL = a.succ.length ? Math.min(...a.succ.map(l => l.gap)) : r.T - a.TA;
      if (a.HL < 0) a.HL = 0;
      a.HI = a.HT - a.HL;
      a.crit = Math.abs(a.HT) < EPS;
    });
    links.forEach(l => { l.crit = l.from.crit && l.to.crit && Math.abs(l.gap) < EPS; });
    // rutas críticas (de las actividades críticas iniciales a las finales, por enlaces críticos)
    const paths = [];
    const walk = (a, path) => {
      if (paths.length >= 8) return;
      const nx = a.succ.filter(l => l.crit);
      if (!nx.length) { if (Math.abs(a.TA - r.T) < EPS) paths.push(path.concat([a])); return; }
      nx.forEach(l => walk(l.to, path.concat([a])));
    };
    acts.filter(a => a.crit && Math.abs(a.IA) < EPS && !a.pred.some(l => l.crit)).forEach(a => walk(a, []));
    r.paths = paths;
    Object.assign(r, { acts, links, order });
    // PERT
    if (m.mode === 'pert') {
      const withVar = paths.map(p => ({ p, V: p.reduce((s, a) => s + a.v, 0) })).sort((x, y) => y.V - x.V);
      const cp = withVar[0] || { p: acts.filter(a => a.crit), V: acts.filter(a => a.crit).reduce((s, a) => s + a.v, 0) };
      r.pert = { path: cp.p, V: cp.V, sd: Math.sqrt(cp.V), several: withVar.length > 1 };
      if (m.Ta > 0 && r.pert.sd > 0) { r.pert.Ta = m.Ta; r.pert.Z = (m.Ta - r.T) / r.pert.sd; r.pert.P = Phi(r.pert.Z); }
      if (m.Pt > 0 && m.Pt < 100 && r.pert.sd > 0) { r.pert.Pt = m.Pt; r.pert.zt = PhiInv(m.Pt / 100); r.pert.Tt = r.T + r.pert.zt * r.pert.sd; }
    }
    // recursos por día (programa con IA)
    if (acts.some(a => a.res > 0)) {
      const days = Math.ceil(r.T - 1e-9);
      r.hist = Array.from({ length: days }, (_, d) => acts.reduce((s, a) => s + (a.res > 0 && a.IA <= d + 1e-9 && a.TA > d + 1e-9 ? a.res : 0), 0));
      r.histMax = Math.max(0, ...r.hist);
    }
    return r;
  }

  /* ---------- panel ---------- */
  const fNum = (label, attr, v, unit, ph) => `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attr} value="${numInp(v)}" placeholder="${ph || ''}"></label>`;
  const inN = (attr, v, ph) => `<input type="text" inputmode="decimal" class="num" ${attr} value="${numInp(v)}" placeholder="${ph}" title="${ph}">`;
  function panel() {
    const m = model(), h = Hh(), r = calc(m);
    let x = h.seg('mode', m.mode, [['cpm', 'Ruta crítica (CPM)'], ['pert', 'PERT']]);
    x += `<div class="card"><label class="field"><span>Proyecto</span><input type="text" data-pg="name" value="${esc(m.name)}" placeholder="opcional"></label>
      <div class="grid2"><label class="field"><span>Las relaciones se escriben como</span><select data-pg="rel"><option value="pred"${m.rel === 'pred' ? ' selected' : ''}>Predecesoras (depende de…)</option><option value="succ"${m.rel === 'succ' ? ' selected' : ''}>Sucesoras (precede a…)</option></select></label>
      ${m.mode === 'cpm' ? `<label class="field"><span>Duración</span><select data-pg="durMode"><option value="dir"${m.durMode === 'dir' ? ' selected' : ''}>Se escribe en días</option><option value="rend"${m.durMode === 'rend' ? ' selected' : ''}>Cantidad ÷ (rendimiento × cuadrillas)</option></select></label>` : '<span></span>'}</div>
      ${m.mode === 'cpm' && m.durMode === 'rend' ? `<label class="check"><input type="checkbox" data-pg="ceil"${m.ceil ? ' checked' : ''}> Redondear la duración a días completos (hacia arriba)</label>` : ''}
      <p class="rnote">Relaciones: «B» (fin → comienzo), «B-2» traslapo de 2 días, «B+1» espera de 1 día, «B CC» comienzo → comienzo, «B FF+2», «B CF». Varias separadas por comas.</p></div>`;
    x += `<div class="card"><h3>Actividades <small>${m.acts.length}</small></h3>`;
    if (!m.acts.length) x += `<p class="empty-note">Agrega las actividades. Cada una lleva un código (A, B, C…), su duración y sus ${m.rel === 'succ' ? 'sucesoras (las actividades que no pueden empezar hasta que esta termine)' : 'predecesoras (las actividades que deben terminar antes)'}.</p>`;
    m.acts.forEach((a, i) => {
      const c = r.acts && r.acts[i];
      x += `<div class="pg-act${c && c.crit ? ' crit' : ''}"><div class="pg-top"><input type="text" class="pg-code" data-pa="${i}" data-f="code" value="${esc(a.code)}" placeholder="Cód."><input type="text" class="pg-desc" data-pa="${i}" data-f="desc" value="${esc(a.desc)}" placeholder="Descripción (opcional)"><button class="tbtn icon sm" data-act="pgDel" data-i="${i}" title="Quitar">✕</button></div><div class="pg-bot">`;
      if (m.mode === 'pert') x += `${inN(`data-pa="${i}" data-f="to"`, a.to, 'To optimista')}${inN(`data-pa="${i}" data-f="tm"`, a.tm, 'Tm probable')}${inN(`data-pa="${i}" data-f="tp"`, a.tp, 'Tp pesimista')}`;
      else if (m.durMode === 'rend') x += `${inN(`data-pa="${i}" data-f="qty"`, a.qty, 'Cantidad')}${inN(`data-pa="${i}" data-f="rend"`, a.rend, 'Rend./día')}${inN(`data-pa="${i}" data-f="cuad"`, a.cuad, 'Cuadrillas (1)')}`;
      else x += `${inN(`data-pa="${i}" data-f="dur"`, a.dur, 'Duración (días)')}`;
      x += `<input type="text" class="pg-links" data-pa="${i}" data-f="links" value="${esc(a.links)}" placeholder="${m.rel === 'succ' ? 'Precede a…' : 'Depende de…'}">${inN(`data-pa="${i}" data-f="res"`, a.res, 'Recursos (personas)')}</div>`;
      if (c && ok(c.IA)) x += `<div class="pg-res">D = ${num(c.D)}${c.Dexact != null && Math.abs(c.Dexact - c.D) > 1e-9 ? ` (${fmtN(c.Dexact, 3)})` : ''} · IA ${num(c.IA)} · TA ${num(c.TA)} · HT ${num(c.HT)}${c.crit ? ' · <b>crítica</b>' : ''}</div>`;
      x += '</div>';
    });
    x += `<button class="btn block" data-act="pgAdd">+ Agregar actividad</button></div>`;
    if (m.mode === 'pert') x += `<div class="card"><h3>Probabilidad</h3><div class="grid2">${fNum('Plazo asumido Ta', 'data-pg="Ta"', m.Ta, 'días', 'opcional')}${fNum('Probabilidad deseada', 'data-pg="Pt"', m.Pt, '%', 'p. ej. 99')}</div><label class="check"><input type="checkbox" data-pg="roundTe"${m.roundTe ? ' checked' : ''}> Redondear cada Te a días enteros (como en el manual)</label></div>`;
    if (r.errors.length) return x + h.msgCard(r);
    x += `<div class="card"><h3>Resultados</h3>${Hh().seg('view', m.view, [['gantt', 'Ver diagrama de Gantt'], ['red', 'Ver la red']])}
      <table class="rtbl soil-res mo-res"><tr class="tot"><td><b>Duración del proyecto</b></td><td><b>${num(r.T)} días</b></td></tr>
      <tr><td>Ruta crítica</td><td><b>${r.paths.map(p => p.map(a => a.code).join('–')).join('<br>') || '—'}</b></td></tr>
      ${r.pert ? `<tr><td>Varianza · desviación (ruta crítica)</td><td>${fmtN(r.pert.V, 3)} · ${fmtN(r.pert.sd, 3)} días</td></tr>
        ${ok(r.pert.Z) ? `<tr><td>Z para Ta = ${num(r.pert.Ta)} días</td><td>${fmtN(r.pert.Z, 3)} → <b>${fmtN(100 * r.pert.P, 2)} %</b></td></tr>` : ''}
        ${ok(r.pert.Tt) ? `<tr><td>Plazo para ${fmtN(r.pert.Pt)} % de probabilidad</td><td><b>${fmtN(r.pert.Tt, 2)} días</b></td></tr>` : ''}` : ''}</table>
      <div class="tblwrap"><table class="rtbl soil-res pg-tbl"><tr><th>Act.</th><th>D</th><th>IA</th><th>IT</th><th>TA</th><th>TT</th><th>HT</th><th>HL</th><th>HI</th></tr>
      ${r.acts.map(a => `<tr class="${a.crit ? 'crit' : ''}"><td><b>${esc(a.code)}</b></td><td>${num(a.D)}</td><td>${num(a.IA)}</td><td>${num(a.IT)}</td><td>${num(a.TA)}</td><td>${num(a.TT)}</td><td>${num(a.HT)}</td><td>${num(a.HL)}</td><td>${num(a.HI)}</td></tr>`).join('')}</table></div>
      <p class="rnote">IA, TA: iniciación y terminación adelantadas · IT, TT: tardías · HT: holgura total · HL: libre · HI: de interferencia. En rojo, la ruta crítica.</p>
      ${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    return x;
  }
  function change(t) {
    const m = model();
    if (t.dataset.pg) {
      const k = t.dataset.pg;
      if (k === 'name') { m.name = t.value; return true; }
      if (k === 'rel' || k === 'durMode') { m[k] = t.value; return true; }
      if (k === 'ceil' || k === 'roundTe') { m[k] = t.checked; return true; }
      const v = parseNum(t.value); if (v !== undefined) m[k] = v; return true;
    }
    if (t.dataset.pa != null) {
      const a = m.acts[+t.dataset.pa], f = t.dataset.f;
      if (f === 'code' || f === 'desc' || f === 'links') { a[f] = f === 'code' ? t.value.trim().toUpperCase() : t.value; return true; }
      const v = parseNum(t.value); if (v !== undefined) a[f] = v; return true;
    }
    return false;
  }
  function nextCode(m) {
    const used = new Set(m.acts.map(a => a.code));
    for (let i = 0; i < 702; i++) { const c = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + i % 26); if (!used.has(c)) return c; }
    return String(m.acts.length + 1);
  }
  function click(act0, b) {
    const m = model();
    if (act0 === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    if (act0 === 'seg:view') { m.view = b.dataset.segv; return true; }
    switch (act0) {
      case 'pgAdd': m.acts.push(act(nextCode(m), null, '')); return true;
      case 'pgDel': m.acts.splice(+b.dataset.i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ---------- dibujo ---------- */
  const wrapV = (vw, vh, g, cls) => `<svg viewBox="0 0 ${Math.round(vw)} ${Math.round(vh)}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
  function ganttSVG(m, r, W, cls, title) {
    const lw = 210, mr = 30, top = title ? 92 : 40, rowH = 30, n = r.acts.length;
    const histH = r.hist ? 130 : 0, H = top + n * rowH + 40 + histH + 10;
    const cw = W - lw - mr, T = Math.max(r.T, 1e-9), X = d => lw + d / T * cw;
    let g = title ? `<text class="mo-tt" x="20" y="28">${esc(m.name || 'Programa de obra')}: diagrama de Gantt</text><text class="mo-l" x="20" y="50">duración ${num(r.T)} días · ruta crítica ${esc(r.paths.map(p => p.map(a => a.code).join('–')).join(' / '))}</text>` : '';
    // escala de días
    const step = T <= 20 ? 1 : T <= 60 ? 5 : T <= 150 ? 10 : 30;
    for (let d = 0; d <= T + 1e-9; d += step) g += `<line x1="${X(d)}" y1="${top - 6}" x2="${X(d)}" y2="${top + n * rowH}" class="pg-grid"/><text class="sp-tk" x="${X(d)}" y="${top - 10}" text-anchor="middle">${d}</text>`;
    g += `<text class="mo-l" x="12" y="${top - 10}">Actividad</text><text class="mo-l" x="${lw + cw}" y="${top - 26}" text-anchor="end">días</text>`;
    r.acts.forEach((a, i) => {
      const y = top + i * rowH;
      if (i % 2) g += `<rect x="0" y="${y}" width="${W}" height="${rowH}" class="pg-zebra"/>`;
      g += `<text class="pg-code-t" x="12" y="${y + rowH / 2 + 4}">${esc(a.code)}</text><text class="mo-d" x="44" y="${y + rowH / 2 + 4}">${esc((a.desc || '').length > 24 ? a.desc.slice(0, 23) + '…' : a.desc)}</text>`;
      if (a.HT > EPS) g += `<rect x="${X(a.TA)}" y="${y + 11}" width="${X(a.TT) - X(a.TA)}" height="8" rx="2" class="pg-float"/><text class="mo-d" x="${X(a.TT) + 4}" y="${y + rowH / 2 + 4}">HT ${num(a.HT)}</text>`;
      g += `<rect x="${X(a.IA)}" y="${y + 6}" width="${Math.max(2, X(a.TA) - X(a.IA))}" height="${rowH - 12}" rx="3" class="${a.crit ? 'pg-bar crit' : 'pg-bar'}"/>`;
      if (X(a.TA) - X(a.IA) > 26) g += `<text class="mo-in" x="${(X(a.IA) + X(a.TA)) / 2}" y="${y + rowH / 2 + 4}" text-anchor="middle">${num(a.D)}</text>`;
    });
    g += `<line x1="${X(r.T)}" y1="${top - 6}" x2="${X(r.T)}" y2="${top + n * rowH}" class="pg-end"/>`;
    if (r.hist) {
      const hy = top + n * rowH + 40, hh = histH - 30, hm = Math.max(r.histMax, 1);
      g += `<text class="mo-l" x="12" y="${hy + 14}">Recursos por día</text><text class="mo-d" x="12" y="${hy + 32}">máximo ${fmtN(r.histMax)} personas</text>`;
      r.hist.forEach((v, d) => { const hgt = v / hm * hh; g += `<rect x="${X(d) + 1}" y="${hy + hh - hgt}" width="${Math.max(1, X(d + 1) - X(d) - 2)}" height="${hgt}" class="pg-hist"/>`; if (X(d + 1) - X(d) > 16 && v) g += `<text class="mo-d" x="${(X(d) + X(d + 1)) / 2}" y="${hy + hh - hgt - 3}" text-anchor="middle">${fmtN(v)}</text>`; });
      g += `<line x1="${lw}" y1="${hy + hh}" x2="${lw + cw}" y2="${hy + hh}" class="sp-ax"/>`;
    }
    return wrapV(W, H, g, cls);
  }
  function networkSVG(m, r, cls, title) {
    // columnas por nivel (camino más largo en número de enlaces)
    const lvl = new Map();
    r.order.forEach(a => lvl.set(a, a.pred.length ? Math.max(...a.pred.map(l => lvl.get(l.from) + 1)) : 1));
    const maxL = Math.max(...lvl.values()) + 1;
    const cols = Array.from({ length: maxL + 1 }, () => []);
    r.order.forEach(a => cols[lvl.get(a)].push(a));
    const bw = 124, bh = 66, gx = 70, gy = 26, top = title ? 74 : 20, left = 20;
    const rows = Math.max(...cols.map(c => c.length), 1);
    const colH = rows * bh + (rows - 1) * gy;
    const pos = new Map();
    cols.forEach((c, ci) => { const off = (colH - (c.length * bh + (c.length - 1) * gy)) / 2; c.forEach((a, k) => pos.set(a, { x: left + 40 + (ci - 1) * (bw + gx) + 30, y: top + off + k * (bh + gy) })); });
    const W = left + 40 + 30 + (maxL - 1) * (bw + gx) + 70, H = top + colH + 30;
    const yMid = top + colH / 2;
    let g = title ? `<text class="mo-tt" x="20" y="30">${esc(m.name || 'Programa de obra')}: red de precedencias</text><text class="mo-l" x="20" y="52">en cada nodo: IA | D | TA arriba y IT | HT | TT abajo · en rojo, la ruta crítica</text>` : '';
    // inicio y fin
    const sx = left + 18, ex = W - 34;
    g += `<circle cx="${sx}" cy="${yMid}" r="16" class="pg-se"/><text class="pg-set" x="${sx}" y="${yMid + 4}" text-anchor="middle">Inicio</text><circle cx="${ex}" cy="${yMid}" r="16" class="pg-se"/><text class="pg-set" x="${ex}" y="${yMid + 4}" text-anchor="middle">Fin</text>`;
    const arrow = (x1, y1, x2, y2, crit, lab) => {
      const mx = (x1 + x2) / 2;
      let s = `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2 - 7} ${y2}" class="pg-link${crit ? ' crit' : ''}"/><path d="M${x2} ${y2} l-8 -4 v8 z" class="pg-head${crit ? ' crit' : ''}"/>`;
      if (lab) s += `<text class="pg-lag" x="${mx}" y="${(y1 + y2) / 2 - 5}" text-anchor="middle">${lab}</text>`;
      return s;
    };
    r.acts.forEach(a => {
      const p = pos.get(a);
      if (!a.pred.length) g += arrow(sx + 16, yMid, p.x, p.y + bh / 2, a.crit && Math.abs(a.IA) < EPS);
      if (!a.succ.length) g += arrow(p.x + bw, p.y + bh / 2, ex - 16, yMid, a.crit);
    });
    r.links.forEach(l => { const p = pos.get(l.from), q = pos.get(l.to); g += arrow(p.x + bw, p.y + bh / 2, q.x, q.y + bh / 2, l.crit, linkTxt(l)); });
    r.acts.forEach(a => {
      const p = pos.get(a), c = a.crit ? ' crit' : '';
      g += `<rect x="${p.x}" y="${p.y}" width="${bw}" height="${bh}" rx="6" class="pg-node${c}"/><line x1="${p.x}" y1="${p.y + 20}" x2="${p.x + bw}" y2="${p.y + 20}" class="pg-sep"/><line x1="${p.x}" y1="${p.y + bh - 20}" x2="${p.x + bw}" y2="${p.y + bh - 20}" class="pg-sep"/>`;
      const t3 = (y, a1, a2, a3, cl) => `<text class="${cl}" x="${p.x + 20}" y="${y}" text-anchor="middle">${a1}</text><text class="${cl}" x="${p.x + bw / 2}" y="${y}" text-anchor="middle">${a2}</text><text class="${cl}" x="${p.x + bw - 20}" y="${y}" text-anchor="middle">${a3}</text>`;
      g += t3(p.y + 14, num(a.IA), num(a.D), num(a.TA), 'pg-num');
      g += `<text class="pg-name${c}" x="${p.x + bw / 2}" y="${p.y + bh / 2 + 5}" text-anchor="middle">${esc(a.code)}${a.desc ? ` · ${esc(a.desc.length > 12 ? a.desc.slice(0, 11) + '…' : a.desc)}` : ''}</text>`;
      g += t3(p.y + bh - 6, num(a.IT), num(a.HT), num(a.TT), 'pg-num');
    });
    return wrapV(W, H, g, cls);
  }
  function figure(m, W, H, cls) {
    const r = calc(m);
    if (r.errors.length) {
      const svg = wrapV(W, H, `<text class="mo-ph" x="${W / 2}" y="${H / 2}" text-anchor="middle">Agrega las actividades con su duración y sus relaciones</text>`, cls);
      return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    }
    if (m.view === 'red') {
      const svg = networkSVG(m, r, cls, true), vb = /viewBox="0 0 (\d+) (\d+)"/.exec(svg), nw = +vb[1], nh = +vb[2];
      // si la red no cabe a tamaño legible, se muestra a tamaño real con desplazamiento
      if (nw * 0.8 > W || nh * 0.8 > H) return { svg: `<div class="pg-wrap">${svg.replace('<svg ', `<svg style="width:${nw}px;height:${nh}px;max-width:none;max-height:none" `)}</div>` };
      return { svg };
    }
    return { svg: ganttSVG(m, r, W, cls, true) };
  }

  /* ---------- paso a paso ---------- */
  const eq = (l, b) => F.eqLine(l, b, '');
  const fwdTxt = l => { const p = l.from.code, L = l.lag ? ` ${l.lag > 0 ? '+' : '−'} ${fmtN(Math.abs(l.lag))}` : ''; return l.type === 'FC' ? `TA(${p})${L}` : l.type === 'CC' ? `IA(${p})${L}` : l.type === 'FF' ? `TA(${p})${L} − D` : `IA(${p})${L} − D`; };
  const fwdVal = l => { const p = l.from; return l.type === 'FC' ? p.TA + l.lag : l.type === 'CC' ? p.IA + l.lag : l.type === 'FF' ? p.TA + l.lag - l.to.D : p.IA + l.lag - l.to.D; };
  const bwdTxt = l => { const s = l.to.code, L = l.lag ? ` ${l.lag > 0 ? '−' : '+'} ${fmtN(Math.abs(l.lag))}` : ''; return l.type === 'FC' ? `IT(${s})${L}` : l.type === 'CC' ? `IT(${s})${L} + D` : l.type === 'FF' ? `TT(${s})${L}` : `TT(${s})${L} + D`; };
  const bwdVal = l => { const s = l.to; return l.type === 'FC' ? s.IT - l.lag : l.type === 'CC' ? s.IT - l.lag + l.from.D : l.type === 'FF' ? s.TT - l.lag : s.TT - l.lag + l.from.D; };
  function build() {
    const m = model(), r = calc(m);
    const doc = { name: m.mode === 'pert' ? 'Programación de obra · método PERT' : 'Programación de obra · ruta crítica (CPM)', sub: `${esc(m.name || 'Proyecto')} · red de precedencias (actividad en el nodo) · tiempos en días`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = networkSVG(m, r, 'fig', true);
    doc.caption = 'Red de precedencias: en cada nodo IA | D | TA arriba e IT | HT | TT abajo; la ruta crítica en rojo.';
    const P = doc.steps;
    // 1. actividades
    let h = `<table class="rtbl"><tr><th>Actividad</th><th>Descripción</th>${m.mode === 'pert' ? '<th>To</th><th>Tm</th><th>Tp</th>' : m.durMode === 'rend' ? '<th>Cantidad</th><th>Rend./día</th><th>Cuadrillas</th>' : ''}<th>Duración</th><th>Depende de</th></tr>`;
    r.acts.forEach(a => {
      h += `<tr><td><b>${esc(a.code)}</b></td><td>${esc(a.desc)}</td>${m.mode === 'pert' ? `<td>${num(a.to)}</td><td>${num(a.tm)}</td><td>${num(a.tp)}</td>` : m.durMode === 'rend' ? `<td>${fmtN(a.src.qty)}</td><td>${fmtN(a.src.rend)}</td><td>${fmtN(a.cuad)}</td>` : ''}<td>${num(a.D)}</td><td>${a.pred.map(l => l.from.code + (linkTxt(l) ? ' ' + linkTxt(l) : '')).join(', ') || '—'}</td></tr>`;
    });
    h += '</table>';
    if (m.mode === 'pert') {
      h += '<p>Tiempo esperado de cada actividad: Te = (To + 4Tm + Tp)/6.</p>';
      r.acts.forEach(a => { h += eq(`Te(${esc(a.code)})`, `(${num(a.to)} + 4 × ${num(a.tm)} + ${num(a.tp)}) / 6 = ${m.roundTe && Math.abs(a.Dexact - a.D) > 1e-9 ? `${fmtN(a.Dexact, 3)} → <b>${num(a.D)}</b>` : `<b>${fmtN(a.D, 3)}</b>`}`); });
      if (m.roundTe) h += '<p class="rnote">Cada Te se redondea a días enteros, como en el manual.</p>';
    } else if (m.durMode === 'rend') {
      h += '<p>Duración = cantidad de obra ÷ (rendimiento × número de cuadrillas)' + (m.ceil ? ', redondeada hacia arriba a días completos.' : '.') + '</p>';
      r.acts.forEach(a => { h += eq(`D(${esc(a.code)})`, `${fmtN(a.src.qty)} ÷ (${fmtN(a.src.rend)} × ${fmtN(a.cuad)}) = ${fmtN(a.Dexact, 3)}${m.ceil && Math.abs(a.Dexact - a.D) > 1e-9 ? ` → <b>${num(a.D)}</b>` : ` = <b>${num(a.D)}</b>`} días`); });
    }
    if (r.links.some(l => l.lag || l.type !== 'FC')) h += '<p class="rnote">Traslapo: desfase negativo en el enlace; hacia adelante se resta de la terminación de la predecesora y hacia atrás se suma. Una espera (desfase positivo) hace lo contrario. CC: comienzo → comienzo; FF: fin → fin; CF: comienzo → fin.</p>';
    P.push({ title: 'Actividades, duraciones y relaciones', html: h });
    // 2. adelante
    h = '<p>Se parte de IA = 0 en las actividades sin predecesoras. IA de cada actividad = el mayor valor que llega por sus enlaces; TA = IA + D.</p>';
    r.order.forEach(a => {
      const ia = a.pred.length ? (a.pred.length === 1 ? `${fwdTxt(a.pred[0])} = ${num(fwdVal(a.pred[0]))}` : `máx(${a.pred.map(fwdTxt).join('; ')}) = máx(${a.pred.map(l => num(fwdVal(l))).join('; ')}) = ${num(a.IA)}`) : '0 (sin predecesoras)';
      h += eq(esc(a.code), `IA = ${ia}${a.pred.length && Math.max(...a.pred.map(fwdVal)) < 0 ? ' → 0' : ''};  TA = ${num(a.IA)} + ${num(a.D)} = <b>${num(a.TA)}</b>`);
    });
    h += eq('Duración del proyecto', `T = mayor TA = <b>${num(r.T)} días</b>`);
    P.push({ title: 'Cálculo hacia adelante (iniciación y terminación adelantadas)', html: h });
    // 3. atrás
    h = `<p>Se parte de TT = T = ${num(r.T)} en las actividades sin sucesoras. TT de cada actividad = el menor valor que llega desde sus sucesoras; IT = TT − D.</p>`;
    r.order.slice().reverse().forEach(a => {
      const tt = a.succ.length ? (a.succ.length === 1 ? `${bwdTxt(a.succ[0])} = ${num(bwdVal(a.succ[0]))}` : `mín(${a.succ.map(bwdTxt).join('; ')}) = mín(${a.succ.map(l => num(bwdVal(l))).join('; ')}) = ${num(a.TT)}`) : `T = ${num(r.T)} (sin sucesoras)`;
      h += eq(esc(a.code), `TT = ${tt};  IT = ${num(a.TT)} − ${num(a.D)} = <b>${num(a.IT)}</b>`);
    });
    P.push({ title: 'Cálculo hacia atrás (terminación e iniciación tardías)', html: h });
    // 4. cuadro resumen
    h = `<table class="rtbl"><tr><th>Nr</th><th>Act.</th><th>Dur.</th><th>IA</th><th>IT</th><th>TA</th><th>TT</th><th>HT</th><th>HL</th><th>HI</th></tr>${r.acts.map((a, i) => `<tr${a.crit ? ' class="crit"' : ''}><td>${i + 1}</td><td><b>${esc(a.code)}</b></td><td>${num(a.D)}</td><td>${num(a.IA)}</td><td>${num(a.IT)}</td><td>${num(a.TA)}</td><td>${num(a.TT)}</td><td>${num(a.HT)}</td><td>${num(a.HL)}</td><td>${num(a.HI)}</td></tr>`).join('')}</table>`;
    h += '<p>Holgura total HT = IT − IA = TT − TA: lo que puede demorarse la actividad sin atrasar el proyecto. Holgura libre HL = IA(sucesora) − TA (la menor entre sus sucesoras): lo que puede demorarse sin atrasar a ninguna sucesora. Holgura de interferencia HI = HT − HL.</p>';
    const ex = r.acts.find(a => a.HT > EPS && a.succ.length);
    if (ex) h += eq(`Ejemplo (${esc(ex.code)})`, `HT = ${num(ex.IT)} − ${num(ex.IA)} = ${num(ex.HT)};  HL = mín(${ex.succ.map(l => l.type === 'FC' ? `${num(l.to.IA)} − (${num(ex.TA)}${l.lag ? (l.lag > 0 ? ' + ' : ' − ') + fmtN(Math.abs(l.lag)) : ''})` : num(l.gap)).join('; ')}) = ${num(ex.HL)};  HI = ${num(ex.HT)} − ${num(ex.HL)} = ${num(ex.HI)}`);
    P.push({ title: 'Cuadro resumen de cálculo y holguras', html: h });
    // 5. ruta crítica y Gantt
    h = eq('Ruta crítica', `${r.paths.map(p => `<b>${p.map(a => a.code).join(' – ')}</b> (${p.map(a => num(a.D)).join(' + ')} = ${num(p.reduce((s, a) => s + a.D, 0) + 0)}${r.links.some(l => l.lag) ? ', más los desfases' : ''})`).join('; ')}`);
    h += `<p>Las actividades críticas tienen holgura total cero: cualquier atraso en ellas atrasa el proyecto. Duración total: <b>${num(r.T)} días</b>.</p>`;
    h += `<figure class="fbd">${ganttSVG(m, r, 860, 'fig', false)}<figcaption>Diagrama de barras (Gantt) con las actividades en su iniciación adelantada; en rojo las críticas y en gris claro la holgura total.${r.hist ? ' Abajo, los recursos (personas) por día.' : ''}</figcaption></figure>`;
    P.push({ title: 'Ruta crítica y diagrama de Gantt', html: h });
    // 6. PERT
    if (r.pert) {
      const p = r.pert;
      h = '<p>Variación de cada actividad: v = ((Tp − To)/6)². La varianza del proyecto es la suma de las variaciones de las actividades de la ruta crítica.</p>';
      r.acts.forEach(a => { h += eq(`v(${esc(a.code)})`, `((${num(a.tp)} − ${num(a.to)})/6)² = ${fmtN(a.v, 4)}${p.path.indexOf(a) >= 0 ? ' ← ruta crítica' : ''}`); });
      h += eq('Varianza', `${p.path.map(a => fmtN(a.v, 4)).join(' + ')} = <b>${fmtN(p.V, 4)}</b>`);
      h += eq('Desviación típica', `σ = √${fmtN(p.V, 4)} = <b>${fmtN(p.sd, 4)}</b> días`);
      if (p.several) h += '<p class="rnote">Hay varias rutas críticas: se toma la de mayor varianza (la más incierta).</p>';
      if (ok(p.Z)) {
        h += eq('Desviación normalizada', `Z = (Ta − Te)/σ = (${num(p.Ta)} − ${fmtN(r.T, 3)})/${fmtN(p.sd, 4)} = <b>${fmtN(p.Z, 3)}</b>`);
        h += eq('Probabilidad', `P(T ≤ ${num(p.Ta)}) = Φ(${fmtN(p.Z, 3)}) = <b>${fmtN(100 * p.P, 2)} %</b> (tabla de la distribución normal)`);
      }
      if (ok(p.Tt)) h += eq(`Plazo para ${fmtN(p.Pt)} %`, `z(${fmtN(p.Pt)} %) = ${fmtN(p.zt, 3)} → T = Te + z·σ = ${fmtN(r.T, 3)} + ${fmtN(p.zt, 3)} × ${fmtN(p.sd, 4)} = <b>${fmtN(p.Tt, 2)} días</b>`);
      h += '<p class="rnote">Comprobación: el plazo que corresponde a una Z es Te + Z·σ. Sumar Z + σ + Te, como aparece en algunos textos, no es correcto.</p>';
      P.push({ title: 'PERT: incertidumbre y probabilidad de cumplir el plazo', html: h });
    }
    return doc;
  }

  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.prog = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const md = model().mode, rel = model().rel; S.model.prog = defaults(); S.model.prog.mode = md; S.model.prog.rel = rel; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = Object.assign(defaults(), JSON.parse(JSON.stringify(ex.data))); S.model.prog = d; } })),
  };
  ARM.obrasProg = { calc, model, Phi, PhiInv, parseLinks };
})(window.ARM = window.ARM || {});
