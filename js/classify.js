/* Armazón — clasificación estática según Kassimali:
   vigas  r vs 3 + ec          (cap. 3, ec. 3.9)
   armaduras  m + r vs 2j       (cap. 4, ec. 4.4)
   marcos  3m + r vs 3j + ec    (§5.5)
   La estabilidad geométrica se comprueba con la matriz de rigidez (mecanismo = matriz singular). */
(function (ARM) {
  'use strict';

  const TYPE_LABEL = { viga: 'Viga', armadura: 'Armadura', portico: 'Pórtico', mixta: 'Estructura mixta', none: 'Sin estructura' };

  function classify(model, res) {
    const M = ARM.M, SUP = ARM.solver.SUPPORTS;
    const mems = model.members;
    const used = new Set();
    mems.forEach(b => { used.add(b.n1); used.add(b.n2); });
    const nodes = model.nodes.filter(n => used.has(n.id));
    const out = { type: 'none', typeLabel: TYPE_LABEL.none, m: mems.length, j: nodes.length, status: 'none', statusLabel: '', steps: [] };
    if (!mems.length) return out;

    const mT = mems.filter(b => b.type === 'truss').length, mF = mems.length - mT;

    // ¿todas las barras son colineales? → viga
    let colinear = mT === 0;
    if (colinear) {
      const a = M.node(mems[0].n1), b = M.node(mems[0].n2);
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      let size = 0;
      nodes.forEach(n => { size = Math.max(size, Math.hypot(n.x - a.x, n.y - a.y)); });
      for (const n of nodes) if (Math.abs((n.x - a.x) * uy - (n.y - a.y) * ux) > 1e-6 * Math.max(1, size)) { colinear = false; break; }
    }
    const type = mF === 0 ? 'armadura' : colinear ? 'viga' : mT === 0 ? 'portico' : 'mixta';

    // reacciones
    let r = 0, rT = 0;
    const rDetail = [];
    for (const sp of model.supports) {
      if (!used.has(sp.node) || !SUP[sp.type]) continue;
      const f = SUP[sp.type];
      r += f.r; rT += f.t + f.n;
      rDetail.push({ node: sp.node, type: sp.type, r: f.r, rT: f.t + f.n });
    }

    // ecuaciones de condición por nodo
    let ec = 0, eqNodes = 0;
    const ecDetail = [];
    for (const n of nodes) {
      const ends = [];
      mems.forEach(b => {
        if (b.type === 'truss') return;
        if (b.n1 === n.id) ends.push(!!b.rel[0]);
        if (b.n2 === n.id) ends.push(!!b.rel[1]);
      });
      const rel = ends.filter(Boolean).length, rigid = ends.length - rel;
      const sp = M.support(n.id);
      const rotR = !!(sp && SUP[sp.type] && SUP[sp.type].z);
      let e = 0;
      if (rel > 0) e = (rigid > 0 || rotR) ? rel : rel - 1;
      if (e > 0) { ec += e; ecDetail.push({ node: n.id, e, ends: ends.length, rel }); }
      eqNodes += ends.length ? 3 : (rotR ? 3 : 2);
    }

    const m = mems.length, j = nodes.length;
    let i, steps = [];
    const L = M.nodeLabel;
    if (type === 'armadura') {
      i = (m + rT) - 2 * j;
      steps.push({ t: 'Criterio para armaduras planas', f: 'm + r  vs  2j' });
      steps.push({ t: 'Datos', f: 'm = ' + m + ' barras,  r = ' + rT + ' reacciones,  j = ' + j + ' nodos' });
      steps.push({ t: 'Sustitución', f: 'm + r = ' + m + ' + ' + rT + ' = ' + (m + rT) + ' ;  2j = 2·' + j + ' = ' + (2 * j) });
      steps.push({ t: 'Grado de indeterminación', f: 'i = (m + r) − 2j = ' + (m + rT) + ' − ' + (2 * j) + ' = ' + i });
      r = rT;
    } else if (type === 'viga') {
      i = r - (3 + ec);
      steps.push({ t: 'Criterio para vigas', f: 'r  vs  3 + ec' });
      steps.push({ t: 'Datos', f: 'r = ' + r + ' reacciones,  ec = ' + ec + ' ecuaciones de condición' });
      steps.push({ t: 'Grado de indeterminación', f: 'i = r − (3 + ec) = ' + r + ' − (3 + ' + ec + ') = ' + i });
    } else if (type === 'portico') {
      i = (3 * m + r) - (3 * j + ec);
      steps.push({ t: 'Criterio para marcos planos', f: '3m + r  vs  3j + ec' });
      steps.push({ t: 'Datos', f: 'm = ' + m + ',  r = ' + r + ',  j = ' + j + ',  ec = ' + ec });
      steps.push({ t: 'Sustitución', f: '3m + r = 3·' + m + ' + ' + r + ' = ' + (3 * m + r) + ' ;  3j + ec = 3·' + j + ' + ' + ec + ' = ' + (3 * j + ec) });
      steps.push({ t: 'Grado de indeterminación', f: 'i = (3m + r) − (3j + ec) = ' + i });
    } else {
      const unk = 3 * mF + mT + r, eqs = eqNodes + ec;
      i = unk - eqs;
      steps.push({ t: 'Estructura mixta (barras rígidas y de armadura)', f: 'incógnitas = 3·m_rígidas + m_armadura + r ;  ecuaciones = Σ ecuaciones de nudo + ec' });
      steps.push({ t: 'Sustitución', f: 'incógnitas = 3·' + mF + ' + ' + mT + ' + ' + r + ' = ' + unk + ' ;  ecuaciones = ' + eqNodes + ' + ' + ec + ' = ' + eqs });
      steps.push({ t: 'Grado de indeterminación', f: 'i = ' + unk + ' − ' + eqs + ' = ' + i });
    }
    if (ecDetail.length && type !== 'armadura') {
      steps.splice(2, 0, {
        t: 'Ecuaciones de condición (rótulas internas)',
        f: ecDetail.map(d => 'nodo ' + L(d.node) + ': ' + d.e).join(' ;  ') + '  →  ec = ' + ec,
      });
    }

    let status, statusLabel;
    if (res && res.mechanism) {
      status = i < 0 ? 'inestable' : 'geom';
      statusLabel = i < 0 ? 'Inestable' : 'Geométricamente inestable';
    } else if (i < 0) {
      status = 'inestable'; statusLabel = 'Inestable';
    } else if (i === 0) {
      status = 'iso'; statusLabel = 'Isostática';
    } else {
      status = 'hiper'; statusLabel = 'Hiperestática de grado ' + i;
    }
    let concl;
    if (status === 'iso') concl = 'Las reacciones y fuerzas internas se obtienen solo con equilibrio.';
    else if (status === 'hiper') concl = 'Hay ' + i + (i === 1 ? ' redundante' : ' redundantes') + ': se necesitan ecuaciones de compatibilidad.';
    else if (status === 'geom') concl = 'El conteo es suficiente, pero la disposición de barras o apoyos forma un mecanismo (el conteo es necesario, no suficiente).';
    else concl = 'Faltan reacciones o barras para que la estructura sea estable.';
    steps.push({ t: 'Conclusión', f: statusLabel + '. ' + concl });

    Object.assign(out, { type, typeLabel: TYPE_LABEL[type], m, mF, mT, j, r, ec, i, status, statusLabel, steps, rDetail, ecDetail });
    return out;
  }

  ARM.classify = classify;
  ARM.TYPE_LABEL = TYPE_LABEL;
})(window.ARM = window.ARM || {});
