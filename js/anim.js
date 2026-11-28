/* FEYStruc — animación de la deformada (2D y 3D): reproducir, avance, color por M o N, giros y desplazamientos. */
(function (ARM) {
  'use strict';
  const E = ARM.editor.E;
  const $ = id => document.getElementById(id);
  const PERIOD = 2.8; // s por ciclo (deformarse y volver)
  E.animT = 1;          // avance de la deformación: 0 = sin deformar, 1 = deformada completa
  E.colorBy = 'auto';   // 'auto' | 'M' | 'N' | 'none'
  E.animMarks = true;   // flechas de desplazamiento y diales de giro
  E.diagT = 1;          // barrido de los diagramas N, V y M: 0 = nada dibujado, 1 = diagrama completo
  let playing = false, start = 0, grow = null, raf = 0, sweep = null, sraf = 0;
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = p => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

  /* ---------- barrido de los diagramas: se construyen como si se trazaran ---------- */
  function sweepFrame(ts) {
    sraf = 0;
    if (!sweep) return;
    const p = Math.min(1, (ts - sweep.t0) / sweep.dur);
    E.diagT = p >= 1 ? 1 : 0.6 * p + 0.4 * ease(p); // velocidad casi constante, suave al empezar y al terminar
    if (p >= 1) sweep = null;
    ARM.app.redraw();
    if (sweep) sraf = requestAnimationFrame(sweepFrame);
  }
  function sweepIn() {
    const r = ARM.app && ARM.app.result();
    if (reduced() || !r || !r.ok || !ARM.M.model.members.length) { stopSweep(); return; }
    sweep = { t0: performance.now(), dur: Math.min(3800, 2300 + 70 * ARM.M.model.members.length) };
    E.diagT = 0;
    ARM.app.redraw();
    if (!sraf) sraf = requestAnimationFrame(sweepFrame);
  }
  function stopSweep() {
    const was = E.diagT < 1;
    sweep = null; E.diagT = 1;
    if (sraf) { cancelAnimationFrame(sraf); sraf = 0; }
    if (was && ARM.app) ARM.app.redraw();
  }

  function hasMotion() {
    const r = ARM.app && ARM.app.result();
    return !!(r && r.ok && r.maxDisp > 1e-15 && ARM.M.model.members.length);
  }
  function show() {
    const pct = Math.round(E.animT * 100);
    $('animT').value = pct;
    $('animPct').textContent = pct + ' %';
    ARM.app.redraw();
    if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.update();
  }
  function frame(ts) {
    raf = 0;
    if (grow) {
      const p = Math.min(1, (ts - grow.t0) / grow.dur);
      E.animT = ease(p);
      if (p >= 1) grow = null;
    } else if (playing) {
      const ph = (((ts - start) / 1000) / PERIOD) % 1;
      E.animT = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph);
    } else return;
    show();
    raf = requestAnimationFrame(frame);
  }
  function loop() { if (!raf) raf = requestAnimationFrame(frame); }
  function setBtn() {
    const b = $('animPlay');
    b.textContent = playing ? '❚❚' : '▶';
    b.title = playing ? 'Pausar' : 'Reproducir la deformación';
    b.setAttribute('aria-label', b.title);
  }
  function play() {
    grow = null;
    playing = true;
    // continúa desde el avance actual (en la parte de subida del ciclo)
    const ph = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * E.animT))) / (2 * Math.PI);
    start = performance.now() - ph * PERIOD * 1000;
    setBtn(); loop();
  }
  function pause() { playing = false; grow = null; setBtn(); }
  /** Al entrar a la deformada: la estructura se deforma una vez, de 0 a 100 %. */
  function growIn() {
    playing = false; setBtn();
    if (reduced()) { E.animT = 1; show(); return; }
    E.animT = 0;
    grow = { t0: performance.now(), dur: 1500 };
    loop();
  }
  function place() {
    const vb = document.querySelector('.viewbar');
    if (vb) $('animBar').style.bottom = (vb.offsetHeight + 20) + 'px';
  }
  function syncColor() {
    const sel = $('animColor');
    const auto = ARM.M.model.members.length && ARM.M.model.members.every(b => b.type === 'truss') ? 'N' : 'M';
    sel.value = E.colorBy === 'auto' ? auto : E.colorBy;
  }
  /** Muestra u oculta la barra según la vista y los resultados. */
  function sync() {
    const on = E.diagram === 'def' && hasMotion();
    $('animBar').hidden = !on;
    if (!on) {
      pause();
      E.animT = 1;
      if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.close();
      return;
    }
    syncColor();
    place();
  }
  function onDiagram(d, prev) {
    sync();
    if (d === 'def' && prev !== 'def' && hasMotion()) growIn();
    if (d === 'N' || d === 'V' || d === 'M') { if (d !== prev) sweepIn(); }
    else stopSweep();
  }
  function onResult() {
    sync();
    if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.rebuild();
  }

  function init() {
    $('animPlay').addEventListener('click', () => { if (playing) pause(); else play(); });
    $('animT').addEventListener('input', e => { pause(); E.animT = +e.target.value / 100; show(); });
    $('animColor').addEventListener('change', e => {
      E.colorBy = e.target.value;
      ARM.app.redraw();
      if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.rebuild();
    });
    $('animMarks').addEventListener('change', e => { E.animMarks = e.target.checked; ARM.app.redraw(); });
    $('btn3d').addEventListener('click', () => { if (ARM.view3d.isOpen()) ARM.view3d.close(); else ARM.view3d.open(); });
    // la escala de la deformada y el tema también cambian la vista 3D
    $('rngScale').addEventListener('input', () => { if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.update(); });
    $('btnTheme').addEventListener('click', () => setTimeout(() => { if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.rebuild(); }, 30));
    window.addEventListener('keydown', e => {
      if (document.body.classList.contains('mode-soil') || document.body.classList.contains('player-on') || $('animBar').hidden) return;
      if (e.target.closest && e.target.closest('input, select, textarea, button')) return;
      if (e.key === ' ') { e.preventDefault(); if (playing) pause(); else play(); }
    });
    new ResizeObserver(place).observe(document.querySelector('.viewbar'));
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ARM.anim = { onDiagram, onResult, sync, play, pause, sweepIn, stopSweep, get playing() { return playing; } };
})(window.ARM = window.ARM || {});
