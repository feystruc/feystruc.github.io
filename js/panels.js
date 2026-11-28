/* Armazón — panel lateral (Estructura, Resultados, Método) y diálogos de carga. */
(function (ARM) {
  'use strict';
  const M = ARM.M, U = ARM.units, S = ARM.solver;
  let app, E;

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (kind, v, dec = 6) => U.inp(U.fromSI(kind, v), dec);
  const DIR_ARROW = { down: '↓', up: '↑', right: '→', left: '←', perp: '⊥' };

  /** Número o expresión aritmética simple ("0.3*0.5", "2^3"). */
  function parseExpr(str) {
    let s = String(str == null ? '' : str).trim().replace(/,/g, '.');
    if (!s) return NaN;
    if (!/^[\d+\-*/().\seE^]+$/.test(s)) return NaN;
    s = s.replace(/\^/g, '**');
    try { const v = Function('"use strict";return (' + s + ')')(); return typeof v === 'number' && isFinite(v) ? v : NaN; }
    catch (e) { return NaN; }
  }

  /** Desplazamiento (m) o giro (rad) en SI → texto; en modo simbólico, "C unidad/EI". */
  function dispTxt(v, k) {
    const b = ARM.stiff.base(M.model);
    if (b) return ARM.stiff.text(M.model, v, k, b, 4);
    return k === 'rot' ? U.fix(v, 6) + ' rad' : U.show('disp', v, 4);
  }

  function field(label, attrs, value, hint) {
    return `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" autocomplete="off" ${attrs} value="${esc(value)}">${hint ? `<em>${hint}</em>` : ''}</label>`;
  }

  /* =============== pestaña Estructura =============== */
  /** Tarjeta de rigidez por defecto: E, A, I · EI y AE directos · simbólico. */
  function stiffCard() {
    const m = M.model, mat = m.material, st = ARM.stiff, md = st.mode(m), kd = m.members.length ? st.kind(m) : null;
    const seg = `<div class="seg">${[['EAI', 'E, A, I'], ['direct', 'EI y AE'], ['sym', 'Simbólico']].map(([k, t]) => `<button data-act="stiffMode" data-v="${k}" class="${md === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const eai = `<div class="grid3">
        ${field('E (' + U.u('E') + ')', 'data-f="mat.E"', num('E', mat.E, 4))}
        ${field('A (' + U.u('A') + ')', 'data-f="mat.A"', num('A', mat.A, 4))}
        ${field('I (' + U.u('I') + ')', 'data-f="mat.I"', num('I', mat.I, 2))}
      </div>`;
    let body;
    if (md === 'direct') {
      body = `<div class="grid2">
        ${field('EI (' + U.u('EI') + ')', 'data-f="mat.EI"', num('EI', mat.E * mat.I, 4))}
        ${field('AE (' + U.u('AE') + ')', 'data-f="mat.AE"', num('AE', mat.E * mat.A, 4))}
      </div><p class="note">Escribe EI y AE tal como los da el ejercicio. EI cuenta en vigas y pórticos; AE, en armaduras (y en la deformación axial de las barras rígidas).</p>`;
    } else if (md === 'sym' && kd === 'mixed') {
      body = eai + '<p class="note warn-txt">En una estructura mixta (barras rígidas y de armadura) las fuerzas dependen de la relación entre EI y AE, así que se necesitan valores numéricos: se usan E, A e I.</p>';
    } else if (md === 'sym') {
      body = `<p class="note">EI y AE quedan indicados. Las fuerzas y reacciones salen numéricas (no dependen del valor de la rigidez, solo de la relación entre barras); los desplazamientos, giros y coeficientes de flexibilidad se expresan como valor/EI${kd === 'truss' ? '' : ''} en vigas y pórticos, o valor/AE en armaduras.</p>
        <p class="note">Si una barra tiene otra rigidez, indícala como múltiplo en la barra (por ejemplo 2EI o 1.5AE).${kd === 'frame' ? ' En vigas y pórticos se desprecia la deformación axial.' : ''}</p>`;
    } else {
      body = eai + '<p class="note">Se aplican a las barras sin valores propios. Influyen en los desplazamientos y en las estructuras hiperestáticas.</p>';
    }
    return `<section class="card"><h3>Rigidez de las barras</h3><div class="field"><span>Cómo se indica</span>${seg}</div>${body}</section>`;
  }

  function globalPanel() {
    const m = M.model, mat = m.material, lu = U.u('length');
    const nodeOpts = m.nodes.map((n, i) => `<option value="${n.id}" ${i === m.nodes.length - 2 ? 'selected' : ''}>${M.nodeLabel(n.id)}</option>`).join('');
    const nodeOpts2 = m.nodes.map((n, i) => `<option value="${n.id}" ${i === m.nodes.length - 1 ? 'selected' : ''}>${M.nodeLabel(n.id)}</option>`).join('');
    const nodeRows = m.nodes.map(n => {
      const sp = M.support(n.id);
      return `<tr data-act="selNode" data-id="${n.id}"><td><b>${M.nodeLabel(n.id)}</b></td><td>${num('length', n.x, 3)}</td><td>${num('length', n.y, 3)}</td><td>${sp ? S.SUPPORTS[sp.type].name : ''}</td></tr>`;
    }).join('');
    const anySec = (m.sections || []).length > 0;
    const memRows = m.members.map(b => `<tr data-act="selMember" data-id="${b.id}"><td><b>${M.memberLabel(b.id)}</b></td><td>${M.nodeLabel(b.n1)}–${M.nodeLabel(b.n2)}</td><td>${num('length', M.length(b), 3)}</td><td>${b.type === 'truss' ? 'Armadura' : 'Rígida'}${b.type !== 'truss' && (b.rel[0] || b.rel[1]) ? ' · rót.' : ''}</td>${anySec ? `<td>${M.sectionOf(b) ? esc(M.sectionOf(b).name) : '—'}</td>` : ''}</tr>`).join('');
    return `
    <section class="card">
      <h3>Proyecto</h3>
      <div class="field"><span>Etiquetas de nodo</span>
        <div class="seg"><button data-act="labels" data-v="letters" class="${m.labels !== 'numbers' && !M.hasNodeNames() ? 'on' : ''}">A · B · C</button><button data-act="labels" data-v="numbers" class="${m.labels === 'numbers' && !M.hasNodeNames() ? 'on' : ''}">1 · 2 · 3</button></div></div>
      <p class="note">${M.hasNodeNames() ? 'Hay nombres editados a mano. Elige A · B · C o 1 · 2 · 3 para volver a los automáticos.' : 'Para cambiar el nombre de un nodo, selecciónalo y edita «Nombre».'}</p>
      ${field('Paso de grilla (' + lu + ')', 'data-f="grid"', num('length', m.grid, 4))}
      <label class="check"><input type="checkbox" data-f="showLengths" ${m.view.showLengths ? 'checked' : ''}> Mostrar longitudes de barras</label>
      <label class="check"><input type="checkbox" data-f="showMemberLabels" ${m.view.showMemberLabels ? 'checked' : ''}> Mostrar nombres de barras</label>
    </section>
    ${stiffCard()}
    ${sectionsCard()}
    <section class="card">
      <h3>Entrada por coordenadas</h3>
      <div class="grid3">
        ${field('x (' + lu + ')', 'id="qx"', '0')}
        ${field('y (' + lu + ')', 'id="qy"', '0')}
        <div class="field"><span>&nbsp;</span><button class="btn" data-act="addNode">+ Nodo</button></div>
      </div>
      <div class="grid3">
        <label class="field"><span>Desde</span><select id="qn1">${nodeOpts}</select></label>
        <label class="field"><span>Hasta</span><select id="qn2">${nodeOpts2}</select></label>
        <label class="field"><span>Tipo</span><select id="qt"><option value="frame">Rígida</option><option value="truss">Armadura</option></select></label>
      </div>
      <button class="btn block" data-act="addMember" ${m.nodes.length < 2 ? 'disabled' : ''}>+ Barra entre nodos</button>
    </section>
    ${m.nodes.length ? `<section class="card"><h3>Nodos <small>${m.nodes.length}</small></h3>
      <table class="tbl click"><thead><tr><th></th><th>x (${lu})</th><th>y (${lu})</th><th>Apoyo</th></tr></thead><tbody>${nodeRows}</tbody></table></section>` : ''}
    ${m.members.length ? `<section class="card"><h3>Barras <small>${m.members.length}</small></h3>
      <table class="tbl click"><thead><tr><th></th><th>Nodos</th><th>L (${lu})</th><th>Tipo</th>${anySec ? '<th>Sección</th>' : ''}</tr></thead><tbody>${memRows}</tbody></table></section>` : ''}
    ${!m.nodes.length ? `<section class="card empty"><p>Empieza dibujando con la herramienta <b>Barra</b> (tecla B) o carga un ejemplo desde el menú <b>Ejemplos</b>.</p></section>` : ''}`;
  }

  function describeLoad(l) {
    if (l.node != null) {
      const p = [];
      if (l.Fx) p.push('Fx = ' + U.showTrim('force', l.Fx, 3));
      if (l.Fy) p.push('Fy = ' + U.showTrim('force', l.Fy, 3));
      if (l.M) p.push('M = ' + U.showTrim('moment', l.M, 3) + (l.M > 0 ? ' ↺' : ' ↻'));
      return p.join(' · ') || 'Carga nula';
    }
    if (l.kind === 'point') return `P = ${U.showTrim('force', l.P, 3)} ${DIR_ARROW[l.dir] || ''} · a = ${U.showTrim('length', l.a, 3)}`;
    if (l.kind === 'moment') return `M = ${U.showTrim('moment', l.M, 3)} ${l.M > 0 ? '↺' : '↻'} · a = ${U.showTrim('length', l.a, 3)}`;
    const w = Math.abs(l.w1 - l.w2) < 1e-12 ? 'w = ' + U.showTrim('dist', l.w1, 3) : 'w = ' + U.showTrim('dist', l.w1, 3) + ' → ' + U.trim(U.fromSI('dist', l.w2), 3);
    return `${w} ${DIR_ARROW[l.dir] || ''} · ${U.trim(U.fromSI('length', l.a), 3)} a ${U.showTrim('length', l.b, 3)}`;
  }

  function loadList(loads, addAct, id) {
    const rows = loads.map(l => `<li><span>${describeLoad(l)}</span>
      <button class="icon" data-act="editLoad" data-id="${l.id}" title="Editar">✎</button>
      <button class="icon" data-act="delLoad" data-id="${l.id}" title="Eliminar">✕</button></li>`).join('');
    return `<ul class="loads">${rows || '<li class="muted">Sin cargas</li>'}</ul>
      <button class="btn block" data-act="${addAct}" data-id="${id}">+ Agregar carga</button>`;
  }

  function nodePanel(n) {
    const sp = M.support(n.id), lu = U.u('length');
    const frames = M.membersAt(n.id).filter(b => b.type !== 'truss');
    const loads = M.model.nodalLoads.filter(l => l.node === n.id);
    const res = app.result();
    const opts = [['none', 'Ninguno']].concat(Object.keys(S.SUPPORTS).map(k => [k, S.SUPPORTS[k].name]))
      .map(([k, t]) => `<option value="${k}" ${(sp ? sp.type : 'none') === k ? 'selected' : ''}>${t}</option>`).join('');
    let resHtml = '';
    if (res && res.ok && res.disp.has(n.id)) {
      const d = res.disp.get(n.id);
      resHtml = `<section class="card"><h3>Resultados en el nodo</h3><table class="tbl kv">
        <tr><td>δx</td><td>${dispTxt(d.dx, 'disp')}</td></tr><tr><td>δy</td><td>${dispTxt(d.dy, 'disp')}</td></tr>
        <tr><td>θ</td><td>${d.aux ? '— (nodo articulado)' : dispTxt(d.rz, 'rot')}</td></tr>`;
      const r = res.reactions.find(x => x.node === n.id);
      if (r) resHtml += `<tr><td>Rx</td><td>${U.show('force', r.Rx, 3)}</td></tr><tr><td>Ry</td><td>${U.show('force', r.Ry, 3)}</td></tr>` +
        (r.hasM ? `<tr><td>M</td><td>${U.show('moment', r.M, 3)}</td></tr>` : '');
      resHtml += '</table></section>';
    }
    return `
    <section class="card">
      <div class="card-head"><h3>Nodo ${M.nodeLabel(n.id)}</h3><button class="link" data-act="deselect">✕ cerrar</button></div>
      <div class="grid3">
        <label class="field"><span>Nombre</span><input type="text" autocomplete="off" spellcheck="false" maxlength="6" data-f="node.name" value="${esc(M.nodeLabel(n.id))}" title="Hasta 6 letras o números. Si otro nodo ya tiene ese nombre, se intercambian."></label>
        ${field('x (' + lu + ')', 'data-f="node.x"', num('length', n.x))}
        ${field('y (' + lu + ')', 'data-f="node.y"', num('length', n.y))}
      </div>
      <p class="note">El nombre se usa en el dibujo, los resultados y el paso a paso. Si escribes el de otro nodo (por ejemplo A en el nodo B), se intercambian.</p>
      <label class="field"><span>Apoyo</span><select data-f="sup.type">${opts}</select></label>
      ${sp ? `<div class="grid2 align-end">
        ${field('Ángulo de la superficie (°)', 'data-f="sup.angle"', U.trim(sp.angle || 0, 3))}
        <div class="field"><span>&nbsp;</span><div class="seg"><button data-act="rotSup" data-v="90" title="Girar 90° antihorario">↺ 90°</button><button data-act="rotSup" data-v="-90" title="Girar 90° horario">↻ 90°</button></div></div>
      </div>
      <p class="note">${sp.type === 'roller' || sp.type === 'guided' ? 'El rodillo impide el movimiento perpendicular a la superficie; 0° = superficie horizontal.' : 'El ángulo solo cambia el dibujo de este apoyo.'}</p>` : ''}
      ${frames.length ? `<label class="check"><input type="checkbox" data-f="hinge" ${M.isHingeNode(n.id) ? 'checked' : ''}> Rótula interna (articula las barras rígidas en este nodo)</label>` : ''}
    </section>
    <section class="card"><h3>Cargas en el nodo</h3>${loadList(loads, 'addNLoad', n.id)}
      <p class="note">Signos: Fx + → , Fy + ↑ , M + antihorario.</p></section>
    ${resHtml}
    <button class="btn danger block" data-act="delNode" data-id="${n.id}">Eliminar nodo</button>`;
  }

  /* ---------- secciones ---------- */
  /** Qué rigideces importan según las barras: EI (rígidas) y/o AE (armadura). */
  function stiffNeeds() {
    const m = M.model;
    const hasT = m.members.some(b => b.type === 'truss'), hasF = m.members.some(b => b.type !== 'truss');
    return { hasT: hasT || !m.members.length, hasF: hasF || !m.members.length };
  }
  /** Campos de una sección según el modo de rigidez. */
  function secFields(s) {
    const m = M.model, mat = m.material, st = ARM.stiff, md = st.mode(m), kd = m.members.length ? st.kind(m) : 'mixed';
    const { hasT, hasF } = stiffNeeds();
    const E = s.E > 0 ? s.E : mat.E, A = s.A > 0 ? s.A : mat.A, I = s.I > 0 ? s.I : mat.I;
    const at = key => `data-f="sec.${key}" data-id="${s.id}"`;
    if (md === 'direct') {
      return `<div class="grid2">${hasF ? field(`EI (${U.u('EI')})`, at('EI'), num('EI', E * I, 4)) : ''}${hasT ? field(`AE (${U.u('AE')})`, at('AE'), num('AE', E * A, 4)) : ''}</div>`;
    }
    if (md === 'sym' && kd !== 'mixed') {
      const nA = (E * A) / (mat.E * mat.A), nI = (E * I) / (mat.E * mat.I);
      const fld = (b, key, n) => field(`${b} (múltiplo)`, `${at(key)} placeholder="1"`, Math.abs(n - 1) > 1e-12 ? U.trim(n, 6) : '', `= ${st.mult(n, b)}`);
      return `<div class="grid2">${hasF ? fld('EI', 'nI', nI) : ''}${hasT ? fld('AE', 'nA', nA) : ''}</div>`;
    }
    const f = (k, kind, dec) => field(`${k} (${U.u(kind)})`, `${at(k)} placeholder="${num(kind, mat[k], dec)}"`, s[k] > 0 ? num(kind, s[k], dec) : '');
    return `<div class="grid3">${f('E', 'E', 4)}${f('A', 'A', 4)}${hasF ? f('I', 'I', 2) : ''}</div>`;
  }
  /** Resumen corto de una sección para listas y selectores. */
  function secSummary(s) {
    const m = M.model, mat = m.material, st = ARM.stiff, md = st.mode(m), kd = m.members.length ? st.kind(m) : 'mixed';
    const { hasT, hasF } = stiffNeeds();
    const E = s.E > 0 ? s.E : mat.E, A = s.A > 0 ? s.A : mat.A, I = s.I > 0 ? s.I : mat.I;
    const p = [];
    if (md === 'direct') { if (hasF) p.push('EI = ' + U.showTrim('EI', E * I, 4)); if (hasT) p.push('AE = ' + U.showTrim('AE', E * A, 4)); }
    else if (md === 'sym' && kd !== 'mixed') { if (hasF) p.push(st.mult(E * I / (mat.E * mat.I), 'EI')); if (hasT) p.push(st.mult(E * A / (mat.E * mat.A), 'AE')); }
    else {
      if (s.E > 0) p.push('E = ' + U.showTrim('E', s.E, 4));
      p.push('A = ' + U.showTrim('A', A, 4));
      if (hasF) p.push('I = ' + U.showTrim('I', I, 2));
    }
    return p.join(' · ');
  }
  /** Opciones del selector de sección; val = id de la sección, '' (sin sección) o 'mixed'. */
  function secOptions(val) {
    const secs = M.model.sections || [];
    return (val === 'mixed' ? '<option value="mixed" selected disabled>— varias —</option>' : '') +
      `<option value="" ${val === '' ? 'selected' : ''}>Sin sección (propiedades propias)</option>` +
      secs.map(s => `<option value="${s.id}" ${String(val) === String(s.id) ? 'selected' : ''}>${esc(s.name)} · ${esc(secSummary(s))}</option>`).join('') +
      '<option value="__new">+ Nueva sección…</option>';
  }
  function sectionsCard() {
    const secs = M.model.sections || [];
    const count = id => M.model.members.filter(b => b.sec === id).length;
    const rows = secs.map(s => `<div class="sec-item">
        <div class="sec-head"><label class="field"><span>Nombre</span><input type="text" autocomplete="off" data-f="sec.name" data-id="${s.id}" value="${esc(s.name)}"></label><span class="sec-count">${count(s.id)} barra${count(s.id) === 1 ? '' : 's'}</span>
        <button class="icon" data-act="selSection" data-id="${s.id}" title="Seleccionar sus barras">☰</button><button class="icon" data-act="delSection" data-id="${s.id}" title="Eliminar sección">✕</button></div>
        ${secFields(s)}</div>`).join('');
    return `<section class="card"><h3>Secciones <small>${secs.length}</small></h3>
      ${rows || '<p class="note">Agrupa barras con las mismas propiedades (por ejemplo, 4 barras con un área y 2 con otra). Si cambias la sección, cambian todas sus barras.</p>'}
      <div class="grid2"><button class="btn" data-act="addSection">+ Nueva sección</button><button class="btn" data-act="multiStart" ${M.model.members.length ? '' : 'disabled'}>Seleccionar varias barras</button></div>
      <p class="note">También puedes seleccionar barras con Ctrl+clic en el dibujo.</p></section>`;
  }
  /** Panel de varias barras seleccionadas: sección, tipo y lista para marcar o desmarcar. */
  function multiPanel(ids) {
    const m = M.model, mems = ids.map(id => M.member(id)).filter(Boolean);
    const names = mems.map(b => M.memberLabel(b.id));
    const same = (f) => (mems.length && mems.every(b => f(b) === f(mems[0])) ? f(mems[0]) : 'mixed');
    const sec = mems.length ? same(b => (b.sec == null ? '' : b.sec)) : '';
    const type = mems.length ? same(b => b.type) : 'mixed';
    const s = sec !== '' && sec !== 'mixed' ? M.section(sec) : null;
    const list = m.members.map(b => `<label class="check"><input type="checkbox" data-f="multi.tgl" data-id="${b.id}" ${ids.indexOf(b.id) >= 0 ? 'checked' : ''}> <b>${M.memberLabel(b.id)}</b> <small>${M.nodeLabel(b.n1)}–${M.nodeLabel(b.n2)}${M.sectionOf(b) ? ' · ' + esc(M.sectionOf(b).name) : ''}</small></label>`).join('');
    return `<section class="card">
      <div class="card-head"><h3>${mems.length} barra${mems.length === 1 ? '' : 's'} seleccionada${mems.length === 1 ? '' : 's'}</h3><button class="link" data-act="deselect">✕ cerrar</button></div>
      <p class="note">${names.length ? names.join(', ') : 'Marca las barras en la lista o con Ctrl+clic en el dibujo.'}</p>
      ${mems.length ? `<label class="field"><span>Sección</span><select data-f="multi.sec">${secOptions(sec)}</select></label>
      ${s ? `<div class="sec-item"><p class="note">Propiedades de <b>${esc(s.name)}</b> (cambian todas sus barras):</p>${secFields(s)}</div>` : sec === '' ? '<p class="note">Elige una sección o crea una nueva con estas barras.</p>' : ''}
      <label class="field"><span>Tipo de barra</span><select data-f="multi.type">${type === 'mixed' ? '<option value="mixed" selected disabled>— varios —</option>' : ''}
        <option value="frame" ${type === 'frame' ? 'selected' : ''}>Rígida (viga / pórtico)</option><option value="truss" ${type === 'truss' ? 'selected' : ''}>Armadura (biarticulada, solo axial)</option></select></label>` : ''}
      ${mems.length > 1 ? (M.chainOf(ids) && type === 'frame'
        ? `<button class="btn block" data-act="chainLoad">+ Carga distribuida en estas barras</button><p class="note">Una sola carga desde el primer nodo hasta el último (${M.nodeLabel(M.chainOf(ids).start)} a ${M.nodeLabel(M.chainOf(ids).end)}); se reparte en las barras.</p>`
        : '<p class="note">Para poner una carga distribuida que abarque varias barras, elige barras rígidas seguidas que formen un solo tramo.</p>') : ''}
    </section>
    <section class="card"><h3>Barras</h3><div class="checklist">${list}</div></section>
    ${mems.length ? `<button class="btn danger block" data-act="delMembers">Eliminar ${mems.length === 1 ? 'la barra' : `las ${mems.length} barras`}</button>` : ''}`;
  }

  /** Campos de rigidez propios de una barra según el modo de rigidez. */
  function memberStiff(b, truss, prop) {
    const m = M.model, st = ARM.stiff, md = st.mode(m);
    const own = b.E > 0 || b.A > 0 || b.I > 0;
    if (md === 'direct') {
      const p = st.props(m, b), mat = m.material;
      const f = (lab, key, kind, v, dflt) => field(`${lab} (${U.u(kind)})`, `data-f="m.${key}" placeholder="${num(kind, dflt, 4)}"`, own ? num(kind, v, 4) : '');
      return `<div class="grid2">${truss ? '' : f('EI', 'EI', 'EI', p.EI, mat.E * mat.I)}${f('AE', 'AE', 'AE', p.EA, mat.E * mat.A)}</div><p class="note">Deja en blanco para usar los valores por defecto.</p>`;
    }
    if (md === 'sym' && st.kind(m) !== 'mixed') {
      const n = truss ? st.nA(m, b) : st.nI(m, b), key = truss ? 'nA' : 'nI', base = truss ? 'AE' : 'EI';
      const val = own && Math.abs(n - 1) > 1e-12 ? U.trim(n, 6) : '';
      return `<div class="grid2">${field(`${base} de la barra (múltiplo de ${base})`, `data-f="m.${key}" placeholder="1"`, val)}<div class="field"><span>&nbsp;</span><div class="mono">= ${st.mult(n, base)}</div></div></div><p class="note">Por ejemplo 2 para 2${base}. En blanco = ${base}.</p>`;
    }
    return `<div class="grid3">${prop('E', 'E', 4)}${prop('A', 'A', 4)}${truss ? '' : prop('I', 'I', 2)}</div>
      <p class="note">Deja en blanco para usar el material por defecto.</p>`;
  }

  function memberPanel(b) {
    const L = M.length(b), a = M.node(b.n1), c = M.node(b.n2);
    const ang = Math.atan2(c.y - a.y, c.x - a.x) * 180 / Math.PI;
    const loads = M.model.memberLoads.filter(l => l.member === b.id);
    const mat = M.model.material, truss = b.type === 'truss';
    const res = app.result();
    const mr = res && res.ok ? res.members.find(m => m.id === b.id) : null;
    const prop = (k, kind, dec) => field(k + ' (' + U.u(kind) + ')', `data-f="m.${k}" placeholder="${num(kind, mat[k], dec)}"`, b[k] > 0 ? num(kind, b[k], dec) : '');
    let resHtml = '';
    if (mr) {
      const ex = mr.ext;
      const mx = (e, kind) => Math.abs(e.max) >= Math.abs(e.min) ? U.show(kind, e.max, 3) + ' <small>x = ' + U.showTrim('length', e.xmax, 3) + '</small>' : U.show(kind, e.min, 3) + ' <small>x = ' + U.showTrim('length', e.xmin, 3) + '</small>';
      resHtml = `<section class="card"><h3>Resultados en la barra</h3><table class="tbl kv">
        <tr><td><span class="k kN">N</span> máx</td><td>${mx(ex.N, 'force')}</td></tr>
        <tr><td><span class="k kV">V</span> máx</td><td>${mx(ex.V, 'force')}</td></tr>
        <tr><td><span class="k kM">M</span> máx</td><td>${mx(ex.M, 'moment')}</td></tr></table>
        <button class="btn block" data-act="viewCharts" data-id="${b.id}">Ver gráficas N, V, M y elástica</button>
        ${ARM.memberView ? `<div class="btn-row"><button class="btn" data-act="isolate" data-id="${b.id}" data-t="fbd">Cuerpo libre</button><button class="btn" data-act="isolate" data-id="${b.id}" data-t="sig">Esfuerzos en la sección</button></div>` : ''}</section>`;
    }
    return `
    <section class="card">
      <div class="card-head"><h3>Barra ${M.memberLabel(b.id)}</h3><button class="link" data-act="deselect">✕ cerrar</button></div>
      <table class="tbl kv"><tr><td>Nodos</td><td>${M.nodeLabel(b.n1)} → ${M.nodeLabel(b.n2)} <button class="link" data-act="flip" data-id="${b.id}" title="Invertir sentido">⇄</button></td></tr>
        <tr><td>Longitud</td><td>${U.show('length', L, 3)}</td></tr><tr><td>Ángulo</td><td>${U.fix(ang, 2)}°</td></tr></table>
      <label class="field"><span>Tipo de barra</span><select data-f="m.type">
        <option value="frame" ${!truss ? 'selected' : ''}>Rígida (viga / pórtico)</option>
        <option value="truss" ${truss ? 'selected' : ''}>Armadura (biarticulada, solo axial)</option></select></label>
      ${!truss ? `<div class="field"><span>Articulaciones en los extremos</span>
        <label class="check"><input type="checkbox" data-f="m.rel0" ${b.rel[0] ? 'checked' : ''}> Inicio (${M.nodeLabel(b.n1)})</label>
        <label class="check"><input type="checkbox" data-f="m.rel1" ${b.rel[1] ? 'checked' : ''}> Fin (${M.nodeLabel(b.n2)})</label></div>` : ''}
      <label class="field"><span>Sección</span><select data-f="m.sec">${secOptions(b.sec == null ? '' : b.sec)}</select></label>
      ${M.sectionOf(b) ? `<div class="sec-item"><p class="note">Usa las propiedades de <b>${esc(M.sectionOf(b).name)}</b>; si las cambias aquí, cambian todas sus barras.</p>${secFields(M.sectionOf(b))}</div>` : memberStiff(b, truss, prop)}
      <button class="btn block" data-act="multiSel" data-id="${b.id}">Seleccionar varias barras</button>
    </section>
    <section class="card"><h3>Cargas en la barra</h3>${loadList(loads, 'addMLoad', b.id)}
      <p class="note">a = distancia desde ${M.nodeLabel(b.n1)}.</p></section>
    ${resHtml}
    <button class="btn danger block" data-act="delMember" data-id="${b.id}">Eliminar barra</button>`;
  }

  /* =============== pestaña Resultados =============== */
  function statusChipClass(cls) {
    return { iso: 'ok', hiper: 'info', inestable: 'bad', geom: 'bad' }[cls.status] || '';
  }

  function chart(pts, kind, title, cls, unitOverride) {
    const W = 300, H = 140, pl = 8, pr = 8, pt = 32, pb = 26;
    const L = pts[pts.length - 1].x || 1;
    let ymax = 0, ymin = 0;
    pts.forEach(p => { ymax = Math.max(ymax, p.y); ymin = Math.min(ymin, p.y); });
    const span = (ymax - ymin) || 1;
    const X = x => pl + (W - pl - pr) * x / L, Y = y => pt + (H - pt - pb) * (ymax - y) / span;
    const r = v => Math.round(v * 10) / 10;
    let area = `M${r(X(0))},${r(Y(0))}`, line = '';
    pts.forEach((p, i) => { area += `L${r(X(p.x))},${r(Y(p.y))}`; line += (i ? 'L' : 'M') + r(X(p.x)) + ',' + r(Y(p.y)); });
    area += `L${r(X(L))},${r(Y(0))}Z`;
    const unit = unitOverride || U.u(kind);
    const fmtv = v => unitOverride ? U.fix(v, 4) : U.show(kind, v, 3, false);
    let pmax = pts[0], pmin = pts[0];
    pts.forEach(p => { if (p.y > pmax.y) pmax = p; if (p.y < pmin.y) pmin = p; });
    let lab = '';
    const tol = Math.max(Math.abs(ymax), Math.abs(ymin)) * 1e-6 + 1e-12;
    const anchor = x => (X(x) < 40 ? 'start' : X(x) > W - 40 ? 'end' : 'middle');
    if (pmax.y > tol) lab += `<circle cx="${r(X(pmax.x))}" cy="${r(Y(pmax.y))}" r="2.5" class="pt"/><text x="${r(X(pmax.x))}" y="${r(Y(pmax.y) - 5)}" text-anchor="${anchor(pmax.x)}" class="cv">${fmtv(pmax.y)}</text>`;
    if (pmin.y < -tol) lab += `<circle cx="${r(X(pmin.x))}" cy="${r(Y(pmin.y))}" r="2.5" class="pt"/><text x="${r(X(pmin.x))}" y="${r(Y(pmin.y) + 12)}" text-anchor="${anchor(pmin.x)}" class="cv">${fmtv(pmin.y)}</text>`;
    const summary = [];
    if (pmax.y > tol) summary.push('máx ' + fmtv(pmax.y) + ' ' + unit + ' en x = ' + U.showTrim('length', pmax.x, 3));
    if (pmin.y < -tol) summary.push('mín ' + fmtv(pmin.y) + ' ' + unit + ' en x = ' + U.showTrim('length', pmin.x, 3));
    return `<figure class="chart ${cls}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
        <text x="${pl}" y="12" class="ct">${title} <tspan class="cu">(${unit})</tspan></text>
        <path d="${area}" class="ca"/><path d="${line}" class="cl"/>
        <line x1="${pl}" y1="${r(Y(0))}" x2="${W - pr}" y2="${r(Y(0))}" class="c0"/>
        ${lab}
        <text x="${pl}" y="${H - 3}" class="cx">0</text><text x="${W - pr}" y="${H - 3}" text-anchor="end" class="cx">${U.showTrim('length', L, 3)}</text>
      </svg>
      <figcaption>${summary.join(' · ') || 'Valores nulos en toda la barra'}</figcaption></figure>`;
  }

  /** Aviso: barras rígidas que solo trabajan a fuerza axial en una estructura con barras de armadura. */
  function twoForceCard() {
    const tf = M.twoForceFrames();
    if (!tf.length) return '';
    const names = tf.map(b => M.memberLabel(b.id)), many = names.length > 1;
    const list = many ? names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1] : names[0];
    return `<section class="card warn"><p>${many ? 'Las barras' : 'La barra'} <b>${list}</b> ${many ? 'están dibujadas' : 'está dibujada'} como ${many ? 'barras rígidas' : 'barra rígida'} (de pórtico), pero sus extremos no transmiten momento: solo ${many ? 'pueden' : 'puede'} trabajar a fuerza axial, como ${many ? 'barras' : 'barra'} de armadura.</p>
      <p class="note">Mientras ${many ? 'sigan' : 'siga'} como ${many ? 'rígidas' : 'rígida'}, la estructura se trata como mixta: no hay método de los nudos ni de las secciones, y en el método de las fuerzas se desprecia su deformación axial.</p>
      <button class="btn block" data-act="toTruss">Convertir ${many ? 'a barras' : 'a barra'} de armadura</button></section>`;
  }

  function resultsTab() {
    const res = app.result(), cls = app.classification();
    if (!M.model.members.length) return `<section class="card empty"><p>Dibuja una estructura para ver sus resultados.</p></section>`;
    let h = `<section class="card"><h3>Estructura</h3>
      <div class="badge-row"><span class="badge">${cls.typeLabel}</span><span class="badge ${statusChipClass(cls)}">${cls.statusLabel}</span></div>
      <p class="note">${esc(cls.steps.length > 1 ? cls.steps[cls.steps.length - 2].f : '')}</p></section>` + twoForceCard();
    if (!res.ok) {
      h += `<section class="card errors"><h3>No se pudo resolver</h3><ul>${res.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></section>`;
      return h;
    }
    if (res.warnings.length) h += `<section class="card warn"><ul>${res.warnings.map(e => `<li>${esc(e)}</li>`).join('')}</ul></section>`;
    const ck = res.check, okc = Math.abs(ck.Fx) + Math.abs(ck.Fy) + Math.abs(ck.M) < 1e-6 * (1 + maxLoad(res));
    h += `<section class="card"><h3>Comprobación de equilibrio ${okc ? '<span class="badge ok">✓ cumple</span>' : '<span class="badge bad">revisar</span>'}</h3>
      <p class="mono">ΣFx = ${U.show('force', ck.Fx, 4)} · ΣFy = ${U.show('force', ck.Fy, 4)} · ΣM = ${U.show('moment', ck.M, 4)}</p>
      <p class="note">Suma de cargas y reacciones de toda la estructura.</p></section>`;

    // máximos
    let mx = { N: null, V: null, M: null };
    res.members.forEach(mr => ['N', 'V', 'M'].forEach(k => {
      const e = mr.ext[k], v = Math.abs(e.max) >= Math.abs(e.min) ? e.max : e.min, x = Math.abs(e.max) >= Math.abs(e.min) ? e.xmax : e.xmin;
      if (!mx[k] || Math.abs(v) > Math.abs(mx[k].v)) mx[k] = { v, x, id: mr.id };
    }));
    let dmax = null;
    res.disp.forEach((d, id) => { const t = Math.hypot(d.dx, d.dy); if (!dmax || t > dmax.t) dmax = { t, id, d }; });
    h += `<section class="card"><h3>Valores máximos</h3><table class="tbl kv">
      <tr><td><span class="k kN">N</span></td><td>${U.show('force', mx.N.v, 3)} <small>barra ${M.memberLabel(mx.N.id)}, x = ${U.showTrim('length', mx.N.x, 3)}</small></td></tr>
      <tr><td><span class="k kV">V</span></td><td>${U.show('force', mx.V.v, 3)} <small>barra ${M.memberLabel(mx.V.id)}, x = ${U.showTrim('length', mx.V.x, 3)}</small></td></tr>
      <tr><td><span class="k kM">M</span></td><td>${U.show('moment', mx.M.v, 3)} <small>barra ${M.memberLabel(mx.M.id)}, x = ${U.showTrim('length', mx.M.x, 3)}</small></td></tr>
      ${dmax ? `<tr><td><span class="k kD">δ</span></td><td>${ARM.stiff.base(M.model) ? dispTxt(dmax.t, 'disp') : U.show('disp', dmax.t, 4)} <small>nodo ${M.nodeLabel(dmax.id)}</small></td></tr>` : ''}
      </table></section>`;

    // reacciones
    if (res.reactions.length) {
      const anyM = res.reactions.some(r => r.hasM);
      h += `<section class="card"><h3>Reacciones</h3><table class="tbl num"><thead><tr><th>Nodo</th><th>Rx (${U.u('force')})</th><th>Ry (${U.u('force')})</th>${anyM ? `<th>M (${U.u('moment')})</th>` : ''}</tr></thead><tbody>` +
        res.reactions.map(r => `<tr><td><b>${M.nodeLabel(r.node)}</b></td><td>${U.show('force', r.Rx, 3, false)}</td><td>${U.show('force', r.Ry, 3, false)}</td>${anyM ? `<td>${r.hasM ? U.show('moment', r.M, 3, false) : '—'}</td>` : ''}</tr>`).join('') +
        `</tbody></table><p class="note">Rx + → , Ry + ↑ , M + antihorario.</p>` +
        (ARM.soilTopics && ARM.soilTopics.portzap && !M.model.members.every(b => b.type === 'truss') ? '<button class="btn block" data-act="toFootings" title="Usar estas reacciones como cargas de las zapatas (modo Suelos)">Llevar a zapatas</button>' : '') +
        '</section>';
    }

    // fuerzas en extremos
    h += `<section class="card"><h3>Fuerzas internas en los extremos</h3><table class="tbl num"><thead><tr><th>Barra</th><th>Nodo</th><th>N (${U.u('force')})</th><th>V (${U.u('force')})</th><th>M (${U.u('moment')})</th></tr></thead><tbody>` +
      res.members.map(mr => {
        const b = M.member(mr.id), e = mr.ends;
        return `<tr class="grp" data-act="viewCharts" data-id="${mr.id}"><td rowspan="2"><b>${M.memberLabel(mr.id)}</b></td><td class="t">${M.nodeLabel(b.n1)}</td><td>${U.show('force', e.Ni, 3, false)}</td><td>${U.show('force', e.Vi, 3, false)}</td><td>${U.show('moment', e.Mi, 3, false)}</td></tr>` +
          `<tr data-act="viewCharts" data-id="${mr.id}"><td class="t">${M.nodeLabel(b.n2)}</td><td>${U.show('force', e.Nj, 3, false)}</td><td>${U.show('force', e.Vj, 3, false)}</td><td>${U.show('moment', e.Mj, 3, false)}</td></tr>`;
      }).join('') +
      `</tbody></table><p class="note">Convención de viga: N + tracción; V + si empuja hacia arriba la parte izquierda; M + si comprime la fibra superior. En barras inclinadas o verticales, la "izquierda" es el nodo inicial.</p></section>`;

    // desplazamientos
    const sb = ARM.stiff.base(M.model);
    if (sb) {
      const isT = sb === 'AE';
      h += `<section class="card"><h3>Desplazamientos nodales</h3><table class="tbl num"><thead><tr><th>Nodo</th><th>δx</th><th>δy</th>${isT ? '' : '<th>θ (rad)</th>'}</tr></thead><tbody>` +
        res.nodes.map(n => { const d = res.disp.get(n.id); return `<tr><td><b>${M.nodeLabel(n.id)}</b></td><td>${dispTxt(d.dx, 'disp')}</td><td>${dispTxt(d.dy, 'disp')}</td>${isT ? '' : `<td>${d.aux ? '—' : dispTxt(d.rz, 'rot')}</td>`}</tr>`; }).join('') +
        `</tbody></table><p class="note">En términos de ${sb}${isT ? '' : ' (giros antihorarios positivos, en rad)'}. ${isT ? '' : 'Barras axialmente rígidas. '}"—" indica un nodo donde todas las barras están articuladas.</p></section>`;
    } else h += `<section class="card"><h3>Desplazamientos nodales</h3><table class="tbl num"><thead><tr><th>Nodo</th><th>δx (${U.u('disp')})</th><th>δy (${U.u('disp')})</th><th>θ (rad)</th></tr></thead><tbody>` +
      res.nodes.map(n => { const d = res.disp.get(n.id); return `<tr><td><b>${M.nodeLabel(n.id)}</b></td><td>${U.show('disp', d.dx, 4, false)}</td><td>${U.show('disp', d.dy, 4, false)}</td><td>${d.aux ? '—' : U.fix(d.rz, 6)}</td></tr>`; }).join('') +
      `</tbody></table><p class="note">Giros antihorarios positivos. "—" indica un nodo donde todas las barras están articuladas.</p></section>`;

    // gráficas por barra
    let mid = E.resultMember;
    if (!res.members.some(m => m.id === mid)) mid = res.members[0].id;
    const mr = res.members.find(m => m.id === mid);
    const sel = res.members.map(m => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>Barra ${M.memberLabel(m.id)}</option>`).join('');
    const pts = k => mr.samples.map(p => ({ x: p.x, y: p[k] }));
    const sbD = ARM.stiff.base(M.model);
    const dpts = mr.defl.map(p => ({ x: p.x, y: sbD ? ARM.stiff.coef(M.model, p.v, 'disp', sbD).v : U.fromSI('disp', p.v) }));
    const dUnit = sbD ? ARM.stiff.coef(M.model, 1, 'disp', sbD).unit + '/' + sbD : U.u('disp');
    h += `<section class="card" id="chartsCard"><div class="card-head"><h3>Gráficas por barra</h3><select data-f="resMember">${sel}</select></div>
      ${chart(pts('N'), 'force', 'Fuerza axial N(x)', 'cN')}
      ${chart(pts('V'), 'force', 'Cortante V(x)', 'cV')}
      ${chart(pts('M'), 'moment', 'Momento flector M(x)', 'cM')}
      ${chart(dpts, 'disp', 'Elástica v(x) ⊥ a la barra', 'cD', dUnit)}
      <p class="note">x se mide desde el nodo ${M.nodeLabel(M.member(mid).n1)}. M se grafica positivo hacia arriba (compresión arriba).</p></section>`;
    return h;
  }

  function maxLoad(res) {
    let m = 0;
    res.reactions.forEach(r => { m = Math.max(m, Math.abs(r.Rx), Math.abs(r.Ry), Math.abs(r.M)); });
    return m;
  }

  /* =============== pestaña Método =============== */
  function methodTab() {
    const cls = app.classification(), res = app.result();
    if (!M.model.members.length) return `<section class="card empty"><p>Dibuja una estructura para ver su clasificación y los métodos disponibles.</p></section>`;
    const list = ARM.report.available(M.model, res, cls);
    const ready = list.filter(x => x.ready), other = list.filter(x => !x.ready);
    const row = x => x.ready
      ? `<li class="ok" data-act="openMethod" data-m="${x.m.id}"><b>${x.m.name}</b><span class="mgo">${ARM.player && ARM.player.can(x.m.id) ? `<button class="anim-go" data-act="animMethod" data-m="${x.m.id}" title="Ver el método animado paso a paso sobre la estructura">▶ Animar</button>` : ''}<span class="go">Ver paso a paso ›</span></span></li>`
      : `<li class="${x.impl ? 'warnrow' : 'na'}"><div><b>${x.m.name}</b>${x.impl ? `<small>${esc(x.reason)}</small>` : ''}</div>${x.impl ? '' : `<span class="tag">${esc(x.reason)}</span>`}</li>`;
    const what = { viga: 'esta viga', portico: 'este pórtico', armadura: 'esta armadura', mixta: 'esta estructura' }[cls.type] || 'esta estructura';
    let h = twoForceCard() + `<section class="card"><h3>Métodos para ${what}</h3>` +
      (ready.length ? `<ul class="methods">${ready.map(row).join('')}</ul>` : '<p class="note">Ningún método disponible todavía para esta estructura.</p>') +
      (other.length ? `<ul class="methods dim">${other.map(row).join('')}</ul>` : '') + `</section>`;
    h += `<section class="card"><h3>Clasificación estática</h3><ol class="steps">` +
      cls.steps.map(s => `<li><div class="st">${esc(s.t)}</div><div class="sf">${esc(s.f)}</div></li>`).join('') + `</ol></section>`;
    return h;
  }

  /* =============== render de pestañas =============== */
  let activeTab = 'props';
  function refresh() {
    const host = document.getElementById('tab-' + activeTab);
    if (!host) return;
    const scroll = host.scrollTop;
    host.innerHTML = activeTab === 'props' ? (E.sel ? (E.sel.kind === 'node' && M.node(E.sel.id) ? nodePanel(M.node(E.sel.id)) : E.sel.kind === 'member' && M.member(E.sel.id) ? memberPanel(M.member(E.sel.id)) : E.sel.kind === 'members' ? multiPanel(E.sel.ids) : globalPanel()) : globalPanel())
      : activeTab === 'results' ? resultsTab() : methodTab();
    host.scrollTop = scroll;
  }
  function setTab(t) {
    activeTab = t;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    // solo las pestañas del panel de Estructuras (el panel de Suelos y Obras también usa .tab-body y no debe ocultarse)
    document.querySelectorAll('#panel .tab-body').forEach(el => { el.hidden = el.id !== 'tab-' + t; });
    refresh();
  }

  /* =============== acciones del panel =============== */
  function onAct(act, el) {
    const id = el.dataset.id != null ? +el.dataset.id : null;
    switch (act) {
      case 'labels':
        if (M.hasNodeNames()) { M.commit(); M.resetNodeNames(); app.toast('Nombres automáticos de nuevo (Ctrl+Z deshace).'); }
        M.model.labels = el.dataset.v; app.changed(); break;
      case 'stiffMode': if (ARM.stiff.mode(M.model) !== el.dataset.v) { M.commit(); M.model.stiffMode = el.dataset.v; app.changed(); } break;
      case 'selNode': E.sel = { kind: 'node', id }; app.selectionChanged(); break;
      case 'selMember': E.sel = { kind: 'member', id }; app.selectionChanged(); break;
      case 'deselect': E.sel = null; app.selectionChanged(); break;
      case 'addNode': {
        const x = parseExpr(document.getElementById('qx').value), y = parseExpr(document.getElementById('qy').value);
        if (!isFinite(x) || !isFinite(y)) { app.toast('Coordenadas no válidas.'); return; }
        M.commit(); M.addNode(U.toSI('length', x), U.toSI('length', y)); app.changed(); app.fitIfOutside();
        break;
      }
      case 'addMember': {
        const n1 = +document.getElementById('qn1').value, n2 = +document.getElementById('qn2').value, t = document.getElementById('qt').value;
        if (n1 === n2) { app.toast('Elige dos nodos distintos.'); return; }
        M.commit();
        const mid = M.addMember(n1, n2, t);
        if (mid == null) { M.undo(); M.redoStack.length = 0; app.toast('Ya existe esa barra.'); return; }
        M.splitAtNodes(mid);
        app.changed();
        break;
      }
      case 'rotSup': {
        const sp = M.support(E.sel.id);
        if (!sp) return;
        M.commit(); sp.angle = (((sp.angle || 0) + +el.dataset.v) % 360 + 540) % 360 - 180; app.changed();
        break;
      }
      case 'animMethod': if (ARM.player) ARM.player.start(el.dataset.m); break;
      case 'isolate': if (ARM.memberView) ARM.memberView.open(id, el.dataset.t); break;
      case 'toFootings': if (ARM.soilUI) { ARM.soilUI.setMode('suelos'); ARM.soilUI.setTopic('portzap'); } break;
      case 'addNLoad': openNodalLoad(id); break;
      case 'addMLoad': openMemberLoad(id, null, E.mloadKind); break;
      case 'editLoad': {
        const l = M.findLoad(id);
        if (!l) return;
        if (l.node != null) openNodalLoad(l.node, l.id); else openMemberLoad(l.member, l.id);
        break;
      }
      case 'delLoad': M.commit(); M.removeLoad(id); app.changed(); break;
      case 'delNode': M.commit(); M.deleteNode(id); E.sel = null; app.changed(); break;
      case 'delMember': M.commit(); M.deleteMember(id); E.sel = null; app.changed(); break;
      case 'flip': {
        const b = M.member(id), L = M.length(b);
        M.commit();
        const t = b.n1; b.n1 = b.n2; b.n2 = t; b.rel = [b.rel[1], b.rel[0]];
        M.model.memberLoads.forEach(l => {
          if (l.member !== id) return;
          if (l.kind === 'dist') { const a = l.a, bb = l.b; l.a = L - bb; l.b = L - a; const w = l.w1; l.w1 = l.w2; l.w2 = w; }
          else l.a = L - l.a;
          if (l.dir === 'perp') { if (l.kind === 'point') l.P = -l.P; else if (l.kind === 'dist') { l.w1 = -l.w1; l.w2 = -l.w2; } }
        });
        app.changed();
        break;
      }
      case 'openMethod': ARM.report.open(el.dataset.m); break;
      case 'addSection': M.commit(); M.addSection({}, []); app.changed(); break;
      case 'delSection': M.commit(); M.deleteSection(id); app.changed(); break;
      case 'selSection': {
        const ids = M.model.members.filter(b => b.sec === id).map(b => b.id);
        E.sel = { kind: 'members', ids }; app.selectionChanged();
        break;
      }
      case 'multiStart': E.sel = { kind: 'members', ids: [] }; app.selectionChanged(); break;
      case 'chainLoad': if (E.sel && E.sel.kind === 'members') openChainLoad(E.sel.ids); break;
      case 'multiSel': E.sel = { kind: 'members', ids: [id] }; app.selectionChanged(); break;
      case 'delMembers': {
        const ids = E.sel && E.sel.kind === 'members' ? E.sel.ids.slice() : [];
        if (!ids.length) return;
        M.commit(); ids.forEach(mid => { if (M.member(mid)) M.deleteMember(mid); }); E.sel = null; app.changed();
        break;
      }
      case 'toTruss': {
        const ids = M.twoForceFrames().map(b => b.id);
        if (!ids.length) return;
        M.commit(); M.toTruss(ids); app.changed();
        app.toast(ids.length > 1 ? 'Barras convertidas a armadura (Ctrl+Z deshace).' : 'Barra convertida a armadura (Ctrl+Z deshace).');
        break;
      }
      case 'viewCharts': E.resultMember = id; setTab('results'); setTimeout(() => { const c = document.getElementById('chartsCard'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 30); break;
    }
  }

  function onField(f, el) {
    const val = el.type === 'checkbox' ? el.checked : el.value;
    const x = el.type === 'checkbox' ? NaN : parseExpr(val);
    const sel = E.sel;
    const bad = () => { app.toast('Valor no válido.'); refresh(); };
    switch (f) {
      case 'grid': if (x > 0) { M.model.grid = U.toSI('length', x); app.changed(); } else bad(); break;
      case 'showLengths': M.model.view.showLengths = val; app.changed(); break;
      case 'showMemberLabels': M.model.view.showMemberLabels = val; app.changed(); break;
      case 'mat.E': case 'mat.A': case 'mat.I': {
        const k = f.slice(4);
        if (x > 0) { M.commit(); M.model.material[k] = U.toSI(k, x); app.changed(); } else bad();
        break;
      }
      case 'node.name': {
        const n = M.node(sel.id), t = M.cleanNodeName(val);
        if (!n) return;
        if (!t) { app.toast('Nombre no válido: usa de 1 a 6 letras o números.'); refresh(); return; }
        if (t === M.nodeLabel(n.id)) { refresh(); return; }
        M.commit();
        const r = M.renameNode(n.id, t);
        app.changed();
        if (r && r.swapped != null) app.toast(`Se intercambiaron los nombres: ${r.old} ↔ ${t} (Ctrl+Z deshace).`);
        break;
      }
      case 'node.x': case 'node.y': {
        const n = M.node(sel.id);
        if (!isFinite(x)) return bad();
        M.commit(); n[f.slice(5)] = U.toSI('length', x);
        const other = M.model.nodes.find(o => o.id !== n.id && Math.abs(o.x - n.x) < 1e-9 && Math.abs(o.y - n.y) < 1e-9);
        if (other) { M.mergeNodes(other.id, n.id); E.sel = { kind: 'node', id: other.id }; }
        app.changed();
        break;
      }
      case 'sup.type': M.commit(); M.setSupport(sel.id, val, M.defaultSupportAngle(sel.id, val)); app.changed(); break;
      case 'sup.angle': { const sp = M.support(sel.id); if (!isFinite(x)) return bad(); M.commit(); sp.angle = x; app.changed(); break; }
      case 'hinge': M.commit(); M.toggleHinge(sel.id); app.changed(); break;
      case 'm.type': { const b = M.member(sel.id); M.commit(); b.type = val; b.rel = [false, false]; app.changed(); break; }
      case 'm.rel0': case 'm.rel1': { const b = M.member(sel.id); M.commit(); b.rel[+f.slice(-1)] = val; app.changed(); break; }
      case 'mat.EI': case 'mat.AE': {
        const mat = M.model.material;
        if (!(x > 0)) return bad();
        M.commit();
        if (f === 'mat.EI') mat.I = U.toSI('EI', x) / mat.E; else mat.A = U.toSI('AE', x) / mat.E;
        app.changed();
        break;
      }
      case 'm.EI': case 'm.AE': {
        const b = M.member(sel.id), key = f === 'm.EI' ? 'I' : 'A', E = b.E > 0 ? b.E : M.model.material.E;
        if (String(val).trim() === '') { M.commit(); delete b[key]; app.changed(); }
        else if (x > 0) { M.commit(); b[key] = U.toSI(f.slice(2), x) / E; app.changed(); }
        else bad();
        break;
      }
      case 'm.nI': case 'm.nA': {
        const b = M.member(sel.id), key = f === 'm.nI' ? 'I' : 'A', mat = M.model.material;
        if (String(val).trim() === '' || Math.abs(x - 1) < 1e-12) { M.commit(); delete b.E; delete b[key]; app.changed(); }
        else if (x > 0) { M.commit(); delete b.E; b[key] = x * mat[key]; app.changed(); }
        else bad();
        break;
      }
      case 'sec.name': {
        const s = M.section(+el.dataset.id), v = String(val).trim();
        if (!s || !v) { refresh(); return; }
        M.commit(); s.name = v; app.changed();
        break;
      }
      case 'sec.E': case 'sec.A': case 'sec.I': {
        const s = M.section(+el.dataset.id), k = f.slice(4);
        if (!s) return;
        if (String(val).trim() === '') { M.commit(); delete s[k]; }
        else if (x > 0) { M.commit(); s[k] = U.toSI(k, x); }
        else return bad();
        M.applySections(); app.changed();
        break;
      }
      case 'sec.EI': case 'sec.AE': {
        const s = M.section(+el.dataset.id), mat = M.model.material;
        if (!s) return;
        if (!(x > 0)) return bad();
        const Es = s.E > 0 ? s.E : mat.E;
        M.commit();
        if (f === 'sec.EI') s.I = U.toSI('EI', x) / Es; else s.A = U.toSI('AE', x) / Es;
        M.applySections(); app.changed();
        break;
      }
      case 'sec.nI': case 'sec.nA': {
        const s = M.section(+el.dataset.id), mat = M.model.material, key = f === 'sec.nI' ? 'I' : 'A';
        if (!s) return;
        const blank = String(val).trim() === '';
        if (!blank && !(x > 0)) return bad();
        M.commit(); delete s.E;
        if (blank || Math.abs(x - 1) < 1e-12) delete s[key]; else s[key] = x * mat[key];
        M.applySections(); app.changed();
        break;
      }
      case 'm.sec': case 'multi.sec': {
        const ids = f === 'm.sec' ? [sel.id] : (sel && sel.kind === 'members' ? sel.ids.slice() : []);
        if (!ids.length || val === 'mixed') return;
        M.commit();
        if (val === '__new') { const b0 = M.member(ids[0]); M.addSection({ E: b0.E, A: b0.A, I: b0.I }, ids); }
        else if (val === '') ids.forEach(mid => { const b = M.member(mid); if (b) delete b.sec; });
        else { ids.forEach(mid => { const b = M.member(mid); if (b) b.sec = +val; }); M.applySections(); }
        app.changed();
        break;
      }
      case 'multi.type': {
        const ids = sel && sel.kind === 'members' ? sel.ids : [];
        if (!ids.length || (val !== 'frame' && val !== 'truss')) return;
        M.commit(); ids.forEach(mid => { const b = M.member(mid); if (b) { b.type = val; b.rel = [false, false]; } }); app.changed();
        break;
      }
      case 'multi.tgl': {
        const mid = +el.dataset.id, ids = sel && sel.kind === 'members' ? sel.ids.slice() : [];
        const i = ids.indexOf(mid);
        if (val && i < 0) ids.push(mid);
        if (!val && i >= 0) ids.splice(i, 1);
        E.sel = { kind: 'members', ids }; app.selectionChanged();
        break;
      }
      case 'm.E': case 'm.A': case 'm.I': {
        const b = M.member(sel.id), k = f.slice(2);
        if (String(val).trim() === '') { M.commit(); delete b[k]; app.changed(); }
        else if (x > 0) { M.commit(); b[k] = U.toSI(k, x); app.changed(); }
        else bad();
        break;
      }
      case 'resMember': E.resultMember = +val; refresh(); break;
    }
  }

  /* =============== diálogos =============== */
  function modalOpen() { return !document.getElementById('modal').hidden; }
  function closeModal() { document.getElementById('modal').hidden = true; document.getElementById('modalCard').innerHTML = ''; }
  function openModal(html, onSubmit, onReady) {
    const md = document.getElementById('modal'), card = document.getElementById('modalCard');
    card.innerHTML = html;
    md.hidden = false;
    const form = card.querySelector('form');
    form.addEventListener('submit', ev => { ev.preventDefault(); if (onSubmit(form) !== false) closeModal(); });
    card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
    if (onReady) onReady(card);
    const first = card.querySelector('input');
    if (first) { first.focus(); first.select(); }
  }
  function formErr(form, msg) { const e = form.querySelector('.ferr'); e.textContent = msg; e.hidden = false; return false; }

  /** Donde la página no puede descargar archivos: muestra la estructura en JSON para copiarla. */
  function showJson(text) {
    const html = `<form class="mform" novalidate>
      <h3>Guardar la estructura</h3>
      <p class="note">Esta versión de la web no puede descargar archivos. Copia el texto, pégalo en un archivo de texto con extensión .json y guárdalo; después podrás abrirlo con «Abrir».</p>
      <textarea id="jsonOut" class="jsonout" readonly rows="10" spellcheck="false">${esc(text)}</textarea>
      <div class="mbtns"><span class="sp"></span><button type="button" class="btn" id="jsonCopy">Copiar</button><button type="submit" class="btn primary">Cerrar</button></div>
    </form>`;
    openModal(html, () => true, card => {
      const ta = card.querySelector('#jsonOut');
      card.querySelector('#jsonCopy').addEventListener('click', () => {
        const fail = () => { ta.focus(); ta.select(); app.toast('Selecciona el texto y cópialo con Ctrl+C.'); };
        try { navigator.clipboard.writeText(text).then(() => app.toast('Estructura copiada.'), fail); } catch (e) { fail(); }
      });
    });
  }

  function openNodalLoad(nodeId, loadId) {
    const ld = loadId ? M.findLoad(loadId) : null;
    const v = (k, kind) => ld ? num(kind, ld[k]) : '0';
    const html = `<form class="mform" novalidate>
      <h3>${ld ? 'Editar carga' : 'Carga'} en el nodo ${M.nodeLabel(nodeId)}</h3>
      <div class="grid3">
        ${field('Fx (' + U.u('force') + ')', 'name="Fx"', v('Fx', 'force'), '+ hacia la derecha')}
        ${field('Fy (' + U.u('force') + ')', 'name="Fy"', ld ? v('Fy', 'force') : '-10', '+ hacia arriba')}
        ${field('M (' + U.u('moment') + ')', 'name="M"', v('M', 'moment'), '+ antihorario')}
      </div>
      <p class="ferr" hidden></p>
      <div class="mbtns">${ld ? '<button type="button" class="btn danger" data-del>Eliminar</button>' : ''}<span class="sp"></span>
        <button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary">${ld ? 'Guardar' : 'Agregar'}</button></div>
    </form>`;
    openModal(html, form => {
      const Fx = parseExpr(form.Fx.value), Fy = parseExpr(form.Fy.value), Mz = parseExpr(form.M.value);
      if (![Fx, Fy, Mz].every(isFinite)) return formErr(form, 'Revisa los valores: deben ser números.');
      if (!Fx && !Fy && !Mz) return formErr(form, 'La carga no puede ser nula.');
      M.commit();
      if (ld) { ld.Fx = U.toSI('force', Fx); ld.Fy = U.toSI('force', Fy); ld.M = U.toSI('moment', Mz); }
      else M.addNodalLoad(nodeId, U.toSI('force', Fx), U.toSI('force', Fy), U.toSI('moment', Mz));
      app.changed();
    }, card => {
      const d = card.querySelector('[data-del]');
      if (d) d.addEventListener('click', () => { M.commit(); M.removeLoad(ld.id); closeModal(); app.changed(); });
    });
  }

  function openMemberLoad(mid, loadId, kind, aClick) {
    const b = M.member(mid), L = M.length(b);
    const ld = loadId ? M.findLoad(loadId) : null;
    let k = ld ? ld.kind : (kind || 'point');
    const g = M.model.grid > 0 ? M.model.grid : 0.5;
    let aDef = aClick != null ? Math.round(aClick / g) * g : L / 2;
    aDef = Math.min(Math.max(aDef, 0), L);
    const n1 = M.nodeLabel(b.n1), n2 = M.nodeLabel(b.n2);
    const dirSel = cur => `<label class="field"><span>Dirección</span><select name="dir">${Object.keys(S.DIRS).map(d => `<option value="${d}" ${cur === d ? 'selected' : ''}>${DIR_ARROW[d]}  ${S.DIRS[d]}</option>`).join('')}</select></label>`;
    const fields = kk => {
      const lu = U.u('length');
      if (kk === 'point') return `<div class="grid3">
          ${field('P (' + U.u('force') + ')', 'name="P"', ld ? num('force', ld.P) : '10')}
          ${field('a (' + lu + ') desde ' + n1, 'name="a"', num('length', ld ? ld.a : aDef))}
        </div>${dirSel(ld ? ld.dir : 'down')}`;
      if (kk === 'moment') return `<div class="grid3">
          ${field('M (' + U.u('moment') + ')', 'name="M"', ld ? num('moment', ld.M) : '10', '+ antihorario')}
          ${field('a (' + lu + ') desde ' + n1, 'name="a"', num('length', ld ? ld.a : aDef))}
        </div>`;
      return `<div class="grid2">
          ${field('w inicial (' + U.u('dist') + ')', 'name="w1"', ld ? num('dist', ld.w1) : '10')}
          ${field('w final (' + U.u('dist') + ')', 'name="w2"', ld ? num('dist', ld.w2) : '10')}
          ${field('desde a (' + lu + ')', 'name="a"', num('length', ld ? ld.a : 0))}
          ${field('hasta b (' + lu + ')', 'name="b"', num('length', ld ? ld.b : L))}
        </div>${dirSel(ld ? ld.dir : 'down')}<p class="note">Intensidad por unidad de longitud de la barra. Distancias desde ${n1}.</p>`;
    };
    const html = `<form class="mform" novalidate>
      <h3>${ld ? 'Editar carga' : 'Carga'} en la barra ${M.memberLabel(mid)} <small>L = ${U.showTrim('length', L, 3)} · de ${n1} a ${n2}</small></h3>
      ${ld ? '' : `<div class="seg wide" id="kindSeg">
        <button type="button" data-k="point" class="${k === 'point' ? 'on' : ''}">Puntual</button>
        <button type="button" data-k="dist" class="${k === 'dist' ? 'on' : ''}">Distribuida</button>
        <button type="button" data-k="moment" class="${k === 'moment' ? 'on' : ''}">Momento</button></div>`}
      <div id="kfields">${fields(k)}</div>
      <p class="note dirnote">⊥ Perpendicular: hacia la derecha al recorrer la barra de ${n1} a ${n2}.</p>
      <p class="ferr" hidden></p>
      <div class="mbtns">${ld ? '<button type="button" class="btn danger" data-del>Eliminar</button>' : ''}<span class="sp"></span>
        <button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary">${ld ? 'Guardar' : 'Agregar'}</button></div>
    </form>`;
    openModal(html, form => {
      const val = n => parseExpr(form[n].value);
      const toL = v => U.toSI('length', v);
      const tolL = 1e-9 * Math.max(1, L);
      let obj;
      if (k === 'point') {
        const P = val('P'), a = toL(val('a'));
        if (!isFinite(P) || !P) return formErr(form, 'P debe ser un número distinto de cero.');
        if (!(a >= -tolL && a <= L + tolL)) return formErr(form, 'a debe estar entre 0 y L.');
        obj = { kind: 'point', P: U.toSI('force', P), a: Math.min(Math.max(a, 0), L), dir: form.dir.value };
      } else if (k === 'moment') {
        const Mv = val('M'), a = toL(val('a'));
        if (!isFinite(Mv) || !Mv) return formErr(form, 'M debe ser un número distinto de cero.');
        if (!(a >= -tolL && a <= L + tolL)) return formErr(form, 'a debe estar entre 0 y L.');
        obj = { kind: 'moment', M: U.toSI('moment', Mv), a: Math.min(Math.max(a, 0), L) };
      } else {
        const w1 = val('w1'), w2 = val('w2'), a = toL(val('a')), bb = toL(val('b'));
        if (!isFinite(w1) || !isFinite(w2) || (!w1 && !w2)) return formErr(form, 'Revisa las intensidades w.');
        if (!(a >= -tolL && bb <= L + tolL && bb - a > tolL)) return formErr(form, 'Debe cumplirse 0 ≤ a < b ≤ L.');
        obj = { kind: 'dist', w1: U.toSI('dist', w1), w2: U.toSI('dist', w2), a: Math.max(a, 0), b: Math.min(bb, L), dir: form.dir.value };
      }
      M.commit();
      if (ld) { ['P', 'M', 'w1', 'w2', 'b', 'dir'].forEach(x => { delete ld[x]; }); Object.assign(ld, obj); }
      else M.addMemberLoad(Object.assign({ member: mid }, obj));
      if (!ld) E.mloadKind = k;
      app.changed();
    }, card => {
      const seg = card.querySelector('#kindSeg');
      const upd = () => { card.querySelector('.dirnote').hidden = k === 'moment'; };
      upd();
      if (seg) seg.addEventListener('click', ev => {
        const bt = ev.target.closest('[data-k]');
        if (!bt) return;
        k = bt.dataset.k;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === bt));
        card.querySelector('#kfields').innerHTML = fields(k);
        upd();
        const first = card.querySelector('#kfields input');
        if (first) { first.focus(); first.select(); }
      });
      const d = card.querySelector('[data-del]');
      if (d) d.addEventListener('click', () => { M.commit(); M.removeLoad(ld.id); closeModal(); app.changed(); });
    });
  }

  /** Carga distribuida que abarca varias barras seguidas: se reparte en una carga por barra. */
  function openChainLoad(ids) {
    const ch = M.chainOf(ids);
    if (!ch) { app.toast('Las barras elegidas deben formar un tramo continuo, sin ramas.'); return; }
    const L = ch.L, lu = U.u('length'), A = M.nodeLabel(ch.start), C = M.nodeLabel(ch.end);
    const path = [M.nodeLabel(ch.start)].concat(ch.segs.map(sg => M.nodeLabel(sg.rev ? sg.b.n1 : sg.b.n2))).join(' → ');
    const marks = ch.segs.slice(1).map(sg => `${M.nodeLabel(sg.rev ? sg.b.n2 : sg.b.n1)} = ${U.showTrim('length', sg.s0, 3)}`).join(', ');
    const dirSel = `<label class="field"><span>Dirección</span><select name="dir">${Object.keys(S.DIRS).map(d => `<option value="${d}" ${d === 'down' ? 'selected' : ''}>${DIR_ARROW[d]}  ${S.DIRS[d]}</option>`).join('')}</select></label>`;
    const html = `<form class="mform" novalidate>
      <h3>Carga distribuida en ${ch.segs.length} barras <small>${path} · L = ${U.showTrim('length', L, 3)}</small></h3>
      <div class="grid2">
        ${field('w inicial (' + U.u('dist') + ')', 'name="w1"', '0')}
        ${field('w final (' + U.u('dist') + ')', 'name="w2"', '10')}
        ${field('desde a (' + lu + ')', 'name="a"', '0')}
        ${field('hasta b (' + lu + ')', 'name="b"', num('length', L))}
      </div>${dirSel}
      <p class="note">Distancias desde ${A}, recorriendo ${path}${marks ? ` (${marks})` : ''}. La carga varía linealmente de a hasta b y se reparte en una carga por barra, con los valores intermedios calculados en cada nodo.</p>
      <p class="ferr" hidden></p>
      <div class="mbtns"><span class="sp"></span><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary">Agregar</button></div>
    </form>`;
    openModal(html, form => {
      const val = n => parseExpr(form[n].value), toL = v => U.toSI('length', v), tol = 1e-9 * Math.max(1, L);
      const w1 = val('w1'), w2 = val('w2'), a = toL(val('a')), b = toL(val('b'));
      if (!isFinite(w1) || !isFinite(w2) || (!w1 && !w2)) return formErr(form, 'Revisa las intensidades w.');
      if (!(a >= -tol && b <= L + tol && b - a > tol)) return formErr(form, `Debe cumplirse 0 ≤ a < b ≤ ${U.showTrim('length', L, 3)}.`);
      M.commit();
      const n = M.addChainDistLoad(ch, Math.max(a, 0), Math.min(b, L), U.toSI('dist', w1), U.toSI('dist', w2), form.dir.value);
      app.changed();
      app.toast(`Carga agregada en ${n} barra${n === 1 ? '' : 's'}.`);
    });
  }

  function init(appApi) {
    app = appApi; E = ARM.editor.E;
    const panel = document.getElementById('panel');
    panel.addEventListener('click', e => {
      const tb = e.target.closest('.tabs button');
      if (tb) { setTab(tb.dataset.tab); return; }
      const t = e.target.closest('[data-act]');
      if (t && panel.contains(t)) onAct(t.dataset.act, t);
    });
    panel.addEventListener('change', e => { const t = e.target.closest('[data-f]'); if (t) onField(t.dataset.f, t); });
    panel.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('input[data-f]')) { e.target.blur(); }
    });
    document.getElementById('modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal(); });
  }

  ARM.panels = { init, refresh, setTab, get tab() { return activeTab; }, openNodalLoad, openMemberLoad, openChainLoad, modalOpen, closeModal, parseExpr, showJson };
})(window.ARM = window.ARM || {});
