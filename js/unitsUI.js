/* FEYStruc — ventana «Unidades»: unidades coherentes (derivadas de fuerza y longitud) o libres por magnitud. */
(function (ARM) {
  'use strict';
  const U = ARM.units;
  const $ = id => document.getElementById(id);
  const GROUPS = [
    ['Generales', ['force', 'length', 'moment', 'dist', 'disp']],
    ['Material y secciones (estructuras)', ['E', 'A', 'I', 'EI', 'AE']],
    ['Suelos', ['press', 'gamma']],
  ];

  /** Vuelve a dibujar todo con las unidades nuevas (Estructuras y Suelos escuchan el cambio del selector). */
  function apply() { $('unitSelect').dispatchEvent(new Event('change')); mark(); }
  function mark() { $('btnUnits').classList.toggle('on', U.hasCustom()); }

  function select(k) {
    const c = U.CATALOG[k], def = U.systems[U.sys.id][k][0], curSym = U.u(k);
    const has = c.list.some(([s]) => s === curSym);
    return `<label class="field"><span>${c.name}</span><select data-uk="${k}">${has ? '' : `<option value="" selected>${curSym}</option>`}${c.list.map(([s]) => `<option value="${s}"${s === curSym ? ' selected' : ''}>${s}${s === def ? '  (predeterminada)' : ''}</option>`).join('')}</select></label>`;
  }

  function html() {
    const coh = U.mode === 'coherent', inc = U.incoherent();
    let h = `<form class="mform units-form" novalidate><h3>Unidades</h3>
      <p class="note">Sistema base: <b>${U.systems[U.sys.id].name}</b>. Los cálculos se hacen siempre en un sistema interno consistente; aquí eliges cómo se escriben y se leen los valores. Se aceptan números en notación científica (por ejemplo 2.1E8 o 3.5E-4).</p>
      <div class="seg wide" data-umode><button type="button" data-m="coherent" class="${coh ? 'on' : ''}">Coherentes</button><button type="button" data-m="free" class="${coh ? '' : 'on'}">Libres</button></div>`;
    if (coh) {
      h += `<p class="note">Eliges la fuerza y la longitud; las demás unidades se derivan de ellas, así toda operación escrita en el paso a paso cuadra dimensionalmente (por ejemplo, esfuerzo = fuerza/longitud²).</p>
        <div class="ugrid">${select('force')}${select('length')}</div>
        <table class="rtbl ucoh"><tr><th>Magnitud</th><th>Unidad</th></tr>${['moment', 'dist', 'disp', 'E', 'A', 'I', 'EI', 'AE', 'press', 'gamma'].map(k => `<tr><td>${U.CATALOG[k].name}</td><td>${U.u(k)}</td></tr>`).join('')}</table>`;
    } else {
      GROUPS.forEach(([title, kinds]) => {
        h += `<div class="ugroup"><div class="mgroup">${title}</div><div class="ugrid">${kinds.map(select).join('')}</div></div>`;
      });
      if (inc.length) {
        h += `<div class="uwarn"><b>Estas unidades no son coherentes con ${U.u('force')} y ${U.u('length')}:</b> ${inc.map(c => `${U.CATALOG[c.kind].name.toLowerCase()} en ${c.unit} (coherente: ${c.coherent})`).join('; ')}.
          Los resultados son correctos igual (se convierten), pero una operación escrita como «E × I» no se puede comprobar multiplicando los números tal cual.
          <label class="check"><input type="checkbox" data-urep${U.repCoherent ? ' checked' : ''}> En el paso a paso, escribir las operaciones en unidades coherentes y dar la conversión a mis unidades</label>
          <button type="button" class="btn" data-umake>Hacer coherentes</button></div>`;
      }
    }
    h += `<div class="mbtns"><button type="button" class="btn" data-ureset>Restablecer predeterminadas</button><span class="sp"></span><button type="submit" class="btn primary">Listo</button></div></form>`;
    return h;
  }

  function open() {
    const md = $('modal'), card = $('modalCard');
    card.innerHTML = html();
    md.hidden = false;
    const form = card.querySelector('form');
    const redraw = () => { card.innerHTML = ''; open(); };
    form.addEventListener('submit', e => { e.preventDefault(); md.hidden = true; card.innerHTML = ''; });
    form.addEventListener('change', e => {
      const s = e.target.closest('[data-uk]');
      if (s && s.value) { U.setCustom(s.dataset.uk, s.value); apply(); redraw(); return; }
      if (e.target.matches('[data-urep]')) { U.setRepCoherent(e.target.checked); }
    });
    form.addEventListener('click', e => {
      const m = e.target.closest('[data-m]');
      if (m) { U.setMode(m.dataset.m); apply(); redraw(); return; }
      if (e.target.closest('[data-umake]')) { U.setMode('coherent'); apply(); redraw(); return; }
      if (e.target.closest('[data-ureset]')) {
        U.resetCustom(); apply(); redraw();
        ARM.app && ARM.app.toast('Unidades predeterminadas de ' + U.sys.name + '.');
      }
    });
  }

  function init() {
    $('btnUnits').addEventListener('click', open);
    $('unitSelect').addEventListener('change', mark);
    mark();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ARM.unitsUI = { open };
})(window.ARM = window.ARM || {});
