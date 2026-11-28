/* Armazón — paso a paso: método de las fuerzas (deformaciones consistentes) y método de flexibilidades.
   Se eligen i redundantes: reacciones, momentos flectores internos (se inserta una rótula) o fuerzas en
   barras de armadura (se corta la barra). Lo que queda es la estructura primaria, estable e isostática.
   Desplazamientos por trabajo virtual en la primaria:
     Δ_jO = Σ ∫ M_O·m_j/EI dx + Σ F_O·u_j·L/AE        f_ij = Σ ∫ m_i·m_j/EI dx + Σ u_i·u_j·L/AE
   Compatibilidad: Δ_jO + Σ f_jk·X_k = 0  →  [f]{X} = −{Δ_O}.   Superposición: R = R_O + Σ X_j·R_j.
   En vigas y pórticos se desprecia la deformación axial (salvo redundantes que solo producen fuerza axial);
   la solución con deformación axial se calcula aparte para compararla con el análisis matricial. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const SUP = () => ARM.solver.SUPPORTS;
  const n3 = v => F.num(v, 3), n4 = v => F.num(v, 4);
  const lu = () => U.u('length'), fu = () => U.u('force'), mu = () => U.u('moment');
  const fF = v => U.fromSI('force', v), fM = v => U.fromSI('moment', v), fL = v => U.fromSI('length', v);
  const SUBS = '₀₁₂₃₄₅₆₇₈₉', sub = k => String(k).replace(/\d/g, d => SUBS[d]);
  const MAXR = 6;
  const XS = j => `<i>X</i><sub>${j + 1}</sub>`;
  const DS = j => `Δ<sub>${j + 1},O</sub>`;
  const FS = (i, j) => `<i>f</i><sub>${i + 1}${j + 1}</sub>`;
  /** "a", "a ni b", "a, b ni c" (para enumerar lo que no ocurre en la estructura real) */
  const niList = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ni ' + a[a.length - 1]);

  /* ---------- modelo activo temporal (la primaria cambia apoyos, rótulas y barras) ---------- */
  function withModel(pm, fn) {
    const prev = M.model, prevLabel = M.memberLabel;
    const labels = new Map(prev.members.map(b => [b.id, prevLabel(b.id)]));
    M.model = pm;
    M.memberLabel = id => (labels.has(id) ? labels.get(id) : prevLabel(id));
    try { return fn(); } finally { M.model = prev; M.memberLabel = prevLabel; }
  }

  function kindOf(cls, model) {
    if (cls.type === 'armadura') return 'truss';
    if (cls.type === 'viga' && model.members.every(b => Math.abs(F.geom(b).s) < 1e-9)) return 'beam';
    return 'frame';
  }

  /* ---------- redundantes posibles ---------- */
  function candidates(model, kind) {
    const out = [];
    F.reactionUnknowns(model).forEach(u => {
      const comp = u.kind === 'M' ? 'z' : (u.d[0] === 1 && u.d[1] === 0) ? 'x' : (u.d[0] === 0 && u.d[1] === 1) ? 'y' : 'n';
      const L = M.nodeLabel(u.node);
      const desc = comp === 'z' ? `momento de reacción en ${L}` : `reacción ${comp === 'x' ? 'horizontal' : comp === 'y' ? 'vertical' : 'normal a la superficie'} en ${L}`;
      const disp = comp === 'z' ? `giro en ${L}` : comp === 'x' ? `desplazamiento horizontal de ${L}` : comp === 'y' ? `desplazamiento vertical de ${L}` : `desplazamiento de ${L} normal a la superficie`;
      out.push({ key: `r:${u.node}:${comp}`, kind: 'R', node: u.node, comp, d: u.d, html: u.html, desc, disp, uid: u.id });
    });
    if (kind !== 'truss') {
      const used = F.usedNodes(model);
      model.nodes.forEach(n => {
        if (!used.has(n.id)) return;
        const ends = [];
        M.membersAt(n.id).forEach(b => { if (b.type === 'truss') return; const k = b.n1 === n.id ? 0 : 1; if (!b.rel[k]) ends.push({ b, k }); });
        const sp = M.support(n.id), rotR = !!(sp && SUP()[sp.type] && SUP()[sp.type].z);
        const pairOnly = ends.length === 2 && !rotR;
        const L = M.nodeLabel(n.id);
        ends.forEach((e, idx) => {
          if (ends.length - 1 + (rotR ? 1 : 0) < 1) return;
          if (pairOnly && idx > 0) return;
          const other = M.nodeLabel(e.k === 0 ? e.b.n2 : e.b.n1), ml = M.memberLabel(e.b.id);
          out.push({ key: `h:${e.b.id}:${e.k}`, kind: 'H', member: e.b.id, end: e.k, node: n.id,
            html: pairOnly ? `<i>M</i><sub>${L}</sub>` : `<i>M</i><sub>${L}${other}</sub>`,
            desc: `momento flector en ${L}${pairOnly ? '' : ` (extremo de la barra ${ml})`}; se inserta una rótula`,
            disp: `giro relativo en la rótula ${L}` });
        });
      });
    }
    model.members.forEach(b => {
      if (b.type !== 'truss') return;
      const ml = M.memberLabel(b.id);
      out.push({ key: `b:${b.id}`, kind: 'B', member: b.id, html: `<i>F</i><sub>${ml}</sub>`,
        desc: `fuerza axial en la barra ${ml} (tracción +); se corta la barra`,
        disp: `acercamiento relativo de los extremos del corte en ${ml}` });
    });
    return out;
  }

  /** Orden de preferencia para la elección automática. */
  function ordered(model, kind, cands) {
    const R = cands.filter(c => c.kind === 'R'), H = cands.filter(c => c.kind === 'H'), B = cands.filter(c => c.kind === 'B');
    if (kind === 'beam') {
      const ax = ARM.stepsSections.util.beamAxis(model);
      const pr = c => { const n = M.node(c.node); return ax.proj(n.x, n.y); };
      const ends = new Set([ax.O.id, ax.End.id]);
      const interior = R.filter(c => c.comp === 'y' && !ends.has(c.node)).sort((a, b) => pr(a) - pr(b));
      const endY = R.filter(c => c.comp === 'y' && ends.has(c.node)).sort((a, b) => pr(b) - pr(a));
      const z = R.filter(c => c.comp === 'z').sort((a, b) => pr(b) - pr(a));
      const rest = R.filter(c => c.comp !== 'y' && c.comp !== 'z').sort((a, b) => pr(b) - pr(a));
      const Hs = H.slice().sort((a, b) => pr(a) - pr(b));
      return interior.concat(endY, z, rest, Hs);
    }
    const pos = c => M.node(c.node);
    const oc = kind === 'truss' ? { x: 0, y: 1, n: 2 } : { z: 0, x: 1, y: 2, n: 3 };
    const Rs = R.slice().sort((a, b) => (pos(b).x - pos(a).x) || (pos(b).y - pos(a).y) || (oc[a.comp] - oc[b.comp]));
    const diag = c => { const g = F.geom(M.member(c.member)); return Math.abs(g.c) > 1e-6 && Math.abs(g.s) > 1e-6 ? 0 : 1; };
    return Rs.concat(B.slice().sort((a, b) => diag(a) - diag(b)), H);
  }

  /* ---------- estructura primaria y sistemas unitarios ---------- */
  /** Apoyo que queda al quitar las componentes `rel` (conjunto de 'x', 'y', 'n', 'z'):
      objeto de apoyo, null (se quita) o false (no representable, p. ej. solo giro impedido). */
  function releaseSupport(sp, rel) {
    const f = SUP()[sp.type];
    if (!f) return false;
    const orig = new Set();
    if (f.t && f.n) { orig.add('x'); orig.add('y'); }
    else if (f.n) {
      const a = (sp.angle || 0) * Math.PI / 180;
      orig.add(Math.abs(Math.sin(a)) < 1e-9 ? 'y' : Math.abs(Math.cos(a)) < 1e-9 ? 'x' : 'n');
    }
    if (f.z) orig.add('z');
    const rest = new Set([...orig].filter(c => !rel.has(c)));
    const z = rest.has('z');
    if (rest.has('x') && rest.has('y')) return Object.assign({}, sp, { type: z ? 'fixed' : 'pin' });
    if (rest.has('y')) return Object.assign({}, sp, { type: z ? 'guided' : 'roller', angle: 0 });
    if (rest.has('x')) return Object.assign({}, sp, { type: z ? 'guided' : 'roller', angle: 90 });
    if (rest.has('n')) return Object.assign({}, sp, { type: z ? 'guided' : 'roller' });
    return z ? false : null;
  }

  function buildPrimary(model, reds) {
    const pm = JSON.parse(JSON.stringify(model));
    const byNode = new Map();
    reds.filter(r => r.kind === 'R').forEach(r => { if (!byNode.has(r.node)) byNode.set(r.node, new Set()); byNode.get(r.node).add(r.comp); });
    for (const [node, rel] of byNode) {
      const i = pm.supports.findIndex(s => s.node === node);
      if (i < 0) return null;
      const ns = releaseSupport(pm.supports[i], rel);
      if (ns === false) return null;
      if (ns === null) pm.supports.splice(i, 1); else pm.supports[i] = ns;
    }
    for (const r of reds) {
      if (r.kind === 'R') continue;
      if (r.kind === 'H') {
        const b = pm.members.find(m => m.id === r.member);
        if (!b || b.rel[r.end]) return null;
        b.rel = b.rel.slice(); b.rel[r.end] = true;
      } else {
        if (!pm.members.some(m => m.id === r.member)) return null;
        pm.members = pm.members.filter(m => m.id !== r.member);
        pm.memberLoads = pm.memberLoads.filter(l => l.member !== r.member);
      }
    }
    return pm;
  }

  function primaryOf(model, reds, iTot) {
    const pm = buildPrimary(model, reds);
    if (!pm) return { ok: false, why: 'Esa combinación de redundantes no se puede quitar (por ejemplo, dejaría un apoyo que solo impide el giro).' };
    return withModel(pm, () => {
      const r = ARM.solver.analyze(pm);
      if (!r.ok) return { ok: false, why: 'La estructura primaria sería inestable. ' + (r.errors[0] || '') };
      const k = ARM.classify(pm, r);
      if (k.status !== 'iso' && !(iTot != null && k.status === 'hiper' && k.i === iTot)) return { ok: false, why: `La estructura primaria no queda isostática (${k.statusLabel.toLowerCase()}).` };
      return { ok: true, pm, res: r, cls: k };
    });
  }

  function autoSelect(model, cls, list) {
    const sel = [];
    for (const c of list) {
      if (sel.length >= cls.i) break;
      const trial = sel.concat([c]);
      const pm = buildPrimary(model, trial);
      if (!pm) continue;
      const ok = withModel(pm, () => {
        const r = ARM.solver.analyze(pm);
        if (!r.ok) return false;
        const k = ARM.classify(pm, r);
        return k.i === cls.i - trial.length && (k.status === 'iso' || k.status === 'hiper');
      });
      if (ok) sel.push(c);
    }
    return sel.length === cls.i ? sel : null;
  }

  function unitModel(model, pm, rd) {
    const um = JSON.parse(JSON.stringify(pm));
    um.nodalLoads = []; um.memberLoads = [];
    const one = U.toSI('force', 1), oneM = U.toSI('moment', 1);
    let id = (um.nextId || 1000) + 500;
    if (rd.kind === 'R') {
      if (rd.comp === 'z') um.nodalLoads.push({ id: id++, node: rd.node, Fx: 0, Fy: 0, M: oneM });
      else um.nodalLoads.push({ id: id++, node: rd.node, Fx: one * rd.d[0], Fy: one * rd.d[1], M: 0 });
    } else if (rd.kind === 'H') {
      const b = model.members.find(m => m.id === rd.member), a = model.nodes.find(n => n.id === b.n1), c = model.nodes.find(n => n.id === b.n2);
      const L = Math.hypot(c.x - a.x, c.y - a.y);
      if (rd.end === 1) {
        um.memberLoads.push({ id: id++, member: b.id, kind: 'moment', M: oneM, a: L });
        um.nodalLoads.push({ id: id++, node: b.n2, Fx: 0, Fy: 0, M: -oneM });
      } else {
        um.memberLoads.push({ id: id++, member: b.id, kind: 'moment', M: -oneM, a: 0 });
        um.nodalLoads.push({ id: id++, node: b.n1, Fx: 0, Fy: 0, M: oneM });
      }
    } else {
      const b = model.members.find(m => m.id === rd.member), a = model.nodes.find(n => n.id === b.n1), c = model.nodes.find(n => n.id === b.n2);
      const L = Math.hypot(c.x - a.x, c.y - a.y), cx = (c.x - a.x) / L, cy = (c.y - a.y) / L;
      um.nodalLoads.push({ id: id++, node: b.n1, Fx: one * cx, Fy: one * cy, M: 0 });
      um.nodalLoads.push({ id: id++, node: b.n2, Fx: -one * cx, Fy: -one * cy, M: 0 });
    }
    return um;
  }

  function defaultSide(model, res, b) {
    const S = ARM.stepsSections.util;
    const a = S.sideForces(model, res, b, b.n1), c = S.sideForces(model, res, b, b.n2);
    const na = a ? a.list.length : 1e9, nc = c ? c.list.length : 1e9;
    return nc < na ? 'R' : 'L';
  }

  function solveLinear(A, b) {
    const n = b.length, a = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (!(Math.abs(a[p][c]) > 1e-300)) return null;
      [a[c], a[p]] = [a[p], a[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
    }
    return a.map((r, i) => r[n] / r[i]);
  }
  function inverse(A) {
    const n = A.length, cols = [];
    for (let j = 0; j < n; j++) { const e = new Array(n).fill(0); e[j] = 1; const x = solveLinear(A, e); if (!x) return null; cols.push(x); }
    return A.map((_, i) => cols.map(col => col[i]));
  }

  /* ---------- cálculo común ---------- */
  function compute(model, res, cls, opts, cfg = {}) {
    const S = ARM.stepsSections.util, Q = ARM.polyQ, J = ARM.stepsJoints;
    const kind = kindOf(cls, model);
    let cands = candidates(model, kind);
    if (cfg.reactionsOnly) cands = cands.filter(c => c.kind === 'R');
    const byKey = new Map(cands.map(c => [c.key, c]));
    const out = { kind, cands, i: cls.i, ok: false, reds: [] };
    if (!opts.red) {
      const a = autoSelect(model, cls, ordered(model, kind, cands));
      opts.red = a ? a.map(c => c.key) : [];
      out.autoFailed = !a;
    }
    const reds = opts.red.map(k => byKey.get(k)).filter(Boolean).sort((a, b) => cands.indexOf(a) - cands.indexOf(b));
    out.reds = reds;
    if (reds.length !== cls.i) {
      out.why = out.autoFailed ? 'No se encontró automáticamente un conjunto de redundantes válido; elígelas a mano.'
        : `Elige exactamente ${cls.i} ${cls.i === 1 ? 'redundante' : 'redundantes'} (hay ${reds.length} marcada${reds.length === 1 ? '' : 's'}).`;
      return out;
    }
    const P = primaryOf(model, reds);
    if (!P.ok) { out.why = P.why; return out; }
    const pm = P.pm, resP = P.res;
    const frames = pm.members.filter(b => b.type !== 'truss');
    const trussIn = pm.members.filter(b => b.type === 'truss');
    const side = {};
    withModel(pm, () => frames.forEach(b => { side[b.id] = (opts.sides && opts.sides[b.id]) || opts.allSide || defaultSide(pm, resP, b); }));
    const mkSys = (m, r, mName, uSym) => withModel(m, () => {
      const s = { model: m, res: r };
      if (kind === 'truss') s.joints = J.solveJoints(m, r, { sym: uSym });
      else {
        s.cuts = {};
        frames.forEach(b => { s.cuts[b.id] = S.memberCut(m, r, b, side[b.id], { only: ['M'], names: { M: mName } }); });
      }
      return s;
    });
    const O = mkSys(pm, resP, 'M<sub>O</sub>', 'F');
    const units = [];
    for (let j = 0; j < reds.length; j++) {
      const um = unitModel(model, pm, reds[j]);
      const ru = withModel(um, () => ARM.solver.analyze(um));
      if (!ru.ok) { out.why = 'No se pudo resolver la primaria con la redundante unitaria: ' + (ru.errors[0] || ''); return out; }
      const s = mkSys(um, ru, `m<sub>${j + 1}</sub>`, 'u');
      s.rd = reds[j];
      units.push(s);
    }
    const sys = [O].concat(units);
    const n = reds.length;
    const mat = model.material, efac = U.toSI('force', 1) * U.toSI('length', 1) ** 2;
    const prop = b => { const E = b.E > 0 ? b.E : mat.E, A = b.A > 0 ? b.A : mat.A, I = b.I > 0 ? b.I : mat.I; return { EA: fF(E * A), EI: E * I / efac, L: fL(F.geom(b).L) }; };

    // fuerzas axiales en barras de armadura (incluidas las cortadas: F_O = 0, u = 1 en su propio sistema)
    const trussAll = model.members.filter(b => b.type === 'truss');
    const axial = (s, si, b) => {
      const cut = reds.findIndex(r => r.kind === 'B' && r.member === b.id);
      if (cut >= 0) return si === cut + 1 ? 1 : 0;
      if (kind === 'truss') return fF(s.joints.force.get(b.id));
      const mr = s.res.members.find(m => m.id === b.id);
      return mr ? fF(mr.ends.Ni) : 0;
    };
    const trussRows = trussAll.map(b => ({ b, ...prop(b), f: sys.map((s, si) => axial(s, si, b)), cut: reds.some(r => r.kind === 'B' && r.member === b.id) }));

    // integrales por barra rígida para cada par de sistemas (a ≤ b)
    const pairInt = (A, B, b) => {
      const cA = A.cuts[b.id], cB = B.cuts[b.id], Lm = cA.Lm, sd = side[b.id];
      const bp = S.breakpoints(cA.items.concat(cB.items), Lm);
      const segs = [];
      for (let i = 0; i < bp.length - 1; i++) {
        const tA = S.tramo(cA.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? cA.initR : cA.initL);
        const tB = S.tramo(cB.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? cB.initR : cB.initL);
        segs.push({ x0: tA.x0, x1: tA.x1, A: tA.e.M, B: tB.e.M, IB: Q.defint(Q.mul(tA.e.M, tB.e.M), tA.x0, tA.x1), IA: Q.defint(Q.mul(tA.e.N, tB.e.N), tA.x0, tA.x1) });
      }
      if (sd === 'R') segs.reverse();
      return { segs, IB: segs.reduce((s, q) => s + q.IB, 0), IA: segs.reduce((s, q) => s + q.IA, 0) };
    };
    const pairs = {};
    const coef = (a, b) => {
      const key = a + ',' + b;
      if (pairs[key]) return pairs[key];
      const mem = frames.map(fb => { const p = prop(fb), r = pairInt(sys[a], sys[b], fb); return { b: fb, EI: p.EI, EA: p.EA, segs: r.segs, IB: r.IB, IA: r.IA }; });
      const T = trussRows.reduce((s, t) => s + t.f[a] * t.f[b] * t.L / t.EA, 0);
      const Bsum = mem.reduce((s, m) => s + m.IB / m.EI, 0), Asum = mem.reduce((s, m) => s + m.IA / m.EA, 0);
      return (pairs[key] = { a, b, mem, T, B: Bsum, A: Asum });
    };
    const fB = [], fA = [], dB = [], dA = [];
    for (let i = 0; i < n; i++) {
      const d = coef(0, i + 1); dB[i] = d.B + d.T; dA[i] = d.A;
      fB[i] = []; fA[i] = [];
      for (let j = 0; j < n; j++) { const c = i <= j ? coef(i + 1, j + 1) : coef(j + 1, i + 1); fB[i][j] = c.B + c.T; fA[i][j] = c.A; }
    }
    const maxDiag = Math.max(...fB.map((r, i) => Math.abs(r[i])), 1e-300);
    const pureAx = fB.map((r, i) => kind !== 'truss' && Math.abs(r[i]) < 1e-9 * maxDiag);
    const fMain = fB.map((r, i) => r.map((v, j) => v + (pureAx[i] || pureAx[j] ? fA[i][j] : 0)));
    const dMain = dB.map((v, i) => v + (pureAx[i] ? dA[i] : 0));
    const fFull = fB.map((r, i) => r.map((v, j) => v + fA[i][j])), dFull = dB.map((v, i) => v + dA[i]);
    const X = solveLinear(fMain, dMain.map(v => -v));
    const Xfull = solveLinear(fFull, dFull.map(v => -v));
    if (!X || !Xfull) { out.why = 'La matriz de flexibilidad es singular: revisa las redundantes elegidas.'; return out; }

    // valores del análisis matricial (estructura original)
    const engineX = reds.map(rd => {
      if (rd.kind === 'R') {
        const r = res.reactions.find(q => q.node === rd.node);
        if (!r) return 0;
        return rd.comp === 'z' ? fM(r.M) : fF(r.Rx * rd.d[0] + r.Ry * rd.d[1]);
      }
      const mr = res.members.find(m => m.id === rd.member);
      if (rd.kind === 'H') return fM(rd.end === 1 ? mr.ends.Mj : mr.ends.Mi);
      return fF(mr.ends.Ni);
    });
    const scaleX = Math.max(1e-9, ...engineX.map(Math.abs), ...Xfull.map(Math.abs));
    const fullOk = Xfull.every((v, j) => Math.abs(v - engineX[j]) <= 1e-6 * scaleX);
    const mainDiff = Math.max(...X.map((v, j) => Math.abs(v - engineX[j]))) / scaleX;

    // reacciones finales por superposición
    const unk = F.reactionUnknowns(model);
    const reacOf = (s, u) => {
      const r = s.res.reactions.find(q => q.node === u.node);
      if (!r) return 0;
      return u.kind === 'M' ? fM(r.M) : fF(r.Rx * u.d[0] + r.Ry * u.d[1]);
    };
    const isRed = (u, j) => reds[j].kind === 'R' && reds[j].uid === u.id;
    const reac = unk.map(u => {
      const vals = sys.map((s, si) => reacOf(s, u) + (si > 0 && isRed(u, si - 1) ? 1 : 0));
      const fin = vals[0] + X.reduce((a, x, j) => a + x * vals[j + 1], 0);
      const eng = (() => { const r = res.reactions.find(q => q.node === u.node); return !r ? 0 : u.kind === 'M' ? fM(r.M) : fF(r.Rx * u.d[0] + r.Ry * u.d[1]); })();
      return { u, vals, fin, eng, red: reds.findIndex((rd, j) => isRed(u, j)) };
    });

    // momentos finales por barra: M = M_O + Σ X_j m_j
    const finalM = frames.map(fb => {
      const sd = side[fb.id], Lm = O.cuts[fb.id].Lm;
      const items = [].concat(...sys.map(s => s.cuts[fb.id].items));
      const bp = S.breakpoints(items, Lm);
      const segs = [];
      for (let i = 0; i < bp.length - 1; i++) {
        let poly = [0];
        let x0, x1;
        sys.forEach((s, si) => {
          const c = s.cuts[fb.id];
          const t = S.tramo(c.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? c.initR : c.initL);
          x0 = t.x0; x1 = t.x1;
          poly = Q.add(poly, t.e.M, si === 0 ? 1 : X[si - 1]);
        });
        segs.push({ x0, x1, M: poly });
      }
      if (sd === 'R') segs.reverse();
      return { b: fb, segs, from: O.cuts[fb.id].from };
    });

    const fr = frames.map(prop), tr = trussAll.map(prop);
    const uniEI = fr.length > 0 && fr.every(p => Math.abs(p.EI - fr[0].EI) < 1e-9 * fr[0].EI);
    const uniEA = tr.length > 0 && tr.every(p => Math.abs(p.EA - tr[0].EA) < 1e-9 * tr[0].EA);
    let scale = 1, scaleName = '', sym = false;
    const sb = ARM.stiff.base(model), sref = ARM.stiff.ref(model);
    if (kind === 'truss' && sb === 'AE') { scale = fF(sref.EA); scaleName = 'AE'; sym = true; }
    else if (kind !== 'truss' && sb === 'EI' && !pureAx.some(Boolean)) { scale = sref.EI / efac; scaleName = 'EI'; sym = true; }
    else if (kind === 'truss' && uniEA) { scale = tr[0].EA; scaleName = 'AE'; }
    else if (kind !== 'truss' && uniEI && !trussAll.length && !pureAx.some(Boolean)) { scale = fr[0].EI; scaleName = 'EI'; }
    // simbólico con rigideces iguales a la de referencia: no hace falta dividir entre n
    if (sym) {
      if (kind === 'truss') { const n1 = tr.every(p => Math.abs(p.EA / scale - 1) < 1e-9); Object.assign(out, { uniEA: n1 }); }
      else { const n1 = fr.every(p => Math.abs(p.EI / scale - 1) < 1e-9); Object.assign(out, { uniEI: n1 }); }
    }

    Object.assign(out, { ok: true, pm, resP, primaryCls: P.cls, side, frames, trussAll, trussRows, sys, O, units, n, coef, fMain, dMain, fFull, dFull, fB, fA, dB, dA,
      pureAx, X, Xfull, engineX, fullOk, mainDiff, reac, finalM, scale, scaleName, sym });
    if (!('uniEI' in out)) out.uniEI = uniEI;
    if (!('uniEA' in out)) out.uniEA = uniEA;
    out.prop = prop;
    out.nI = EI => EI / scale;
    out.nA = EA => EA / scale;
    return out;
  }

  /* ---------- opciones ---------- */
  function applyOption(opts, val) {
    if (val.indexOf('red=') === 0) {
      const key = val.slice(4);
      opts.red = (opts.red || []).slice();
      const i = opts.red.indexOf(key);
      if (i >= 0) opts.red.splice(i, 1); else opts.red.push(key);
      return opts;
    }
    if (val === 'redauto') { delete opts.red; return opts; }
    const p = val.split(':');
    if (p[0] === 's') { opts.sides = opts.sides || {}; opts.sides[p[1]] = p[2]; }
    else if (p[0] === 'sall') { opts.sides = {}; opts.allSide = p[1]; }
    return opts;
  }

  /* ---------- presentación común ---------- */
  const snap = (m, r, o) => withModel(m, () => ARM.render.snapshot(m, r, Object.assign({ w: 680, h: 320, reactions: true }, o || {})));
  const sval = (c, v) => (c.scale !== 1 ? F.sig(v * c.scale, 6) : F.sig(v, 6));
  const pre = c => (c.scaleName ? c.scaleName + '·' : '');

  function chipsHtml(c, opts) {
    const on = new Set(opts.red || []);
    const group = (title, list) => !list.length ? '' : `<div class="selgrp"><span>${title}</span><div class="chips">${list.map(k => `<button data-ropt="red=${k.key}" class="${on.has(k.key) ? 'on' : ''}" title="${k.desc}">${k.html}</button>`).join('')}</div></div>`;
    return `<div class="rctl ctlbar selbar"><span>Redundantes:</span><div class="selcol">` +
      group('Reacciones', c.cands.filter(k => k.kind === 'R')) +
      group('Momentos internos (rótula)', c.cands.filter(k => k.kind === 'H')) +
      group('Fuerzas en barras (corte)', c.cands.filter(k => k.kind === 'B')) +
      `</div><em>Marca ${c.i} (llevas ${c.reds.length}). <button class="linkbtn" data-ropt="redauto">Elección automática</button></em></div>`;
  }

  /* ---------- sistema primario y sistemas secundarios (figura de superposición) ---------- */
  const svgSub = (base, s) => `${base}<tspan baseline-shift="sub" font-size="70%">${s}</tspan>`;
  /** Marca en el punto de la redundante, con el desplazamiento que tiene en ese sistema. */
  function noteAt(model, rd, sysRes, text, withLine) {
    if (rd.kind === 'B') {
      const b = model.members.find(m => m.id === rd.member);
      const a = model.nodes.find(n => n.id === b.n1), e = model.nodes.find(n => n.id === b.n2);
      return { x: (a.x + e.x) / 2, y: (a.y + e.y) / 2, text, line: withLine ? [a.x, a.y, e.x, e.y] : null };
    }
    const n = model.nodes.find(q => q.id === rd.node);
    let du = null;
    if (rd.kind === 'R' && rd.comp !== 'z' && sysRes) { const d = sysRes.disp.get(rd.node); if (d) du = [d.dx, d.dy]; }
    return { x: n.x, y: n.y, text, du };
  }
  /** Marcas en el mismo punto: se juntan en una sola etiqueta ("Δ₁, Δ₂" o "Δ₁ = Δ₂ = 0"). */
  function stackNotes(list, eqZero) {
    const groups = new Map();
    list.forEach(n => {
      const k = Math.round(n.x * 1e3) + ':' + Math.round(n.y * 1e3);
      if (!groups.has(k)) groups.set(k, Object.assign({}, n, { texts: [] }));
      const g = groups.get(k);
      g.texts.push(n.text);
      if (n.du && !g.du) g.du = n.du;
      if (n.line && !g.line) g.line = n.line;
    });
    return Array.from(groups.values()).map(g => Object.assign(g, { text: eqZero ? g.texts.join(' = ') + ' = 0' : g.texts.join(', ') }));
  }
  /** Estructura real = sistema primario + Σ X_j · sistema secundario j, cada uno con su deformada. */
  function supGallery(model, res, pm, resP, units, reds, plain) {
    const mk = (m, r, notes) => withModel(m, () => ARM.render.snapshot(m, r, { w: 440, h: 300, diagram: 'def', reactions: false, notes: plain ? null : notes }));
    const cells = [];
    cells.push({ op: '', svg: mk(model, res, stackNotes(reds.map((rd, j) => noteAt(model, rd, null, svgSub('Δ', j + 1), false)), true)),
      cap: '<b>Estructura real</b> (hiperestática): en cada redundante el desplazamiento es cero.' });
    cells.push({ op: '=', svg: mk(pm, resP, stackNotes(reds.map((rd, j) => noteAt(model, rd, resP, svgSub('Δ', `${j + 1},O`), true)))),
      cap: '<b>Sistema primario</b>: estructura isostática (sin las redundantes) con las cargas reales.' });
    units.forEach((u, j) => cells.push({ op: '+', svg: mk(u.model, u.res, stackNotes(reds.map((rd, k) => noteAt(model, rd, u.res, svgSub('f', `${k + 1}${j + 1}`), true)))),
      cap: `<b>${plain ? reds[j].html : XS(j)} ×</b> sistema secundario ${u.num != null ? u.num : j + 1}: la misma estructura sin cargas, con ${reds[j].html} = 1.` }));
    return `<div class="supgrid">${cells.map(c => `<figure class="supcell">${c.op ? `<span class="supop">${c.op}</span>` : ''}${c.svg}<figcaption>${c.cap}</figcaption></figure>`).join('')}</div>` +
      `<p class="rnote">Deformadas exageradas, cada una con su propia escala.${plain ? '' : ' Δ<sub>j,O</sub>: desplazamiento del sistema primario en el punto y la dirección de la redundante j; f<sub>kj</sub>: desplazamiento en la redundante k del sistema secundario j.'}</p>`;
  }
  function supText(reds) {
    return '<ul class="rlist"><li><b>Sistema primario</b>: la estructura primaria (isostática, sin las redundantes) con las cargas reales. En el punto de cada redundante se desplaza Δ<sub>j,O</sub>.</li>' +
      `<li><b>Sistema${reds.length > 1 ? 's' : ''} secundario${reds.length > 1 ? 's' : ''}</b>: la misma estructura sin cargas, con solo ${reds.length > 1 ? 'una redundante igual a 1 en cada uno' : 'la redundante igual a 1'}. En el punto de la redundante k se desplaza f<sub>kj</sub>.</li></ul>` +
      `<p>La estructura real es el sistema primario más ${reds.length > 1 ? 'cada sistema secundario multiplicado por su redundante' : 'el sistema secundario multiplicado por la redundante'}. Como en la estructura real no hay ${niList(reds.map(r => r.disp))}, en cada redundante k: Δ<sub>k,O</sub> + Σ f<sub>kj</sub>·X<sub>j</sub> = 0.</p>`;
  }

  function redStep(c, opts, model, res, cls) {
    const title = 'Redundantes, sistema primario y sistemas secundarios';
    let h = `<p>La estructura es hiperestática de grado <b>${cls.i}</b>: tiene ${cls.i} ${cls.i === 1 ? 'fuerza' : 'fuerzas'} más de las que da el equilibrio. Se eligen ${cls.i === 1 ? 'una redundante' : cls.i + ' redundantes'} y se quitan; lo que queda es la <b>estructura primaria</b>, que debe ser estable e isostática.</p>`;
    h += chipsHtml(c, opts);
    if (!c.ok) return { title, html: h + `<div class="rwarn">${c.why}</div>` };
    h += '<ul class="rlist">' + c.reds.map((r, j) => `<li>${XS(j)} = ${r.html}: ${r.desc}.</li>`).join('') + '</ul>';
    h += supText(c.reds) + supGallery(model, res, c.pm, c.resP, c.units, c.reds);
    return { title, html: h };
  }

  function sideBar(opts) {
    const all = opts.allSide && !(opts.sides && Object.keys(opts.sides).length) ? opts.allSide : null;
    return `<div class="rctl ctlbar"><span>Origen de x:</span><div class="seg">` +
      `<button data-ropt="sall:L" class="${all === 'L' ? 'on' : ''}">Todas desde el nodo inicial</button>` +
      `<button data-ropt="sall:R" class="${all === 'R' ? 'on' : ''}">Todas desde el nodo final</button></div>` +
      '<em>Por defecto se mide desde el extremo con menos fuerzas; puedes cambiarlo en cada barra. Todos los sistemas usan el mismo origen.</em></div>';
  }
  function memberBlock(c, b, cut, controls) {
    const A = M.nodeLabel(b.n1), B = M.nodeLabel(b.n2), sd = c.side[b.id];
    const ctl = controls ? `<span class="rctl seg mini"><button data-ropt="s:${b.id}:L" class="${sd !== 'R' ? 'on' : ''}">Desde ${A}</button><button data-ropt="s:${b.id}:R" class="${sd === 'R' ? 'on' : ''}">Desde ${B}</button></span>` : '';
    return `<div class="mem-block"><div class="seg-head"><h3>Barra ${M.memberLabel(b.id)} <small>x desde ${cut.from}, L = ${F.qu('length', F.geom(b).L)}</small></h3>${ctl}</div>${cut.html}</div>`;
  }
  function jointsHtml(Jr, sym) {
    const rows = Array.from(Jr.force).map(([id, v]) => {
      const vv = fF(v), st = Math.abs(vv) < 1e-9 ? 'cero' : vv > 0 ? 'T' : 'C';
      return `<tr><td>${M.memberLabel(id)}</td><td>${n4(vv)}</td><td>${st}</td></tr>`;
    }).join('');
    return '<h3>Barras de fuerza cero</h3>' + Jr.zeroHtml + (Jr.reactHtml ? '<h3>Reacciones</h3>' + Jr.reactHtml : '') +
      '<h3>Equilibrio de los nudos</h3>' + Jr.html + (Jr.chk ? '<h3>Comprobación</h3>' + Jr.chk : '') +
      `<table class="rtbl"><thead><tr><th>Barra</th><th>${sym} (${fu()})</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  function engineTrussTable(c, s, sym) {
    const rows = s.model.members.filter(b => b.type === 'truss').map(b => {
      const mr = s.res.members.find(m => m.id === b.id);
      return `<tr><td>${M.memberLabel(b.id)}</td><td>${n4(fF(mr.ends.Ni))}</td></tr>`;
    }).join('');
    return rows ? `<p class="rnote">Barras de armadura (fuerza axial ${sym}, tracción +), del equilibrio de toda la estructura:</p><table class="rtbl"><thead><tr><th>Barra</th><th>${sym} (${fu()})</th></tr></thead><tbody>${rows}</tbody></table>` : '';
  }

  /** Estática de la primaria con las cargas y de cada redundante unitaria. */
  function staticsSteps(c, opts, cls) {
    const S = ARM.stepsSections.util;
    const steps = [];
    const clsP = c.primaryCls;
    if (c.kind === 'truss') {
      steps.push({ title: 'Sistema primario: fuerzas F<sub>O</sub> (método de los nudos)', html: `<figure class="rfig">${snap(c.pm, c.resP)}<figcaption>Sistema primario: estructura primaria con las cargas reales${c.reds.some(r => r.kind === 'B') ? ' (sin las barras cortadas)' : ''}.</figcaption></figure>` + withModel(c.pm, () => jointsHtml(c.O.joints, 'F<sub>O</sub>')) });
    } else {
      steps.push({ title: 'Sistema primario: reacciones', html: `<figure class="rfig">${snap(c.pm, c.resP)}<figcaption>Sistema primario: estructura primaria con las cargas reales.</figcaption></figure>` + withModel(c.pm, () => S.reactionsBlock(c.pm, c.resP, clsP).html) });
      let h = sideBar(opts) + S.CONV + '<p class="rnote">Momentos M<sub>O</sub>(x) del sistema primario. El mismo origen de x se usa en todos los sistemas, para poder multiplicar los momentos.</p>';
      withModel(c.pm, () => { c.frames.forEach(b => { h += memberBlock(c, b, c.O.cuts[b.id], true); }); h += engineTrussTable(c, c.O, 'F<sub>O</sub>'); });
      steps.push({ title: 'Sistema primario: momentos M<sub>O</sub>(x) (método de cortes)', html: h });
    }
    c.units.forEach((s, j) => {
      const rd = s.rd;
      const what = rd.kind === 'R' ? (rd.comp === 'z' ? 'par unitario en el apoyo' : 'fuerza unitaria en el apoyo, en el sentido positivo de la reacción')
        : rd.kind === 'H' ? 'par de momentos unitarios a ambos lados de la rótula (momento flector positivo)' : 'par de fuerzas unitarias en los extremos del corte (tracción)';
      let h = `<figure class="rfig">${snap(s.model, s.res)}<figcaption>Sistema secundario ${j + 1}: estructura primaria sin cargas, con ${XS(j)} = ${rd.html} = 1 (${what}).</figcaption></figure>`;
      h += withModel(s.model, () => {
        if (c.kind === 'truss') return jointsHtml(s.joints, `u<sub>${j + 1}</sub>`);
        let t = '<h3>Reacciones</h3>' + S.reactionsBlock(s.model, s.res, clsP).html + `<h3>Momentos m<sub>${j + 1}</sub>(x) por barra</h3>`;
        c.frames.forEach(b => { t += memberBlock(c, b, s.cuts[b.id], false); });
        return t + engineTrussTable(c, s, `u<sub>${j + 1}</sub>`);
      });
      steps.push({ title: `Sistema secundario ${j + 1}: ${XS(j)} = ${rd.html} = 1`, html: h });
    });
    return steps;
  }

  /** Tabla de integración de un coeficiente (barras rígidas). */
  function coefTable(c, a, b, nameA, nameB) {
    const Q = ARM.polyQ, k = c.coef(a, b);
    let rows = '';
    const div = m => (c.sym ? c.nI(m.EI) : m.EI);
    k.mem.forEach(m => {
      m.segs.forEach((sg, i) => {
        rows += `<tr><td>${i === 0 ? M.memberLabel(m.b.id) + F.secTag(m.b) + (c.sym && !c.uniEI ? ` <small>(${ARM.stiff.mult(c.nI(m.EI), 'EI')})</small>` : '') : ''}</td><td>${n3(sg.x0)} – ${n3(sg.x1)}</td><td>${Q.str(sg.A)}</td><td>${Q.str(sg.B)}</td><td>${n4(sg.IB)}</td>${c.uniEI ? '' : `<td>${F.sig(sg.IB / div(m), 6)}</td>`}</tr>`;
      });
    });
    const sumI = k.mem.reduce((s, m) => s + m.IB, 0);
    const foot = c.uniEI ? `<tr><td colspan="4"><b>Σ</b></td><td><b>${n4(sumI)}</b></td></tr>` : `<tr><td colspan="5"><b>Σ</b></td><td><b>${F.sig(c.sym ? k.B * c.scale : k.B, 6)}</b></td></tr>`;
    return `<div class="tblwrap"><table class="rtbl walk"><thead><tr><th>Barra</th><th>Tramo (${lu()})</th><th>${nameA}</th><th>${nameB}</th><th>∫ dx</th>${c.uniEI ? '' : `<th>${c.sym ? '÷ n' : '÷ EI'}</th>`}</tr></thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>` +
      (c.sym && !c.uniEI ? '<p class="rnote">n: múltiplo de EI de cada barra (EI<sub>barra</sub> = n·EI).</p>' : '');
  }

  /** Tabla de barras de armadura con todas las columnas (F_O, u_j y productos). */
  function trussTable(c) {
    const n = c.n, rows = c.trussRows;
    const prods = [];
    for (let j = 0; j < n; j++) prods.push({ a: 0, b: j + 1, h: `F<sub>O</sub>u<sub>${j + 1}</sub>L` });
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) prods.push({ a: i + 1, b: j + 1, h: `u<sub>${i + 1}</sub>u<sub>${j + 1}</sub>L` });
    const uni = c.uniEA, symT = c.sym && c.kind === 'truss';
    const dv = t => (symT ? c.nA(t.EA) : t.EA);
    const cell = (t, p) => { const v = t.f[p.a] * t.f[p.b] * t.L; return uni ? n4(v) : symT ? n4(v / dv(t)) : F.sig(v / t.EA, 5); };
    let body = rows.map(t => `<tr><td>${M.memberLabel(t.b.id)}${F.secTag(t.b)}${t.cut ? ' ✂' : ''}</td><td>${n3(t.L)}</td>${uni ? '' : `<td>${symT ? ARM.stiff.mult(dv(t), 'AE') : F.sig(t.EA, 5)}</td>`}<td>${n3(t.f[0])}</td>${t.f.slice(1).map(v => `<td>${n4(v)}</td>`).join('')}${prods.map(p => `<td>${cell(t, p)}</td>`).join('')}</tr>`).join('');
    const sums = prods.map(p => rows.reduce((s, t) => s + t.f[p.a] * t.f[p.b] * t.L / (uni ? 1 : dv(t)), 0));
    const lead = 3 + n + (uni ? 0 : 1);
    body += `<tr class="sum"><td colspan="${lead}"><b>Σ</b></td>${sums.map(v => `<td><b>${uni || symT ? n4(v) : F.sig(v, 5)}</b></td>`).join('')}</tr>`;
    const head = `<tr><th>Barra</th><th>L (${lu()})</th>${uni ? '' : `<th>${symT ? 'AE' : `AE (${fu()})`}</th>`}<th>F<sub>O</sub> (${fu()})</th>${Array.from({ length: n }, (_, j) => `<th>u<sub>${j + 1}</sub></th>`).join('')}${prods.map(p => `<th>${p.h}${uni ? '' : symT ? '/n' : '/AE'}</th>`).join('')}</tr>`;
    const note = c.trussRows.some(t => t.cut) ? '<p class="rnote">✂ Barra cortada: en el sistema primario no existe (F<sub>O</sub> = 0); en su propio sistema secundario lleva u = 1, lo que suma su alargamiento L/AE a la flexibilidad.</p>' : '';
    return `<div class="tblwrap"><table class="rtbl">${'<thead>' + head + '</thead>'}<tbody>${body}</tbody></table></div>${note}`;
  }

  function coefLine(c, name, v, parts) {
    if (c.scaleName) return F.eqLine('', `${c.scaleName}·${name} = ${parts} = ${sval(c, v)}`, '');
    return F.eqLine('', `${name} = ${parts} = ${F.sig(v, 6)}`, '');
  }

  function axialNote(c) {
    let h = '';
    if (c.kind !== 'truss' && c.pureAx.some(Boolean)) h += `<p class="rnote">${c.reds.filter((r, j) => c.pureAx[j]).map(r => r.html).join(', ')} solo produce fuerza axial; para esa redundante se incluye la deformación axial Σ ∫ N·n/(EA) dx.</p>`;
    else if (c.kind !== 'truss') h += '<p class="rnote">Se desprecia la deformación axial de las barras rígidas, como en el cálculo manual.</p>';
    return h;
  }

  function checkHtml(c) {
    const names = c.reds.map((r, j) => `${XS(j)} = ${n4(c.engineX[j])}`).join(', ');
    if (c.mainDiff <= 1e-6) return '<p class="rnote">Las redundantes coinciden con el análisis por rigidez matricial.</p>';
    if (c.fullOk) return `<p class="rnote">El análisis por rigidez matricial incluye la deformación axial y da ${names} (diferencia de ${F.num(c.mainDiff * 100, 2)} %). Con la deformación axial incluida, este método da exactamente lo mismo.</p>`;
    return `<p class="rwarn">Diferencia con el análisis matricial: ${names}.</p>`;
  }

  /** "a + (X₁)(b) + (X₂)(c)" con los valores numéricos de la superposición. */
  function supNums(c, vals, base) {
    return [base(vals[0])].concat(c.X.map((x, j) => `(${n4(x)})(${n4(vals[j + 1])})`)).join(' + ');
  }
  function reacDir(r) {
    if (Math.abs(r.fin) < 1e-9) return '';
    return r.u.kind === 'M' ? (r.fin >= 0 ? '↺' : '↻') : r.u.d[0] === 1 ? (r.fin >= 0 ? '→' : '←') : r.u.d[1] === 1 ? (r.fin >= 0 ? '↑' : '↓') : (r.fin >= 0 ? '(como se supuso)' : '(contrario al supuesto)');
  }
  const tcOf = v => (Math.abs(v) < 1e-9 ? '—' : v > 0 ? 'T' : 'C');
  const tcWord = v => (Math.abs(v) < 1e-9 ? '(barra de fuerza nula)' : v > 0 ? '(T)' : '(C)');
  const trussFinal = (c, t) => t.f[0] + c.X.reduce((a, x, j) => a + x * t.f[j + 1], 0);

  function finalSteps(c, model, res) {
    const Q = ARM.polyQ;
    const steps = [];
    const xs = c.X.map((x, j) => `${XS(j)} = ${n4(x)}`).join(', ');
    const sumSym = (o, s) => `${o} + ${c.reds.map((r, j) => `${XS(j)}·${s}<sub>${j + 1}</sub>`).join(' + ')}`;

    // reacciones: una línea por reacción con la suma escrita
    let h = `<p>Cada reacción es la del sistema primario más cada redundante por la reacción de su sistema secundario, con ${xs}:</p>` +
      F.eqLine('', `<i>R</i> = ${sumSym('<i>R</i><sub>O</sub>', '<i>R</i>')}`, '');
    c.reac.forEach(r => {
      const unit = r.u.kind === 'M' ? mu() : fu();
      h += F.eqLine('', `${r.u.html} = ${supNums(c, r.vals, n3)} = <b>${n3(r.fin)} ${unit}</b> ${reacDir(r)}${r.red >= 0 ? ` <small>(= ${XS(r.red)})</small>` : ''}`, '');
    });
    const maxR = Math.max(1e-9, ...c.reac.map(r => Math.abs(r.eng)));
    const dR = Math.max(...c.reac.map(r => Math.abs(r.fin - r.eng))) / maxR;
    h += dR <= 1e-6 ? '<p class="rnote">Coinciden con las reacciones del análisis matricial.</p>' : `<p class="rnote">Diferencia máxima con el análisis matricial (que incluye la deformación axial): ${F.num(dR * 100, 2)} %.</p>`;
    steps.push({ title: 'Reacciones finales (superposición)', html: h });

    // barras de armadura: una línea por barra
    const trussLines = () => {
      let t = `<p>La fuerza en cada barra es la del sistema primario más cada redundante por la fuerza de su sistema secundario:</p>` +
        F.eqLine('', `<i>F</i> = ${sumSym('<i>F</i><sub>O</sub>', '<i>u</i>')}`, '');
      c.trussRows.forEach(tr => {
        const v = trussFinal(c, tr);
        t += F.eqLine('', `<i>F</i><sub>${M.memberLabel(tr.b.id)}</sub> = ${supNums(c, tr.f, n3)} = <b>${n3(v)} ${fu()}</b> ${tcWord(v)}`, '');
      });
      return t;
    };
    if (c.kind === 'truss') {
      let hm = trussLines();
      hm += `<figure class="rfig">${ARM.render.snapshot(model, res, { w: 680, h: 320, diagram: 'N', loads: false })}<figcaption>Fuerzas axiales finales (T tracción, C compresión).</figcaption></figure>`;
      steps.push({ title: 'Fuerzas finales en las barras', html: hm });
    } else {
      let hm = `<p>M(x) = M<sub>O</sub>(x) + ${c.reds.map((r, j) => `${XS(j)}·m<sub>${j + 1}</sub>(x)`).join(' + ')} en cada tramo:</p>`;
      c.finalM.forEach(fm => {
        hm += `<div class="mem-block"><h3>Barra ${M.memberLabel(fm.b.id)} <small>x desde ${fm.from}</small></h3><table class="rtbl walk"><thead><tr><th>Tramo (${lu()})</th><th>M(x) (${mu()})</th><th>M inicio</th><th>M fin</th></tr></thead><tbody>` +
          fm.segs.map(sg => `<tr><td>${n3(sg.x0)} – ${n3(sg.x1)}</td><td>${Q.str(sg.M)}</td><td>${n3(Q.val(sg.M, sg.x0))}</td><td>${n3(Q.val(sg.M, sg.x1))}</td></tr>`).join('') + '</tbody></table></div>';
      });
      hm += `<figure class="rfig">${ARM.render.snapshot(model, res, { w: 680, h: 320, diagram: 'M', loads: false })}<figcaption>Momento flector final (lado de compresión)${c.mainDiff > 1e-6 ? ', del análisis matricial (incluye la deformación axial)' : ''}.</figcaption></figure>`;
      steps.push({ title: 'Momentos finales', html: hm });
      if (c.trussRows.length) steps.push({ title: 'Fuerzas finales en las barras de armadura', html: trussLines() });
    }

    // resumen
    let hs = `<h3>Reacciones</h3><div class="tblwrap"><table class="rtbl"><thead><tr><th>Reacción</th><th>Valor</th><th>Sentido</th></tr></thead><tbody>` +
      c.reac.map(r => `<tr><td>${r.u.html}</td><td><b>${n3(r.fin)}</b> ${r.u.kind === 'M' ? mu() : fu()}</td><td>${reacDir(r) || '—'}</td></tr>`).join('') + '</tbody></table></div>';
    if (c.trussRows.length) {
      hs += `<h3>Fuerzas en las barras${c.kind === 'truss' ? '' : ' de armadura'}</h3><div class="tblwrap"><table class="rtbl"><thead><tr><th>Barra</th><th>F (${fu()})</th><th>Estado</th></tr></thead><tbody>` +
        c.trussRows.map(tr => { const v = trussFinal(c, tr); return `<tr><td>${M.memberLabel(tr.b.id)}</td><td><b>${n3(v)}</b></td><td>${Math.abs(v) < 1e-9 ? 'fuerza nula' : v > 0 ? 'T (tracción)' : 'C (compresión)'}</td></tr>`; }).join('') + '</tbody></table></div>';
    }
    if (c.finalM.length) {
      hs += `<h3>Momentos en los extremos de las barras</h3><div class="tblwrap"><table class="rtbl"><thead><tr><th>Barra</th><th>Extremo</th><th>M (${mu()})</th><th>Extremo</th><th>M (${mu()})</th></tr></thead><tbody>` +
        c.finalM.map(fm => {
          const b = fm.b, segs = fm.segs.slice().sort((p, q) => p.x0 - q.x0), s0 = segs[0], s1 = segs[segs.length - 1];
          const other = fm.from === M.nodeLabel(b.n1) ? M.nodeLabel(b.n2) : M.nodeLabel(b.n1);
          return `<tr><td>${M.memberLabel(b.id)}</td><td>${fm.from}</td><td><b>${n3(Q.val(s0.M, s0.x0))}</b></td><td>${other}</td><td><b>${n3(Q.val(s1.M, s1.x1))}</b></td></tr>`;
        }).join('') + '</tbody></table></div><p class="rnote">Momentos con la convención de cortes de cada barra (x desde el primer extremo).</p>';
    }
    if (c.trussRows.length) {
      const dT = Math.max(0, ...c.trussRows.map(tr => { const mr = res.members.find(m => m.id === tr.b.id); return mr ? Math.abs(trussFinal(c, tr) - fF(mr.ends.Ni)) : 0; }));
      const maxT = Math.max(1e-9, ...res.members.map(m => Math.abs(fF(m.ends.Ni))));
      hs += dT / maxT <= 1e-6 ? '<p class="rnote">Las fuerzas en las barras coinciden con el análisis matricial.</p>' : `<p class="rnote">Diferencia máxima con el análisis matricial en las fuerzas de barra: ${F.num(dT / maxT * 100, 2)} %.</p>`;
    }
    steps.push({ title: 'Resumen', html: hs });
    return steps;
  }

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (!res.ok || cls.status === 'inestable' || cls.status === 'geom') return 'La estructura es inestable o tiene datos por revisar.';
    if (cls.status !== 'hiper') return 'Solo hiperestáticas.';
    if (cls.i > MAXR) return `Tiene ${cls.i} redundantes; el desarrollo paso a paso admite hasta ${MAXR}.`;
    if (cls.type === 'armadura' && model.memberLoads.length) return 'En armaduras las cargas deben estar en los nudos.';
    return null;
  }

  function solutionHtml(c) {
    const s = c.X.map((x, j) => {
      const r = c.reds[j];
      let dir = '';
      if (r.kind === 'R') dir = r.comp === 'z' ? (x >= 0 ? '↺' : '↻') : r.comp === 'x' ? (x >= 0 ? '→' : '←') : r.comp === 'y' ? (x >= 0 ? '↑' : '↓') : '';
      else if (r.kind === 'B') dir = Math.abs(x) < 1e-9 ? '' : x > 0 ? '(T)' : '(C)';
      const unit = r.kind === 'R' ? (r.comp === 'z' ? mu() : fu()) : r.kind === 'H' ? mu() : fu();
      return `⇒ <b>${XS(j)} = ${r.html} = ${n3(x)} ${unit}</b> ${dir}`;
    }).join('<br>');
    return `<div class="eqres">${s}</div>`;
  }

  /* ======================= método de las fuerzas ======================= */
  function fzBuild(model, res, cls, opts = {}) {
    const c = compute(model, res, cls, opts);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }, redStep(c, opts, model, res, cls)];
    if (!c.ok) return { steps, figure: { reactions: false }, debug: { c } };
    staticsSteps(c, opts, cls).forEach(s => steps.push(s));
    const n = c.n, Mn = j => `m<sub>${j + 1}</sub>(x)`;
    if (c.kind === 'truss') {
      steps.push({ title: 'Desplazamientos y flexibilidades por trabajo virtual', html:
        `<p>Con cada sistema secundario como sistema virtual: ${DS(0).replace('1', 'j')} = Σ F<sub>O</sub>·u<sub>j</sub>·L/(AE) y ${FS(0, 0).replace('11', 'ij')} = Σ u<sub>i</sub>·u<sub>j</sub>·L/(AE).</p>` + trussTable(c) +
        Array.from({ length: n }, (_, j) => coefLine(c, DS(j), c.dMain[j], `Σ F<sub>O</sub>u<sub>${j + 1}</sub>L${c.scaleName ? (c.sym && !c.uniEA ? '/n' : '') : '/AE'}`)).join('') +
        (() => { let t = ''; for (let i = 0; i < n; i++) for (let j = i; j < n; j++) t += coefLine(c, FS(i, j), c.fMain[i][j], `Σ u<sub>${i + 1}</sub>u<sub>${j + 1}</sub>L${c.scaleName ? (c.sym && !c.uniEA ? '/n' : '') : '/AE'}`); return t; })() +
        (n > 1 ? '<p class="rnote">Por la ley de Maxwell, f<sub>ij</sub> = f<sub>ji</sub>.</p>' : '') });
    } else {
      let h = `<p>Cada ${DS(0).replace('1', 'j')} es el desplazamiento del sistema primario en el punto y la dirección de la redundante ${XS(0).replace('1', 'j')}. Se calcula por trabajo virtual, con el sistema secundario j como sistema virtual:</p>` +
        F.eqLine('', `${DS(0).replace('1', 'j')} = Σ ∫ M<sub>O</sub>·m<sub>j</sub> / (EI) dx`, '') + axialNote(c);
      for (let j = 0; j < n; j++) {
        const k = c.coef(0, j + 1);
        h += `<h3>${DS(j)}: ${c.reds[j].disp}</h3>` + coefTable(c, 0, j + 1, `M<sub>O</sub>(x)`, Mn(j)) +
          coefLine(c, DS(j), c.dMain[j], c.scaleName ? `Σ ${c.sym && !c.uniEI ? '(1/n)' : ''}∫ M<sub>O</sub>m<sub>${j + 1}</sub> dx${c.pureAx[j] ? ' + EI·Σ∫N<sub>O</sub>n/(EA)' : ''}` : 'Σ (1/EI) ∫ M<sub>O</sub>m dx' + (k.T ? ' + Σ F u L/AE' : ''));
      }
      steps.push({ title: 'Desplazamientos del sistema primario', html: h });
      let hf = `<p>${FS(0, 0).replace('11', 'ij')} es el desplazamiento en la redundante ${XS(0).replace('1', 'i')} producido por ${XS(0).replace('1', 'j')} = 1:</p>` +
        F.eqLine('', `${FS(0, 0).replace('11', 'ij')} = Σ ∫ m<sub>i</sub>·m<sub>j</sub> / (EI) dx`, '') + (n > 1 ? '<p class="rnote">Por la ley de Maxwell, f<sub>ij</sub> = f<sub>ji</sub>; basta calcular i ≤ j.</p>' : '');
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        hf += `<h3>${FS(i, j)}</h3>` + coefTable(c, i + 1, j + 1, Mn(i), Mn(j)) +
          coefLine(c, FS(i, j), c.fMain[i][j], c.scaleName ? `Σ ${c.sym && !c.uniEI ? '(1/n)' : ''}∫ m<sub>${i + 1}</sub>m<sub>${j + 1}</sub> dx` : 'Σ (1/EI) ∫ m m dx');
      }
      steps.push({ title: 'Coeficientes de flexibilidad', html: hf });
    }
    // compatibilidad
    let hc = `<p>En la estructura real no hay ${niList(c.reds.map(r => r.disp))}. La suma de los desplazamientos del sistema primario y de los sistemas secundarios (multiplicados por sus redundantes) debe ser cero:</p>`;
    const sc = c.scale;
    for (let i = 0; i < n; i++) {
      const sym = DS(i) + c.reds.map((r, j) => ` + ${FS(i, j)}${XS(j)}`).join('') + ' = 0';
      const terms = [{ sign: Math.sign(c.dMain[i]), txt: F.sig(Math.abs(c.dMain[i] * sc), 6) }].concat(c.reds.map((r, j) => ({ sign: Math.sign(c.fMain[i][j]), txt: F.sig(Math.abs(c.fMain[i][j] * sc), 6) + XS(j) })));
      hc += F.eqLine(`(${i + 1})`, sym, '') + F.eqLine('', F.join(terms) + ' = 0', c.scaleName ? `(× ${c.scaleName})` : '');
    }
    hc += n > 1 ? '<p class="rnote">Resolviendo el sistema de ecuaciones:</p>' : '';
    hc += solutionHtml(c) + axialNote(c) + checkHtml(c);
    steps.push({ title: n > 1 ? 'Ecuaciones de compatibilidad' : 'Ecuación de compatibilidad', html: hc });
    finalSteps(c, model, res).forEach(s => steps.push(s));
    return { steps, figure: { reactions: false }, debug: debugOf(c) };
  }

  /* ======================= método de flexibilidades ======================= */
  function flBuild(model, res, cls, opts = {}) {
    const c = compute(model, res, cls, opts);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }, redStep(c, opts, model, res, cls)];
    if (!c.ok) return { steps, figure: { reactions: false }, debug: { c } };
    staticsSteps(c, opts, cls).forEach(s => steps.push(s));
    const n = c.n, Q = ARM.polyQ, pf = pre(c);
    if (c.kind === 'truss') {
      steps.push({ title: 'Tabla de fuerzas y productos', html: '<p>Para cada barra: fuerza del sistema primario (F<sub>O</sub>), fuerzas de cada sistema secundario (u<sub>j</sub>) y los productos que forman los coeficientes:</p>' + trussTable(c) });
    } else {
      let h = '<p>Momentos de cada sistema en cada tramo (mismo origen de x):</p>';
      c.frames.forEach(b => {
        const cuts = c.sys.map(s => s.cuts[b.id]), Lm = cuts[0].Lm, sd = c.side[b.id];
        const S = ARM.stepsSections.util;
        const bp = S.breakpoints([].concat(...cuts.map(k => k.items)), Lm);
        let rows = [];
        for (let i = 0; i < bp.length - 1; i++) {
          const ts = cuts.map(k => S.tramo(k.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? k.initR : k.initL));
          rows.push(`<tr><td>${n3(ts[0].x0)} – ${n3(ts[0].x1)}</td>${ts.map(t => `<td>${Q.str(t.e.M)}</td>`).join('')}</tr>`);
        }
        if (sd === 'R') rows.reverse();
        h += `<div class="mem-block"><h3>Barra ${M.memberLabel(b.id)} <small>x desde ${cuts[0].from}${c.uniEI ? '' : c.sym ? ` · ${ARM.stiff.mult(c.nI(c.prop(b).EI), 'EI')}` : ` · EI = ${F.sig(c.prop(b).EI, 6)}`}</small></h3><div class="tblwrap"><table class="rtbl walk"><thead><tr><th>Tramo (${lu()})</th><th>M<sub>O</sub></th>${c.reds.map((r, j) => `<th>m<sub>${j + 1}</sub></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
      });
      steps.push({ title: 'Momentos por tramo', html: h });
      // coeficientes por barra
      const cols = [];
      for (let j = 0; j < n; j++) cols.push({ a: 0, b: j + 1, h: `∫M<sub>O</sub>m<sub>${j + 1}</sub>` });
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) cols.push({ a: i + 1, b: j + 1, h: `∫m<sub>${i + 1}</sub>m<sub>${j + 1}</sub>` });
      const dvI = EI => (c.sym ? c.nI(EI) : EI);
      const rows = c.frames.map(b => `<tr><td>${M.memberLabel(b.id)}</td>${c.uniEI ? '' : `<td>${c.sym ? ARM.stiff.mult(c.nI(c.prop(b).EI), 'EI') : F.sig(c.prop(b).EI, 5)}</td>`}${cols.map(col => { const m = c.coef(col.a, col.b).mem.find(q => q.b.id === b.id); return `<td>${c.uniEI ? n4(m.IB) : F.sig(m.IB / dvI(m.EI), 5)}</td>`; }).join('')}</tr>`).join('');
      const sums = cols.map(col => { const k = c.coef(col.a, col.b); return c.uniEI ? k.mem.reduce((s, m) => s + m.IB, 0) : c.sym ? k.B * c.scale : k.B; });
      const trussNote = c.trussAll.length ? '<p class="rnote">Las barras de armadura suman además Σ F·u·L/AE (tabla siguiente).</p>' + trussTable(c) : '';
      const how = c.uniEI ? ' (EI constante: las sumas quedan multiplicadas por EI)' : c.sym ? ' divididas entre su múltiplo n de EI (las sumas quedan multiplicadas por EI)' : ' divididas entre su EI';
      steps.push({ title: 'Coeficientes por integración', html: `<p>Integrales de los productos en cada barra${how}:</p>` +
        `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Barra</th>${c.uniEI ? '' : '<th>EI</th>'}${cols.map(col => `<th>${col.h}${c.uniEI ? '' : c.sym ? '/n' : '/EI'}</th>`).join('')}</tr></thead><tbody>${rows}` +
        `<tr class="sum"><td colspan="${c.uniEI ? 1 : 2}"><b>Σ</b></td>${sums.map(v => `<td><b>${c.uniEI ? n4(v) : F.sig(v, 5)}</b></td>`).join('')}</tr></tbody></table></div>` + trussNote + axialNote(c) });
    }
    // matrices
    const sc = c.scale;
    const lab = Array.from({ length: n }, (_, j) => XS(j));
    const fRows = c.fMain.map(r => r.map(v => F.sig(v * sc, 6)));
    const dRows = c.dMain.map(v => [F.sig(v * sc, 6)]);
    let hm = `<p>Con los coeficientes se forman la matriz de flexibilidad [f] (simétrica por la ley de Maxwell) y el vector {Δ<sub>O</sub>} de desplazamientos del sistema primario${c.scaleName ? `, ambos multiplicados por ${c.scaleName}` : ''}:</p>`;
    hm += `<div class="matrow">${F.matBlock(pf + '[f]', fRows, { top: lab })}${F.matBlock(pf + '{Δ<sub>O</sub>}', dRows)}</div>`;
    hm += '<p>Compatibilidad (el desplazamiento real en cada redundante es cero):</p>' + F.eqLine('', '{Δ<sub>O</sub>} + [f]{X} = {0}  ⇒  [f]{X} = −{Δ<sub>O</sub>}', '');
    steps.push({ title: 'Matriz de flexibilidad', html: hm });
    const inv = inverse(c.fMain.map(r => r.map(v => v * sc)));
    let hs = '';
    if (inv) hs += `<div class="matrow">${F.matBlock(`(${pf}[f])<sup>−1</sup>`, inv.map(r => r.map(v => F.sig(v, 6))))}</div>`;
    hs += F.eqLine('', `{X} = −(${pf}[f])<sup>−1</sup>·${pf}{Δ<sub>O</sub>}`, '');
    hs += `<div class="matrow">${F.matBlock('{X}', c.X.map(v => [n4(v)]), { right: c.reds.map(r => r.html) })}</div>`;
    hs += solutionHtml(c) + checkHtml(c);
    steps.push({ title: 'Solución', html: hs });
    // superposición matricial
    const Rrows = c.reac.map(r => [n3(r.vals[0])]), RX = c.reac.map(r => r.vals.slice(1).map(v => n4(v)));
    let hr = '<p>Las reacciones se obtienen en forma matricial: {R} = {R<sub>O</sub>} + [R<sub>X</sub>]{X}, donde {R<sub>O</sub>} son las reacciones del sistema primario y cada columna de [R<sub>X</sub>], las de un sistema secundario.</p>';
    hr += `<div class="matwrap"><span class="mname">{R} =</span>${F.matrix(c.reac.map(r => [n3(r.fin)]), { right: c.reac.map(r => r.u.html) })}<span class="mname">=</span>${F.matrix(Rrows)}<span class="mname">+</span>${F.matrix(RX, { top: lab })}${F.matrix(c.X.map(v => [n4(v)]))}</div>`;
    steps.push({ title: 'Reacciones en forma matricial', html: hr });
    finalSteps(c, model, res).forEach(s => steps.push(s));
    return { steps, figure: { reactions: false }, debug: debugOf(c) };
  }

  function debugOf(c) {
    return { c, ok: c.ok, X: c.X, Xfull: c.Xfull, engineX: c.engineX, fullOk: c.fullOk, mainDiff: c.mainDiff,
      reacOk: c.reac.every(r => Math.abs(r.fin - r.eng) <= 1e-6 * Math.max(1, ...c.reac.map(q => Math.abs(q.eng))) + (c.mainDiff > 1e-6 ? 1e9 : 0)) };
  }

  const util = { withModel, kindOf, candidates, ordered, autoSelect, buildPrimary, primaryOf, unitModel, defaultSide, solveLinear, compute, chipsHtml, memberBlock, sideBar, snap, supGallery, supText };
  ARM.stepsForces = { check, build: fzBuild, applyOption, util };
  ARM.stepsFlex = { check, build: flBuild, applyOption };
})(window.ARM = window.ARM || {});
