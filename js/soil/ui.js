/* FEYStruc — modo Suelos: selector de modo, lista de temas, panel de datos y lienzo.
   Cada tema es un módulo en ARM.soilTopics[id] = { panel(), svg(w, h) → {svg, msg}, change(target) → bool, click(act, btn) → bool }. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil;
  const MODE = 'armazon.mode', TOPIC = 'armazon.soil.topic';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  ARM.soilTopics = ARM.soilTopics || {};

  /* Temas del modo Suelos, en el orden del curso. */
  const TOPICS = [
    { id: 'perfil', name: 'Perfil y esfuerzos', desc: 'σ, u y σ′ por estratos' },
    { id: 'corte', name: 'Resistencia al corte', desc: 'Mohr-Coulomb y ensayos' },
    { id: 'incremento', name: 'Incremento de esfuerzo', desc: 'Boussinesq y bulbos' },
    { id: 'zapatas', name: 'Zapatas', desc: 'Capacidad portante y excentricidad' },
    { id: 'asentamiento', name: 'Asentamientos', desc: 'Elástico, consolidación y tiempo' },
    { id: 'portzap', name: 'Pórtico + zapatas', desc: 'Las reacciones del pórtico sobre sus zapatas' },
    { id: 'empujes', name: 'Empujes de tierra', desc: 'Reposo, Rankine, Coulomb' },
    { id: 'muros', name: 'Muros de contención', desc: 'Volteo, deslizamiento, capacidad' },
    { id: 'losas', name: 'Losas y zapatas combinadas', desc: 'Método rígido por franjas' },
    { id: 'pilotes', name: 'Pilotes', desc: 'Punta, fricción y grupos' },
    // modo Obras (programación, ejecución y control de obras)
    { id: 'manoobra', name: 'Costo de mano de obra', desc: 'Jornal, recargos y factor prestacional', area: 'obras' },
    { id: 'rentab', name: 'Rentabilidad', desc: 'Utilidades, márgenes, sensibilidad y Monte Carlo', area: 'obras' },
    { id: 'presup', name: 'Presupuesto', desc: 'Costos directos, AIU, maquinaria y materiales', area: 'obras' },
    { id: 'apu', name: 'APU y presupuesto de obra', desc: 'Precio unitario y presupuesto por ítems', area: 'obras' },
    { id: 'prog', name: 'Programación', desc: 'Ruta crítica, PERT y diagrama de Gantt', area: 'obras' },
    // modo Vías (diseño geométrico de carreteras) — unidad 1: diseño horizontal
    { id: 'vrutas', name: 'Rutas y línea de ceros', desc: 'Pendientes, método de Bruce y abertura del compás', area: 'vias' },
    { id: 'vccs', name: 'Curva circular simple', desc: 'Elementos, abscisas y deflexiones', area: 'vias' },
    { id: 'vccc', name: 'Curva circular compuesta', desc: 'Dos y tres radios', area: 'vias' },
    { id: 'vper', name: 'Peralte y transición', desc: 'Radio mínimo, Lt, N y bordes', area: 'vias' },
    { id: 'vesp', name: 'Curva con espirales', desc: 'Clotoides de transición', area: 'vias' },
    // modo Hidrología — fase 1
    { id: 'hcuenca', name: 'Cuenca en planta', desc: 'Delimitación, morfometría y tiempo de concentración', area: 'hidro' },
    { id: 'hprecip', name: 'Precipitación media', desc: 'Estaciones, aritmética, Thiessen e isoyetas', area: 'hidro' },
    { id: 'hhieto', name: 'Hietograma y curva masa', desc: 'Lluvia por intervalo, acumulada e intensidades máximas', area: 'hidro' },
    { id: 'hinfil', name: 'Infiltración', desc: 'Horton, Green-Ampt y tiempo de encharcamiento', area: 'hidro' },
    { id: 'habst', name: 'Abstracciones y escorrentía', desc: 'Índice φ y número de curva SCS', area: 'hidro' },
    { id: 'hhu', name: 'Hidrograma unitario', desc: 'Convolución, deducción, sintéticos y curva S', area: 'hidro' },
    { id: 'hracional', name: 'Método racional', desc: 'Q = C·i·A: áreas compuestas y C = Us·Ts·Pt', area: 'hidro' },
  ];
  TOPICS.forEach(t => { if (!t.area) t.area = 'suelos'; });
  // los modos Suelos, Obras y Vías comparten esta interfaz; cada uno con sus temas
  let area = 'suelos';
  const AREA_HEAD = { suelos: 'Mecánica de suelos', obras: 'Programación y control de obras', vias: 'Diseño geométrico horizontal', hidro: 'Hidrología' };
  const topicKey = a => (a === 'obras' ? 'armazon.obras.topic' : a === 'vias' ? 'armazon.vias.topic' : a === 'hidro' ? 'armazon.hidro.topic' : TOPIC);
  const firstOf = a => (TOPICS.find(t => t.area === a && ARM.soilTopics[t.id]) || {}).id;
  let topic = 'perfil';
  const mod = () => ARM.soilTopics[topic];

  /* ---------- utilidades para los módulos ---------- */
  // valor de un campo de entrada: nunca se redondea a cero (6.75E-4 sigue siendo 6.75E-4)
  const show = (kind, v, dec = 4) => (v == null || !isFinite(v) ? '' : U.inp(kind ? U.fromSI(kind, v) : v, Math.max(dec, 4)));
  function parse(txt) {
    // acepta notación científica (2.1E8, 3,5e-4) y expresiones sencillas (0.3*0.5), igual que en Estructuras
    const s = String(txt).trim();
    if (s === '') return null;
    const v = ARM.panels && ARM.panels.parseExpr ? ARM.panels.parseExpr(s) : Number(s.replace(',', '.'));
    return isFinite(v) ? v : NaN;
  }
  /** campo numérico; kind = clase de unidad (o null para adimensional/grados) */
  function num(label, attrs, kind, v, unit, dec) {
    return `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" ${attrs} value="${show(kind, v, dec)}"></label>`;
  }
  /** lee el valor de un campo numérico en SI; devuelve undefined si no es válido */
  function read(t, kind, opts = {}) {
    const v = parse(t.value);
    if (v == null) return opts.allowNull ? null : undefined;
    if (!isFinite(v) || (opts.min != null && v < opts.min)) return undefined;
    return kind ? U.toSI(kind, v) : v;
  }
  function seg(name, cur, items) {
    return `<div class="seg wide" data-seg="${name}">${items.map(([k, t]) => `<button data-segv="${k}" class="${k === cur ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  }
  function errCard(list) { return `<div class="card errors"><ul>${list.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`; }
  /** aviso neutro: faltan datos (no es un error) */
  function infoCard(list) { return `<div class="card info"><ul>${list.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`; }
  const msgCard = r => (r.incomplete ? infoCard(r.errors) : errCard(r.errors));

  /* ---------- deshacer / rehacer ---------- */
  const undoStack = [], redoStack = [];
  function pushUndo(snap) {
    undoStack.push(snap || JSON.stringify(S.model));
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    updateUndo();
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(S.model));
    S.model = JSON.parse(from.pop());
    changed();
  }
  function updateUndo() {
    $('soilUndo').disabled = !undoStack.length;
    $('soilRedo').disabled = !redoStack.length;
  }

  /* ---------- modo ---------- */
  function setMode(m, quiet) {
    const soil = m === 'suelos' || m === 'obras' || m === 'vias' || m === 'hidro';
    document.body.classList.toggle('mode-soil', soil);
    document.body.classList.toggle('area-obras', m === 'obras');
    document.body.classList.toggle('area-vias', m === 'vias');
    document.body.classList.toggle('area-hidro', m === 'hidro');
    if (soil && area !== m) {
      area = m;
      let tp = null;
      try { tp = localStorage.getItem(topicKey(area)); } catch (e) { /* */ }
      const ok = TOPICS.some(t => t.id === tp && t.area === area) && ARM.soilTopics[tp];
      topic = ok ? tp : firstOf(area);
      buildExamples();
    }
    document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    document.body.classList.remove('panel-open');
    try { localStorage.setItem(MODE, m); } catch (e) { /* */ }
    if (soil) refresh();
    else if (ARM.app && !quiet) ARM.app.redraw();
  }
  function setTopic(id) {
    if (!ARM.soilTopics[id]) return;
    topic = id;
    try { localStorage.setItem(topicKey(area), id); } catch (e) { /* */ }
    refresh();
  }

  /* ---------- lista de temas ---------- */
  function buildTopics() {
    // solo los temas ya hechos; los demás se agregan cuando se pidan
    $('soilTopics').innerHTML = `<div class="st-head">${AREA_HEAD[area]}</div>` + TOPICS.filter(t => t.area === area && ARM.soilTopics[t.id]).map(t => {
      const ready = !!ARM.soilTopics[t.id];
      return `<button class="st-item${t.id === topic ? ' on' : ''}${ready ? '' : ' soon'}${t.id === 'zapatas' ? ' star' : ''}" data-topic="${t.id}"${ready ? '' : ' disabled'}>
        <b>${t.name}</b><small>${ready ? t.desc : 'Próximamente'}</small></button>`;
    }).join('');
  }

  /* ---------- dibujo y panel ---------- */
  function draw() {
    const st = $('soilStage'), r = st.getBoundingClientRect();
    const w = Math.max(520, Math.round(r.width - 16)), h = Math.max(360, Math.round(r.height - 16));
    const out = mod().svg(w, h) || {};
    st.innerHTML = (out.svg || '') + (out.msg ? `<div class="soil-msg">${out.msg}</div>` : '') + (out.hint ? `<div class="soil-hint">${out.hint}</div>` : '');
  }

  /* ---------- ejemplos ---------- */
  function buildExamples() {
    let h = '';
    TOPICS.forEach(t => {
      const m = ARM.soilTopics[t.id];
      if (t.area !== area || !m || !m.examples || !m.examples.length) return;
      h += `<div class="mgroup" data-mg="${t.id}">${t.name}</div>` + m.examples.map((ex, i) => `<button data-ext="${t.id}" data-exi="${i}">${esc(ex.name)}</button>`).join('');
    });
    $('soilExMenu').innerHTML = h;
  }
  function loadExample(tid, i) {
    const m = ARM.soilTopics[tid], ex = m.examples[i];
    pushUndo();
    ex.apply();
    topic = tid;
    try { localStorage.setItem(topicKey(area), tid); } catch (e) { /* */ }
    changed();
    ARM.app.toast('Ejemplo cargado: ' + ex.name + '. Ctrl+Z vuelve a tus datos.');
  }
  function refresh() {
    if (!document.body.classList.contains('mode-soil')) return;
    buildTopics();
    const body = $('soilPanelBody'), sc = body.scrollTop;
    body.innerHTML = mod().panel();
    body.scrollTop = sc;
    draw();
  }
  function changed() { S.save(); refresh(); updateUndo(); }

  /* ---------- tema: perfil y esfuerzos ---------- */
  ARM.soilTopics.perfil = {
    panel() {
      const p = S.model.profile, res = S.stresses(p);
      const ul = U.u('length'), up = U.u('press'), ug = U.u('gamma');
      let h = `<div class="card"><h3>Condiciones del perfil</h3>
        <div class="grid2">
          ${num('Sobrecarga q', 'data-k="q"', 'press', p.q, up)}
          ${num('Peso unitario del agua γ<sub>w</sub>', 'data-k="gw"', 'gamma', p.gw, ug)}
        </div>
        <label class="check"><input type="checkbox" data-k="hasnf"${hasNf(p) ? ' checked' : ''}> Hay nivel freático</label>
        ${hasNf(p) ? num('Profundidad del nivel freático z<sub>w</sub>', 'data-k="nf"', 'length', p.nf, ul) : ''}
      </div>`;
      h += `<div class="card"><div class="card-head"><h3>Estratos <small>de arriba hacia abajo</small></h3></div>`;
      if (!p.layers.length) h += `<p class="empty-note">Todavía no hay estratos. Agrega el primero (el de la superficie) y completa su espesor y peso unitario; el perfil se dibuja a medida que escribes los datos.</p>`;
      p.layers.forEach((l, i) => {
        h += `<div class="sec-item soil-layer">
          <div class="sl-head"><span class="sl-sw" style="background:${S.TYPES[l.type].fill}"></span><b>Estrato ${i + 1}</b>
            <span class="sp"></span>
            <button class="tbtn icon sm" data-act="up" data-i="${i}" title="Subir"${i === 0 ? ' disabled' : ''}>↑</button>
            <button class="tbtn icon sm" data-act="down" data-i="${i}" title="Bajar"${i === p.layers.length - 1 ? ' disabled' : ''}>↓</button>
            <button class="tbtn icon sm" data-act="del" data-i="${i}" title="Eliminar estrato"${p.layers.length === 1 ? ' disabled' : ''}>✕</button></div>
          <div class="grid2">
            <label class="field"><span>Nombre</span><input type="text" data-l="${i}" data-f="name" value="${esc(l.name || '')}" placeholder="${S.TYPES[l.type].name}"></label>
            <label class="field"><span>Tipo</span><select data-l="${i}" data-f="type">${Object.keys(S.TYPES).map(k => `<option value="${k}"${k === l.type ? ' selected' : ''}>${S.TYPES[k].name}</option>`).join('')}</select></label>
            ${num('Espesor h', `data-l="${i}" data-f="h"`, 'length', l.h, ul)}
            <span></span>
            ${num('γ (sobre el NF)', `data-l="${i}" data-f="g" placeholder="—"`, 'gamma', l.g, ug)}
            ${num('γ<sub>sat</sub> (bajo el NF)', `data-l="${i}" data-f="gsat" placeholder="—"`, 'gamma', l.gsat, ug)}
          </div></div>`;
      });
      h += `<button class="btn block" data-act="add">+ Agregar estrato</button></div>`;
      h += `<div class="card"><h3>Puntos de consulta <small>profundidades donde quieres σ, u y σ′</small></h3>`;
      (p.points || []).forEach((z, i) => {
        h += `<div class="pt-row"><span class="pt-lab">P${i + 1}</span>${num('z', `data-pt="${i}"`, 'length', z, ul)}<button class="tbtn icon sm" data-act="delpt" data-i="${i}" title="Quitar punto">✕</button></div>`;
      });
      h += `<button class="btn block" data-act="addpt">+ Agregar punto</button></div>`;
      if (!res.ok) h += msgCard(res);
      else {
        h += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>z (${ul})</th><th>σ</th><th>u</th><th>σ′</th></tr>`;
        res.pts.forEach(pt => { h += `<tr title="${esc(pt.tags.join(' · '))}"><td>${show('length', pt.z)}${pt.tags.indexOf('Punto de consulta') >= 0 ? ' •' : ''}</td><td>${U.show('press', pt.s, 2, false)}</td><td>${U.show('press', pt.u, 2, false)}</td><td><b>${U.show('press', pt.se, 2, false)}</b></td></tr>`; });
        h += `</table></div><p class="rnote">Esfuerzos en ${up}. • = punto de consulta.</p>
          <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
      return h;
    },
    svg(w, h) {
      const p = S.model.profile, res = S.stresses(p);
      const txt = res.ok ? '' : res.errors.map(esc).join('<br>');
      return { svg: ARM.soilDraw.profileSVG(p, res, { w, h, cls: 'soil-canvas' }), msg: res.incomplete ? '' : txt, hint: res.incomplete ? txt : '' };
    },
    reset() { S.model.profile = S.emptyProfile(); },
    examples: S.PROFILE_EXAMPLES.map(ex => ({ name: ex.name, apply: () => { S.model.profile = ex.make(); } })),
    change(t) {
      const p = S.model.profile;
      if (t.dataset.k) {
        const k = t.dataset.k;
        if (k === 'hasnf') p.hasNf = t.checked;
        else {
          const v = read(t, { q: 'press', gw: 'gamma', nf: 'length' }[k], { allowNull: k === 'q', min: 0 });
          if (v === null) p.q = 0; else if (v !== undefined) p[k] = v;
        }
        return true;
      }
      if (t.dataset.l != null) {
        const l = p.layers[+t.dataset.l], f = t.dataset.f;
        if (f === 'name') l.name = t.value;
        else if (f === 'type') { const old = S.TYPES[l.type].name; l.type = t.value; if (!l.name || l.name === old) l.name = S.TYPES[t.value].name; }
        else {
          const v = read(t, f === 'h' ? 'length' : 'gamma', { allowNull: f !== 'h', min: 0 });
          if (v !== undefined) l[f] = v;
        }
        return true;
      }
      if (t.dataset.pt != null) {
        const v = read(t, 'length', { min: 0 });
        if (v > 0) p.points[+t.dataset.pt] = v;
        return true;
      }
      return false;
    },
    click(act, b) {
      const p = S.model.profile, i = +b.dataset.i;
      switch (act) {
        case 'add': p.layers.push({ name: '', type: 'arena', h: null, g: null, gsat: null }); return true;
        case 'del': p.layers.splice(i, 1); return true;
        case 'up': if (i > 0) p.layers.splice(i - 1, 0, p.layers.splice(i, 1)[0]); return true;
        case 'down': if (i < p.layers.length - 1) p.layers.splice(i + 1, 0, p.layers.splice(i, 1)[0]); return true;
        case 'addpt': p.points = p.points || []; p.points.push(null); return true;
        case 'delpt': p.points.splice(i, 1); return true;
        case 'report': ARM.report.openDoc(ARM.soilSteps.stress.build); return false;
      }
      return false;
    },
  };
  function hasNf(p) { return p.hasNf != null ? p.hasNf : p.nf != null; }

  /* ---------- eventos ---------- */
  function init() {
    $('modeSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
    $('soilTopics').addEventListener('click', e => {
      const b = e.target.closest('[data-topic]');
      if (b && !b.disabled) setTopic(b.dataset.topic);
    });
    const body = $('soilPanelBody');
    body.addEventListener('change', e => { const snap = JSON.stringify(S.model); if (mod().change(e.target)) { if (snap !== JSON.stringify(S.model)) pushUndo(snap); changed(); } });
    body.addEventListener('click', e => {
      const snap = JSON.stringify(S.model);
      const sg = e.target.closest('[data-segv]');
      if (sg) {
        const name = sg.closest('[data-seg]').dataset.seg;
        if (mod().click('seg:' + name, sg)) changed();
        return;
      }
      const b = e.target.closest('[data-act]');
      if (b && mod().click(b.dataset.act, b)) { if (snap !== JSON.stringify(S.model)) pushUndo(snap); changed(); }
    });
    $('soilNew').addEventListener('click', () => {
      pushUndo();
      mod().reset();
      changed();
      ARM.app.toast('Datos de «' + TOPICS.find(t => t.id === topic).name + '» borrados. Ctrl+Z los recupera.');
    });
    buildExamples();
    $('soilExBtn').addEventListener('click', e => {
      e.stopPropagation();
      const m = e.target.closest('.menu'), open = m.classList.contains('open');
      document.querySelectorAll('.menu.open').forEach(x => x.classList.remove('open'));
      if (!open) {
        m.classList.add('open');
        // abre en los ejemplos del tema actual
        const pop = $('soilExMenu'), g = pop.querySelector(`[data-mg="${topic}"]`);
        pop.scrollTop = g ? g.offsetTop - 6 : 0;
      }
    });
    $('soilExMenu').addEventListener('click', e => {
      const b = e.target.closest('[data-ext]');
      if (!b) return;
      b.closest('.menu').classList.remove('open');
      loadExample(b.dataset.ext, +b.dataset.exi);
    });
    $('soilUndo').addEventListener('click', () => restore(undoStack, redoStack));
    $('soilRedo').addEventListener('click', () => restore(redoStack, undoStack));
    window.addEventListener('keydown', e => {
      if (!document.body.classList.contains('mode-soil') || (ARM.report && ARM.report.isOpen())) return;
      if (e.target.closest && e.target.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) restore(redoStack, undoStack); else restore(undoStack, redoStack); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); restore(redoStack, undoStack); }
    });
    updateUndo();
    body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[type=text]')) e.target.blur(); });
    $('soilPanelClose').addEventListener('click', () => document.body.classList.remove('panel-open'));
    $('unitSelect').addEventListener('change', () => refresh());
    new ResizeObserver(() => { if (document.body.classList.contains('mode-soil')) draw(); }).observe($('soilStage'));
    let m = 'est', tp = 'perfil';
    try { m = localStorage.getItem(MODE) || 'est'; tp = localStorage.getItem(TOPIC) || 'perfil'; } catch (e) { /* */ }
    if (ARM.soilTopics[tp]) topic = tp;
    if (m === 'obras' || m === 'vias' || m === 'hidro') area = '';  // fuerza a cargar el tema guardado de Obras, Vías o Hidrología
    setMode(m, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ARM.soilUI = { setMode, setTopic, refresh, TOPICS, pushUndo: () => pushUndo(), changed: () => changed(), h: { show, parse, num, read, seg, esc, errCard, infoCard, msgCard } };
})(window.ARM = window.ARM || {});
