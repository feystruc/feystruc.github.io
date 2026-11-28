/* Armazón — paso a paso: método de los nudos (armaduras planas isostáticas).
   Barras de fuerza cero por inspección, reacciones por equilibrio y equilibrio nudo a nudo
   (ΣFx = 0, ΣFy = 0) suponiendo todas las barras en tracción. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const TOL = 1e-9;

  function unitFrom(nodeId, b) {
    const a = M.node(nodeId), o = M.node(b.n1 === nodeId ? b.n2 : b.n1);
    const L = Math.hypot(o.x - a.x, o.y - a.y);
    return [(o.x - a.x) / L, (o.y - a.y) / L];
  }
  const fsym = b => F.sym('F', M.memberLabel(b.id));

  function zeroForce(model, hasExt) {
    const zero = new Map(); // id → razón
    let changed = true, guard = 0;
    while (changed && guard++ < 100) {
      changed = false;
      for (const n of model.nodes) {
        if (hasExt(n.id)) continue;
        const act = M.membersAt(n.id).filter(b => !zero.has(b.id));
        const L = M.nodeLabel(n.id);
        if (act.length === 2) {
          const u1 = unitFrom(n.id, act[0]), u2 = unitFrom(n.id, act[1]);
          if (Math.abs(u1[0] * u2[1] - u1[1] * u2[0]) > 1e-9) {
            act.forEach(b => zero.set(b.id, `Nudo ${L}: solo concurren dos barras no colineales, sin cargas ni apoyo.`));
            changed = true;
          }
        } else if (act.length === 3) {
          const u = act.map(b => unitFrom(n.id, b));
          for (let i = 0; i < 3; i++) {
            const j = (i + 1) % 3, k = (i + 2) % 3;
            if (Math.abs(u[j][0] * u[k][1] - u[j][1] * u[k][0]) < 1e-9) {
              zero.set(act[i].id, `Nudo ${L}: concurren tres barras, ${M.memberLabel(act[j].id)} y ${M.memberLabel(act[k].id)} son colineales, sin cargas ni apoyo.`);
              changed = true;
              break;
            }
          }
        }
      }
    }
    return zero;
  }

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (cls.type !== 'armadura') return 'Solo para armaduras (todas las barras biarticuladas).';
    if (cls.status === 'hiper') return 'Solo para armaduras isostáticas.';
    if (cls.status !== 'iso') return 'La armadura es inestable.';
    if (model.memberLoads.length) return 'El método supone cargas solo en los nudos; hay cargas sobre barras.';
    if (model.nodalLoads.some(l => Math.abs(l.M) > 1e-12)) return 'Una armadura no admite pares aplicados en los nudos.';
    return null;
  }

  /** Barras de fuerza cero, reacciones y equilibrio nudo a nudo para cualquier sistema de cargas en los nudos.
      o.sym: símbolo de las fuerzas en las barras ('F' por defecto; 'u' para un sistema virtual). */
  function solveJoints(model, res, o = {}) {
    const fsym = b => F.sym(o.sym || 'F', M.memberLabel(b.id));
    const sol = ARM.stepsEquilibrium.solve(model);
    // fuerzas externas por nudo (cargas + reacciones)
    const ext = new Map();
    const addExt = (id, fx, fy, txt) => { if (!ext.has(id)) ext.set(id, []); ext.get(id).push({ fx, fy, txt }); };
    model.nodalLoads.forEach(l => {
      if (l.Fx) addExt(l.node, l.Fx, 0, 'carga');
      if (l.Fy) addExt(l.node, 0, l.Fy, 'carga');
    });
    const reac = new Map();
    if (sol.ok) sol.unk.forEach(u => { const v = sol.solved.get(u.id); reac.set(u.id, v); if (Math.abs(v) > 1e-12) addExt(u.node, v * u.d[0], v * u.d[1], u.html); });
    else res.reactions.forEach(r => { addExt(r.node, r.Rx, 0, 'R'); addExt(r.node, 0, r.Ry, 'R'); });
    const hasExt = id => (ext.get(id) || []).some(e => Math.abs(e.fx) > 1e-12 || Math.abs(e.fy) > 1e-12) || !!M.support(id);

    // 1. barras de fuerza cero
    const zero = zeroForce(model, hasExt);
    const zeroHtml = zero.size
      ? '<ul class="rlist">' + Array.from(zero).map(([id, why]) => `<li>${fsym(M.member(id))} = 0 — ${why}</li>`).join('') + '</ul>'
      : '<p>No hay barras de fuerza cero identificables por inspección.</p>';

    // 2. reacciones
    let reactHtml = '';
    if (sol.ok) {
      const rs = ARM.stepsEquilibrium.reactionSteps(model, sol);
      reactHtml = rs[0].html + rs[2].html + rs[3].html;
    }

    // 3. nudo por nudo
    const force = new Map();
    zero.forEach((_, id) => force.set(id, 0));
    const done = new Set();
    let html = '<p class="rnote">Se supone que todas las barras están en <b>tracción</b> (la fuerza de la barra jala al nudo). Un resultado negativo indica <b>compresión</b>.</p>';
    let k = 1, guard = 0;
    const unknownAt = id => M.membersAt(id).filter(b => !force.has(b.id));
    const eqTerms = (id, axis) => {
      const i = axis === 'x' ? 0 : 1, terms = [];
      let cst = 0;
      const coefs = {};
      M.membersAt(id).forEach(b => {
        const u = unitFrom(id, b)[i];
        if (Math.abs(u) < 1e-12) return;
        if (force.has(b.id)) {
          const v = force.get(b.id);
          if (zero.has(b.id) && Math.abs(v) < 1e-12) return; // las de fuerza cero no se escriben
          cst += u * v;
          const vv = U.fromSI('force', v);
          terms.push({ sign: Math.sign(u), txt: (Math.abs(Math.abs(u) - 1) < 1e-9 ? '' : `(${F.ratio(u)})`) + F.paren(F.num(vv), vv) });
        } else {
          coefs[b.id] = u;
          terms.push({ sign: Math.sign(u), txt: (Math.abs(Math.abs(u) - 1) < 1e-9 ? '' : `(${F.ratio(u)})`) + fsym(b) });
        }
      });
      (ext.get(id) || []).forEach(e => {
        const v = i === 0 ? e.fx : e.fy;
        if (Math.abs(v) < 1e-12) return;
        cst += v;
        terms.push({ sign: Math.sign(v), txt: F.q('force', Math.abs(v)) });
      });
      return { terms, cst, coefs, label: axis === 'x' ? '+→ ΣF<sub>x</sub> = 0' : '+↑ ΣF<sub>y</sub> = 0' };
    };
    const resTxt = (b, v) => `${fsym(b)} = ${F.qu('force', v)}` + (Math.abs(v) < 1e-9 ? ' (fuerza cero)' : v > 0 ? ' → <b>' + F.qu('force', v) + ' (T)</b>' : ' → <b>' + F.qu('force', -v) + ' (C)</b>');

    while (done.size < model.nodes.length && guard++ < 500) {
      // nudo con 1 o 2 incógnitas resolubles
      let pick = null;
      for (const n of model.nodes) {
        if (done.has(n.id)) continue;
        const un = unknownAt(n.id);
        if (un.length === 0 || un.length > 2) continue;
        if (un.length === 2) {
          const a = unitFrom(n.id, un[0]), b = unitFrom(n.id, un[1]);
          if (Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-9) continue;
        }
        if (!pick || un.length < pick.un.length) pick = { n, un };
        if (pick.un.length === 1) break;
      }
      if (!pick) break;
      const { n, un } = pick, L = M.nodeLabel(n.id);
      done.add(n.id);
      html += `<h4>Nudo ${L}</h4><p class="rnote">Incógnitas: ${un.map(fsym).join(', ')}.</p>`;
      const ex = eqTerms(n.id, 'x'), ey = eqTerms(n.id, 'y');
      // orden: si una ecuación tiene una sola incógnita, primero esa
      const cnt = e => Object.keys(e.coefs).length;
      let order = [ex, ey];
      if (un.length === 2 && cnt(ey) === 1 && cnt(ex) !== 1) order = [ey, ex];
      if (un.length === 1) order = cnt(ex) === 1 ? [ex, ey] : [ey, ex];
      const solvedHere = [];
      const writeEq = e => F.eqLine(`(${k++}) ${e.label}`, F.join(e.terms) + ' = 0', '');
      if (un.length === 1 || cnt(order[0]) === 1) {
        // secuencial
        for (const e0 of order) {
          const e = eqTerms(n.id, e0 === ex ? 'x' : 'y');
          const ids = Object.keys(e.coefs);
          if (!ids.length) continue;
          if (ids.length > 1) break; // no debería ocurrir
          const b = M.member(+ids[0]);
          const v = -e.cst / e.coefs[ids[0]];
          html += writeEq(e) + `<div class="eqres">⇒ ${resTxt(b, v)}</div>`;
          force.set(b.id, v); solvedHere.push(b.id);
        }
      } else {
        const ids = un.map(b => b.id);
        const A = [[ex.coefs[ids[0]] || 0, ex.coefs[ids[1]] || 0], [ey.coefs[ids[0]] || 0, ey.coefs[ids[1]] || 0]];
        const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
        const b0 = -ex.cst, b1 = -ey.cst;
        const v0 = (b0 * A[1][1] - A[0][1] * b1) / det, v1 = (A[0][0] * b1 - b0 * A[1][0]) / det;
        html += writeEq(ex) + writeEq(ey) + `<p class="rnote">Resolviendo simultáneamente:</p><div class="eqres">⇒ ${resTxt(un[0], v0)}<br>⇒ ${resTxt(un[1], v1)}</div>`;
        force.set(ids[0], v0); force.set(ids[1], v1); solvedHere.push(ids[0], ids[1]);
      }
      // si aún queda alguna incógnita en el nudo (caso raro), se continúa en el siguiente ciclo
      if (unknownAt(n.id).length) done.delete(n.id);
    }
    const allSolved = model.members.every(b => force.has(b.id));
    if (!allSolved) {
      html += '<p class="rwarn">No quedan nudos con dos incógnitas o menos (armadura compleja). Las fuerzas restantes se toman de la solución del sistema completo.</p>';
      res.members.forEach(mr => { if (!force.has(mr.id)) force.set(mr.id, mr.ends.Ni); });
    }

    // 4. comprobación en nudos no usados
    const rest = model.nodes.filter(n => !done.has(n.id) && F.usedNodes(model).has(n.id));
    let chk = '';
    rest.forEach(n => {
      ['x', 'y'].forEach(ax => {
        const e = eqTerms(n.id, ax);
        if (!e.terms.length) return;
        const ok = Math.abs(e.cst) < 1e-6 * (1 + maxF(force));
        chk += F.eqLine(`Nudo ${M.nodeLabel(n.id)}: ${e.label}`, F.join(e.terms), `= ${F.q('force', e.cst, 4)} ${ok ? '✓' : '✗'}`);
      });
    });
    return { sol, zero, zeroHtml, reactHtml, html, chk, force, done, allSolved };
  }

  function build(model, res, cls) {
    const steps = [{ title: 'Clasificación e hipótesis', html: ARM.reportUtil.classHtml(cls) +
      '<p class="rnote">Hipótesis: nudos articulados sin fricción, cargas aplicadas solo en los nudos y barras rectas. Cada barra trabaja solo a fuerza axial.</p>' }];
    const J = solveJoints(model, res);
    const force = J.force;
    steps.push({ title: 'Barras de fuerza cero (por inspección)', html: J.zeroHtml });
    if (J.sol.ok) steps.push({ title: 'Reacciones en los apoyos', html: J.reactHtml });
    steps.push({ title: 'Equilibrio de los nudos', html: J.html });
    steps.push({ title: 'Comprobación', html: (J.chk || '<p>Todos los nudos se usaron en el cálculo.</p>') + '<p class="rnote">Las ecuaciones de los nudos que sobran deben cumplirse con las fuerzas halladas.</p>' });

    // 5. resumen (y contraste con el motor)
    let maxDiff = 0;
    const rows = model.members.map(b => {
      const v = force.get(b.id), mr = res.members.find(m => m.id === b.id);
      if (mr) maxDiff = Math.max(maxDiff, Math.abs(mr.ends.Ni - v));
      const st = Math.abs(v) < 1e-9 * (1 + maxF(force)) ? 'Fuerza cero' : v > 0 ? 'Tracción (T)' : 'Compresión (C)';
      return `<tr><td>${M.memberLabel(b.id)}</td><td>${F.q('force', Math.abs(v))}</td><td>${st}</td></tr>`;
    }).join('');
    steps.push({ title: 'Resumen de fuerzas en las barras', html: `<table class="rtbl"><thead><tr><th>Barra</th><th>Fuerza (${U.u('force')})</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table>` +
      (maxDiff > 1e-6 * (1 + maxF(force)) ? '<p class="rwarn">Atención: hay diferencias con el análisis matricial.</p>' : '<p class="rnote">Coincide con el análisis por rigidez matricial.</p>') });
    return { steps, figure: { diagram: 'N', reactions: true } };
  }
  function maxF(map) { let m = 0; map.forEach(v => { m = Math.max(m, Math.abs(v)); }); return m; }

  ARM.stepsJoints = { check, build, solveJoints };
})(window.ARM = window.ARM || {});
