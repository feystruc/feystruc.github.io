/* Armazón — utilidades del desarrollo paso a paso:
   formato matemático (términos, ecuaciones, matrices, polinomios) y datos comunes
   (cargas con sus resultantes, reacciones desconocidas, porciones en rótulas). */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, S = ARM.solver;
  const MINUS = '−';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- números ---------- */
  /** número (ya en unidades de pantalla) con signo tipográfico */
  function num(v, dec = 3) { return U.trim(v, U.sdec(v, dec)).replace('-', MINUS); }
  /** valor SI → número en unidades de pantalla */
  function q(kind, v, dec = 3) { return num(U.fromSI(kind, v), dec); }
  function qu(kind, v, dec = 3) { return q(kind, v, dec) + ' ' + U.u(kind); }
  function paren(txt, v) { return v < 0 ? '(' + txt + ')' : txt; }
  /** cifras significativas para matrices */
  function sig(v, n = 5) {
    if (!isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a < 1e-12) return '0';
    if (a >= 1e7 || a < 1e-4) {
      const e = Math.floor(Math.log10(a)), m = v / Math.pow(10, e);
      return U.trim(m, n - 1).replace('-', MINUS) + '×10' + String(e).replace('-', '⁻').replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
    }
    const dec = Math.max(0, n - 1 - Math.floor(Math.log10(a)));
    return U.trim(v, Math.min(dec, 8)).replace('-', MINUS);
  }
  /** fracción simple si existe (3/5), si no decimal */
  function ratio(v) {
    const a = Math.abs(v);
    for (let d = 1; d <= 25; d++) {
      const n = Math.round(a * d);
      if (Math.abs(a - n / d) < 1e-9) return d === 1 ? String(n) : n + '/' + d;
    }
    return U.trim(a, 4);
  }
  function sym(base, sub, sup) {
    return `<i>${base}</i>` + (sub != null && sub !== '' ? `<sub>${sub}</sub>` : '') + (sup ? `<sup>${sup}</sup>` : '');
  }

  /* ---------- términos y ecuaciones ---------- */
  /** términos {sign, txt} → "a − b + c" */
  function join(terms) {
    const t = terms.filter(x => x && x.txt != null && x.txt !== '');
    if (!t.length) return '0';
    return t.map((x, i) => (i === 0 ? (x.sign < 0 ? MINUS : '') : (x.sign < 0 ? ' ' + MINUS + ' ' : ' + ')) + x.txt).join('');
  }
  function eqLine(label, body, result) {
    return `<div class="eq"><span class="eql">${label}</span><span class="eqb">${body}</span>${result ? `<span class="eqr">${result}</span>` : ''}</div>`;
  }

  /* ---------- polinomios en x ---------- */
  const P = {
    zero: () => [0, 0, 0, 0],
    add(a, b, k = 1) { return a.map((v, i) => v + k * (b[i] || 0)); },
    /** k·(x − a)^n expandido */
    shift(k, a, n) {
      const out = [0, 0, 0, 0], C = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];
      for (let i = 0; i <= n; i++) out[i] += k * C[n][i] * Math.pow(-a, n - i);
      return out;
    },
    val(c, x) { return c[0] + c[1] * x + c[2] * x * x + c[3] * x * x * x; },
    deriv(c) { return [c[1], 2 * c[2], 3 * c[3], 0]; },
    /** raíces reales en (lo, hi) de un polinomio de grado ≤ 3 */
    roots(c, lo, hi) {
      const r = [];
      const deg = Math.abs(c[3]) > 1e-12 ? 3 : Math.abs(c[2]) > 1e-12 ? 2 : Math.abs(c[1]) > 1e-12 ? 1 : 0;
      if (deg === 1) r.push(-c[0] / c[1]);
      else if (deg === 2) {
        const D = c[1] * c[1] - 4 * c[2] * c[0];
        if (D >= 0) { const s = Math.sqrt(D); r.push((-c[1] + s) / (2 * c[2]), (-c[1] - s) / (2 * c[2])); }
      } else if (deg === 3) {
        const N = 200;
        let x0 = lo, f0 = P.val(c, lo);
        for (let i = 1; i <= N; i++) {
          const x1 = lo + (hi - lo) * i / N, f1 = P.val(c, x1);
          if (f0 === 0) r.push(x0);
          else if (f0 * f1 < 0) {
            let a = x0, b = x1, fa = f0;
            for (let k = 0; k < 60; k++) { const m = (a + b) / 2, fm = P.val(c, m); if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m; }
            r.push((a + b) / 2);
          }
          x0 = x1; f0 = f1;
        }
      }
      const eps = (hi - lo) * 1e-7;
      return r.filter(x => x > lo + eps && x < hi - eps);
    },
  };
  /** polinomio (coeficientes en unidades de pantalla) → texto */
  function poly(c, v = 'x', dec = 4) {
    const terms = [];
    for (let p = 0; p < 4; p++) {
      const k = c[p];
      if (Math.abs(k) < 0.5 * Math.pow(10, -dec)) continue;
      const mag = Math.abs(k);
      const coef = p > 0 && Math.abs(mag - 1) < 1e-9 ? '' : U.trim(mag, U.sdec(mag, dec));
      const pw = p === 0 ? '' : p === 1 ? `<i>${v}</i>` : `<i>${v}</i>${p === 2 ? '²' : '³'}`;
      terms.push({ sign: Math.sign(k), txt: coef + pw });
    }
    return join(terms);
  }

  /* ---------- matrices ---------- */
  function bracketStyle(i, j, nr, nc) {
    const st = [], bg = [];
    const col = 'var(--text)';
    if (j === 0) { st.push(`border-left:1.5px solid ${col}`); if (i === 0) bg.push('left top'); if (i === nr - 1) bg.push('left bottom'); }
    if (j === nc - 1) { st.push(`border-right:1.5px solid ${col}`); if (i === 0) bg.push('right top'); if (i === nr - 1) bg.push('right bottom'); }
    if (bg.length) st.push('background:' + bg.map(p => `linear-gradient(${col},${col}) ${p}/6px 1.5px no-repeat`).join(','));
    return st.length ? ` style="${st.join(';')}"` : '';
  }
  /** matriz con corchetes; opts.top = etiquetas de columnas, opts.right = etiquetas de filas */
  function matrix(rows, opts = {}) {
    const nr = rows.length, nc = rows[0] ? rows[0].length : 0;
    let h = '<table class="mat">';
    if (opts.top) h += '<tr class="lab">' + opts.top.map(t => `<td>${t}</td>`).join('') + (opts.right ? '<td></td>' : '') + '</tr>';
    rows.forEach((r, i) => {
      h += '<tr>' + r.map((c, j) => `<td${bracketStyle(i, j, nr, nc)}>${c}</td>`).join('') + (opts.right ? `<td class="lab">${opts.right[i]}</td>` : '') + '</tr>';
    });
    h += '</table>';
    return h;
  }
  function matBlock(name, rows, opts = {}) {
    return `<div class="matwrap"><span class="mname">${name} =</span>${opts.factor ? `<span class="mfac">${opts.factor}</span>` : ''}${matrix(rows, opts)}${opts.after ? `<span class="mname">${opts.after}</span>` : ''}</div>`;
  }

  /* ---------- datos comunes ---------- */
  function usedNodes(model) {
    const s = new Set();
    model.members.forEach(b => { s.add(b.n1); s.add(b.n2); });
    return s;
  }
  function geom(b) {
    const a = M.node(b.n1), c = M.node(b.n2), L = Math.hypot(c.x - a.x, c.y - a.y);
    return { a, b: c, L, c: (c.x - a.x) / L, s: (c.y - a.y) / L };
  }
  const DIRWORD = { down: 'hacia abajo', up: 'hacia arriba', right: 'hacia la derecha', left: 'hacia la izquierda', perp: 'perpendicular a la barra' };
  const ARROW = { down: '↓', up: '↑', right: '→', left: '←', perp: '⊥' };

  /** Reacciones desconocidas con su sentido positivo supuesto. */
  function reactionUnknowns(model) {
    const used = usedNodes(model), out = [];
    for (const sp of model.supports) {
      if (!used.has(sp.node) || !S.SUPPORTS[sp.type]) continue;
      const f = S.SUPPORTS[sp.type], n = M.node(sp.node), L = M.nodeLabel(sp.node);
      const ang = (sp.angle || 0) * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
      const add = o => out.push(Object.assign({ node: sp.node, p: [n.x, n.y], support: sp.type }, o));
      const fx = () => add({ id: L + 'x', kind: 'F', d: [1, 0], html: sym(L, 'x'), arrow: '→', unit: 'force' });
      const fy = () => add({ id: L + 'y', kind: 'F', d: [0, 1], html: sym(L, 'y'), arrow: '↑', unit: 'force' });
      if (f.t && f.n) { fx(); fy(); }
      else if (f.n) {
        if (Math.abs(s) < 1e-9) fy();
        else if (Math.abs(c) < 1e-9) fx();
        else add({ id: 'R' + L, kind: 'F', d: [-s, c], html: sym('R', L), arrow: '⟂ a la superficie', unit: 'force' });
      }
      if (f.z) add({ id: 'M' + L, kind: 'M', html: sym('M', L), arrow: '↺', unit: 'moment' });
    }
    return out;
  }

  /** Cargas conocidas como fuerzas y pares en coordenadas globales (distribuidas → resultantes). */
  function knownLoads(model) {
    const out = [];
    for (const l of model.nodalLoads) {
      const n = M.node(l.node);
      if (!n) continue;
      const L = M.nodeLabel(l.node), p = [n.x, n.y];
      if (l.Fx) out.push({ kind: 'F', p, F: [l.Fx, 0], node: l.node, desc: `Fuerza de ${qu('force', Math.abs(l.Fx))} ${l.Fx > 0 ? '→' : '←'} en el nodo ${L}` });
      if (l.Fy) out.push({ kind: 'F', p, F: [0, l.Fy], node: l.node, desc: `Fuerza de ${qu('force', Math.abs(l.Fy))} ${l.Fy > 0 ? '↑' : '↓'} en el nodo ${L}` });
      if (l.M) out.push({ kind: 'M', p, M: l.M, node: l.node, desc: `Par de ${qu('moment', Math.abs(l.M))} ${l.M > 0 ? '↺' : '↻'} en el nodo ${L}` });
    }
    for (const l of model.memberLoads) {
      const b = M.member(l.member);
      if (!b) continue;
      const g = geom(b), from = M.nodeLabel(b.n1), mlab = M.memberLabel(b.id);
      const at = x => [g.a.x + g.c * x, g.a.y + g.s * x];
      const u = S.dirVec(l.dir, g.c, g.s);
      if (l.kind === 'point') {
        const a = Math.min(Math.max(l.a, 0), g.L);
        out.push({ kind: 'F', p: at(a), F: [l.P * u[0], l.P * u[1]], member: b.id, s: a,
          desc: `Carga de ${qu('force', Math.abs(l.P))} ${ARROW[l.dir]} en ${mlab}, a ${qu('length', a)} de ${from}` });
      } else if (l.kind === 'moment') {
        const a = Math.min(Math.max(l.a, 0), g.L);
        out.push({ kind: 'M', p: at(a), M: l.M, member: b.id, s: a,
          desc: `Par de ${qu('moment', Math.abs(l.M))} ${l.M > 0 ? '↺' : '↻'} en ${mlab}, a ${qu('length', a)} de ${from}` });
      } else {
        const a = Math.min(Math.max(l.a, 0), g.L), bb = Math.min(Math.max(l.b == null ? g.L : l.b, 0), g.L), len = bb - a;
        if (len < 1e-9) continue;
        const pieces = [];
        if (Math.abs(l.w1 - l.w2) < 1e-12) pieces.push({ R: l.w1 * len, x: a + len / 2, txt: `${q('dist', Math.abs(l.w1))} × ${q('length', len)}` });
        else {
          if (Math.abs(l.w1) > 1e-12) pieces.push({ R: l.w1 * len, x: a + len / 2, txt: `${q('dist', Math.abs(l.w1))} × ${q('length', len)}`, part: 'rectangular' });
          pieces.push({ R: (l.w2 - l.w1) * len / 2, x: a + 2 * len / 3, txt: `½ × ${q('dist', Math.abs(l.w2 - l.w1))} × ${q('length', len)}`, part: 'triangular' });
        }
        const wtxt = Math.abs(l.w1 - l.w2) < 1e-12 ? qu('dist', Math.abs(l.w1)) : `${q('dist', l.w1)} → ${qu('dist', l.w2)}`;
        pieces.forEach(pc => {
          out.push({ kind: 'F', p: at(pc.x), F: [pc.R * u[0], pc.R * u[1]], member: b.id, s: pc.x, dist: true,
            desc: `Carga distribuida ${wtxt} ${ARROW[l.dir]} en ${mlab}${pc.part ? ' (parte ' + pc.part + ')' : ''}: W = ${pc.txt} = ${qu('force', Math.abs(pc.R))}, a ${qu('length', pc.x)} de ${from}` });
        });
      }
    }
    return out;
  }

  /** Porción de la estructura unida al nodo H a través de la barra b (sin pasar por H). */
  function portion(model, H, b) {
    const members = new Set([b.id]), nodes = new Set();
    const start = b.n1 === H ? b.n2 : b.n1;
    const stack = [start];
    nodes.add(start);
    let loop = false;
    while (stack.length) {
      const n = stack.pop();
      for (const m of M.membersAt(n)) {
        if (members.has(m.id)) continue;
        members.add(m.id);
        const o = m.n1 === n ? m.n2 : m.n1;
        if (o === H) { loop = true; continue; }
        if (!nodes.has(o)) { nodes.add(o); stack.push(o); }
      }
    }
    return { hinge: H, via: b.id, members, nodes, ok: !loop };
  }

  /** Marca de la sección de una barra (" (S1)") o nada. */
  function secTag(b) {
    const s = ARM.M.sectionOf && ARM.M.sectionOf(b);
    return s ? ` <small class="sectag">(${esc(s.name)})</small>` : '';
  }

  ARM.fmt = {
    MINUS, esc, num, q, qu, paren, sig, ratio, sym, join, eqLine, P, poly, matrix, matBlock,
    usedNodes, geom, reactionUnknowns, knownLoads, portion, DIRWORD, ARROW, secTag,
  };
})(window.ARM = window.ARM || {});
