/* Armazón — paso a paso: equilibrio y reacciones (estructuras isostáticas).
   Plantea ΣFx, ΣFy, ΣM y las ecuaciones de condición en rótulas; elige primero las
   ecuaciones con una sola incógnita, como se resuelve a mano. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const TOL = 1e-9;

  /* ---------- construcción de ecuaciones ---------- */
  function forceEq(axis, unk, loads) {
    const i = axis === 'x' ? 0 : 1;
    const coefs = {};
    unk.forEach(u => { if (u.kind === 'F' && Math.abs(u.d[i]) > TOL) coefs[u.id] = u.d[i]; });
    const terms = [];
    let cst = 0;
    loads.forEach(l => {
      if (l.kind !== 'F' || Math.abs(l.F[i]) < 1e-12) return;
      cst += l.F[i];
      terms.push({ sign: Math.sign(l.F[i]), txt: F.q('force', Math.abs(l.F[i])), val: l.F[i] });
    });
    return {
      key: 'F' + axis, kind: 'global', style: 'force', basis: axis === 'x' ? [1, 0, 0] : [0, 1, 0],
      label: axis === 'x' ? '+→ ΣF<sub>x</sub> = 0' : '+↑ ΣF<sub>y</sub> = 0', coefs, terms, cst,
    };
  }

  function momentEq(P, label, unk, loads, kind, extra) {
    const coefs = {};
    unk.forEach(u => {
      const c = u.kind === 'M' ? 1 : (u.p[0] - P[0]) * u.d[1] - (u.p[1] - P[1]) * u.d[0];
      if (Math.abs(c) > TOL) coefs[u.id] = c;
    });
    const terms = [];
    let cst = 0;
    loads.forEach(l => {
      if (l.kind === 'M') {
        cst += l.M;
        terms.push({ sign: Math.sign(l.M), txt: F.q('moment', Math.abs(l.M)), val: l.M });
        return;
      }
      const ay = l.p[0] - P[0], ax = l.p[1] - P[1];
      if (Math.abs(l.F[1]) > 1e-12 && Math.abs(ay) > TOL) {
        const v = l.F[1] * ay;
        cst += v;
        terms.push({ sign: Math.sign(v), txt: `${F.q('force', Math.abs(l.F[1]))}(${F.q('length', Math.abs(ay))})`, val: v });
      }
      if (Math.abs(l.F[0]) > 1e-12 && Math.abs(ax) > TOL) {
        const v = -l.F[0] * ax;
        cst += v;
        terms.push({ sign: Math.sign(v), txt: `${F.q('force', Math.abs(l.F[0]))}(${F.q('length', Math.abs(ax))})`, val: v });
      }
    });
    return Object.assign({ key: 'M' + label, kind: kind || 'global', style: 'moment', basis: [P[1], -P[0], 1], coefs, terms, cst }, extra || {});
  }

  /* ---------- rango de ecuaciones globales ---------- */
  function rank(rows) {
    const A = rows.map(r => r.slice());
    let rk = 0;
    for (let c = 0; c < 3 && rk < A.length; c++) {
      let p = -1, best = 1e-9;
      for (let r = rk; r < A.length; r++) if (Math.abs(A[r][c]) > best) { best = Math.abs(A[r][c]); p = r; }
      if (p < 0) continue;
      [A[rk], A[p]] = [A[p], A[rk]];
      for (let r = 0; r < A.length; r++) if (r !== rk) { const f = A[r][c] / A[rk][c]; for (let k = 0; k < 3; k++) A[r][k] -= f * A[rk][k]; }
      rk++;
    }
    return rk;
  }

  function solveLinear(A, b) {
    const n = b.length, a = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) < 1e-12) return null;
      [a[c], a[p]] = [a[p], a[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
    }
    return a.map((r, i) => r[n] / r[i]);
  }

  /* ---------- texto de una ecuación ---------- */
  function unkTerm(u, c, eq, solved) {
    const known = solved.has(u.id);
    const v = known ? U.fromSI(u.unit, solved.get(u.id)) : 0;
    const name = known ? F.paren(F.num(v), v) : u.html;
    if (eq.style === 'moment' && u.kind === 'F') {
      return { sign: Math.sign(c), txt: `${name}(${F.q('length', Math.abs(c))})` };
    }
    if (Math.abs(Math.abs(c) - 1) < 1e-9) return { sign: Math.sign(c), txt: name };
    return { sign: Math.sign(c), txt: `${F.ratio(c)}${known ? '·' : ' '}${name}` };
  }
  function eqBody(eq, unk, solved) {
    const terms = [];
    unk.forEach(u => { if (eq.coefs[u.id] != null) terms.push(unkTerm(u, eq.coefs[u.id], eq, solved)); });
    return F.join(terms.concat(eq.terms)) + ' = 0';
  }
  function eqValue(eq, solved) {
    let v = eq.cst;
    for (const id in eq.coefs) v += eq.coefs[id] * (solved.get(id) || 0);
    return v;
  }
  function resultTxt(u, v) {
    const dir = u.kind === 'M' ? (v >= 0 ? '↺' : '↻') : u.d[0] === 1 ? (v >= 0 ? '→' : '←') : u.d[1] === 1 ? (v >= 0 ? '↑' : '↓') : '';
    return `${u.html} = ${F.qu(u.unit, v)} ${dir}`;
  }

  /* ---------- ecuaciones de condición (rótulas) ---------- */
  function conditionEqs(model, unk, loads) {
    const eqs = [], warn = [];
    for (const n of model.nodes) {
      const ends = [];
      M.membersAt(n.id).forEach(b => { if (b.type !== 'truss') ends.push({ b, rel: b.n1 === n.id ? b.rel[0] : b.rel[1] }); });
      const rel = ends.filter(e => e.rel);
      if (!rel.length) continue;
      const rigid = ends.length - rel.length;
      const sp = M.support(n.id);
      const rotR = !!(sp && ARM.solver.SUPPORTS[sp.type] && ARM.solver.SUPPORTS[sp.type].z);
      const need = (rigid > 0 || rotR) ? rel.length : rel.length - 1;
      if (need <= 0) continue;
      const cands = rel.map(e => F.portion(model, n.id, e.b)).filter(p => p.ok);
      if (cands.length < need) { warn.push(n.id); continue; }
      cands.forEach(p => {
        p.unk = unk.filter(u => p.nodes.has(u.node) && u.node !== n.id);
        p.loads = loads.filter(l => (l.member != null ? p.members.has(l.member) : (p.nodes.has(l.node) && l.node !== n.id)));
      });
      cands.sort((a, b) => a.unk.length - b.unk.length).slice(0, need).forEach(p => {
        const H = M.node(n.id), L = M.nodeLabel(n.id);
        const nodesTxt = [L].concat(Array.from(p.nodes).map(id => M.nodeLabel(id))).join('–');
        const e = momentEq([H.x, H.y], L + '·' + p.via, p.unk, p.loads, 'cond', {
          label: `+↺ ΣM<sub>${L}</sub> = 0 <small>(porción ${nodesTxt})</small>`,
        });
        e.desc = `Rótula en ${L}: el momento de la porción ${nodesTxt} respecto a ${L} es cero.`;
        eqs.push(e);
      });
    }
    return { eqs, warn };
  }

  /* ---------- resolución ---------- */
  function solve(model) {
    const unk = F.reactionUnknowns(model), loads = F.knownLoads(model);
    const supNodes = Array.from(new Set(unk.map(u => u.node)));
    const cand = [forceEq('x', unk, loads), forceEq('y', unk, loads)];
    supNodes.forEach(id => { const n = M.node(id); const e = momentEq([n.x, n.y], M.nodeLabel(id), unk, loads); e.label = `+↺ ΣM<sub>${M.nodeLabel(id)}</sub> = 0`; cand.push(e); });
    const cond = conditionEqs(model, unk, loads);
    const all = cand.concat(cond.eqs);
    const solved = new Map(), used = [], usedBasis = [], log = [];
    const unsolved = e => Object.keys(e.coefs).filter(id => Math.abs(e.coefs[id]) > TOL && !solved.has(id));
    const canUse = e => used.indexOf(e) < 0 && (e.kind === 'cond' || rank(usedBasis.concat([e.basis])) > usedBasis.length);
    const useEq = e => { used.push(e); if (e.kind === 'global') usedBasis.push(e.basis); };
    const order = e => (e.kind === 'global' && e.style === 'moment' ? 0 : e.kind === 'cond' ? 1 : 2);
    let guard = 0;
    while (solved.size < unk.length && guard++ < 50) {
      const av = all.filter(canUse);
      const one = av.filter(e => unsolved(e).length === 1).sort((a, b) => order(a) - order(b));
      if (one.length) {
        const e = one[0], id = unsolved(e)[0], u = unk.find(x => x.id === id);
        const body = eqBody(e, unk, solved);
        let rest = e.cst;
        for (const k in e.coefs) if (k !== id) rest += e.coefs[k] * (solved.get(k) || 0);
        const v = -rest / e.coefs[id];
        solved.set(id, v);
        useEq(e);
        log.push({ eqs: [{ e, body }], res: [resultTxt(u, v)] });
        continue;
      }
      // dos ecuaciones con las mismas dos incógnitas
      let pair = null;
      for (let i = 0; i < av.length && !pair; i++) {
        const ui = unsolved(av[i]);
        if (ui.length !== 2) continue;
        for (let j = i + 1; j < av.length; j++) {
          const uj = unsolved(av[j]);
          if (uj.length !== 2 || uj.indexOf(ui[0]) < 0 || uj.indexOf(ui[1]) < 0) continue;
          const gl = [av[i], av[j]].filter(e => e.kind === 'global').map(e => e.basis);
          if (gl.length && rank(usedBasis.concat(gl)) < usedBasis.length + gl.length) continue;
          const a = av[i].coefs, b = av[j].coefs;
          if (Math.abs(a[ui[0]] * b[ui[1]] - a[ui[1]] * b[ui[0]]) < 1e-12) continue;
          pair = [av[i], av[j], ui];
          break;
        }
      }
      let group = null, ids = null;
      if (pair) { group = [pair[0], pair[1]]; ids = pair[2]; }
      else {
        ids = unk.filter(u => !solved.has(u.id)).map(u => u.id);
        group = [];
        const basis = usedBasis.slice();
        for (const e of av.slice().sort((a, b) => (a.kind === 'cond' ? -1 : 1) - (b.kind === 'cond' ? -1 : 1))) {
          if (group.length >= ids.length) break;
          if (!unsolved(e).length) continue;
          if (e.kind === 'global') { if (rank(basis.concat([e.basis])) <= basis.length) continue; basis.push(e.basis); }
          group.push(e);
        }
        if (group.length < ids.length) break;
      }
      const bodies = group.map(e => ({ e, body: eqBody(e, unk, solved) }));
      const A = group.map(e => ids.map(id => e.coefs[id] || 0));
      const bv = group.map(e => { let r = e.cst; for (const k in e.coefs) if (ids.indexOf(k) < 0) r += e.coefs[k] * (solved.get(k) || 0); return -r; });
      const x = solveLinear(A, bv);
      if (!x) break;
      ids.forEach((id, k) => solved.set(id, x[k]));
      group.forEach(useEq);
      log.push({ eqs: bodies, simul: true, res: ids.map((id, k) => resultTxt(unk.find(u => u.id === id), x[k])) });
    }
    const ok = solved.size === unk.length;
    // comprobación con una ecuación global no usada
    const checks = [];
    if (ok) {
      const pool = [cand[0], cand[1]].concat(cand.slice(2)).filter(e => used.indexOf(e) < 0);
      const extra = [];
      // un punto adicional (otro nodo) por si todas las de apoyo se usaron
      model.nodes.forEach(n => { if (!supNodes.includes(n.id) && F.usedNodes(model).has(n.id)) { const e = momentEq([n.x, n.y], M.nodeLabel(n.id), unk, loads); e.label = `+↺ ΣM<sub>${M.nodeLabel(n.id)}</sub> = 0`; extra.push(e); } });
      const chosen = pool.concat(extra).slice(0, 2);
      chosen.forEach(e => checks.push({ e, body: eqBody(e, unk, solved), value: eqValue(e, solved) }));
    }
    return { unk, loads, solved, log, checks, ok, condWarn: cond.warn };
  }

  /* ---------- informe ---------- */
  function loadsHtml(loads) {
    if (!loads.length) return '<p>No hay cargas aplicadas.</p>';
    return '<ul class="rlist">' + loads.map(l => `<li>${l.desc}</li>`).join('') + '</ul>';
  }
  function unknownsHtml(unk) {
    return '<ul class="rlist">' + unk.map(u => `<li>${u.html}: ${u.kind === 'M' ? 'momento en el empotramiento' : 'fuerza'} en ${M.nodeLabel(u.node)}, positiva ${u.arrow}</li>`).join('') + '</ul>';
  }
  function logHtml(sol) {
    let h = '', k = 1;
    sol.log.forEach(st => {
      st.eqs.forEach(({ e, body }) => {
        if (e.desc) h += `<p class="rnote">${e.desc}</p>`;
        h += F.eqLine(`(${k++}) ${e.label}`, body, '');
      });
      if (st.simul) h += `<p class="rnote">Resolviendo simultáneamente:</p>`;
      h += `<div class="eqres">${st.res.map(r => '⇒ ' + r).join('<br>')}</div>`;
    });
    return h;
  }
  function resultsTable(sol) {
    return `<table class="rtbl"><thead><tr><th>Reacción</th><th>Valor</th><th>Sentido</th></tr></thead><tbody>` +
      sol.unk.map(u => {
        const v = sol.solved.get(u.id);
        const dir = u.kind === 'M' ? (v >= 0 ? 'antihorario ↺' : 'horario ↻') : u.d[0] === 1 ? (v >= 0 ? '→' : '←') : u.d[1] === 1 ? (v >= 0 ? '↑' : '↓') : (v >= 0 ? 'como se supuso' : 'contrario al supuesto');
        return `<tr><td>${u.html}</td><td>${F.qu(u.unit, Math.abs(v))}</td><td>${dir}</td></tr>`;
      }).join('') + '</tbody></table>';
  }
  function checksHtml(sol) {
    if (!sol.checks.length) return '<p>Se usaron todas las ecuaciones disponibles.</p>';
    return sol.checks.map(c => F.eqLine(c.e.label, c.body.replace(' = 0', ''), `= ${F.q(c.e.style === 'moment' ? 'moment' : 'force', c.value, 4)} ${Math.abs(c.value) < 1e-6 * (1 + maxAbs(sol)) ? '✓' : '✗'}`)).join('');
  }
  function maxAbs(sol) { let m = 0; sol.solved.forEach(v => { m = Math.max(m, Math.abs(v)); }); return m; }

  /** Pasos reutilizables por otros métodos (nudos, cortes). */
  function reactionSteps(model, sol) {
    return [
      { title: 'Cargas aplicadas y resultantes', html: loadsHtml(sol.loads) + (sol.loads.some(l => l.dist) ? '<p class="rnote">Las cargas distribuidas se reemplazan por su resultante, aplicada en el centroide del diagrama de carga.</p>' : '') },
      { title: 'Reacciones desconocidas', html: unknownsHtml(sol.unk) + '<p class="rnote">Se supone un sentido para cada reacción; si el resultado sale negativo, la reacción actúa en sentido contrario.</p>' },
      { title: 'Ecuaciones de equilibrio', html: logHtml(sol) },
      { title: 'Reacciones', html: resultsTable(sol) },
      { title: 'Comprobación', html: checksHtml(sol) + '<p class="rnote">Una ecuación que no se usó debe cumplirse con los valores obtenidos.</p>' },
    ];
  }

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (cls.status === 'hiper') return 'Solo para estructuras isostáticas: esta tiene ' + cls.i + (cls.i === 1 ? ' redundante.' : ' redundantes.');
    if (cls.status !== 'iso') return 'La estructura es inestable.';
    return null;
  }

  function build(model, res, cls) {
    const sol = solve(model);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    if (!sol.ok) {
      return { steps, msg: 'No se pudieron plantear todas las ecuaciones por equilibrio simple (estructura con lazos cerrados). Usa el método de rigidez matricial.' };
    }
    return { steps: steps.concat(reactionSteps(model, sol)), figure: { reactions: true } };
  }

  ARM.stepsEquilibrium = { solve, reactionSteps, check, build };
})(window.ARM = window.ARM || {});
