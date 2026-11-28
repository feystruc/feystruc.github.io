/* Armazón — registro de métodos y vista de informe (paso a paso imprimible). */
(function (ARM) {
  'use strict';
  const M = ARM.M;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- lista de métodos ---------- */
  const ALL = ['viga', 'portico', 'armadura', 'mixta'];
  const METHODS = [
    { id: 'equilibrio', name: 'Equilibrio y reacciones', t: ALL, impl: () => ARM.stepsEquilibrium },
    { id: 'cortes', name: 'Método de cortes (N, V, M)', t: ['viga', 'portico', 'mixta'], impl: () => ARM.stepsSections },
    { id: 'areas', name: 'Método de áreas', t: ['viga'], impl: () => ARM.stepsAreas },
    { id: 'nudos', name: 'Método de los nudos', t: ['armadura'], impl: () => ARM.stepsJoints },
    { id: 'secciones', name: 'Método de las secciones', t: ['armadura'], impl: () => ARM.stepsTrussSections },
    { id: 'dobleint', name: 'Doble integración', t: ['viga'], impl: () => ARM.stepsDoubleInt },
    { id: 'conjugada', name: 'Viga conjugada', t: ['viga'], impl: () => ARM.stepsConjugate },
    { id: 'trabajo', name: 'Trabajo virtual', t: ALL, impl: () => ARM.stepsVirtualWork },
    { id: 'castigliano', name: 'Castigliano', t: ALL, impl: () => ARM.stepsCastigliano },
    { id: 'fuerzas', name: 'Método de las fuerzas (deformaciones consistentes)', t: ALL, hyper: true, impl: () => ARM.stepsForces },
    { id: 'flexibilidades', name: 'Flexibilidades', t: ALL, hyper: true, impl: () => ARM.stepsFlex },
    { id: 'pendiente', name: 'Pendiente-deflexión', t: ['viga', 'portico'], impl: () => ARM.stepsSlope },
    { id: 'rigidez', name: 'Rigidez matricial', t: ALL, impl: () => ARM.stepsStiffness },
    { id: 'rigidezdirecta', name: 'Rigidez directa', t: ['viga'], impl: () => ARM.stepsDirectStiff },
    { id: 'cinematicas', name: 'Restricciones cinemáticas', t: ['portico'], impl: () => ARM.stepsKinematic },
  ];

  /** Estado de cada método para la estructura actual. */
  function available(model, res, cls) {
    return METHODS.filter(m => m.t.indexOf(cls.type) >= 0).map(m => {
      const impl = m.impl && m.impl();
      let reason = null;
      if (!impl) reason = m.hyper && cls.status === 'iso' ? 'Solo hiperestáticas' : 'Próximamente';
      else reason = impl.check(model, res, cls);
      return { m, impl, ready: !!impl && !reason, reason };
    });
  }

  /* ---------- utilidades para los generadores ---------- */
  ARM.reportUtil = {
    classHtml(cls) {
      return '<ol class="rsteps">' + cls.steps.map(s => `<li><span>${esc(s.t)}</span><code>${esc(s.f)}</code></li>`).join('') + '</ol>';
    },
  };

  /* ---------- vista de informe ---------- */
  let host = null, cur = null;
  function open(id, opts) {
    cur = { id, opts: opts || {} };
    render(true);
  }
  /** Informe que no sale de la estructura (p. ej. el modo Suelos):
      make(opts) → { name, sub, fig, caption, steps, msg, applyOption? } */
  function openDoc(make, opts) {
    cur = { doc: make, opts: opts || {} };
    render(true);
  }
  /** ¿Escribir el desarrollo en unidades coherentes? Solo si el usuario eligió unidades libres que no lo son. */
  function needCoherent() {
    const U = ARM.units;
    return U.hasCustom() && U.mode === 'free' && U.repCoherent && U.incoherent().length > 0;
  }
  function render(first) {
    if (needCoherent()) {
      const out = ARM.units.withCoherent(() => renderIn(first));
      if (out.value && host) {
        const U = ARM.units, sys = U.sys;
        const note = `<div class="rwarn"><b>Unidades del desarrollo.</b> Las unidades elegidas no son coherentes entre sí, así que, para que cada operación escrita se pueda comprobar a mano, este desarrollo usa las unidades coherentes con ${sys.force[0]} y ${sys.length[0]}. Conversión a tus unidades:
          <table class="rtbl conv"><tr><th>Magnitud</th><th>En el desarrollo</th><th>Equivale a</th></tr>${out.conv.map(c => `<tr><td>${U.CATALOG[c.kind].name}</td><td>1 ${c.coherent}</td><td>${U.trim(c.factor, 6)} ${c.unit}</td></tr>`).join('')}</table></div>`;
        const head = host.querySelector('.rep-head');
        if (head) head.insertAdjacentHTML('afterend', note);
      }
      return;
    }
    renderIn(first);
  }
  function renderIn(first) {
    const app = ARM.app;
    let rep, name, sub, figHtml, applyOption;
    if (cur.doc) {
      try { rep = cur.doc(cur.opts); }
      catch (err) { console.error(err); app.toast('No se pudo generar el desarrollo: ' + err.message); return; }
      name = rep.name; sub = rep.sub || '';
      figHtml = rep.fig ? `<figure class="rfig main">${rep.fig}<figcaption>${rep.caption || ''}</figcaption></figure>` : '';
      applyOption = rep.applyOption;
    } else {
      const model = M.model, res = app.result(), cls = app.classification();
      const meta = METHODS.find(m => m.id === cur.id);
      if (!meta || !meta.impl) return;
      try { rep = meta.impl().build(model, res, cls, cur.opts); }
      catch (err) { console.error(err); app.toast('No se pudo generar el desarrollo: ' + err.message); return; }
      name = meta.name;
      sub = `${cls.typeLabel} · ${cls.statusLabel.toLowerCase()} · unidades ${ARM.units.sys.name}`;
      const fig = ARM.render.snapshot(model, res, { w: 720, h: 320, reactions: rep.figure && rep.figure.reactions, diagram: rep.figure && rep.figure.diagram });
      figHtml = `<figure class="rfig main">${fig}<figcaption>Estructura analizada${rep.figure && rep.figure.diagram === 'N' ? ' (fuerzas axiales: T tracción, C compresión)' : ''}${rep.figure && rep.figure.reactions ? ' con sus reacciones' : ''}.</figcaption></figure>`;
      applyOption = meta.impl().applyOption;
    }
    host = document.getElementById('report');
    const prevScroll = !first && host.querySelector('.rep-scroll') ? host.querySelector('.rep-scroll').scrollTop : 0;
    const date = new Date().toLocaleDateString('es', { year: 'numeric', month: 'long', day: 'numeric' });
    host.innerHTML = `
      <div class="rep-bar">
        <div class="rep-title"><b>${esc(name)}</b><span>${esc(sub)}</span></div>
        <span class="sp"></span>
        ${window.ARM_HOSTED
          ? `<span class="rep-note">Para imprimir o guardar en PDF usa ${window.ARM_FULL_URL ? `la <a href="${esc(window.ARM_FULL_URL)}" target="_blank" rel="noopener">versión completa</a>` : 'la versión completa de FEYStruc'}.</span>`
          : '<button class="btn" id="repPrint" title="Imprimir o guardar como PDF">Imprimir / PDF</button>'}
        <button class="btn primary" id="repClose">Cerrar</button>
      </div>
      <div class="rep-scroll">
        <article class="rep-doc">
          <header class="rep-head"><h1>${esc(name)}</h1><p>${esc(sub)}</p></header>
          ${figHtml}
          ${rep.msg ? `<div class="rwarn">${rep.msg}</div>` : ''}
          ${rep.steps.map((s, i) => `<section class="rstep"><h2><span class="n">${i + 1}</span><span>${s.title}</span></h2>${s.html}</section>`).join('')}
          <footer class="rep-foot">FEYStruc · ${date}</footer>
        </article>
      </div>`;
    host.hidden = false;
    document.body.classList.add('report-open');
    host.querySelector('#repClose').addEventListener('click', close);
    const pb = host.querySelector('#repPrint');
    if (pb) pb.addEventListener('click', () => window.print());
    host.querySelector('.rep-scroll').scrollTop = prevScroll;
    host.querySelector('.rep-doc').addEventListener('click', e => {
      const b = e.target.closest('[data-ropt]');
      if (!b || !applyOption) return;
      applyOption(cur.opts, b.dataset.ropt);
      render(false);
    });
    if (first) host.querySelector('#repClose').focus();
    return true;
  }
  function close() {
    if (!host) return;
    host.hidden = true;
    host.innerHTML = '';
    document.body.classList.remove('report-open');
  }
  function isOpen() { return !!host && !host.hidden; }

  window.addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { close(); e.preventDefault(); }
    e.stopImmediatePropagation();
  }, true);

  ARM.report = { METHODS, available, open, openDoc, close, isOpen };
})(window.ARM = window.ARM || {});
