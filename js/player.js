/* FEYStruc — métodos animados: el método elegido se recorre paso a paso sobre el lienzo.
   Nudos y secciones (armaduras), cortes (vigas y pórticos), fuerzas / flexibilidades y rigidez matricial.
   Los valores salen del mismo cálculo que el informe paso a paso y del análisis matricial. */
(function (ARM) {
  'use strict';
  const M = ARM.M, U = ARM.units, E = ARM.editor.E;
  const R = () => ARM.render, P = () => ARM.render.parts;
  const $ = id => document.getElementById(id);
  const ease = p => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const NAMES = { nudos: 'Método de los nudos', secciones: 'Método de las secciones', cortes: 'Método de cortes (N, V, M)', fuerzas: 'Método de las fuerzas', flexibilidades: 'Método de flexibilidades', rigidez: 'Rigidez matricial' };
  const S = { on: false, id: null, steps: [], i: 0, t: 1, playing: false, raf: 0, t0: 0, hold0: 0 };

  /* ---------- formato ---------- */
  const fF = v => U.show('force', Math.abs(v), 2);
  const fM = v => U.show('moment', Math.abs(v), 2);
  const tcT = v => (Math.abs(v) < 1e-9 ? 'fuerza cero' : v > 0 ? 'tracción' : 'compresión');
  const memL = id => M.memberLabel(id), nodL = id => M.nodeLabel(id);
  const Fname = id => `F<sub>${memL(id)}</sub>`;
  const strip = h => String(h).replace(/<sub>(.*?)<\/sub>/g, '$1').replace(/<[^>]+>/g, '');
  const dispTxt = (v, k) => R().dispText(M.model, v, k);

  /* ---------- dibujo ---------- */
  const toS = (x, y) => R().toS(x, y);
  const f = v => Math.round(v * 10) / 10;
  function lineOf(b, cls, extra = '') {
    const a = M.node(b.n1), c = M.node(b.n2), [x1, y1] = toS(a.x, a.y), [x2, y2] = toS(c.x, c.y);
    return `<line class="${cls}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${extra}/>`;
  }
  /** Figura de un paso: estructura (de `model`), diagramas, deformada, cargas, reacciones, nudos y capas propias. */
  function compose(o) {
    const pp = P(), m = o.model || M.model, r = o.res || ARM.app.result();
    const st = { sel: null, hover: null, faded: o.faded !== false, diagram: o.diagram || 'none', diagScale: 0.9, tensionSide: false, showReactions: true, defScale: 1, dims: [] };
    let h = o.under || '';
    if (o.diagram && r && r.ok) h += pp.diagrams(m, r, st);
    h += pp.structure(m, st);
    if (o.def) h += pp.deformed(m, o.def.res, { diagram: 'def', defScale: 1, animT: o.def.t == null ? 1 : o.def.t, colorBy: 'none', animMarks: false });
    if (o.loads !== false) h += pp.memberLoads(m, !!o.dimLoads) + pp.nodalLoads(m, !!o.dimLoads);
    if (o.reactions) h += `<g opacity="${o.reactOpacity == null ? 1 : f(o.reactOpacity * 100) / 100}">` + pp.reactions(m, o.reactions === true ? r : o.reactions, st) + '</g>';
    if (o.nodes !== false) h += pp.nodesLayer(m, st);
    return h + (o.over || '');
  }
  /** Flecha de fuerza en un nudo a lo largo de la barra b: tracción jala al nudo, compresión lo empuja. */
  function memberForceAtNode(nid, b, v, grow, cls, withLabel) {
    const n = M.node(nid), o = M.node(b.n1 === nid ? b.n2 : b.n1);
    const L = Math.hypot(o.x - n.x, o.y - n.y) || 1, ux = (o.x - n.x) / L, uy = -(o.y - n.y) / L;
    const [x, y] = toS(n.x, n.y), len = 12 + 46 * grow;
    let s = '';
    if (Math.abs(v) < 1e-9) s += pp().label(x + ux * 30, y + uy * 30, '0', 'pl-zero');
    else if (v > 0) s += `<g class="${cls}">${pp().arrow(x + ux * 9, y + uy * 9, x + ux * (9 + len), y + uy * (9 + len), 8)}</g>`;
    else s += `<g class="${cls}">${pp().arrow(x + ux * (9 + len), y + uy * (9 + len), x + ux * 9, y + uy * 9, 8)}</g>`;
    if (withLabel && Math.abs(v) >= 1e-9) s += pp().label(x + ux * (len + 30), y + uy * (len + 30), fF(v) + (v > 0 ? ' T' : ' C'), 'pl-val ' + (v > 0 ? 'ten' : 'comp'));
    return s;
  }
  const pp = () => P();
  /** Barras coloreadas por tracción / compresión con su valor. */
  function trussColored(ids, force, opacity = 1, labels = true) {
    let s = `<g opacity="${f(opacity * 100) / 100}">`, t = '';
    ids.forEach(id => {
      const b = M.member(id), v = force.get(id);
      if (!b || v == null) return;
      const k = Math.abs(v) < 1e-9 ? 'zero' : v > 0 ? 'ten' : 'comp';
      s += lineOf(b, `tN ${k}`, 'stroke-width="4.5"');
      if (labels) {
        const a = M.node(b.n1), c = M.node(b.n2), [mx, my] = toS((a.x + c.x) / 2, (a.y + c.y) / 2);
        t += pp().label(mx, my, k === 'zero' ? '0' : fF(v) + (v > 0 ? ' T' : ' C'), 'dtxt tlab ' + k);
      }
    });
    return s + t + '</g>';
  }
  function reactText(res) {
    const parts = [];
    res.reactions.forEach(r => {
      const L = nodL(r.node), c = [];
      if (Math.abs(r.Rx) > 1e-9) c.push(`${L}x = ${fF(r.Rx)} ${r.Rx > 0 ? '→' : '←'}`);
      if (Math.abs(r.Ry) > 1e-9) c.push(`${L}y = ${fF(r.Ry)} ${r.Ry > 0 ? '↑' : '↓'}`);
      if (r.hasM && Math.abs(r.M) > 1e-9) c.push(`M${L} = ${fM(r.M)} ${r.M > 0 ? '↺' : '↻'}`);
      if (c.length) parts.push(c.join(', '));
    });
    return parts.join(' · ');
  }
  const introSteps = (res, extra) => [
    { title: 'Estructura y cargas', text: extra, dur: 500, frame: () => compose({ faded: false }) },
    { title: 'Reacciones en los apoyos', text: 'Con ΣFx = 0, ΣFy = 0 y ΣM = 0 para toda la estructura: ' + reactText(res) + '.', dur: 900, frame: t => compose({ faded: false, reactions: true, reactOpacity: t }) },
  ];

  /* ---------- deformadas compuestas (superposición) ---------- */
  const NPT = 121; // la deformada del motor tiene 121 puntos por barra
  /** Resultado sintético con la suma Σ k·(deformada del sistema). */
  function combine(parts, maxDisp) {
    const model = M.model, disp = new Map();
    model.nodes.forEach(n => {
      let dx = 0, dy = 0, rz = 0;
      parts.forEach(p => { const d = p.res.disp.get(n.id); if (d) { dx += p.k * d.dx; dy += p.k * d.dy; rz += p.k * (d.rz || 0); } });
      disp.set(n.id, { dx, dy, rz });
    });
    const members = model.members.map(b => {
      const g = R().memberGeom(b), mrs = parts.map(p => (p.defl ? null : p.res.members.find(m => m.id === b.id)));
      let defl;
      const linear = b.type === 'truss' || parts.some((p, i) => !p.defl && (!mrs[i] || mrs[i].defl.length !== NPT));
      if (linear) {
        const di = disp.get(b.n1), dj = disp.get(b.n2);
        const ui = di.dx * g.c + di.dy * g.s, vi = -di.dx * g.s + di.dy * g.c, uj = dj.dx * g.c + dj.dy * g.s, vj = -dj.dx * g.s + dj.dy * g.c;
        defl = Array.from({ length: NPT }, (_, k) => { const s = k / (NPT - 1); return { x: g.L * s, u: ui + (uj - ui) * s, v: vi + (vj - vi) * s }; });
      } else {
        defl = Array.from({ length: NPT }, (_, k) => {
          let u = 0, v = 0;
          parts.forEach((p, i) => { const q = p.defl ? p.defl.get(b.id)[k] : mrs[i].defl[k]; u += p.k * q.u; v += p.k * q.v; });
          return { x: g.L * k / (NPT - 1), u, v };
        });
      }
      return { id: b.id, L: g.L, defl, truss: b.type === 'truss', samples: [], u: [0, 0, 0, 0, 0, 0] };
    });
    let mx = 0;
    members.forEach(m => m.defl.forEach(p => { mx = Math.max(mx, Math.hypot(p.u, p.v)); }));
    disp.forEach(d => { mx = Math.max(mx, Math.hypot(d.dx, d.dy)); });
    return { ok: true, members, disp, maxDisp: maxDisp || mx || 1e-12, peak: mx };
  }
  /** Una deformada sintética a partir de deformadas por barra (Map id → puntos) y desplazamientos de nudo. */
  function synth(deflMap, disp) {
    const members = M.model.members.map(b => ({ id: b.id, L: R().memberGeom(b).L, defl: deflMap.get(b.id), truss: b.type === 'truss', samples: [], u: [0, 0, 0, 0, 0, 0] }));
    let mx = 0;
    members.forEach(m => m.defl.forEach(p => { mx = Math.max(mx, Math.hypot(p.u, p.v)); }));
    return { ok: true, members, disp, maxDisp: mx || 1e-12, peak: mx };
  }
  /** Igual que synth pero con la escala fija de otra deformada (para comparar tamaños). */
  const withMax = (r, mx) => Object.assign({}, r, { maxDisp: mx || r.maxDisp });

  /* =================== método de los nudos =================== */
  function buildJoints() {
    const model = M.model, res = ARM.app.result(), cls = ARM.app.classification();
    const why = ARM.stepsJoints.check(model, res, cls);
    if (why) return why;
    const J = ARM.stepsJoints.solveJoints(model, res), force = J.force;
    const steps = introSteps(res, `Armadura isostática con ${model.members.length} barras. Se supone que todas las barras están en tracción (jalan al nudo); si una fuerza sale negativa, la barra está en compresión.`);
    const known = new Set();
    if (J.zero.size) {
      const ids = [...J.zero.keys()];
      steps.push({ title: 'Barras de fuerza cero (por inspección)', text: [...J.zero].map(([id, w]) => `${Fname(id)} = 0: ${w}`).join(' '), dur: 900,
        frame: t => compose({ reactions: true, over: trussColored(ids, force, t) }) });
      ids.forEach(id => known.add(id));
    }
    for (const nid of J.done) {
      const before = [...known];
      const fresh = M.membersAt(nid).filter(b => !known.has(b.id)).map(b => b.id);
      fresh.forEach(id => known.add(id));
      if (!fresh.length) continue;
      const res1 = fresh.map(id => `${Fname(id)} = ${fF(force.get(id))} (${tcT(force.get(id))})`).join('; ');
      steps.push({ title: `Nudo ${nodL(nid)}`, text: `${fresh.length === 1 ? 'Una incógnita' : 'Dos incógnitas'} en el nudo ${nodL(nid)}: ΣFx = 0 y ΣFy = 0 → ${res1}.`, dur: 1300,
        frame: t => {
          const n = M.node(nid), [x, y] = toS(n.x, n.y);
          let over = trussColored(before, force, 0.55, false);
          over += `<circle class="pl-ring" cx="${f(x)}" cy="${f(y)}" r="${f(16 + 6 * (1 - t))}"/>`;
          M.membersAt(nid).forEach(b => {
            const isNew = fresh.indexOf(b.id) >= 0, v = force.get(b.id);
            if (v == null) return;
            over += memberForceAtNode(nid, b, v, isNew ? t : 1, isNew ? 'pl-new ' + (v > 0 ? 'ten' : 'comp') : 'pl-old', isNew ? t > 0.55 : true);
          });
          return compose({ reactions: true, over });
        } });
    }
    steps.push({ title: 'Resultado', text: 'Fuerzas en todas las barras: azul = tracción (T), rojo = compresión (C). Coinciden con el análisis matricial.', dur: 700,
      frame: () => compose({ diagram: 'N', reactions: true }) });
    return { steps };
  }

  /* =================== método de las secciones =================== */
  function buildSections() {
    const model = M.model, res = ARM.app.result(), cls = ARM.app.classification(), TS = ARM.stepsTrussSections;
    const why = TS.check(model, res, cls);
    if (why) return why;
    const pl = TS.plan(model, res);
    if (!pl.chosen.length) return 'No se encontraron secciones adecuadas para esta armadura; usa el método de los nudos.';
    const force = new Map(res.members.map(mr => [mr.id, mr.ends.Ni]));
    const LET = 'abcdefghijklmnopqrstuvwxyz';
    const steps = introSteps(res, 'Cada sección corta como máximo tres barras de fuerza desconocida. Se supone que las barras cortadas están en tracción (jalan hacia afuera de la parte analizada).');
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    model.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const size = Math.max(x1 - x0, y1 - y0, 1e-6), found = new Set();
    pl.chosen.forEach((sec, si) => {
      const lab = LET[si % 26], cutIds = sec.cut.map(b => b.id), before = [...found];
      sec.targets.forEach(b => found.add(b.id));
      const eqs = sec.targets.map(b => ({ b, eq: TS.eqFor(sec, sec.part, b) }));
      const txt = eqs.map(({ b, eq }) => {
        const v = force.get(b.id);
        const atNode = eq && eq.kind === 'M' ? model.nodes.find(nd => Math.hypot(nd.x - eq.O[0], nd.y - eq.O[1]) < 1e-6 * size) : null;
        const how = eq && eq.kind === 'M'
          ? (atNode ? `ΣM respecto al nudo ${nodL(atNode.id)} (ahí se cortan ${eq.others.map(o => memL(o.b.id)).join(' y ')})` : `ΣM respecto al punto O, donde se cortan las líneas de ${eq.others.map(o => memL(o.b.id)).join(' y ')}`)
          : 'suma de fuerzas perpendicular a las barras paralelas';
        return `${how} → ${Fname(b.id)} = ${fF(v)} (${tcT(v)})`;
      }).join('; ');
      steps.push({ title: `Sección ${lab}–${lab}`, text: `Corta ${cutIds.map(memL).join(', ')}. Se analiza la parte con los nudos ${[...sec.part].map(nodL).join(', ')}. ${txt}.`, dur: 1800,
        frame: t => {
          const t1 = clamp01(t * 2), t2 = clamp01(t * 2 - 1);
          let under = '', over = trussColored(before, force, 0.5, false);
          // la otra parte se desvanece
          model.members.forEach(b => {
            if (cutIds.indexOf(b.id) >= 0 || sec.part.has(b.n1) || sec.part.has(b.n2)) return;
            over += lineOf(b, 'pl-wash', `opacity="${f(t2 * 80) / 100}"`);
          });
          model.nodes.forEach(n => {
            if (sec.part.has(n.id)) return;
            const [x, y] = toS(n.x, n.y);
            over += `<circle class="pl-washn" cx="${f(x)}" cy="${f(y)}" r="8" opacity="${f(t2 * 80) / 100}"/>`;
          });
          // línea de corte
          if (sec.circle != null) {
            const n = M.node(sec.circle), [x, y] = toS(n.x, n.y);
            over += `<circle class="pl-cut" cx="${f(x)}" cy="${f(y)}" r="${f(44 * t1)}"/>`;
          } else {
            const D = size * 0.75 * t1, a = toS(sec.P0[0] - sec.ud[0] * D, sec.P0[1] - sec.ud[1] * D), c = toS(sec.P0[0] + sec.ud[0] * D, sec.P0[1] + sec.ud[1] * D);
            over += `<line class="pl-cut" x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(c[0])}" y2="${f(c[1])}"/>`;
            if (t1 > 0.9) over += pp().label(c[0] + 10, c[1], lab, 'pl-cutl') + pp().label(a[0] - 10, a[1], lab, 'pl-cutl');
          }
          // fuerzas en las barras cortadas, sobre la parte analizada
          if (t2 > 0) sec.cut.forEach(b => {
            const inP = sec.part.has(b.n1) ? b.n1 : b.n2, out = inP === b.n1 ? b.n2 : b.n1;
            const A = M.node(inP), B = M.node(out), L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
            const ux = (B.x - A.x) / L, uy = -(B.y - A.y) / L;
            const [px, py] = toS(A.x + (B.x - A.x) * 0.55, A.y + (B.y - A.y) * 0.55);
            const v = force.get(b.id), isT = sec.targets.some(q => q.id === b.id), k = v > 0 ? 'ten' : 'comp';
            const len = 40 * t2;
            over += `<g class="${isT ? 'pl-new ' + k : 'pl-old'}">${pp().arrow(px, py, px + ux * len, py + uy * len, 8)}</g>`;
            if (t2 > 0.6) over += pp().label(px + ux * (len + 26), py + uy * (len + 26), isT ? `${memL(b.id)}: ${fF(v)} ${v > 0 ? 'T' : 'C'}` : strip(Fname(b.id)), 'pl-val ' + (isT ? k : 'old'));
          });
          // punto de momentos
          if (t2 > 0.3) eqs.forEach(({ eq }) => {
            if (!eq || eq.kind !== 'M') return;
            const [ox, oy] = toS(eq.O[0], eq.O[1]);
            over += `<circle class="pl-O" cx="${f(ox)}" cy="${f(oy)}" r="6"/><line class="pl-O" x1="${f(ox - 9)}" y1="${f(oy)}" x2="${f(ox + 9)}" y2="${f(oy)}"/><line class="pl-O" x1="${f(ox)}" y1="${f(oy - 9)}" x2="${f(ox)}" y2="${f(oy + 9)}"/>` + pp().label(ox + 14, oy - 12, 'O', 'pl-Ot');
          });
          return compose({ reactions: true, under, over });
        } });
    });
    steps.push({ title: 'Resultado', text: 'Fuerzas en las barras: azul = tracción (T), rojo = compresión (C). Coinciden con el análisis matricial.', dur: 700, frame: () => compose({ diagram: 'N', reactions: true }) });
    return { steps };
  }

  /* =================== método de cortes =================== */
  function buildCuts() {
    const model = M.model, res = ARM.app.result(), cls = ARM.app.classification();
    const why = ARM.stepsSections.check(model, res, cls);
    if (why) return why;
    let maxM = 0;
    res.members.forEach(mr => mr.samples.forEach(p => { maxM = Math.max(maxM, Math.abs(p.M)); }));
    const kM = maxM > 1e-9 ? 55 * 0.9 / maxM : 0;
    const order = model.members.slice().sort((a, b) => {
      const pa = M.node(a.n1), pb = M.node(b.n1);
      return cls.type === 'viga' ? Math.min(pa.x, M.node(a.n2).x) - Math.min(pb.x, M.node(b.n2).x) : 0;
    }).filter(b => b.type !== 'truss');
    const mrOf = id => res.members.find(m => m.id === id);
    /** Diagrama de M de una barra hasta x (en px). */
    const mPoly = (mr, upto) => {
      const b = M.member(mr.id), g = R().memberGeom(b), nx = -mr.s, ny = mr.c;
      const pts = mr.samples.filter(p => p.x <= upto + 1e-12);
      if (!pts.length || !kM) return '';
      const at = p => { const [sx, sy] = pp().ptAt(g, p.x); return [sx + nx * p.M * kM, sy - ny * p.M * kM, sx, sy]; };
      const end = ARM.solver.internalAt(mr, upto), ge = pp().ptAt(g, upto);
      let d = `M${f(at(pts[0])[2])},${f(at(pts[0])[3])}`;
      pts.forEach(p => { const q = at(p); d += `L${f(q[0])},${f(q[1])}`; });
      d += `L${f(ge[0] + nx * end.M * kM)},${f(ge[1] - ny * end.M * kM)}L${f(ge[0])},${f(ge[1])}Z`;
      return `<path class="dg dg-M" d="${d}"/>`;
    };
    const steps = introSteps(res, 'Se corta cada barra a una distancia x de su nudo inicial y se aplica equilibrio a la parte izquierda: N, V y M en el corte se dibujan con su sentido real. El diagrama de momentos se va formando con el corte.');
    const done = [];
    order.forEach(b => {
      const mr = mrOf(b.id);
      if (!mr) return;
      const prev = done.slice();
      done.push(mr);
      const g = R().memberGeom(b);
      steps.push({ title: `Barra ${memL(b.id)} (de ${nodL(b.n1)} a ${nodL(b.n2)})`, dur: 3600,
        text: t => {
          const x = t * mr.L, q = ARM.solver.internalAt(mr, x);
          return `Corte a x = ${U.showTrim('length', x, 2)} de ${nodL(b.n1)}: N = ${U.show('force', q.N, 2)}, V = ${U.show('force', q.V, 2)}, M = ${U.show('moment', q.M, 2)}.`;
        },
        frame: t => {
          const x = t * mr.L, q = ARM.solver.internalAt(mr, x);
          let over = prev.map(m => mPoly(m, m.L)).join('') + mPoly(mr, x);
          // parte izquierda resaltada
          const [ax, ay] = pp().ptAt(g, 0), [cx, cy] = pp().ptAt(g, x);
          over += `<line class="pl-part" x1="${f(ax)}" y1="${f(ay)}" x2="${f(cx)}" y2="${f(cy)}"/>`;
          // corte y fuerzas internas (sentido real) sobre la parte izquierda
          const tx = g.c, ty = -g.s, nx = -g.s, ny = -g.c; // ejes locales en pantalla (n = +y′)
          over += `<line class="pl-cut" x1="${f(cx - nx * 34)}" y1="${f(cy - ny * 34)}" x2="${f(cx + nx * 34)}" y2="${f(cy + ny * 34)}"/>`;
          const A = pp().arrow;
          if (Math.abs(q.N) > 1e-9) over += `<g class="pl-int">${q.N > 0 ? A(cx + tx * 6, cy + ty * 6, cx + tx * 44, cy + ty * 44, 8) : A(cx + tx * 44, cy + ty * 44, cx + tx * 6, cy + ty * 6, 8)}</g>` + pp().label(cx + tx * 58, cy + ty * 58, 'N ' + fF(q.N), 'pl-intt');
          if (Math.abs(q.V) > 1e-9) { const d = q.V > 0 ? -1 : 1, ox = cx + tx * 10, oy = cy + ty * 10; over += `<g class="pl-int">${A(ox - nx * d * 44, oy - ny * d * 44, ox - nx * d * 6, oy - ny * d * 6, 8)}</g>` + pp().label(ox - nx * d * 56, oy - ny * d * 56, 'V ' + fF(q.V), 'pl-intt'); }
          if (Math.abs(q.M) > 1e-9) over += `<g class="pl-int">${pp().arc(cx, cy, 20, q.M > 0)}</g>` + pp().label(cx - tx * 30 + nx * 30, cy - ty * 30 + ny * 30, 'M ' + fM(q.M), 'pl-intt');
          return compose({ reactions: true, over });
        } });
    });
    steps.push({ title: 'Diagrama de momentos completo', text: 'El diagrama de M se dibuja del lado de la compresión (M positivo arriba en las vigas). Revisa también los diagramas N y V en la barra de vista.', dur: 700,
      frame: () => compose({ diagram: 'M', reactions: true }) });
    return { steps };
  }

  /* =================== método de las fuerzas / flexibilidades =================== */
  function buildForces(id) {
    const model = M.model, res = ARM.app.result(), cls = ARM.app.classification(), FZ = ARM.stepsForces;
    const why = FZ.check(model, res, cls);
    if (why) return why;
    const c = FZ.util.compute(model, res, cls, {});
    if (!c.ok) return c.why || 'No se pudo plantear el método con redundantes automáticas.';
    const n = c.n, X = c.X;
    const unitOf = rd => (rd.kind === 'H' || (rd.kind === 'R' && rd.comp === 'z') ? 'moment' : 'force');
    const xTxt = j => `X${j + 1} = ${U.trim(X[j], 3)} ${U.u(unitOf(c.reds[j]))}`;
    const marker = (rd, j, label) => {
      const lab = label || `X${j + 1}`;
      if (rd.kind === 'R') {
        const nd = M.node(rd.node), [x, y] = toS(nd.x, nd.y);
        if (rd.comp === 'z') return `<g class="pl-red">${pp().arc(x, y, 26, true)}</g>` + pp().label(x - 34, y - 30, lab, 'pl-redt');
        const ux = rd.d[0], uy = -rd.d[1];
        return `<g class="pl-red">${pp().arrow(x - ux * 62 + 14, y - uy * 62 + 14, x - ux * 14 + 14, y - uy * 14 + 14, 9)}</g>` + pp().label(x - ux * 70 + 14, y - uy * 70 + 22, lab, 'pl-redt');
      }
      const b = M.member(rd.member), g = R().memberGeom(b);
      if (rd.kind === 'H') {
        const nd = M.node(rd.node), [x, y] = toS(nd.x, nd.y), dir = rd.end === 0 ? 1 : -1, hx = x + dir * g.c * 12, hy = y - dir * g.s * 12;
        return `<circle class="pl-hinge" cx="${f(hx)}" cy="${f(hy)}" r="5"/>` + pp().label(hx, hy - 20, lab, 'pl-redt');
      }
      const [mx, my] = pp().ptAt(g, g.L / 2);
      return `<g class="pl-red"><line x1="${f(mx - 8)}" y1="${f(my - 8)}" x2="${f(mx + 8)}" y2="${f(my + 8)}"/><line x1="${f(mx - 8)}" y1="${f(my + 8)}" x2="${f(mx + 8)}" y2="${f(my - 8)}"/></g>` + pp().label(mx, my - 18, lab, 'pl-redt');
    };
    const allMarks = lbl => c.reds.map((rd, j) => marker(rd, j, lbl ? lbl(j) : null)).join('');
    const O = { res: c.resP, model: c.pm };
    const steps = [];
    steps.push({ title: 'Estructura hiperestática', text: `Grado de hiperestaticidad ${c.i}: hay ${c.i} ${c.i === 1 ? 'incógnita' : 'incógnitas'} de más. Redundantes elegidas: ${c.reds.map((rd, j) => `X${j + 1} = ${rd.html} (${rd.desc})`).join('; ')}.`, dur: 700,
      frame: t => compose({ faded: false, over: `<g opacity="${f(t * 100) / 100}">${allMarks()}</g>` }) });
    steps.push({ title: 'Estructura primaria con las cargas', text: `Se quitan las redundantes y queda una estructura isostática. Con las cargas se deforma y aparecen ${n === 1 ? 'un desplazamiento Δ1,O' : 'desplazamientos Δ1,O … Δ' + n + ',O'} donde estaban las redundantes, que en la estructura real no existen.`, dur: 1600,
      frame: t => compose({ model: O.model, res: O.res, def: { res: O.res, t }, over: allMarks(j => `Δ${j + 1},O`) }) });
    c.units.forEach((u, j) => {
      steps.push({ title: `Redundante X${j + 1} = 1`, text: `La primaria, sin las cargas, con una fuerza unitaria en lugar de X${j + 1}. Sus desplazamientos son los coeficientes de flexibilidad f${j + 1}${j + 1}${n > 1 ? `, f${(j + 1) % n + 1}${j + 1}…` : ''}.`, dur: 1600,
        frame: t => compose({ model: u.model, res: u.res, def: { res: u.res, t }, over: marker(c.reds[j], j, `f·${j + 1}`) }) });
    });
    steps.push({ title: 'Compatibilidad', text: `En la estructura real los desplazamientos en las redundantes son cero: Δj,O + Σ fjk·Xk = 0. Resolviendo: ${X.map((_, j) => xTxt(j)).join('; ')}.`, dur: 800,
      frame: t => compose({ model: O.model, res: O.res, over: `<g opacity="${f(t * 100) / 100}">${allMarks(j => xTxt(j))}</g>` }) });
    const parts1 = [{ res: O.res, k: 1 }].concat(c.units.map((u, j) => ({ res: u.res, k: X[j] })));
    const peak = Math.max(combine([{ res: O.res, k: 1 }]).peak, combine(parts1).peak);
    steps.push({ title: 'Superposición', text: `Deformada real = deformada de la primaria + ${X.map((_, j) => `X${j + 1}·(deformada con X${j + 1} = 1)`).join(' + ')}. Al sumar las redundantes, los desplazamientos donde estaban vuelven a cero.`, dur: 2600,
      frame: t => compose({ model: O.model, res: O.res, def: { res: combine([{ res: O.res, k: 1 }].concat(c.units.map((u, j) => ({ res: u.res, k: X[j] * t }))), peak) }, over: allMarks() }) });
    steps.push({ title: 'Resultado', text: `Reacciones finales: ${reactText(res)}. Coinciden con el análisis matricial${c.fullOk ? '' : ' (la pequeña diferencia viene de despreciar la deformación axial)'}.`, dur: 800,
      frame: t => compose({ def: { res, t: 1 }, reactions: true, reactOpacity: t }) });
    return { steps, name: NAMES[id] };
  }

  /* =================== rigidez matricial =================== */
  function hermite(mr, u) {
    const L = mr.L;
    return Array.from({ length: NPT }, (_, k) => {
      const x = L * k / (NPT - 1), s = x / L;
      let v;
      if (mr.truss) v = u[1] + (u[4] - u[1]) * s;
      else v = (1 - 3 * s * s + 2 * s * s * s) * u[1] + L * (s - 2 * s * s + s * s * s) * u[2] + (3 * s * s - 2 * s * s * s) * u[4] + L * (-s * s + s * s * s) * u[5];
      return { x, u: u[0] + (u[3] - u[0]) * s, v };
    });
  }
  /** Desplazamientos locales de la barra para un vector global de desplazamientos (con extremos articulados condensados). */
  function localU(mr, Dg) {
    const ug = mr.code.map(d => Dg(d));
    const u = [0, 0, 0, 0, 0, 0];
    for (let r = 0; r < 6; r++) { let v = 0; for (let p = 0; p < 6; p++) v += mr.T[r][p] * ug[p]; u[r] = v; }
    const rel = mr.rel || [];
    if (rel.length && mr.k0) {
      const keep = [0, 1, 2, 3, 4, 5].filter(q => rel.indexOf(q) < 0);
      const A = rel.map(r => rel.map(q => mr.k0[r][q])), b = rel.map(r => -keep.reduce((s, q) => s + mr.k0[r][q] * u[q], 0));
      if (rel.length === 1) { if (Math.abs(A[0][0]) > 1e-300) u[rel[0]] = b[0] / A[0][0]; }
      else if (rel.length === 2) { const det = A[0][0] * A[1][1] - A[0][1] * A[1][0]; if (Math.abs(det) > 1e-300) { u[rel[0]] = (b[0] * A[1][1] - A[0][1] * b[1]) / det; u[rel[1]] = (A[0][0] * b[1] - b[0] * A[1][0]) / det; } }
    }
    return u;
  }
  function buildStiffness() {
    const model = M.model, res = ARM.app.result();
    if (!res || !res.ok) return 'La estructura no tiene solución.';
    const free = [];
    for (let d = 0; d < res.restr.length; d++) if (res.restr[d] === 0) free.push(d);
    if (!free.length) return 'La estructura no tiene grados de libertad libres: todos los nudos están impedidos.';
    const compTxt = ['desplazamiento horizontal', 'desplazamiento vertical', 'giro'];
    const dofs = free.map((d, i) => ({ d, i, node: res.nodes[Math.floor(d / 3)].id, comp: d % 3, D: res.D[d] }));
    const shape = dof => {
      const defl = new Map(), disp = new Map();
      res.members.forEach(mr => defl.set(mr.id, hermite(mr, localU(mr, d => (d === dof.d ? 1 : 0)))));
      model.nodes.forEach(n => disp.set(n.id, { dx: 0, dy: 0, rz: 0 }));
      const o = disp.get(dof.node);
      if (dof.comp === 0) o.dx = 1; else if (dof.comp === 1) o.dy = 1; else o.rz = 1;
      return synth(defl, disp);
    };
    const shapes = dofs.map(shape);
    // estado con los nudos bloqueados = deformada real − Σ Dk·(forma k)
    const lockedDefl = new Map(), zeroDisp = new Map(model.nodes.map(n => [n.id, { dx: 0, dy: 0, rz: 0 }]));
    res.members.forEach(mr => {
      lockedDefl.set(mr.id, mr.defl.map((p, k) => {
        let u = p.u, v = p.v;
        shapes.forEach((sh, j) => { const q = sh.members.find(m => m.id === mr.id).defl[k]; u -= dofs[j].D * q.u; v -= dofs[j].D * q.v; });
        return { x: p.x, u, v };
      }));
    });
    const locked = synth(lockedDefl, zeroDisp);
    const shapeDeflMap = sh => new Map(sh.members.map(m => [m.id, m.defl]));
    const sumAt = t => combine([{ res: locked, defl: lockedDefl, k: 1 }].concat(shapes.map((sh, j) => ({ res: sh, defl: shapeDeflMap(sh), k: dofs[j].D * t }))), res.maxDisp);
    const dofMark = (dof, hl) => {
      const nd = M.node(dof.node), [x, y] = toS(nd.x, nd.y), cls = hl ? 'pl-dof hl' : 'pl-dof', lab = `d${dof.i + 1}`;
      // varios GL en el mismo nudo: se separan
      if (dof.comp === 2) return `<g class="${cls}">${pp().arc(x, y, 15, true)}</g>` + pp().label(x - 24, y - 22, lab, 'pl-doft' + (hl ? ' hl' : ''));
      const ux = dof.comp === 0 ? 1 : 0, uy = dof.comp === 1 ? -1 : 0, ox = dof.comp === 1 ? 0 : 0;
      return `<g class="${cls}">${pp().arrow(x + ox + ux * 8, y + uy * 8, x + ox + ux * 40, y + uy * 40, 8)}</g>` + pp().label(x + ux * 50 + (dof.comp === 1 ? 14 : 0), y + uy * 50 + (dof.comp === 0 ? -10 : 0), lab, 'pl-doft' + (hl ? ' hl' : ''));
    };
    const allDofs = hl => dofs.map(d => dofMark(d, hl === d.i)).join('');
    const MAXU = 8;
    const steps = [];
    steps.push({ title: 'Grados de libertad', text: `${dofs.length} desplazamientos desconocidos: ${dofs.slice(0, 12).map(d => `d${d.i + 1} = ${compTxt[d.comp]} de ${nodL(d.node)}`).join('; ')}${dofs.length > 12 ? '…' : ''}.`, dur: 800,
      frame: t => compose({ faded: false, over: `<g opacity="${f(t * 100) / 100}">${allDofs()}</g>` }) });
    const lockMarks = () => [...new Set(dofs.map(d => d.node))].map(id => { const nd = M.node(id), [x, y] = toS(nd.x, nd.y); return `<rect class="pl-lock" x="${f(x - 9)}" y="${f(y - 9)}" width="18" height="18" rx="3"/>`; }).join('');
    steps.push({ title: 'Nudos bloqueados (estado 0)', text: 'Con todos los grados de libertad impedidos, cada barra cargada se comporta como una viga empotrada: aparecen las fuerzas de empotramiento perfecto y solo se deforman los tramos cargados.', dur: 1500,
      frame: t => compose({ def: { res: withMax(locked, res.maxDisp), t }, over: lockMarks() }) });
    dofs.slice(0, MAXU).forEach((dof, j) => {
      steps.push({ title: `d${dof.i + 1} = 1`, text: `Se impone ${compTxt[dof.comp]} unitario en ${nodL(dof.node)} con los demás grados bloqueados. Las fuerzas que hacen falta en los nudos forman la columna ${dof.i + 1} de la matriz de rigidez K.`, dur: 1400,
        frame: t => compose({ loads: false, def: { res: shapes[j], t }, over: allDofs(dof.i) }) });
    });
    const dVals = dofs.slice(0, 12).map(d => `d${d.i + 1} = ${dispTxt(d.D, d.comp === 2 ? 'rot' : 'disp')}`).join('; ');
    steps.push({ title: 'Solución y superposición', text: `De K·d = F − F₀ (cargas en los nudos menos fuerzas de empotramiento): ${dVals}${dofs.length > 12 ? '…' : ''}. Deformada real = estado 0 + Σ dk·(forma k).`, dur: 2600,
      frame: t => compose({ def: { res: sumAt(t) }, over: allDofs() }) });
    steps.push({ title: 'Resultado', text: `Reacciones: ${reactText(res)}.`, dur: 700, frame: t => compose({ def: { res, t: 1 }, reactions: true, reactOpacity: t }) });
    if (dofs.length > MAXU) steps[2 + MAXU - 1].text += ` (Se muestran los primeros ${MAXU} de ${dofs.length}.)`;
    return { steps };
  }

  const BUILDERS = { nudos: buildJoints, secciones: buildSections, cortes: buildCuts, fuerzas: () => buildForces('fuerzas'), flexibilidades: () => buildForces('flexibilidades'), rigidez: buildStiffness };

  /* =================== reproductor =================== */
  function frame() {
    const s = S.steps[S.i];
    try { return s ? s.frame(ease(S.t)) : ''; } catch (e) { console.error(e); return ''; }
  }
  function textOf(s) { return typeof s.text === 'function' ? s.text(ease(S.t)) : s.text; }
  function ui() {
    const s = S.steps[S.i];
    $('pbName').textContent = NAMES[S.id] || '';
    $('pbCount').textContent = `Paso ${S.i + 1} de ${S.steps.length}`;
    $('pbTitle').textContent = s.title;
    $('pbText').innerHTML = textOf(s);
    $('pbPlay').textContent = S.playing ? '❚❚ Pausa' : '▶ Reproducir';
    $('pbPrev').disabled = S.i === 0; $('pbFirst').disabled = S.i === 0;
    $('pbNext').disabled = S.i === S.steps.length - 1; $('pbLast').disabled = S.i === S.steps.length - 1;
    $('pbDots').innerHTML = S.steps.map((_, i) => `<button class="${i === S.i ? 'on' : i < S.i ? 'done' : ''}" data-i="${i}" aria-label="Paso ${i + 1}"></button>`).join('');
  }
  function tick(now) {
    S.raf = 0;
    if (!S.on) return;
    const s = S.steps[S.i];
    if (S.t < 1) {
      S.t = clamp01((now - S.t0) / (s.dur || 1000));
      if (typeof s.text === 'function') $('pbText').innerHTML = textOf(s);
      ARM.app.redraw();
      if (S.t >= 1) S.hold0 = now;
    } else if (S.playing) {
      const hold = Math.min(6000, 1800 + 22 * strip(textOf(s)).length);
      if (now - S.hold0 > hold) {
        if (S.i < S.steps.length - 1) { go(S.i + 1); return; }
        S.playing = false; ui();
      }
    }
    if (S.t < 1 || S.playing) S.raf = requestAnimationFrame(tick);
  }
  function loop() { if (!S.raf) S.raf = requestAnimationFrame(tick); }
  function go(i) {
    S.i = Math.max(0, Math.min(S.steps.length - 1, i));
    S.t = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
    S.t0 = performance.now(); S.hold0 = S.t0;
    ui(); ARM.app.redraw(); loop();
  }
  function start(id) {
    const B = BUILDERS[id];
    if (!B) return;
    let out;
    try { out = B(); } catch (e) { console.error(e); out = 'No se pudo preparar la animación: ' + e.message; }
    if (typeof out === 'string') { ARM.app.toast(out); return; }
    if (ARM.view3d && ARM.view3d.isOpen()) ARM.view3d.close();
    if (ARM.anim) ARM.anim.pause();
    S.on = true; S.id = id; S.steps = out.steps; S.playing = true;
    E.player = { frame };
    document.body.classList.add('player-on');
    document.body.classList.remove('panel-open');
    $('playerBar').hidden = false;
    $('tooltip').hidden = true;
    const svg = $('canvas');
    R().fit(M.model, svg);
    R().V.oy += Math.min(70, R().V.h * 0.1); // deja espacio para la barra del reproductor
    go(0);
  }
  function stop() {
    if (!S.on) return;
    S.on = false; S.playing = false;
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    E.player = null;
    document.body.classList.remove('player-on');
    $('playerBar').hidden = true;
    ARM.app.redraw();
  }
  function init() {
    $('pbClose').addEventListener('click', stop);
    $('pbPlay').addEventListener('click', () => {
      S.playing = !S.playing;
      if (S.playing && S.t >= 1) { if (S.i === S.steps.length - 1) go(0); else go(S.i + 1); return; }
      ui(); loop();
    });
    $('pbPrev').addEventListener('click', () => { S.playing = false; go(S.i - 1); });
    $('pbNext').addEventListener('click', () => { S.playing = false; go(S.i + 1); });
    $('pbFirst').addEventListener('click', () => { S.playing = false; go(0); });
    $('pbLast').addEventListener('click', () => { S.playing = false; go(S.steps.length - 1); });
    $('pbDots').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { S.playing = false; go(+b.dataset.i); } });
    window.addEventListener('keydown', e => {
      if (!S.on || (e.target.closest && e.target.closest('input, select, textarea'))) return;
      if (e.key === 'Escape') { e.preventDefault(); stop(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); S.playing = false; go(S.i + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); S.playing = false; go(S.i - 1); }
      else if (e.key === ' ') { e.preventDefault(); $('pbPlay').click(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ARM.player = { start, stop, can: id => !!BUILDERS[id], onResult: () => { if (S.on) stop(); }, isOn: () => S.on, _state: () => S };
})(window.ARM = window.ARM || {});
