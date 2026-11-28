/* Armazón — arranque de la aplicación y conexión entre módulos. */
(function (ARM) {
  'use strict';
  const M = ARM.M, R = ARM.render, U = ARM.units, Ed = ARM.editor, E = Ed.E, P = ARM.panels;
  const STORE = 'armazon.model.v1', THEME = 'armazon.theme';
  let svg, result = null, cls = null, raf = 0;

  const $ = id => document.getElementById(id);

  /* ---------- estado y análisis ---------- */
  function analyze() {
    try { result = ARM.solver.analyze(M.model); }
    catch (err) { console.error(err); result = { ok: false, errors: ['Error interno del cálculo: ' + err.message], warnings: [] }; }
    try { cls = ARM.classify(M.model, result); }
    catch (err) { console.error(err); cls = { type: 'none', typeLabel: '—', statusLabel: '', steps: [] }; }
  }
  function redraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; R.draw(svg, M.model, result, E); updateViewInfo(); });
  }
  function changed(light) {
    if (!light) M.clampLoads();
    analyze();
    redraw();
    updateStatus();
    if (!light) { P.refresh(); save(); updateUndo(); }
    if (ARM.anim) ARM.anim.onResult();
    if (ARM.player && !light) ARM.player.onResult();
  }
  function save() {
    try { localStorage.setItem(STORE, M.snapshot()); } catch (e) { /* almacenamiento no disponible */ }
  }
  function updateUndo() {
    $('btnUndo').disabled = !M.undoStack.length;
    $('btnRedo').disabled = !M.redoStack.length;
  }
  function updateStatus() {
    const chip = $('statusChip');
    if (!M.model.members.length) { chip.className = 'chip'; chip.textContent = 'Sin estructura'; return; }
    const errs = result && !result.ok && !result.mechanism;
    chip.className = 'chip ' + (errs ? 'bad' : ({ iso: 'ok', hiper: 'info', inestable: 'bad', geom: 'bad' }[cls.status] || ''));
    chip.textContent = errs ? 'Revisar datos' : cls.typeLabel + ' · ' + cls.statusLabel.toLowerCase();
    chip.title = errs ? result.errors.join('\n') : (result && result.errors.length ? result.errors.join('\n') : '');
  }
  function updateViewInfo() {
    const info = $('vbInfo');
    if (E.diagram === 'none') { info.textContent = ''; return; }
    if (!result || !result.ok) { info.textContent = 'Sin resultados'; return; }
    if (E.diagram === 'def') info.textContent = E.defFactor ? 'Desplazamientos ×' + fmtFactor(E.defFactor) : 'Sin desplazamientos';
    else info.textContent = E.diagMax > 1e-9 ? 'Máx |' + E.diagram + '| = ' + U.show(E.diagram === 'M' ? 'moment' : 'force', E.diagMax, 2) : 'Diagrama nulo';
  }
  function fmtFactor(f) { return f >= 100 ? Math.round(f).toLocaleString('es') : f.toPrecision(3); }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 250); }, 2600);
  }

  /* ---------- barra de herramientas ---------- */
  const ICONS = {
    select: '<path d="M6 3l12 9-5.4 1.3 3.3 6.4-2.5 1.3-3.3-6.5L6 18z" class="fill"/>',
    member: '<line x1="4.5" y1="18.5" x2="19.5" y2="5.5"/><circle cx="4.5" cy="18.5" r="2.3" class="fill"/><circle cx="19.5" cy="5.5" r="2.3" class="fill"/>',
    truss: '<path d="M3 18h18M3 18l5-10h8l5 10M8 8l4 10 4-10"/>',
    support: '<path d="M12 5l-6 10h12z"/><path d="M4 18h16M7 18l-2 3M11 18l-2 3M15 18l-2 3M19 18l-2 3"/>',
    hinge: '<line x1="2" y1="12" x2="8.4" y2="12"/><circle cx="12" cy="12" r="3.6"/><line x1="15.6" y1="12" x2="22" y2="12"/>',
    nload: '<line x1="12" y1="2.5" x2="12" y2="14"/><path d="M8.5 10.5L12 15l3.5-4.5"/><circle cx="12" cy="19.5" r="2.2" class="fill"/>',
    mload: '<path d="M3 20.5h18M3 5h18M6 5v10M12 5v10M18 5v10M4.4 13l1.6 2.6 1.6-2.6M10.4 13l1.6 2.6 1.6-2.6M16.4 13l1.6 2.6 1.6-2.6"/>',
    del: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6"/>',
  };

  function buildToolbar() {
    const tb = $('toolbar');
    tb.innerHTML = Object.keys(Ed.TOOLS).map(id => {
      const t = Ed.TOOLS[id];
      return `<button class="tool${E.tool === id ? ' on' : ''}" data-tool="${id}" title="${t.name} (${t.key.toUpperCase()})" aria-label="${t.name}">
        <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg><span>${t.name}</span><kbd>${t.key.toUpperCase()}</kbd></button>`;
    }).join('');
    tb.addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) Ed.setTool(b.dataset.tool); });
  }

  function supportIcon(type) {
    return `<svg viewBox="-20 -8 40 34" aria-hidden="true">${R.supportGlyph(type, 0, 0, 0)}<circle cx="0" cy="0" r="2.5" class="node"/></svg>`;
  }

  /** Muestra la ayuda de la herramienta 2 s y luego la desvanece (la transición de 3 s está en el CSS). */
  let hintTimer = 0;
  function showHint(text) {
    const h = $('hint');
    h.textContent = text;
    clearTimeout(hintTimer);
    h.classList.add('instant');
    h.classList.remove('gone');
    void h.offsetWidth; // aplica la opacidad completa sin transición antes de programar el desvanecido
    h.classList.remove('instant');
    hintTimer = setTimeout(() => h.classList.add('gone'), 2000);
  }

  function buildSubtools(withHint) {
    const st = $('subtools');
    let h = '';
    if (E.tool === 'support') {
      h = Object.keys(ARM.solver.SUPPORTS).map(k => `<button class="sub${E.supportType === k ? ' on' : ''}" data-sup="${k}" title="${ARM.solver.SUPPORTS[k].name}">${supportIcon(k)}<span>${ARM.solver.SUPPORTS[k].name}</span></button>`).join('');
    } else if (E.tool === 'mload') {
      h = [['point', 'Puntual'], ['dist', 'Distribuida'], ['moment', 'Momento']].map(([k, t]) => `<button class="sub txt${E.mloadKind === k ? ' on' : ''}" data-ml="${k}">${t}</button>`).join('');
    }
    st.innerHTML = h;
    st.hidden = !h;
    if (withHint) showHint(Ed.TOOLS[E.tool].hint);
  }

  function toolChanged() {
    document.querySelectorAll('#toolbar .tool').forEach(b => b.classList.toggle('on', b.dataset.tool === E.tool));
    buildSubtools(true);
    redraw();
  }

  function selectionChanged() {
    if (P.tab !== 'props' && E.sel) P.setTab('props'); else P.refresh();
    if (E.sel && window.matchMedia('(max-width: 820px)').matches) document.body.classList.add('panel-open');
    redraw();
  }

  /* ---------- barra de vista ---------- */
  function setDiagram(d) {
    const prev = E.diagram;
    E.diagram = d;
    document.querySelectorAll('#diagSeg button').forEach(b => b.classList.toggle('on', b.dataset.d === d));
    $('tensWrap').hidden = d !== 'M';
    $('scaleWrap').hidden = d === 'none';
    const s = d === 'def' ? E.defScale : E.diagScale;
    $('rngScale').value = Math.log2(s);
    if (d !== 'none' && result && !result.ok) toast(result.errors[0] || 'La estructura no tiene solución.');
    $('tooltip').hidden = true;
    redraw();
    if (ARM.anim) ARM.anim.onDiagram(d, prev);
  }

  /* ---------- archivo y ejemplos ---------- */
  function loadModel(obj, opts = {}) {
    M.setModel(obj, opts.keepHistory);
    U.set(M.model.units);
    $('unitSelect').value = M.model.units;
    E.sel = null; E.pending = null; E.resultMember = null;
    analyze();
    R.fit(M.model, svg);
    changed();
  }

  function buildExamples() {
    const menu = $('examplesMenu');
    let last = '';
    menu.innerHTML = ARM.examples.list.map((ex, i) => {
      const g = ex.group !== last ? `<div class="mgroup">${ex.group}</div>` : '';
      last = ex.group;
      return g + `<button data-ex="${i}">${ex.name}</button>`;
    }).join('');
    menu.addEventListener('click', e => {
      const b = e.target.closest('[data-ex]');
      if (!b) return;
      closeMenus();
      const m = ARM.examples.make(+b.dataset.ex);
      m.units = M.model.units;
      m.grid = U.systems[m.units].grid;
      loadModel(m, { keepHistory: true });
      toast('Ejemplo cargado: ' + ARM.examples.list[+b.dataset.ex].name);
    });
  }
  function closeMenus() { document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open')); }

  function download() {
    // versión alojada en claude.ai: la página no puede descargar archivos → copiar el JSON
    if (window.ARM_HOSTED) { P.showJson(JSON.stringify(M.model, null, 2)); return; }
    const blob = new Blob([JSON.stringify(M.model, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'estructura.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function setTheme(t) {
    if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
    try { if (t) localStorage.setItem(THEME, t); else localStorage.removeItem(THEME); } catch (e) { /* */ }
    redraw();
  }
  function currentTheme() {
    const t = document.documentElement.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function fitIfOutside() {
    const out = M.model.nodes.some(n => { const [x, y] = R.toS(n.x, n.y); return x < 20 || y < 20 || x > R.V.w - 20 || y > R.V.h - 20; });
    if (out) { R.fit(M.model, svg); redraw(); }
  }

  /* ---------- arranque ---------- */
  function init() {
    svg = $('canvas');
    try { const t = localStorage.getItem(THEME); if (t) document.documentElement.setAttribute('data-theme', t); } catch (e) { /* */ }

    const api = {
      redraw, changed, selectionChanged, toolChanged, toast, fitIfOutside,
      result: () => result, classification: () => cls,
      setCoords: (x, y) => { $('coords').textContent = 'x = ' + U.showTrim('length', x, 2) + ' · y = ' + U.showTrim('length', y, 2); },
      undo: () => { if (M.undo()) { E.sel = null; E.pending = null; U.set(M.model.units); $('unitSelect').value = M.model.units; changed(); } },
      redo: () => { if (M.redo()) { E.sel = null; E.pending = null; U.set(M.model.units); $('unitSelect').value = M.model.units; changed(); } },
      fit: () => { R.fit(M.model, svg); redraw(); },
    };
    ARM.app = api;
    Ed.init(svg, api);
    P.init(api);
    buildToolbar();
    buildSubtools(true);
    buildExamples();

    $('subtools').addEventListener('click', e => {
      const s = e.target.closest('[data-sup]'), l = e.target.closest('[data-ml]');
      if (s) { E.supportType = s.dataset.sup; buildSubtools(); }
      if (l) { E.mloadKind = l.dataset.ml; buildSubtools(); }
    });
    $('diagSeg').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) setDiagram(b.dataset.d); });
    $('chkReact').addEventListener('change', e => { E.showReactions = e.target.checked; redraw(); });
    $('chkTension').addEventListener('change', e => { E.tensionSide = e.target.checked; redraw(); });
    $('rngScale').addEventListener('input', e => { const s = Math.pow(2, +e.target.value); if (E.diagram === 'def') E.defScale = s; else E.diagScale = s; redraw(); });
    $('zIn').addEventListener('click', () => Ed.zoomAt(R.V.w / 2, R.V.h / 2, 1.25));
    $('zOut').addEventListener('click', () => Ed.zoomAt(R.V.w / 2, R.V.h / 2, 0.8));
    $('zFit').addEventListener('click', api.fit);

    $('btnUndo').addEventListener('click', api.undo);
    $('btnRedo').addEventListener('click', api.redo);
    $('btnNew').addEventListener('click', () => {
      const m = M.emptyModel();
      m.units = M.model.units; m.grid = U.systems[m.units].grid; m.material = Object.assign({}, M.model.material);
      loadModel(m, { keepHistory: true });
      setDiagram('none');
      Ed.setTool('member');
      toast('Lienzo en blanco. Ctrl+Z recupera lo anterior.');
    });
    $('btnExamples').addEventListener('click', e => { e.stopPropagation(); const m = e.target.closest('.menu'); const open = m.classList.contains('open'); closeMenus(); if (!open) m.classList.add('open'); });
    document.addEventListener('click', e => { if (!e.target.closest('.menu')) closeMenus(); });
    $('btnSave').addEventListener('click', download);
    $('btnOpen').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const obj = JSON.parse(rd.result);
          if (!obj || !Array.isArray(obj.nodes) || !Array.isArray(obj.members)) throw new Error('formato');
          loadModel(obj, { keepHistory: true });
          toast('Archivo abierto: ' + file.name);
        } catch (err) { toast('No se pudo abrir: el archivo no es una estructura válida.'); }
      };
      rd.readAsText(file);
      e.target.value = '';
    });
    $('unitSelect').addEventListener('change', e => {
      M.model.units = e.target.value;
      U.set(M.model.units);
      M.model.grid = U.systems[M.model.units].grid;
      changed();
    });
    $('btnTheme').addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
    $('btnPanel').addEventListener('click', () => document.body.classList.toggle('panel-open'));
    $('panelClose').addEventListener('click', () => document.body.classList.remove('panel-open'));
    window.addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('input, select, textarea')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || P.modalOpen()) return;
      if (document.body.classList.contains('mode-soil')) return;
      const map ={ '1': 'none', '2': 'def', '3': 'N', '4': 'V', '5': 'M' };
      if (map[e.key]) setDiagram(map[e.key]);
    });
    new ResizeObserver(() => redraw()).observe(svg);

    // modelo inicial
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { stored = null; }
    if (stored && Array.isArray(stored.nodes) && stored.nodes.length) loadModel(stored);
    else {
      const m = ARM.examples.make(0);
      loadModel(m);
      setTimeout(() => toast('Ejemplo cargado. Usa «Nuevo» para empezar en blanco.'), 400);
    }
    setDiagram('none');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window.ARM = window.ARM || {});
