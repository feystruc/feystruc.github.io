/* Armazón — método de los desplazamientos con barras axialmente rígidas.
   Tres presentaciones del mismo planteamiento:
   · Pendiente-deflexión (vigas y pórticos, con y sin ladeo):
       M_nf = (2EI/L)(2θn + θf − 3ψ) + FEM_nf;  M_nf = (3EI/L)(θn − ψ) + FEM_nf − FEM_fn/2 si el extremo lejano es articulado.
       Equilibrio de nudos ΣM = M_ext y, por cada ladeo, Σ(M_ij + M_ji)·ψ_ij + Σ P·δ = 0 (trabajo virtual).
   · Rigidez directa (vigas): sistema primario restringido + desplazamientos unitarios → {R_O} + [K]{D} = {0}.
   · Restricciones cinemáticas (pórticos): coordenadas independientes por barras inextensibles, [K] = [A]ᵀ[k][A].
   Convención (Kassimali cap. 15): momentos de extremo, giros y rotaciones de cuerda positivos antihorarios. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const SUP = () => ARM.solver.SUPPORTS;
  const n3 = v => F.num(v, 3), n4 = v => F.num(v, 4);
  const fF = v => U.fromSI('force', v), fM = v => U.fromSI('moment', v), fL = v => U.fromSI('length', v);
  const lu = () => U.u('length'), fu = () => U.u('force'), mu = () => U.u('moment');
  const SUBS = '₀₁₂₃₄₅₆₇₈₉', sub = k => String(k).replace(/\d/g, d => SUBS[d]);
  const MAXD = 12;
  const svgSub = (base, s) => `${base}<tspan baseline-shift="sub" font-size="70%">${s}</tspan>`;

  function solveLinear(A, b) {
    const n = b.length, a = A.map((r, i) => Array.from(r).concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (!(Math.abs(a[p][c]) > 1e-12)) return null;
      [a[c], a[p]] = [a[p], a[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
    }
    return a.map((r, i) => r[n] / r[i]);
  }

  /* ======================= núcleo ======================= */
  function core(model, res) {
    const mat = model.material;
    if (model.members.some(b => b.type === 'truss')) return { fail: 'Solo para vigas y pórticos (sin barras de armadura).' };
    const used = F.usedNodes(model);
    const node = id => model.nodes.find(n => n.id === id);
    const mAt = id => model.members.filter(b => b.n1 === id || b.n2 === id);
    const supAt = id => model.supports.find(s => s.node === id && SUP()[s.type]);
    const lab = id => M.nodeLabel(id);
    const EIof = b => (b.E > 0 ? b.E : mat.E) * (b.I > 0 ? b.I : mat.I);
    const efac = U.toSI('force', 1) * U.toSI('length', 1) ** 2;
    const geo = b => { const a = node(b.n1), c = node(b.n2), L = Math.hypot(c.x - a.x, c.y - a.y); return { a, b: c, L, c: (c.x - a.x) / L, s: (c.y - a.y) / L }; };

    /* --- voladizos isostáticos (cadenas que terminan en un extremo libre) --- */
    const removedM = new Set(), removedN = new Set(), chains = [];
    model.nodes.forEach(n => {
      if (!used.has(n.id) || supAt(n.id) || mAt(n.id).length !== 1 || removedN.has(n.id)) return;
      const ch = { members: [], nodes: [], attach: null };
      let cur = n.id, prev = null, ok = true;
      for (let guard = 0; guard < 200; guard++) {
        const ms = mAt(cur).filter(b => b !== prev);
        if (ms.length !== 1) { ok = false; break; }
        const b = ms[0], o = b.n1 === cur ? b.n2 : b.n1;
        if (b.rel[b.n1 === o ? 0 : 1]) { ok = false; break; }
        ch.members.push(b); ch.nodes.push(cur);
        if (supAt(o) || mAt(o).length !== 2) { ch.attach = o; break; }
        const nb = mAt(o).find(x => x !== b);
        if (nb.rel[nb.n1 === o ? 0 : 1]) { ok = false; break; }
        prev = b; cur = o;
      }
      if (ok && ch.attach != null) { chains.push(ch); ch.members.forEach(b => removedM.add(b.id)); ch.nodes.forEach(id => removedN.add(id)); }
    });
    // fuerza y momento que cada voladizo transmite a su nudo de apoyo (unidades de pantalla)
    const loads = F.knownLoads(model);
    chains.forEach(ch => {
      const A = node(ch.attach), mset = new Set(ch.members.map(b => b.id)), nset = new Set(ch.nodes);
      let Fx = 0, Fy = 0, C = 0;
      const terms = [], list = [];
      loads.forEach(l => {
        const inside = l.member != null ? mset.has(l.member) : nset.has(l.node);
        if (!inside) return;
        list.push(l.desc);
        if (l.kind === 'M') { C += fM(l.M); terms.push({ sign: Math.sign(l.M), txt: n3(Math.abs(fM(l.M))) }); return; }
        const fx = fF(l.F[0]), fy = fF(l.F[1]), dx = fL(l.p[0] - A.x), dy = fL(l.p[1] - A.y);
        Fx += fx; Fy += fy; C += dx * fy - dy * fx;
        if (Math.abs(fy) > 1e-12 && Math.abs(dx) > 1e-9) terms.push({ sign: Math.sign(fy * dx), txt: `${n3(Math.abs(fy))}(${n3(Math.abs(dx))})` });
        if (Math.abs(fx) > 1e-12 && Math.abs(dy) > 1e-9) terms.push({ sign: Math.sign(-fx * dy), txt: `${n3(Math.abs(fx))}(${n3(Math.abs(dy))})` });
      });
      Object.assign(ch, { Fx, Fy, C, terms, list, name: ch.members.map(b => M.memberLabel(b.id)).join(', ') });
    });

    /* --- barras activas; tramos colineales sin apoyo se fusionan en una sola barra --- */
    const act = model.members.filter(b => !removedM.has(b.id));
    const actAt = id => act.filter(b => b.n1 === id || b.n2 === id);
    const mergeable = id => {
      if (supAt(id) || chains.some(c => c.attach === id)) return false;
      const ms = actAt(id);
      if (ms.length !== 2) return false;
      const [a, b] = ms;
      if (a.rel[a.n1 === id ? 0 : 1] || b.rel[b.n1 === id ? 0 : 1]) return false;
      if (Math.abs(EIof(a) - EIof(b)) > 1e-9 * EIof(a)) return false;
      const P = node(id), oa = node(a.n1 === id ? a.n2 : a.n1), ob = node(b.n1 === id ? b.n2 : b.n1);
      const ua = [oa.x - P.x, oa.y - P.y], ub = [ob.x - P.x, ob.y - P.y];
      const dot = (ua[0] * ub[0] + ua[1] * ub[1]) / (Math.hypot(...ua) * Math.hypot(...ub));
      return dot < -1 + 1e-9;
    };
    const seen = new Set(), elements = [];
    act.forEach(b0 => {
      if (seen.has(b0.id)) return;
      // extender hacia atrás desde b0.n1 y hacia adelante desde b0.n2
      let seq = [{ b: b0, fw: true }];
      seen.add(b0.id);
      let head = b0.n1, tail = b0.n2;
      for (let g = 0; g < 200 && mergeable(tail); g++) { const nb = actAt(tail).find(x => !seen.has(x.id)); if (!nb) break; seen.add(nb.id); const fw = nb.n1 === tail; seq.push({ b: nb, fw }); tail = fw ? nb.n2 : nb.n1; }
      for (let g = 0; g < 200 && mergeable(head); g++) { const nb = actAt(head).find(x => !seen.has(x.id)); if (!nb) break; seen.add(nb.id); const fw = nb.n2 === head; seq.unshift({ b: nb, fw }); head = fw ? nb.n1 : nb.n2; }
      const S = node(head), E = node(tail), Lsi = Math.hypot(E.x - S.x, E.y - S.y);
      const c = (E.x - S.x) / Lsi, s = (E.y - S.y) / Lsi;
      const first = seq[0], last = seq[seq.length - 1];
      const relS = first.b.rel[first.fw ? 0 : 1], relE = last.b.rel[last.fw ? 1 : 0];
      const inner = [];
      let off = 0;
      const pl = []; // cargas en ejes de la barra fusionada (componentes globales)
      seq.forEach((it, k) => {
        const b = it.b, g = geo(b), Lm = g.L;
        const pos = a => off + (it.fw ? a : Lm - a);
        model.memberLoads.filter(l => l.member === b.id).forEach(l => {
          const u = ARM.solver.dirVec(l.dir, g.c, g.s);
          if (l.kind === 'point') {
            const x = pos(Math.min(Math.max(l.a, 0), Lm));
            if (Math.abs(u[0]) > 1e-12) pl.push({ kind: 'point', dir: 'right', P: l.P * u[0], a: x });
            if (Math.abs(u[1]) > 1e-12) pl.push({ kind: 'point', dir: 'up', P: l.P * u[1], a: x });
          } else if (l.kind === 'moment') pl.push({ kind: 'moment', M: l.M, a: pos(Math.min(Math.max(l.a, 0), Lm)) });
          else {
            let xa = pos(Math.min(Math.max(l.a, 0), Lm)), xb = pos(Math.min(Math.max(l.b == null ? Lm : l.b, 0), Lm)), w1 = l.w1, w2 = l.w2;
            if (xb < xa) { [xa, xb] = [xb, xa]; [w1, w2] = [w2, w1]; }
            if (Math.abs(u[0]) > 1e-12) pl.push({ kind: 'dist', dir: 'right', w1: w1 * u[0], w2: w2 * u[0], a: xa, b: xb });
            if (Math.abs(u[1]) > 1e-12) pl.push({ kind: 'dist', dir: 'up', w1: w1 * u[1], w2: w2 * u[1], a: xa, b: xb });
          }
        });
        off += Lm;
        if (k < seq.length - 1) {
          const nid = it.fw ? b.n2 : b.n1;
          inner.push({ id: nid, x: off });
          model.nodalLoads.filter(l => l.node === nid).forEach(l => {
            if (l.Fx) pl.push({ kind: 'point', dir: 'right', P: l.Fx, a: off });
            if (l.Fy) pl.push({ kind: 'point', dir: 'up', P: l.Fy, a: off });
            if (l.M) pl.push({ kind: 'moment', M: l.M, a: off });
          });
        }
      });
      const items = ARM.solver.memberItems(pl, c, s, Lsi);
      const Qf = ARM.solver.fixedEndForces(items, Lsi);
      elements.push({ seq, members: seq.map(x => x.b), S: head, E: tail, inner, Lsi, L: fL(Lsi), c, s, EI: EIof(b0) / efac, rel: [!!relS, !!relE], items, Qf,
        FEM: [fM(Qf[2]), fM(Qf[5])], Qv: [fF(Qf[1]), fF(Qf[4])],
        name: lab(head) + lab(tail), label: (k => (k === 0 ? `M<sub>${lab(head)}${lab(tail)}</sub>` : `M<sub>${lab(tail)}${lab(head)}</sub>`)) });
    });
    if (!elements.length) return { fail: 'Toda la estructura es un voladizo isostático: no hay giros ni desplazamientos desconocidos.' };

    /* --- grados de libertad --- */
    const endNodes = Array.from(new Set(elements.flatMap(e => [e.S, e.E]))).sort((a, b) => model.nodes.findIndex(n => n.id === a) - model.nodes.findIndex(n => n.id === b));
    const rot = [];
    endNodes.forEach(id => {
      const rigid = elements.filter(e => (e.S === id && !e.rel[0]) || (e.E === id && !e.rel[1])).length;
      const sp = supAt(id);
      if (rigid >= 1 && !(sp && SUP()[sp.type].z)) rot.push(id);
    });
    // traslaciones: barras inextensibles + apoyos → coordenadas independientes (RREF)
    const nN = endNodes.length, vIdx = id => endNodes.indexOf(id);
    const rows = [], rowDesc = [];
    elements.forEach(e => {
      const r = new Array(2 * nN).fill(0), i = vIdx(e.S), j = vIdx(e.E);
      r[2 * j] += e.c; r[2 * j + 1] += e.s; r[2 * i] -= e.c; r[2 * i + 1] -= e.s;
      rows.push(r); rowDesc.push({ kind: 'm', e });
    });
    endNodes.forEach(id => {
      const sp = supAt(id);
      if (!sp) return;
      const f = SUP()[sp.type], k = vIdx(id);
      if (f.t && f.n) { const a = new Array(2 * nN).fill(0); a[2 * k] = 1; rows.push(a); const b = new Array(2 * nN).fill(0); b[2 * k + 1] = 1; rows.push(b); rowDesc.push({ kind: 's', id, d: 'x' }, { kind: 's', id, d: 'y' }); }
      else if (f.n) {
        const ang = (sp.angle || 0) * Math.PI / 180, nx = -Math.sin(ang), ny = Math.cos(ang);
        const a = new Array(2 * nN).fill(0); a[2 * k] = Math.abs(nx) < 1e-12 ? 0 : nx; a[2 * k + 1] = Math.abs(ny) < 1e-12 ? 0 : ny; rows.push(a); rowDesc.push({ kind: 's', id, d: 'n' });
      }
    });
    // orden de columnas: primero las verticales, luego las horizontales de abajo hacia arriba (las de arriba quedan libres)
    const cols = [];
    endNodes.forEach(id => cols.push(2 * vIdx(id) + 1));
    endNodes.slice().sort((a, b) => (node(a).y - node(b).y) || (node(b).x - node(a).x)).forEach(id => cols.push(2 * vIdx(id)));
    const R = rows.map(r => cols.map(ci => r[ci]));
    const piv = [];
    let rr = 0;
    for (let cc = 0; cc < cols.length && rr < R.length; cc++) {
      let p = -1, best = 1e-9;
      for (let i = rr; i < R.length; i++) if (Math.abs(R[i][cc]) > best) { best = Math.abs(R[i][cc]); p = i; }
      if (p < 0) continue;
      [R[rr], R[p]] = [R[p], R[rr]];
      const pv = R[rr][cc];
      for (let k = 0; k < cols.length; k++) R[rr][k] /= pv;
      for (let i = 0; i < R.length; i++) if (i !== rr && Math.abs(R[i][cc]) > 0) { const f = R[i][cc]; for (let k = 0; k < cols.length; k++) R[i][k] -= f * R[rr][k]; }
      piv.push(cc); rr++;
    }
    const free = cols.map((_, k) => k).filter(k => piv.indexOf(k) < 0);
    const nT = free.length;
    // desplazamiento de cada variable en función de las coordenadas libres
    const varCoef = new Array(2 * nN).fill(null).map(() => new Array(nT).fill(0));
    free.forEach((fk, t) => { varCoef[cols[fk]][t] = 1; });
    piv.forEach((pc, i) => { free.forEach((fk, t) => { const v = -R[i][fk]; varCoef[cols[pc]][t] = Math.abs(v) < 1e-12 ? 0 : v; }); });
    const trans = {}; // id → [[ux por Δ_t], [uy por Δ_t]]
    endNodes.forEach(id => { const k = vIdx(id); trans[id] = [varCoef[2 * k], varCoef[2 * k + 1]]; });
    const swayInfo = free.map((fk, t) => { const vi = cols[fk], id = endNodes[Math.floor(vi / 2)], d = vi % 2 === 0 ? 'x' : 'y'; return { id, d, desc: `desplazamiento ${d === 'x' ? 'horizontal' : 'vertical'} de ${lab(id)}` }; });

    const nR = rot.length, n = nR + nT;
    if (n === 0) return { fail: 'La estructura no tiene giros ni desplazamientos desconocidos (con barras axialmente rígidas).' };
    if (n > MAXD) return { fail: `Tiene ${n} grados de libertad; el desarrollo paso a paso admite hasta ${MAXD}.` };
    const names = rot.map(id => `θ<sub>${lab(id)}</sub>`).concat(swayInfo.map((s, t) => (nT > 1 ? `Δ<sub>${t + 1}</sub>` : 'Δ')));
    const svgNames = rot.map(id => svgSub('θ', lab(id))).concat(swayInfo.map((s, t) => (nT > 1 ? svgSub('Δ', t + 1) : 'Δ')));

    // EI de referencia (el más frecuente; con EI simbólico, el EI indicado)
    const cnt = new Map();
    elements.forEach(e => { const k = e.EI.toPrecision(10); cnt.set(k, (cnt.get(k) || 0) + 1); });
    const symEI = ARM.stiff.base(model) === 'EI';
    const EI0 = symEI ? ARM.stiff.ref(model).EI / efac : +Array.from(cnt).sort((a, b) => b[1] - a[1])[0][0];
    elements.forEach(e => {
      e.r = e.EI / EI0;
      const dS = nT ? trans[e.S] : null, dE = nT ? trans[e.E] : null;
      e.psi = new Array(nT).fill(0).map((_, t) => { const v = ((dE[0][t] - dS[0][t]) * -e.s + (dE[1][t] - dS[1][t]) * e.c) / e.L; return Math.abs(v) < 1e-12 ? 0 : v; });
      // deformaciones φ = θ − ψ en los extremos (coeficientes sobre las incógnitas)
      e.phi = [e.S, e.E].map(id => { const v = new Array(n).fill(0); const k = rot.indexOf(id); if (k >= 0) v[k] = 1; e.psi.forEach((p, t) => { v[nR + t] -= p; }); return v; });
      const a = e.r / e.L;
      const lin = (coefs, cst) => ({ c: coefs, k: cst });
      const comb = (x, y, ca, cb) => x.map((v, i) => ca * v + cb * y[i]);
      if (!e.rel[0] && !e.rel[1]) {
        e.kind = 'rr'; e.FEMm = e.FEM.slice();
        e.Mf = [lin(comb(e.phi[0], e.phi[1], 4 * a, 2 * a), e.FEM[0]), lin(comb(e.phi[1], e.phi[0], 4 * a, 2 * a), e.FEM[1])];
        e.kloc = [[4 * a, 2 * a], [2 * a, 4 * a]];
      } else if (!e.rel[0] && e.rel[1]) {
        e.kind = 'rh'; e.FEMm = [e.FEM[0] - e.FEM[1] / 2, 0];
        e.Mf = [lin(e.phi[0].map(v => 3 * a * v), e.FEMm[0]), lin(new Array(n).fill(0), 0)];
        e.kloc = [[3 * a]];
      } else if (e.rel[0] && !e.rel[1]) {
        e.kind = 'hr'; e.FEMm = [0, e.FEM[1] - e.FEM[0] / 2];
        e.Mf = [lin(new Array(n).fill(0), 0), lin(e.phi[1].map(v => 3 * a * v), e.FEMm[1])];
        e.kloc = [[3 * a]];
      } else {
        e.kind = 'hh'; e.FEMm = [0, 0];
        e.Mf = [lin(new Array(n).fill(0), 0), lin(new Array(n).fill(0), 0)];
        e.kloc = [];
      }
    });

    /* --- cargas: momentos en nudos y trabajo en cada ladeo --- */
    const Mext = {};
    rot.forEach(id => { Mext[id] = 0; });
    model.nodalLoads.forEach(l => { if (Mext[l.node] != null && l.M) Mext[l.node] += fM(l.M); });
    const Cch = {};
    chains.forEach(ch => { if (Mext[ch.attach] != null) Cch[ch.attach] = (Cch[ch.attach] || 0) + ch.C; });
    const elemOfMember = new Map();
    elements.forEach(e => e.members.forEach(b => elemOfMember.set(b.id, e)));
    const innerOf = new Map();
    elements.forEach(e => e.inner.forEach(q => innerOf.set(q.id, { e, x: q.x })));
    const deltaAt = (e, P, t) => {
      const S = node(e.S), tt = ((P[0] - S.x) * e.c + (P[1] - S.y) * e.s) / e.Lsi;
      const dS = trans[e.S], dE = trans[e.E];
      return [dS[0][t] + (dE[0][t] - dS[0][t]) * tt, dS[1][t] + (dE[1][t] - dS[1][t]) * tt];
    };
    const W = new Array(nT).fill(0), Wterms = new Array(nT).fill(0).map(() => []);
    const addW = (t, val, txt) => { if (Math.abs(val) < 1e-12) return; W[t] += val; Wterms[t].push({ sign: Math.sign(val), txt }); };
    for (let t = 0; t < nT; t++) {
      loads.forEach(l => {
        if (l.member != null && removedM.has(l.member)) return;
        if (l.member == null && removedN.has(l.node)) return;
        if (l.kind === 'M') {
          const e = l.member != null ? elemOfMember.get(l.member) : innerOf.has(l.node) ? innerOf.get(l.node).e : null;
          if (e) addW(t, fM(l.M) * e.psi[t], `${n3(Math.abs(fM(l.M)))}(${n4(Math.abs(e.psi[t]))})`);
          return;
        }
        let d;
        if (l.member != null) d = deltaAt(elemOfMember.get(l.member), l.p, t);
        else if (innerOf.has(l.node)) d = deltaAt(innerOf.get(l.node).e, l.p, t);
        else if (trans[l.node]) d = [trans[l.node][0][t], trans[l.node][1][t]];
        else return;
        const fx = fF(l.F[0]), fy = fF(l.F[1]);
        if (Math.abs(d[0]) > 1e-12) addW(t, fx * d[0], `${n3(Math.abs(fx))}(${n4(Math.abs(d[0]))})`);
        if (Math.abs(d[1]) > 1e-12) addW(t, fy * d[1], `${n3(Math.abs(fy))}(${n4(Math.abs(d[1]))})`);
      });
      chains.forEach(ch => {
        const d = trans[ch.attach];
        if (!d) return;
        if (Math.abs(d[0][t]) > 1e-12) addW(t, ch.Fx * d[0][t], `${n3(Math.abs(ch.Fx))}(${n4(Math.abs(d[0][t]))})`);
        if (Math.abs(d[1][t]) > 1e-12) addW(t, ch.Fy * d[1][t], `${n3(Math.abs(ch.Fy))}(${n4(Math.abs(d[1][t]))})`);
      });
    }

    /* --- ecuaciones: {R_O} + [K]{z} = 0, con z = EI·(θ, Δ) --- */
    const K = [], RO = [], eqs = [];
    rot.forEach(id => {
      const ends = [];
      elements.forEach(e => { if (e.S === id) ends.push({ e, k: 0 }); if (e.E === id) ends.push({ e, k: 1 }); });
      const c = new Array(n).fill(0); let k0 = 0;
      ends.forEach(({ e, k }) => { e.Mf[k].c.forEach((v, j) => { c[j] += v; }); k0 += e.Mf[k].k; });
      const ext = (Mext[id] || 0) + (Cch[id] || 0);
      K.push(c); RO.push(k0 - ext);
      eqs.push({ kind: 'θ', id, ends, ext, Mext: Mext[id] || 0, Cch: Cch[id] || 0 });
    });
    for (let t = 0; t < nT; t++) {
      const c = new Array(n).fill(0); let k0 = 0;
      const ends = [];
      elements.forEach(e => {
        const p = e.psi[t];
        if (Math.abs(p) < 1e-12) return;
        [0, 1].forEach(k => { e.Mf[k].c.forEach((v, j) => { c[j] -= p * v; }); k0 -= p * e.Mf[k].k; });
        ends.push(e);
      });
      K.push(c); RO.push(k0 - W[t]);
      eqs.push({ kind: 'Δ', t, ends, W: W[t], Wterms: Wterms[t] });
    }
    const z = solveLinear(K, RO.map(v => -v));
    if (!z) return { fail: 'La matriz de rigidez es singular: con barras axialmente rígidas la estructura sería un mecanismo.' };
    const q = z.map((v, j) => v / EI0);

    /* --- momentos, cortantes y reacciones --- */
    elements.forEach(e => {
      e.Mend = e.Mf.map(f => f.k + f.c.reduce((s, v, j) => s + v * z[j], 0));
      const L = e.L, sumF = e.FEM[0] + e.FEM[1];
      e.S0 = [e.Qv[0] - sumF / L, e.Qv[1] + sumF / L];
      e.V = [e.S0[0] + (e.Mend[0] + e.Mend[1]) / L, e.S0[1] - (e.Mend[0] + e.Mend[1]) / L];
    });

    // motor con barras axialmente rígidas (para comparar)
    const rigid = JSON.parse(JSON.stringify(model));
    rigid.members.forEach(b => { b.A = (b.A > 0 ? b.A : mat.A) * 1e5; });
    rigid.stiffMode = 'EAI'; // la rigidez axial ya se multiplicó aquí
    const resR = ARM.solver.analyze(rigid);
    const engEnd = (e, k) => {
      if (!resR.ok) return NaN;
      const nodeId = k === 0 ? e.S : e.E;
      const it = k === 0 ? e.seq[0] : e.seq[e.seq.length - 1];
      const mr = resR.members.find(m => m.id === it.b.id);
      return fM(it.b.n1 === nodeId ? mr.Q[2] : mr.Q[5]);
    };
    let maxM = 1e-9, dif = 0;
    elements.forEach(e => [0, 1].forEach(k => { e.eng = e.eng || []; e.eng[k] = engEnd(e, k); maxM = Math.max(maxM, Math.abs(e.Mend[k])); dif = Math.max(dif, Math.abs(e.Mend[k] - e.eng[k])); }));
    const ok = resR.ok && dif <= 1e-5 * maxM + 1e-9;
    let difReal = 0;
    if (res && res.ok) elements.forEach(e => [0, 1].forEach(k => {
      const nodeId = k === 0 ? e.S : e.E, it = k === 0 ? e.seq[0] : e.seq[e.seq.length - 1];
      const mr = res.members.find(m => m.id === it.b.id);
      if (mr) difReal = Math.max(difReal, Math.abs(e.Mend[k] - fM(it.b.n1 === nodeId ? mr.Q[2] : mr.Q[5])));
    }));

    const out = { model, res, resR, chains, elements, rot, nR, nT, n, names, svgNames, swayInfo, trans, endNodes, rows, rowDesc, K, RO, z, q, EI0, symEI, eqs, W, Wterms, Mext, Cch, ok, dif, difReal: difReal / maxM, lab, node, supAt };
    out.beam = elements.every(e => Math.abs(e.s) < 1e-9);
    if (out.beam) out.reac = beamReactions(out);
    return out;
  }

  /** Reacciones de una viga con los cortantes de extremo (equilibrio de cada nudo de apoyo). */
  function beamReactions(c) {
    const rows = [];
    c.model.supports.forEach(sp => {
      if (!SUP()[sp.type]) return;
      const id = sp.node;
      let Ry = 0, Mr = 0;
      const terms = [], mterms = [];
      c.elements.forEach(e => [0, 1].forEach(k => {
        if ((k === 0 ? e.S : e.E) !== id) return;
        const v = e.V[k] * e.c; // cortante local → global y (barras horizontales)
        Ry += v; terms.push({ sign: Math.sign(v), txt: n3(Math.abs(v)) });
        Mr += e.Mend[k]; mterms.push({ sign: Math.sign(e.Mend[k]), txt: n3(Math.abs(e.Mend[k])) });
      }));
      c.model.nodalLoads.forEach(l => { if (l.node === id && l.Fy) { const v = -fF(l.Fy); Ry += v; terms.push({ sign: Math.sign(v), txt: n3(Math.abs(v)) }); } if (l.node === id && l.M) { const v = -fM(l.M); Mr += v; mterms.push({ sign: Math.sign(v), txt: n3(Math.abs(v)) }); } });
      c.chains.forEach(ch => { if (ch.attach === id) { Ry -= ch.Fy; terms.push({ sign: -Math.sign(ch.Fy), txt: n3(Math.abs(ch.Fy)) + ' (voladizo)' }); Mr -= ch.C; mterms.push({ sign: -Math.sign(ch.C), txt: n3(Math.abs(ch.C)) + ' (voladizo)' }); } });
      const f = SUP()[sp.type];
      rows.push({ id, Ry, Mr, terms, mterms, hasM: !!f.z });
    });
    return rows;
  }

  /* ======================= utilidades de presentación ======================= */
  const lin = (c, coefs, cst, withEI = true) => {
    const t = [];
    coefs.forEach((v, j) => { if (Math.abs(v) > 1e-10) t.push({ sign: Math.sign(v), txt: `${Math.abs(Math.abs(v) - 1) < 1e-9 ? '' : U.trim(Math.abs(v), U.sdec(Math.abs(v), 4))}${withEI ? '<i>EI</i>' : ''}${c.names[j]}` }); });
    if (Math.abs(cst) > 1e-10 || !t.length) t.push({ sign: Math.sign(cst), txt: n3(Math.abs(cst)) });
    return F.join(t);
  };
  const rTxt = r => (Math.abs(r - 1) < 1e-9 ? '' : U.trim(r, 3));
  const eiTxt = e => `${rTxt(e.r)}<i>EI</i>`;
  const endName = (c, e, k) => (k === 0 ? `M<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>` : `M<sub>${c.lab(e.E)}${c.lab(e.S)}</sub>`);
  const psiName = (c, e) => `ψ<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>`;
  function psiTxt(c, e) {
    const t = [];
    e.psi.forEach((p, k) => {
      if (Math.abs(p) < 1e-12) return;
      const inv = 1 / Math.abs(p), nm = c.names[c.nR + k];
      const nice = Math.abs(inv - Math.round(inv * 1000) / 1000) < 1e-9;
      t.push({ sign: Math.sign(p), txt: nice ? `${nm}/${U.trim(inv, 3)}` : `${U.trim(Math.abs(p), 4)}${nm}` });
    });
    return F.join(t);
  }

  /** Δ/L de la barra en la forma de clase (M = MEP + K(2θ + θ + 3Δ/L)): Δ/L = −ψ. */
  function dlTxt(c, e) {
    const t = [];
    e.psi.forEach((p, k) => {
      if (Math.abs(p) < 1e-12) return;
      const inv = 1 / Math.abs(p), nm = c.names[c.nR + k];
      const nice = Math.abs(inv - Math.round(inv * 1000) / 1000) < 1e-9;
      t.push({ sign: -Math.sign(p), txt: nice ? `${nm}/${U.trim(inv, 3)}` : `${U.trim(Math.abs(p), 4)}${nm}` });
    });
    return F.join(t);
  }
  const dlName = (c, e) => `Δ<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>/L`;

  /** Figura con un desplazamiento unitario (o deformada combinada) a partir de los valores de las incógnitas. */
  function modeRes(c, vec, chord) {
    const members = [];
    let maxD = 0;
    const thetaOf = id => { const k = c.rot.indexOf(id); return k >= 0 ? vec[k] : 0; };
    const dispOf = id => { const d = c.trans[id]; if (!d) return [0, 0]; let x = 0, y = 0; for (let t = 0; t < c.nT; t++) { x += d[0][t] * vec[c.nR + t]; y += d[1][t] * vec[c.nR + t]; } return [U.toSI('length', x), U.toSI('length', y)]; };
    const push = (b, fn) => {
      const g = { a: c.node(b.n1), b: c.node(b.n2) };
      const L = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y), cm = (g.b.x - g.a.x) / L, sm = (g.b.y - g.a.y) / L;
      const defl = [];
      for (let i = 0; i <= 16; i++) {
        const x = L * i / 16, P = [g.a.x + cm * x, g.a.y + sm * x], d = fn(P);
        maxD = Math.max(maxD, Math.hypot(d[0], d[1]));
        defl.push({ x, u: d[0] * cm + d[1] * sm, v: -d[0] * sm + d[1] * cm });
      }
      members.push({ id: b.id, defl });
    };
    c.elements.forEach(e => {
      const S = c.node(e.S), dS = dispOf(e.S), dE = dispOf(e.E);
      const vS = -dS[0] * e.s + dS[1] * e.c, vE = -dE[0] * e.s + dE[1] * e.c, uS = dS[0] * e.c + dS[1] * e.s;
      const psi = (vE - vS) / e.Lsi;
      let tS = thetaOf(e.S), tE = thetaOf(e.E);
      if (e.kind === 'rh') tE = (3 * psi - tS) / 2;
      if (e.kind === 'hr') tS = (3 * psi - tE) / 2;
      if (e.kind === 'hh') { tS = psi; tE = psi; }
      e.members.forEach(b => push(b, P => {
        const xi = Math.min(Math.max(((P[0] - S.x) * e.c + (P[1] - S.y) * e.s) / e.Lsi, 0), 1), L = e.Lsi;
        const v = chord ? vS + (vE - vS) * xi : (1 - 3 * xi * xi + 2 * xi ** 3) * vS + L * (xi - 2 * xi * xi + xi ** 3) * tS + (3 * xi * xi - 2 * xi ** 3) * vE + L * (xi ** 3 - xi * xi) * tE;
        return [uS * e.c - v * e.s, uS * e.s + v * e.c];
      }));
    });
    c.chains.forEach(ch => {
      const A = c.node(ch.attach), dA = dispOf(ch.attach), tA = thetaOf(ch.attach);
      ch.members.forEach(b => push(b, P => [dA[0] - tA * (P[1] - A.y), dA[1] + tA * (P[0] - A.x)]));
    });
    return { ok: true, members, maxDisp: maxD, reactions: [] };
  }
  function dofNotes(c, vec, only) {
    const list = [];
    c.rot.forEach((id, k) => { if (only != null && only !== k) return; const N = c.node(id); list.push({ x: N.x, y: N.y, text: c.svgNames[k], oy: 20 }); });
    c.swayInfo.forEach((s, t) => {
      if (only != null && only !== c.nR + t) return;
      const N = c.node(s.id), d = c.trans[s.id];
      const du = vec ? [U.toSI('length', d[0][t] * vec[c.nR + t]), U.toSI('length', d[1][t] * vec[c.nR + t])] : null;
      list.push({ x: N.x, y: N.y, text: c.svgNames[c.nR + t], du, oy: -30 });
    });
    return list;
  }
  const snapMode = (c, vec, chord, notes, o) => ARM.render.snapshot(c.model, modeRes(c, vec, chord), Object.assign({ w: 680, h: 300, diagram: 'def', reactions: false, notes }, o || {}));
  const unit = (c, j) => { const v = new Array(c.n).fill(0); v[j] = 1; return v; };

  function chainsHtml(c) {
    if (!c.chains.length) return '';
    return c.chains.map(ch => {
      const A = c.lab(ch.attach);
      return `<p>El voladizo <b>${ch.name}</b> es isostático: no tiene incógnitas. Se reemplaza por la fuerza y el momento que transmite al nudo ${A}:</p>` +
        (ch.list.length ? '<ul class="rlist">' + ch.list.map(t => `<li>${t}</li>`).join('') + '</ul>' : '<p class="rnote">No tiene cargas.</p>') +
        F.eqLine(`+↺ ΣM<sub>${A}</sub> =`, `${F.join(ch.terms)}${ch.terms.length > 1 || (ch.terms[0] && /\(/.test(ch.terms[0].txt)) ? ' = ' + n3(ch.C) : ''}`, mu()) +
        (Math.abs(ch.Fy) > 1e-12 || Math.abs(ch.Fx) > 1e-12 ? `<p class="rvals">Fuerza transmitida: F<sub>x</sub> = ${n3(ch.Fx)}, F<sub>y</sub> = ${n3(ch.Fy)} ${fu()}</p>` : '');
    }).join('');
  }
  function mergeHtml(c) {
    const m = c.elements.filter(e => e.members.length > 1);
    if (!m.length) return '';
    return '<p class="rnote">' + m.map(e => `Las barras ${e.members.map(b => M.memberLabel(b.id)).join(', ')} son colineales, del mismo EI y sin apoyo intermedio: se tratan como una sola barra ${e.name}, con ${e.inner.length === 1 ? 'el nudo' : 'los nudos'} ${e.inner.map(q => c.lab(q.id)).join(', ')} como punto${e.inner.length > 1 ? 's' : ''} de carga.`).join(' ') + '</p>';
  }
  function dofHtml(c) {
    let h = '<ul class="rlist">' + c.rot.map((id, k) => `<li>${c.names[k]}: giro del nudo ${c.lab(id)}.</li>`).join('') +
      c.swayInfo.map((s, t) => `<li>${c.names[c.nR + t]}: ${s.desc}${c.beam ? '' : ' (ladeo)'}.</li>`).join('') + '</ul>';
    const fixed = c.endNodes.filter(id => c.rot.indexOf(id) < 0 && (c.supAt(id) && SUP()[c.supAt(id).type].z));
    if (fixed.length) h += `<p class="rnote">Giro nulo en ${fixed.map(c.lab).join(', ')} (empotramiento).</p>`;
    return h;
  }
  /** Nota sobre EI. numeric: las incógnitas son θ (rad) y Δ, con EI ya multiplicado (pendiente-deflexión). */
  function eiHtml(c, numeric) {
    const diff = c.elements.filter(e => Math.abs(e.r - 1) > 1e-9);
    const head = c.symEI ? '<i>EI</i> queda indicado' : `<i>EI</i> = ${F.sig(c.EI0, 6)} ${fu()}·${lu()}²`;
    const unk = numeric ? `Las incógnitas son los giros θ (rad)${c.nT ? ` y los desplazamientos Δ (${lu()})` : ''}.` : 'Las incógnitas se escriben como <i>EI</i>θ y <i>EI</i>Δ.';
    return `<p class="rnote">${head}${diff.length ? '; ' + diff.map(e => `barra ${e.name}: ${eiTxt(e)}${numeric ? ` = ${F.sig(e.r * c.EI0, 6)} ${fu()}·${lu()}²` : ''}`).join(', ') : ''}. ${unk}${c.symEI ? ' Se desprecia la deformación axial.' : ''}</p>`;
  }

  /** Tabla de momentos de empotramiento perfecto, carga por carga. */
  function femHtml(c) {
    let rows = '';
    c.elements.forEach(e => {
      const L = e.L, Ls = e.Lsi;
      const its = e.items.filter(it => (it.t === 'P' && Math.abs(it.py) > 1e-12) || it.t === 'M' || (it.t === 'W' && (Math.abs(it.py1) > 1e-12 || Math.abs(it.py2) > 1e-12)));
      if (!its.length) { rows += `<tr><td>${e.name}</td><td class="lt">sin cargas</td><td>0</td><td>0</td></tr>`; return; }
      its.forEach((it, i) => {
        const Q = ARM.solver.fixedEndForces([it], Ls), fi = fM(Q[2]), fj = fM(Q[5]);
        let txt;
        if (it.t === 'P') {
          const P = fF(-it.py), a = fL(it.a);
          txt = `carga perpendicular ${n3(Math.abs(P))} ${fu()} a ${n3(a)} ${lu()} (b = ${n3(L - a)}): Pab²/L², Pa²b/L²`;
        } else if (it.t === 'M') txt = `par ${n3(Math.abs(fM(it.M)))} ${mu()} a ${n3(fL(it.a))} ${lu()}`;
        else {
          const full = Math.abs(it.a) < 1e-9 && Math.abs(it.b - Ls) < 1e-9 * Ls;
          const ww1 = U.fromSI('dist', -it.py1), ww2 = U.fromSI('dist', -it.py2);
          if (full && Math.abs(ww1 - ww2) < 1e-9) txt = `uniforme ${n3(Math.abs(ww1))} ${U.u('dist')} en toda la barra: wL²/12`;
          else if (full && Math.abs(ww1) < 1e-9) txt = `triangular 0 → ${n3(Math.abs(ww2))} ${U.u('dist')}: wL²/30, wL²/20`;
          else if (full && Math.abs(ww2) < 1e-9) txt = `triangular ${n3(Math.abs(ww1))} → 0 ${U.u('dist')}: wL²/20, wL²/30`;
          else txt = `distribuida de ${n3(fL(it.a))} a ${n3(fL(it.b))} ${lu()} (${n3(ww1)} → ${n3(ww2)} ${U.u('dist')}), por integración`;
        }
        rows += `<tr><td>${i === 0 ? e.name : ''}</td><td class="lt">${txt}</td><td>${n3(fi)}</td><td>${n3(fj)}</td></tr>`;
      });
      if (its.length > 1) rows += `<tr class="sum"><td></td><td class="lt">total</td><td><b>${n3(e.FEM[0])}</b></td><td><b>${n3(e.FEM[1])}</b></td></tr>`;
    });
    return `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Barra</th><th>Carga</th><th>FEM inicio (${mu()})</th><th>FEM fin (${mu()})</th></tr></thead><tbody>${rows}</tbody></table></div>` +
      '<p class="rnote">Momentos de la barra con ambos extremos empotrados, positivos antihorarios (FEM inicio: en el primer nudo del nombre de la barra). Las cargas paralelas a la barra no producen momentos.</p>';
  }

  function chordHtml(c) {
    if (!c.nT) return '';
    let h = '<p>Con las barras axialmente rígidas, cada ladeo mueve los nudos sin cambiar la longitud de las barras. La rotación de cuerda de cada barra es ψ = (desplazamiento perpendicular relativo de sus extremos)/L, positiva antihoraria:</p>';
    h += '<table class="rtbl"><thead><tr><th>Barra</th><th>ψ</th><th>Δ/L = −ψ</th></tr></thead><tbody>' + c.elements.map(e => `<tr><td>${e.name}</td><td>${psiTxt(c, e) || '0'}</td><td>${dlTxt(c, e) || '0'}</td></tr>`).join('') + '</tbody></table><p class="rnote">En las ecuaciones de pendiente-deflexión se usa Δ/L, como en clase: M<sub>ij</sub> = MEP<sub>ij</sub> + K(2θ<sub>i</sub> + θ<sub>j</sub> + 3Δ/L).</p>';
    c.swayInfo.forEach((s, t) => {
      const v = unit(c, c.nR + t);
      h += `<figure class="rfig">${snapMode(c, v, true, dofNotes(c, v, c.nR + t), { loads: false })}<figcaption>Configuración con ${c.names[c.nR + t]} = 1 y giros nulos: las cuerdas de las barras giran ψ.</figcaption></figure>`;
    });
    return h;
  }

  function resultsHtml(c) {
    let h = '<div class="eqres">' + c.z.map((v, j) => `<i>EI</i>${c.names[j]} = ${n4(v)}`).join('<br>') + '</div>';
    if (c.symEI) h += '<p>EI queda indicado:</p><div class="eqres">' + c.z.map((v, j) => j < c.nR ? `${c.names[j]} = ${n4(v)} ${fu()}·${lu()}²/<i>EI</i> ${Math.abs(v) < 1e-12 ? '' : v > 0 ? '↺' : '↻'}` : `${c.names[j]} = ${n4(v)} ${fu()}·${lu()}³/<i>EI</i>`).join('<br>') + '</div>';
    else h += `<p>Con <i>EI</i> = ${F.sig(c.EI0, 6)} ${fu()}·${lu()}²:</p><div class="eqres">` + c.q.map((v, j) => j < c.nR ? `${c.names[j]} = ${F.num(v, 6)} rad ${Math.abs(v) < 1e-15 ? '' : v > 0 ? '↺' : '↻'}` : `${c.names[j]} = ${F.num(U.fromSI('disp', U.toSI('length', v)), 4)} ${U.u('disp')}`).join('<br>') + '</div>';
    return h;
  }

  function endMomentsTable(c, extraCols) {
    const rows = c.elements.flatMap(e => [0, 1].map(k => `<tr><td>${endName(c, e, k)}</td>${extraCols ? extraCols(e, k) : ''}<td><b>${n3(e.Mend[k])}</b></td></tr>`)).join('');
    return rows;
  }
  function checkHtml(c) {
    let h = c.ok ? '<p class="rnote">Coincide con el análisis por rigidez matricial con barras axialmente rígidas.</p>' : '<p class="rwarn">Hay diferencias con el análisis matricial con barras axialmente rígidas.</p>';
    if (!c.beam && c.difReal > 1e-4) h += `<p class="rnote">El análisis matricial completo, que sí incluye la deformación axial, da momentos que difieren hasta un ${F.num(c.difReal * 100, 2)} %.</p>`;
    return h;
  }

  /** Cortantes de extremo, reacciones y diagrama. */
  function shearSteps(c) {
    const steps = [];
    let h = '<p>Con los momentos de extremo, el equilibrio de cada barra da los cortantes: <i>S</i><sub>i</sub> = <i>S</i><sub>0,i</sub> + (M<sub>ij</sub> + M<sub>ji</sub>)/L y <i>S</i><sub>j</sub> = <i>S</i><sub>0,j</sub> − (M<sub>ij</sub> + M<sub>ji</sub>)/L, donde S<sub>0</sub> son las reacciones de la barra simplemente apoyada con sus cargas (perpendiculares a la barra, positivas en el sentido del eje y local).</p>';
    h += `<div class="tblwrap"><table class="rtbl"><thead><tr><th>Barra</th><th>L (${lu()})</th><th>S<sub>0,i</sub></th><th>S<sub>0,j</sub></th><th>(M<sub>ij</sub>+M<sub>ji</sub>)/L</th><th>S<sub>i</sub> (${fu()})</th><th>S<sub>j</sub> (${fu()})</th></tr></thead><tbody>` +
      c.elements.map(e => `<tr><td>${e.name}</td><td>${n3(e.L)}</td><td>${n3(e.S0[0])}</td><td>${n3(e.S0[1])}</td><td>${n3((e.Mend[0] + e.Mend[1]) / e.L)}</td><td><b>${n3(e.V[0])}</b></td><td><b>${n3(e.V[1])}</b></td></tr>`).join('') + '</tbody></table></div>';
    if (c.beam && c.reac) {
      h += '<h3>Reacciones</h3><p>En cada apoyo, la reacción vertical es la suma de los cortantes de las barras que llegan (menos las cargas aplicadas en el nudo):</p>';
      c.reac.forEach(r => {
        const L = c.lab(r.id);
        h += F.eqLine(`${F.sym(L, 'y')} =`, `${F.join(r.terms)} = ${n3(r.Ry)}`, fu());
        if (r.hasM) h += F.eqLine(`${F.sym('M', L)} =`, `${F.join(r.mterms)} = ${n3(r.Mr)}`, mu());
      });
    } else {
      const rows = c.resR.reactions.map(r => `<tr><td>${c.lab(r.node)}</td><td>${n3(fF(r.Rx))}</td><td>${n3(fF(r.Ry))}</td><td>${r.hasM ? n3(fM(r.M)) : '—'}</td></tr>`).join('');
      h += `<h3>Reacciones</h3><p class="rnote">Salen del equilibrio de los nudos de apoyo con las fuerzas de extremo de las barras (análisis con barras axialmente rígidas):</p><table class="rtbl"><thead><tr><th>Nudo</th><th>Rx (${fu()})</th><th>Ry (${fu()})</th><th>M (${mu()})</th></tr></thead><tbody>${rows}</tbody></table>`;
    }
    steps.push({ title: 'Cortantes en los extremos y reacciones', html: h });
    steps.push({ title: 'Diagrama de momento flector', html: `<figure class="rfig">${ARM.render.snapshot(c.model, c.resR, { w: 680, h: 320, diagram: 'M', loads: false })}<figcaption>Momento flector (lado de compresión).</figcaption></figure>` });
    return steps;
  }

  function checkCommon(model, res, cls, types) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (types.indexOf(cls.type) < 0) return cls.type === 'mixta' || cls.type === 'armadura' ? 'Solo para vigas y pórticos (sin barras de armadura).' : types.length === 1 ? (types[0] === 'viga' ? 'Solo para vigas.' : 'Solo para pórticos.') : 'Solo para vigas y pórticos.';
    if (!res.ok || cls.status === 'inestable' || cls.status === 'geom') return 'La estructura es inestable o tiene datos por revisar.';
    const c = core(model, res);
    if (c.fail) return c.fail;
    return null;
  }

  /* ============ pendiente-deflexión: tramos empotrados, MEP por partes, K = 2EI/L ============ */
  /** ¿Momento = fuerza × longitud y carga distribuida = fuerza / longitud en las unidades de pantalla? (para sustituir números en las fórmulas) */
  function unitsConsistent() {
    const a = U.fromSI('force', 1), l = U.fromSI('length', 1);
    return Math.abs(U.fromSI('moment', 1) - a * l) <= 1e-9 * a * l && Math.abs(U.fromSI('dist', 1) - a / l) <= 1e-9 * a / l;
  }
  /** Cargas perpendiculares de una barra, separadas en casos simples: uniforme, triangular, puntual y par.
      Un trapecio se separa en un rectángulo (la intensidad menor) y un triángulo (la diferencia). */
  function femPieces(e) {
    const out = [];
    e.items.forEach(it => {
      if (it.t === 'P') { if (Math.abs(it.py) > 1e-12) out.push({ t: 'P', P: -it.py, a: it.a }); return; }
      if (it.t === 'M') { if (Math.abs(it.M) > 1e-12) out.push({ t: 'C', M: it.M, a: it.a }); return; }
      const w1 = -it.py1, w2 = -it.py2, tol = 1e-9 * Math.max(Math.abs(w1), Math.abs(w2));
      if (Math.max(Math.abs(w1), Math.abs(w2)) < 1e-12) return;
      if (Math.abs(w1 - w2) <= tol) out.push({ t: 'U', w: w1, a: it.a, b: it.b });
      else if (Math.abs(w1) <= tol || Math.abs(w2) <= tol) out.push({ t: 'T', w1: Math.abs(w1) <= tol ? 0 : w1, w2: Math.abs(w2) <= tol ? 0 : w2, a: it.a, b: it.b });
      else {
        const base = w1 * w2 > 0 ? (Math.abs(w1) < Math.abs(w2) ? w1 : w2) : w1;
        out.push({ t: 'U', w: base, a: it.a, b: it.b, part: 'rect', trap: [w1, w2] });
        out.push({ t: 'T', w1: w1 - base, w2: w2 - base, a: it.a, b: it.b, part: 'tri', trap: [w1, w2] });
      }
    });
    out.forEach(p => {
      const item = p.t === 'P' ? { t: 'P', a: p.a, px: 0, py: -p.P } : p.t === 'C' ? { t: 'M', a: p.a, M: p.M }
        : { t: 'W', a: p.a, b: p.b, px1: 0, px2: 0, py1: -(p.t === 'U' ? p.w : p.w1), py2: -(p.t === 'U' ? p.w : p.w2) };
      const Q = ARM.solver.fixedEndForces([item], e.Lsi);
      p.fem = [fM(Q[2]), fM(Q[5])];
    });
    return out;
  }
  /** Cargas de una parte, puestas sobre las barras reales del tramo (para dibujarla). */
  function pieceLoads(c, e, p, id0) {
    const out = [];
    let off = 0, placed = false, id = id0;
    const eps = 1e-9 * e.Lsi;
    e.seq.forEach(it => {
      const b = it.b, A = c.node(b.n1), B = c.node(b.n2), Lm = Math.hypot(B.x - A.x, B.y - A.y), sg = it.fw ? 1 : -1;
      const loc = x => Math.min(Math.max(it.fw ? x - off : Lm - (x - off), 0), Lm);
      if ((p.t === 'P' || p.t === 'C') && !placed && p.a <= off + Lm + eps) {
        placed = true;
        out.push(p.t === 'P' ? { id: id++, member: b.id, kind: 'point', dir: 'perp', P: sg * p.P, a: loc(p.a) } : { id: id++, member: b.id, kind: 'moment', M: p.M, a: loc(p.a) });
      } else if (p.t === 'U' || p.t === 'T') {
        const x0 = Math.max(p.a, off), x1 = Math.min(p.b, off + Lm);
        if (x1 - x0 > eps) {
          const wAt = x => (p.t === 'U' ? p.w : p.w1 + (p.w2 - p.w1) * (x - p.a) / (p.b - p.a));
          let a = loc(x0), bb = loc(x1), w1 = sg * wAt(x0), w2 = sg * wAt(x1);
          if (bb < a) { [a, bb] = [bb, a]; [w1, w2] = [w2, w1]; }
          out.push({ id: id++, member: b.id, kind: 'dist', dir: 'perp', w1, w2, a, b: bb });
        }
      }
      off += Lm;
    });
    return out;
  }
  /** Tramo aislado y empotrado en sus dos extremos, con todas sus cargas (pieces = null) o solo con las partes dadas. */
  function spanModel(c, e, pieces) {
    const m = JSON.parse(JSON.stringify(c.model));
    const keep = new Set(e.members.map(b => b.id));
    m.members = m.members.filter(b => keep.has(b.id));
    m.members.forEach(b => { b.rel = [false, false]; });
    const nodes = new Set();
    m.members.forEach(b => { nodes.add(b.n1); nodes.add(b.n2); });
    m.nodes = m.nodes.filter(n => nodes.has(n.id));
    const S = c.node(e.S), E = c.node(e.E), phi = Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI;
    m.supports = [{ id: 990001, node: e.S, type: 'fixed', angle: phi - 90 }, { id: 990002, node: e.E, type: 'fixed', angle: phi + 90 }];
    const inner = new Set(e.inner.map(q => q.id));
    if (pieces) {
      m.memberLoads = [];
      m.nodalLoads = [];
      pieces.forEach((p, k) => { m.memberLoads.push(...pieceLoads(c, e, p, 990100 + 10 * k)); });
    } else {
      m.memberLoads = m.memberLoads.filter(l => keep.has(l.member));
      m.nodalLoads = m.nodalLoads.filter(l => inner.has(l.node)).map(l => Object.assign({}, l, { M: 0 }));
    }
    return m;
  }
  /** Descripción, fórmula y sustitución de los MEP de una parte. */
  function femFormula(c, e, p, cons) {
    const L = e.L, Ls = e.Lsi, I = c.lab(e.S), J = c.lab(e.E);
    const W = v => U.fromSI('dist', v), X = v => fL(v), nn = v => F.paren(n3(v), v);
    const du = U.u('dist');
    const full = p.a !== undefined && p.b !== undefined && p.a < 1e-9 * Ls && p.b > Ls * (1 - 1e-9);
    let desc = '', fi = '', fj = '', si = '', sj = '';
    if (p.t === 'U') {
      const w = W(p.w);
      desc = `${p.part === 'rect' ? 'Rectángulo: carga uniforme' : 'Carga uniforme'} w = ${n3(Math.abs(w))} ${du}${full ? ' en toda la barra' : ` de x = ${n3(X(p.a))} a ${n3(X(p.b))} ${lu()}`}`;
      if (full) { fi = 'wL²/12'; fj = `${F.MINUS}wL²/12`; si = `${nn(w)}(${n3(L)})²/12`; sj = `${F.MINUS}${nn(w)}(${n3(L)})²/12`; }
      else {
        const a = X(p.a), b = X(p.b);
        const Gi = x => L * L * x * x / 2 - 2 * L * x ** 3 / 3 + x ** 4 / 4, Gj = x => L * x ** 3 / 3 - x ** 4 / 4;
        fi = `(w/L²)[L²x²/2 ${F.MINUS} 2Lx³/3 + x⁴/4]<sub>${n3(a)}</sub><sup>${n3(b)}</sup>`;
        fj = `${F.MINUS}(w/L²)[Lx³/3 ${F.MINUS} x⁴/4]<sub>${n3(a)}</sub><sup>${n3(b)}</sup>`;
        si = `(${nn(w)}/${n3(L)}²)(${n3(Gi(b) - Gi(a))})`; sj = `${F.MINUS}(${nn(w)}/${n3(L)}²)(${n3(Gj(b) - Gj(a))})`;
      }
    } else if (p.t === 'T') {
      const atI = Math.abs(p.w1) > Math.abs(p.w2), w = W(atI ? p.w1 : p.w2);
      desc = `${p.part === 'tri' ? 'Triángulo' : 'Carga triangular'}: de ${n3(Math.abs(W(p.w1)))} a ${n3(Math.abs(W(p.w2)))} ${du}${full ? ` (máxima en ${atI ? I : J})` : ` de x = ${n3(X(p.a))} a ${n3(X(p.b))} ${lu()}`}`;
      if (full) {
        fi = atI ? 'wL²/20' : 'wL²/30'; fj = `${F.MINUS}${atI ? 'wL²/30' : 'wL²/20'}`;
        si = `${nn(w)}(${n3(L)})²/${atI ? 20 : 30}`; sj = `${F.MINUS}${nn(w)}(${n3(L)})²/${atI ? 30 : 20}`;
      } else {
        fi = `∫ w(x)·x(L ${F.MINUS} x)²/L² dx`; fj = `${F.MINUS}∫ w(x)·x²(L ${F.MINUS} x)/L² dx`;
      }
    } else if (p.t === 'P') {
      const P = fF(p.P), a = X(p.a), b = L - a;
      desc = `Carga puntual P = ${n3(Math.abs(P))} ${fu()} a = ${n3(a)} ${lu()} de ${I} (b = ${n3(b)} ${lu()})`;
      fi = 'Pab²/L²'; fj = `${F.MINUS}Pa²b/L²`;
      si = `${nn(P)}(${n3(a)})(${n3(b)})²/(${n3(L)})²`; sj = `${F.MINUS}${nn(P)}(${n3(a)})²(${n3(b)})/(${n3(L)})²`;
    } else {
      const M0 = fM(p.M), a = X(p.a), b = L - a;
      desc = `Par M₀ = ${n3(Math.abs(M0))} ${mu()} ${M0 > 0 ? '↺' : '↻'} a = ${n3(a)} ${lu()} de ${I} (b = ${n3(b)} ${lu()})`;
      fi = `M₀b(2a ${F.MINUS} b)/L²`; fj = `M₀a(2b ${F.MINUS} a)/L²`;
      si = `${nn(M0)}(${n3(b)})(2·${n3(a)} ${F.MINUS} ${n3(b)})/(${n3(L)})²`; sj = `${nn(M0)}(${n3(a)})(2·${n3(b)} ${F.MINUS} ${n3(a)})/(${n3(L)})²`;
    }
    if (!cons) { si = ''; sj = ''; }
    const mi = `MEP<sub>${I}${J}</sub>`, mj = `MEP<sub>${J}${I}</sub>`;
    return {
      desc,
      lines: F.eqLine(`${mi} =`, `${fi}${si ? ' = ' + si : ''} = <b>${n3(p.fem[0])}</b>`, mu()) + F.eqLine(`${mj} =`, `${fj}${sj ? ' = ' + sj : ''} = <b>${n3(p.fem[1])}</b>`, mu()),
    };
  }
  /** Paso de los MEP: el tramo empotrado, sus partes (con figura) y la suma. */
  function pdFemHtml(c) {
    const cons = unitsConsistent();
    const mk = (m, o) => ARM.render.snapshot(m, null, Object.assign({ w: 440, h: 210, reactions: false }, o || {}));
    let h = `<p>Se separa ${c.beam ? 'la viga en los apoyos' : 'la estructura en sus nudos'}: cada tramo se analiza como una barra <b>empotrada en sus dos extremos</b>, con sus propias cargas. Los momentos que aparecen en los empotramientos son los <b>momentos de empotramiento perfecto (MEP)</b>. Si un tramo tiene varias cargas, se separa en sistemas simples, se calcula cada uno y se suman (superposición). Convención: momentos positivos en sentido antihorario ↺.</p>`;
    if (!cons) h += '<p class="rnote">Las unidades elegidas no son coherentes entre sí (el momento no es fuerza × longitud), así que solo se muestran las fórmulas y los resultados.</p>';
    c.elements.forEach(e => {
      const I = c.lab(e.S), J = c.lab(e.E), pieces = femPieces(e);
      h += `<div class="seg-block"><h4>Tramo ${I}${J} <small>L = ${n3(e.L)} ${lu()}</small></h4>`;
      if (!pieces.length) { h += `<p>Sin cargas en el tramo: MEP<sub>${I}${J}</sub> = MEP<sub>${J}${I}</sub> = 0.</p></div>`; return; }
      // cotas parciales: dónde están las cargas puntuales, los pares y los extremos de las cargas que no cubren todo el tramo
      const Sn = c.node(e.S), En = c.node(e.E);
      const stations = list => list.flatMap(p => (p.t === 'P' || p.t === 'C' ? [p.a] : [p.a, p.b]));
      // barras verticales o muy inclinadas: figura más alta para que la barra y sus cotas se lean
      const chain = list => ({ chain: { a: [Sn.x, Sn.y], b: [En.x, En.y], at: stations(list) }, h: Math.abs(e.s) > 0.5 ? 340 : 210 });
      const cells = [{ op: '', svg: mk(spanModel(c, e, null), chain(pieces)), cap: `<b>Tramo ${I}${J}</b> empotrado en ${I} y en ${J}, con sus cargas.` }];
      if (pieces.length > 1) pieces.forEach((p, k) => {
        const f = femFormula(c, e, p, cons);
        cells.push({ op: k === 0 ? '=' : '+', svg: mk(spanModel(c, e, [p]), chain([p])), cap: `<b>Sistema ${k + 1}</b>: ${f.desc}.` });
      });
      h += `<div class="supgrid">${cells.map(x => `<figure class="supcell">${x.op ? `<span class="supop">${x.op}</span>` : ''}${x.svg}<figcaption>${x.cap}</figcaption></figure>`).join('')}</div>`;
      const own = c.model.memberLoads.filter(l => e.members.some(b => b.id === l.member));
      if (own.some(l => l.dir !== 'perp' && l.kind !== 'moment') && Math.abs(e.s) > 1e-9 && Math.abs(e.c) > 1e-9)
        h += '<p class="rnote">En una barra inclinada solo la componente de la carga perpendicular a la barra produce momentos de empotramiento; los valores de w y P de abajo son esa componente.</p>';
      if (pieces.some(p => p.part)) {
        const tp = pieces.find(p => p.trap).trap.map(v => n3(Math.abs(U.fromSI('dist', v))));
        h += `<p class="rnote">La carga trapezoidal (${tp[0]} → ${tp[1]} ${U.u('dist')}) se separa en un rectángulo y un triángulo.</p>`;
      }
      pieces.forEach((p, k) => {
        const f = femFormula(c, e, p, cons);
        h += `<p class="rsub">${pieces.length > 1 ? `Sistema ${k + 1}: ` : ''}${f.desc}</p>` + f.lines;
      });
      if (pieces.length > 1) {
        const sum = k => F.join(pieces.map(p => ({ sign: Math.sign(p.fem[k]) || 1, txt: n3(Math.abs(p.fem[k])) })));
        h += `<p class="rsub">Suma de los sistemas</p>` +
          F.eqLine(`MEP<sub>${I}${J}</sub> =`, `${sum(0)} = <b>${n3(e.FEM[0])}</b>`, mu()) + F.eqLine(`MEP<sub>${J}${I}</sub> =`, `${sum(1)} = <b>${n3(e.FEM[1])}</b>`, mu());
      }
      h += '</div>';
    });
    return h;
  }
  /* Con EI numérico, K = 2EI/L se calcula con su valor y las incógnitas son θ (rad) y Δ;
     con EI simbólico se deja indicado y las incógnitas son EIθ y EIΔ. */
  const pdNum = c => !c.symEI;
  const pdS = c => (pdNum(c) ? c.EI0 : 1);           // factor de los coeficientes (por EI → valor)
  const pdX = c => (pdNum(c) ? c.q : c.z);           // valores de las incógnitas
  const pdF = c => (pdNum(c) ? v => F.sig(v, 6) : n4); // formato de coeficientes y resultados
  function pdLin(c, coefs, cst) {
    if (!pdNum(c)) return lin(c, coefs, cst);
    const t = [];
    coefs.forEach((v, j) => { if (Math.abs(v) > 1e-10) t.push({ sign: Math.sign(v), txt: `${F.sig(Math.abs(v * c.EI0), 6)}${c.names[j]}` }); });
    if (Math.abs(cst) > 1e-10 || !t.length) t.push({ sign: Math.sign(cst), txt: n3(Math.abs(cst)) });
    return F.join(t);
  }
  const kCoef = e => 2 * e.r / e.L;
  const kName = (c, e) => `K<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>`;
  const kTxt = (c, e) => (pdNum(c) ? F.sig(kCoef(e) * c.EI0, 6) : `${U.trim(kCoef(e), 4)}<i>EI</i>`);
  /** Paso de K = 2EI/L. */
  function pdKHtml(c) {
    let h = '<p>Para cada barra se calcula la constante <b>K = 2EI/L</b>:</p>';
    c.elements.forEach(e => {
      const ei = pdNum(c) ? F.sig(e.r * c.EI0, 6) : eiTxt(e);
      h += F.eqLine(`${kName(c, e)} =`, `2EI/L = 2(${ei})/${n3(e.L)} = <b>${kTxt(c, e)}</b>`, pdNum(c) ? `${fu()}·${lu()}` : '');
    });
    return h + eiHtml(c, pdNum(c));
  }
  /** Ecuación de un extremo: forma general, datos reemplazados y forma simplificada. */
  function pdEndHtml(c, e, k) {
    const near = k === 0 ? e.S : e.E, far = k === 0 ? e.E : e.S, N = c.lab(near), Fr = c.lab(far);
    const has = id => c.rot.indexOf(id) >= 0, th = id => `θ<sub>${c.lab(id)}</sub>`;
    const hasPsi = c.nT && e.psi.some(p => Math.abs(p) > 1e-12), showPsi = c.nT > 0;
    const Kn = kName(c, e), mep = (a, b) => `MEP<sub>${c.lab(a)}${c.lab(b)}</sub>`;
    const val = id => (has(id) ? th(id) : '0');
    let gen, sub;
    // forma de clase: M_ij = MEP_ij + K(2θ_i + θ_j + 3Δ/L), M_ji = MEP_ji + K(θ_i + 2θ_j + 3Δ/L), con i = primer nudo de la barra
    const I = e.S, J = e.E, coef = id => (id === near ? '2' : '');
    const thv = id => (has(id) ? th(id) : '0');
    const termG = id => `${coef(id)}θ<sub>${c.lab(id)}</sub>`;
    const termS = id => (id === near ? `2${has(id) ? th(id) : '(0)'}` : thv(id));
    if (e.kind === 'rr') {
      gen = `${mep(near, far)} + ${Kn}(${termG(I)} + ${termG(J)}${showPsi ? ` + 3${dlName(c, e)}` : ''})`;
      sub = `${F.paren(n3(e.FEM[k]), e.FEM[k])} + ${kTxt(c, e)}(${termS(I)} + ${termS(J)}${hasPsi ? ` + 3(${dlTxt(c, e)})` : ''})`;
    } else if ((e.kind === 'rh' && k === 0) || (e.kind === 'hr' && k === 1)) {
      gen = `${mep(near, far)} ${F.MINUS} ${mep(far, near)}/2 + 1.5${Kn}(θ<sub>${N}</sub>${showPsi ? ` + ${dlName(c, e)}` : ''})`;
      sub = `${F.paren(n3(e.FEM[k]), e.FEM[k])} ${F.MINUS} ${F.paren(n3(e.FEM[1 - k]), e.FEM[1 - k])}/2 + 1.5(${kTxt(c, e)})(${val(near)}${hasPsi ? ` + (${dlTxt(c, e)})` : ''})`;
    } else {
      return F.eqLine(`${endName(c, e, k)} =`, `0 <small>(extremo articulado ${N})</small>`, '');
    }
    return F.eqLine(`${endName(c, e, k)} =`, gen, '') + F.eqLine('=', sub, '') + F.eqLine('=', pdLin(c, e.Mf[k].c, e.Mf[k].k), mu());
  }
  function pdEqHtml(c) {
    let h = '<p>Ecuaciones de pendiente-deflexión de cada barra ij (i: primer nudo, j: segundo nudo):</p>' +
      F.eqLine('', `M<sub>ij</sub> = MEP<sub>ij</sub> + K(2θ<sub>i</sub> + θ<sub>j</sub> + 3Δ/L)`, '') +
      F.eqLine('', `M<sub>ji</sub> = MEP<sub>ji</sub> + K(θ<sub>i</sub> + 2θ<sub>j</sub> + 3Δ/L), &nbsp; con K = 2EI/L`, '') +
      (c.elements.some(e => e.kind === 'rh' || e.kind === 'hr') ? F.eqLine('', `M<sub>nf</sub> = MEP<sub>nf</sub> ${F.MINUS} MEP<sub>fn</sub>/2 + 1.5K(θ<sub>n</sub> + Δ/L) <small>(si el extremo lejano f está articulado; M<sub>fn</sub> = 0)</small>`, '') : '') +
      (c.nT ? '<p class="rnote">Δ: desplazamiento relativo entre los extremos de la barra, perpendicular a ella (Δ/L = −ψ, positivo cuando la cuerda gira en sentido horario).</p>' : '');
    const fixed = c.endNodes.filter(id => c.rot.indexOf(id) < 0 && c.supAt(id) && SUP()[c.supAt(id).type].z);
    const notes = [];
    if (fixed.length) notes.push(`θ = 0 en ${fixed.map(c.lab).join(', ')} (empotramiento)`);
    if (!c.nT) notes.push('Δ = 0 en todas las barras, porque los apoyos no se desplazan');
    if (notes.length) h += `<p class="rnote">${notes.join('; ')}.</p>`;
    c.elements.forEach(e => {
      h += `<div class="seg-block"><h4>Barra ${e.name} <small>${kName(c, e)} = ${kTxt(c, e)}${pdNum(c) ? ` ${fu()}·${lu()}` : ''}</small></h4>` + pdEndHtml(c, e, 0) + pdEndHtml(c, e, 1) + '</div>';
    });
    return h;
  }
  /** Equilibrio de nudos y de ladeo, y el sistema de ecuaciones que resulta. */
  function pdEquilHtml(c) {
    let h = '<p>En cada nudo que puede girar, la suma de los momentos de extremo de las barras que llegan es igual al momento externo aplicado en el nudo (positivo antihorario):</p>';
    const rhs = i => -c.RO[i];
    c.eqs.forEach((q, i) => {
      if (q.kind === 'θ') {
        const L = c.lab(q.id), extTxt = Math.abs(q.ext) < 1e-12 ? '0' : n3(q.ext);
        h += `<div class="seg-block"><h4>Nudo ${L} <small>(${c.names[i]})</small></h4>`;
        if (q.Cch) h += `<p class="rnote">Incluye el momento ${n3(q.Cch)} ${mu()} que transmite el voladizo.</p>`;
        h += F.eqLine('ΣM = 0:', `${q.ends.map(({ e, k }) => endName(c, e, k)).join(' + ')} = ${extTxt}`, '');
        h += F.eqLine('', `${q.ends.map(({ e, k }) => `(${pdLin(c, e.Mf[k].c, e.Mf[k].k)})`).join(' + ')} = ${extTxt}`, '');
        h += F.eqLine('', `${pdLin(c, c.K[i], 0)} = <b>${n3(rhs(i))}</b>`, '') + '</div>';
      } else {
        const t = q.t, nm = c.names[i];
        h += `<div class="seg-block"><h4>Ecuación de ${nm} <small>(${c.swayInfo[t].desc})</small></h4><p class="rnote">Trabajo virtual con ${nm} = 1 y giros nulos: Σ (M<sub>ij</sub> + M<sub>ji</sub>)·ψ<sub>ij</sub> + Σ P·δ = 0. Equivale al equilibrio de fuerzas cortantes del piso.</p>`;
        const terms = q.ends.map(e => ({ sign: Math.sign(e.psi[t]), txt: `(${endName(c, e, 0)} + ${endName(c, e, 1)})(${n4(Math.abs(e.psi[t]))})` }));
        const wtxt = q.Wterms.length ? ' ' + (F.join(q.Wterms).charAt(0) === F.MINUS ? F.MINUS + ' ' + F.join(q.Wterms).slice(1) : '+ ' + F.join(q.Wterms)) : '';
        h += F.eqLine('', `${F.join(terms)}${wtxt} = 0`, '');
        h += F.eqLine('', `${pdLin(c, c.K[i].map(v => -v), 0)} = <b>${n3(c.RO[i])}</b>`, '') + '</div>';
      }
    });
    // sistema
    const sgn = i => (c.eqs[i].kind === 'θ' ? 1 : -1); // las de ladeo se escribieron con el signo cambiado
    h += '<h3>Sistema de ecuaciones</h3><div class="eqsys">' + c.K.map((row, i) => `<div>${pdLin(c, row.map(v => sgn(i) * v), 0)} = ${n3(sgn(i) * rhs(i))}</div>`).join('') + '</div>';
    return h;
  }
  /** Solución del sistema [A]{x} = {b}: regla de Cramer (hasta 3 incógnitas) o eliminación de Gauss.
      Con EI numérico x = θ (rad) y Δ; con EI simbólico x = EIθ y EIΔ. */
  function pdSolveHtml(c) {
    const n = c.n, S = pdS(c), A = c.K.map(r => r.map(v => v * S)), b = c.RO.map(v => -v), x = pdX(c), nf = pdF(c);
    const X = j => (pdNum(c) ? c.names[j] : `<i>EI</i>${c.names[j]}`), v4 = v => F.paren(nf(v), v), pp = v => `(${nf(v)})`;
    const det = rows => `<table class="mat det">${rows.map(r => '<tr>' + r.map(v => `<td>${nf(v)}</td>`).join('') + '</tr>').join('')}</table>`;
    const det2 = m => m[0][0] * m[1][1] - m[0][1] * m[1][0];
    const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const repl = j => A.map((r, i) => r.map((v, k) => (k === j ? b[i] : v)));
    const small = v => Math.abs(v) < 1e-12 * Math.max(1, S) ? 0 : v;
    let h = '';
    if (n === 1) {
      h += `<p>Una sola ecuación con una incógnita:</p>` + F.eqLine(`${X(0)} =`, `${v4(b[0])}/${v4(A[0][0])} = <b>${nf(x[0])}</b>`, '');
    } else if (n <= 3) {
      const D = n === 2 ? det2(A) : det3(A);
      h += '<p>Se resuelve por la <b>regla de Cramer</b>: cada incógnita es el cociente entre el determinante con su columna reemplazada por los términos independientes y el determinante del sistema.</p>';
      const exp2 = m => `${pp(m[0][0])}${pp(m[1][1])} ${F.MINUS} ${pp(m[0][1])}${pp(m[1][0])}`;
      h += `<div class="eq"><span class="eql">D =</span><span class="eqb">${det(A)} = ${n === 2 ? exp2(A) + ' = ' : ''}<b>${nf(D)}</b></span></div>`;
      for (let j = 0; j < n; j++) {
        const Mj = repl(j), Dj = n === 2 ? det2(Mj) : det3(Mj), nm = `D<sub>${j + 1}</sub>`;
        h += `<div class="eq"><span class="eql">${nm} =</span><span class="eqb">${det(Mj)} = ${n === 2 ? exp2(Mj) + ' = ' : ''}<b>${nf(Dj)}</b></span></div>`;
        h += F.eqLine(`${X(j)} =`, `${nm}/D = ${v4(Dj)}/${v4(D)} = <b>${nf(x[j])}</b>`, '');
      }
    } else {
      const aug = A.map((r, i) => r.concat([b[i]]));
      h += '<p>Se resuelve por <b>eliminación de Gauss</b>. Matriz aumentada [A | b]:</p>' + F.matBlock('[A | b]', aug.map(r => r.map(nf)));
      const U2 = aug.map(r => r.slice());
      for (let col = 0; col < n; col++) {
        let p = col;
        for (let r = col + 1; r < n; r++) if (Math.abs(U2[r][col]) > Math.abs(U2[p][col])) p = r;
        [U2[col], U2[p]] = [U2[p], U2[col]];
        for (let r = col + 1; r < n; r++) { const f = U2[r][col] / U2[col][col]; for (let k = col; k <= n; k++) U2[r][k] -= f * U2[col][k]; }
      }
      h += '<p>Después de anular los términos bajo la diagonal (con intercambio de filas cuando conviene):</p><div class="matwrap">' + F.matrix(U2.map(r => r.map(v => nf(small(v))))) + '</div>';
      h += '<p>Sustitución hacia atrás, desde la última ecuación:</p>';
      for (let i = n - 1; i >= 0; i--) {
        const terms = [];
        for (let j = i + 1; j < n; j++) if (small(U2[i][j]) !== 0) terms.push(`${F.MINUS} ${pp(U2[i][j])}${pp(x[j])}`);
        h += F.eqLine(`${X(i)} =`, `${terms.length ? `[${nf(U2[i][n])} ${terms.join(' ')}]` : v4(U2[i][n])}/${v4(U2[i][i])} = <b>${nf(x[i])}</b>`, '');
      }
    }
    h += '<h3>Resultado</h3>';
    if (pdNum(c)) {
      h += '<div class="eqres">' + c.q.map((v, j) => (j < c.nR
        ? `${c.names[j]} = ${F.sig(v, 6)} rad ${Math.abs(v) < 1e-15 ? '' : v > 0 ? '↺' : '↻'}`
        : `${c.names[j]} = ${F.sig(v, 6)} ${lu()}${U.u('disp') !== lu() ? ` = ${F.num(U.fromSI('disp', U.toSI('length', v)), 4)} ${U.u('disp')}` : ''}`)).join('<br>') + '</div>';
    } else h += resultsHtml(c);
    return h;
  }
  /* ---- aritmética decimal exacta con los números tal como se muestran ----
     Un valor es {m: BigInt, e} = m·10^e, así la suma de "−18.2042979 − 24.4623724 + 42.667"
     da exactamente 0.0003297 y no se confunde con cero. */
  const SUPD = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  /** texto mostrado ("−0.00125217", "7.96875×10⁻⁵", "1.2E-05"; "" = 1) → decimal exacto */
  function decOf(txt) {
    if (txt === '' || txt == null) return { m: 1n, e: 0 };
    let s = String(txt).replace(/−/g, '-').replace(/\s/g, ''), e = 0;
    const sx = s.match(/×10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/);
    if (sx) { e = +sx[1].replace('⁻', '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, d => SUPD.indexOf(d)); s = s.slice(0, sx.index); }
    const ex = s.match(/[eE]([+-]?\d+)$/);
    if (ex) { e += +ex[1]; s = s.slice(0, ex.index); }
    const neg = s[0] === '-';
    if (neg || s[0] === '+') s = s.slice(1);
    const [ip, fp = ''] = s.split('.');
    const m = BigInt((ip || '0') + fp);
    return { m: neg ? -m : m, e: e - fp.length };
  }
  const P10 = n => 10n ** BigInt(n);
  const dMul = (a, b) => ({ m: a.m * b.m, e: a.e + b.e });
  function dAdd(a, b) { const e = Math.min(a.e, b.e); return { m: a.m * P10(a.e - e) + b.m * P10(b.e - e), e }; }
  /** redondeo a d decimales (mitad lejos de cero) */
  function dRound(a, d) {
    if (-a.e <= d) return a;
    const f = P10(-a.e - d), r = a.m % f;
    let q = a.m / f;
    if (2n * (r < 0n ? -r : r) >= f) q += a.m < 0n ? -1n : 1n;
    return { m: q, e: -d };
  }
  const dNum = a => Number(`${a.m}e${a.e}`);
  const dSign = a => (a.m > 0n ? 1 : a.m < 0n ? -1 : 0);
  /** valor absoluto como decimal, sin ceros sobrantes */
  function dTxt(a) {
    let s = (a.m < 0n ? -a.m : a.m).toString();
    if (a.e >= 0) return s + '0'.repeat(a.e);
    const k = -a.e;
    s = s.padStart(k + 1, '0');
    return (s.slice(0, s.length - k) + '.' + s.slice(s.length - k)).replace(/0+$/, '').replace(/\.$/, '');
  }
  /** notación científica con n cifras significativas: 3.297×10⁻⁴ */
  function sciTxt(v, n = 4) {
    let e = Math.floor(Math.log10(Math.abs(v))), mm = v / Math.pow(10, e);
    if (Math.abs(+mm.toFixed(n - 1)) >= 10) { e++; mm /= 10; }
    return U.trim(mm, n - 1).replace('-', F.MINUS) + '×10' + String(e).replace('-', '⁻').replace(/\d/g, d => SUPD[d]);
  }
  /** resultado: 0 solo si es exactamente cero; un valor muy pequeño va en notación científica */
  const resTxt = v => (v === 0 ? '0' : Math.abs(v) < 1e-3 ? sciTxt(v, 4) : n3(v));

  /** Momentos finales: se reemplazan los valores de las incógnitas en cada ecuación. */
  function pdMomentsHtml(c) {
    let h = '<p>Se reemplazan los valores de las incógnitas en las ecuaciones de pendiente-deflexión. Cada resultado es la operación exacta con los números escritos; si no da exactamente cero, se escribe en notación científica.</p>';
    const S = pdS(c), x = pdX(c), nf = pdF(c), notes = [];
    c.elements.forEach(e => {
      h += `<div class="seg-block"><h4>Barra ${e.name}</h4>`;
      [0, 1].forEach(k => {
        const f = e.Mf[k], name = endName(c, e, k);
        const terms = [], P = [];
        let scale = Math.abs(f.k);
        f.c.forEach((v, j) => {
          if (Math.abs(v) <= 1e-10) return;
          const w = Math.abs(v * S);
          // 6 cifras significativas (2/3 → 0.666667) para que el redondeo casi no altere el resultado
          const coef = !pdNum(c) && Math.abs(w - 1) < 1e-9 ? '' : F.sig(w, 6);
          const xs = nf(x[j]);
          terms.push({ sign: Math.sign(v), txt: `${coef}(${xs})` });
          const p = dMul(decOf(coef), decOf(xs));
          P.push(v < 0 ? { m: -p.m, e: p.e } : p);
          scale += Math.abs(v * S * x[j]);
        });
        if (!terms.length) { h += F.eqLine(`${name} =`, `<b>${n3(e.Mend[k])}</b>`, mu()); return; }
        let K = null;
        if (Math.abs(f.k) > 1e-10) {
          const ks = n3(Math.abs(f.k));
          terms.push({ sign: Math.sign(f.k), txt: ks });
          K = decOf(ks);
          if (f.k < 0) K.m = -K.m;
        }
        const total = arr => arr.reduce(dAdd, K || { m: 0n, e: 0 });
        const rTxt = resTxt(dNum(total(P)));
        // productos intermedios con los decimales justos para que su suma dé el mismo resultado
        let mid = '';
        if (P.length + (K ? 1 : 0) > 1) {
          const dMax = Math.max(3, ...P.map(p => -p.e));
          let Pd = P;
          for (let d = 3; d <= dMax; d++) { Pd = P.map(p => dRound(p, d)); if (resTxt(dNum(total(Pd))) === rTxt) break; }
          const pt = Pd.map(p => ({ sign: dSign(p), txt: dTxt(p) }));
          if (K) pt.push({ sign: dSign(K), txt: dTxt(K) });
          mid = ` = ${F.join(pt)}`;
        }
        h += F.eqLine(`${name} =`, `${F.join(terms)}${mid} = <b>${rTxt}</b>`, mu());
        // valor sin redondear (el ruido de coma flotante de la computadora, < 10⁻⁹ del orden de los términos, es 0)
        const tv = e.Mend[k], tTxt = resTxt(Math.abs(tv) <= 1e-9 * scale ? 0 : tv);
        if (tTxt !== rTxt) notes.push(`${name}: con los números escritos da ${rTxt}; con todos los decimales da ${tTxt}`);
      });
      h += '</div>';
    });
    if (notes.length) h += `<p class="rnote">Los giros y los MEP se escriben redondeados, por eso la operación escrita puede no dar el valor exacto. ${notes.join(' · ')}. Los pasos siguientes usan los valores sin redondear.</p>`;
    return h + chkJoints(c) + checkHtml(c);
  }

  /* ======================= pendiente-deflexión ======================= */
  function pdBuild(model, res, cls) {
    const c = core(model, res);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    if (c.fail) return { steps, msg: c.fail };
    let h = `<p>Se desprecian las deformaciones axiales (barras axialmente rígidas). Las incógnitas son ${c.nT ? 'los giros de los nudos y los desplazamientos (ladeos) independientes' : 'los giros de los nudos'}: <b>${c.n}</b> en total.</p>` + dofHtml(c) + mergeHtml(c) + chainsHtml(c) + eiHtml(c, pdNum(c));
    h += `<figure class="rfig">${ARM.render.snapshot(model, null, { w: 680, h: 300, notes: dofNotes(c, null) })}<figcaption>Grados de libertad.</figcaption></figure>`;
    steps.push({ title: 'Grados de libertad', html: h });
    if (c.nT) steps.push({ title: 'Rotaciones de cuerda (ladeo)', html: chordHtml(c) });
    steps.push({ title: 'Momentos de empotramiento perfecto (MEP)', html: pdFemHtml(c) });
    steps.push({ title: 'Constante K = 2EI/L de cada barra', html: pdKHtml(c) });
    steps.push({ title: 'Ecuaciones de pendiente-deflexión', html: pdEqHtml(c) });
    steps.push({ title: 'Ecuaciones de equilibrio y sistema de ecuaciones', html: pdEquilHtml(c) });
    steps.push({ title: 'Solución del sistema', html: pdSolveHtml(c) });
    steps.push({ title: 'Momentos en los extremos', html: pdMomentsHtml(c) });
    shearSteps(c).forEach(s => steps.push(s));
    return { steps, figure: { reactions: false }, debug: dbg(c) };
  }

  function chkJoints(c) {
    const lines = c.eqs.filter(q => q.kind === 'θ').map(q => {
      const sum = q.ends.reduce((s, { e, k }) => s + e.Mend[k], 0);
      return `${c.lab(q.id)}: ${q.ends.map(({ e, k }) => endName(c, e, k)).join(' + ')} = ${n3(sum)} ${Math.abs(sum - q.ext) < 1e-6 * (1 + Math.abs(q.ext)) ? '✓' : '✗'}`;
    });
    return lines.length ? `<p class="rvals">Comprobación en los nudos: ${lines.join(' · ')}</p>` : '';
  }

  function dbg(c) {
    return { c, ok: c.ok, dif: c.dif, z: c.z, q: c.q };
  }

  /* ======================= rigidez directa (vigas) ======================= */
  function stiffTerms(c, i, j) {
    // contribuciones de cada barra al coeficiente K_ij
    const out = [];
    c.elements.forEach(e => {
      let v = 0;
      [0, 1].forEach(k => { const coefRow = c.eqs[i].kind === 'θ' ? (((k === 0 ? e.S : e.E) === c.eqs[i].id) ? e.Mf[k].c[j] : 0) : -e.psi[c.eqs[i].t] * e.Mf[k].c[j]; v += coefRow; });
      if (Math.abs(v) < 1e-12) return;
      let f = '';
      const L = n3(e.L), r = rTxt(e.r);
      if (i < c.nR && j < c.nR) {
        const same = i === j;
        if (same) f = e.kind === 'rr' ? `4${r}EI/${L}` : `3${r}EI/${L}`;
        else f = `2${r}EI/${L}`;
      } else if (i >= c.nR && j >= c.nR) {
        const pL = Math.abs(e.psi[i - c.nR] * e.L), qL = Math.abs(e.psi[j - c.nR] * e.L);
        if (Math.abs(pL - 1) < 1e-9 && Math.abs(qL - 1) < 1e-9) f = `${e.kind === 'rr' ? 12 : 3}${r}EI/${L}³`;
      } else {
        const t = (i >= c.nR ? i : j) - c.nR, pL = Math.abs(e.psi[t] * e.L);
        if (Math.abs(pL - 1) < 1e-9) f = `${e.kind === 'rr' ? 6 : 3}${r}EI/${L}²`;
      }
      out.push({ e, v, f });
    });
    return out;
  }

  function supGalleryD(c, resO, restr, title) {
    const cells = [];
    const mk = (m, r, o) => ARM.render.snapshot(m, r, Object.assign({ w: 440, h: 300, diagram: 'def', reactions: false }, o || {}));
    cells.push({ op: '', svg: mk(c.model, c.resR), cap: '<b>Estructura real</b>: los nudos giran y se desplazan.' });
    cells.push({ op: '=', svg: mk(restr, resO, { notes: c.rot.map((id, k) => ({ x: c.node(id).x, y: c.node(id).y, text: svgSub('R', `${k + 1}O`) })) }), cap: `<b>${title}</b>: todos los grados de libertad bloqueados, con las cargas.` });
    for (let j = 0; j < c.n; j++) {
      const v = unit(c, j);
      cells.push({ op: '+', svg: mk(c.model, modeRes(c, v, false), { loads: false, notes: dofNotes(c, v, j) }), cap: `<b>${c.names[j]} ×</b> sistema secundario ${j + 1}: ${c.names[j]} = 1, los demás bloqueados.` });
    }
    return `<div class="supgrid">${cells.map(x => `<figure class="supcell">${x.op ? `<span class="supop">${x.op}</span>` : ''}${x.svg}<figcaption>${x.cap}</figcaption></figure>`).join('')}</div><p class="rnote">Deformadas exageradas, cada una con su propia escala.</p>`;
  }

  /** Modelo con todos los grados de libertad restringidos (empotramientos ficticios). */
  function restrainedModel(c) {
    const m = JSON.parse(JSON.stringify(c.model));
    const fixNodes = new Set(c.rot.concat(c.swayInfo.map(s => s.id)));
    c.endNodes.forEach(id => { if (c.trans[id] && c.trans[id][0].concat(c.trans[id][1]).some(v => Math.abs(v) > 1e-12)) fixNodes.add(id); });
    fixNodes.forEach(id => {
      const i = m.supports.findIndex(s => s.node === id);
      const sp = { id: 900000 + id, node: id, type: 'fixed', angle: 0 };
      if (i >= 0) m.supports[i] = sp; else m.supports.push(sp);
    });
    return m;
  }

  function rdBuild(model, res, cls) {
    const c = core(model, res);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    if (c.fail) return { steps, msg: c.fail };
    let h = `<p>Se toman como incógnitas los desplazamientos de los nudos: los giros${c.nT ? ' y los desplazamientos verticales de los nudos sin apoyo' : ''}. Hay <b>${c.n}</b> grado${c.n > 1 ? 's' : ''} de libertad:</p>` + dofHtml(c) + mergeHtml(c) + chainsHtml(c) + eiHtml(c);
    h += `<figure class="rfig">${ARM.render.snapshot(model, null, { w: 680, h: 260, notes: dofNotes(c, null) })}<figcaption>Grados de libertad.</figcaption></figure>`;
    steps.push({ title: 'Grados de libertad', html: h });
    // sistema primario
    const restr = restrainedModel(c), resO = ARM.solver.analyze(restr);
    let hp = '<p><b>Sistema primario</b>: se bloquean todos los grados de libertad con restricciones ficticias (empotramientos), de modo que cada barra queda empotrada en sus dos extremos. Sus momentos son los de empotramiento perfecto:</p>' + femHtml(c);
    hp += `<figure class="rfig">${ARM.render.snapshot(restr, resO, { w: 680, h: 300, reactions: true })}<figcaption>Sistema primario (estructura restringida) con las cargas y las reacciones de las restricciones.</figcaption></figure>`;
    hp += '<p>Fuerza en cada restricción (positiva en el sentido del grado de libertad): la suma de los momentos de empotramiento de las barras que llegan al nudo, menos el momento aplicado en el nudo.</p>';
    c.eqs.forEach((q, i) => {
      const nm = `R<sub>${i + 1}O</sub>`;
      if (q.kind === 'θ') {
        const terms = q.ends.map(({ e, k }) => ({ sign: Math.sign(e.Mf[k].k), txt: n3(Math.abs(e.Mf[k].k)) })).filter(t => t.txt !== '0');
        if (Math.abs(q.ext) > 1e-12) terms.push({ sign: -Math.sign(q.ext), txt: n3(Math.abs(q.ext)) });
        hp += F.eqLine(`${nm} (${c.names[i]}) =`, terms.length > 1 ? `${F.join(terms)} = ${n3(c.RO[i])}` : n3(c.RO[i]), mu());
      } else hp += F.eqLine(`${nm} (${c.names[i]}) =`, `${n3(c.RO[i])}`, `${fu()} <small>(trabajo virtual de las cargas y de los momentos de empotramiento con ${c.names[i]} = 1)</small>`);
    });
    steps.push({ title: 'Sistema primario (estructura restringida)', html: hp });
    // sistemas secundarios
    let hk = '<p><b>Sistema secundario j</b>: se impone un desplazamiento unitario en el grado de libertad j con los demás bloqueados. Las fuerzas que aparecen en las restricciones son los coeficientes de rigidez K<sub>ij</sub>. Para una barra empotrada en ambos extremos: un giro unitario produce 4EI/L en ese extremo y 2EI/L en el otro; un desplazamiento perpendicular unitario, 6EI/L² en los momentos y 12EI/L³ en los cortantes (3EI/L, 3EI/L² y 3EI/L³ si el otro extremo es articulado).</p>';
    for (let j = 0; j < c.n; j++) {
      const v = unit(c, j);
      hk += `<h3>Sistema secundario ${j + 1}: ${c.names[j]} = 1</h3><figure class="rfig">${snapMode(c, v, false, dofNotes(c, v, j), { loads: false, h: 240 })}<figcaption>Deformada con ${c.names[j]} = 1 y los demás grados de libertad bloqueados.</figcaption></figure>`;
      for (let i = 0; i < c.n; i++) {
        const terms = stiffTerms(c, i, j);
        const val = c.K[i][j];
        const parts = terms.map(t => ({ sign: Math.sign(t.v), txt: t.f ? `${t.f}` : `${U.trim(Math.abs(t.v), 4)}EI` }));
        const nums = terms.map(t => ({ sign: Math.sign(t.v), txt: `${U.trim(Math.abs(t.v), 4)}EI` }));
        const body = terms.length ? `${F.join(parts)}${terms.some(t => t.f) ? ' = ' + F.join(nums) : ''}${terms.length > 1 ? ' = ' + U.trim(val, 4).replace('-', F.MINUS) + 'EI' : ''}` : '0';
        hk += F.eqLine(`K<sub>${i + 1}${j + 1}</sub> =`, body, terms.length ? `(${terms.map(t => 'barra ' + t.e.name).join(', ')})` : '');
      }
    }
    steps.push({ title: 'Sistemas secundarios: coeficientes de rigidez', html: hk });
    // ecuación matricial
    const lab = c.names;
    let hmx = '<p>La estructura real es el sistema primario más cada sistema secundario multiplicado por su desplazamiento. Como en la estructura real no hay restricciones, la fuerza total en cada una debe ser cero:</p>' + supGalleryD(c, resO, restr, 'Sistema primario');
    hmx += F.eqLine('', '{R<sub>O</sub>} + [K]{D} = {0}  ⇒  [K]{D} = −{R<sub>O</sub>}', '');
    hmx += `<div class="matrow">${F.matBlock('[K]', c.K.map(r => r.map(v => U.trim(v, 4).replace('-', F.MINUS))), { factor: '<i>EI</i>·', top: lab })}${F.matBlock('{R<sub>O</sub>}', c.RO.map(v => [n3(v)]), { right: lab })}</div>`;
    hmx += '<p class="rnote">[K] es simétrica (K<sub>ij</sub> = K<sub>ji</sub>).</p>';
    steps.push({ title: 'Ecuación de rigidez', html: hmx });
    steps.push({ title: 'Solución', html: F.eqLine('', '<i>EI</i>{D} = −[K]<sup>−1</sup>{R<sub>O</sub>}', '') + resultsHtml(c) });
    // superposición de momentos
    let hs = '<p>Momentos finales por superposición: M = FEM + Σ D<sub>j</sub>·m<sub>j</sub>, donde m<sub>j</sub> es el momento de extremo del sistema secundario j:</p>';
    const head = `<tr><th>Momento</th><th>FEM</th>${lab.map((nm, j) => `<th>por ${nm}</th>`).join('')}<th>Final (${mu()})</th></tr>`;
    hs += `<div class="tblwrap"><table class="rtbl"><thead>${head}</thead><tbody>${endMomentsTable(c, (e, k) => `<td>${n3(e.Mf[k].k)}</td>${e.Mf[k].c.map((v, j) => `<td>${n3(v * c.z[j])}</td>`).join('')}`)}</tbody></table></div>`;
    hs += chkJoints(c) + checkHtml(c);
    steps.push({ title: 'Momentos finales (superposición)', html: hs });
    shearSteps(c).forEach(s => steps.push(s));
    return { steps, figure: { reactions: false }, debug: dbg(c) };
  }

  /* ======================= restricciones cinemáticas (pórticos) ======================= */
  function rcBuild(model, res, cls) {
    const c = core(model, res);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    if (c.fail) return { steps, msg: c.fail };
    const nJ = c.endNodes.length;
    const nSupT = c.rowDesc.filter(r => r.kind === 's').length, nAx = c.elements.length;
    const rotFix = c.endNodes.filter(id => c.supAt(id) && SUP()[c.supAt(id).type].z).length;
    const hinged = nJ - rotFix - c.nR;
    let h = '<p>Hipótesis: barras <b>axialmente rígidas</b> (EA → ∞). Cada barra mantiene su longitud, lo que impone una <b>restricción cinemática</b> entre los desplazamientos de sus extremos: (u<sub>j</sub> − u<sub>i</sub>)·cos α + (v<sub>j</sub> − v<sub>i</sub>)·sen α = 0.</p>';
    h += `<ul class="rlist"><li>Desplazamientos lineales: ${nJ} nudos × 2 = ${2 * nJ}. Hay ${nSupT} restricciones de apoyo y ${nAx} de barras inextensibles${nSupT + nAx > 2 * nJ - c.nT ? ` (${2 * nJ - c.nT} independientes)` : ''} → quedan <b>${c.nT}</b>.</li>` +
      `<li>Giros: ${nJ} nudos − ${rotFix} empotrado${rotFix === 1 ? '' : 's'}${hinged ? ` − ${hinged} articulado${hinged > 1 ? 's' : ''} (su giro no es coordenada)` : ''} → quedan <b>${c.nR}</b>.</li></ul>`;
    h += `<p>En total, <b>${c.n}</b> coordenadas independientes:</p>`;
    h += dofHtml(c) + mergeHtml(c) + chainsHtml(c) + eiHtml(c);
    // relaciones de desplazamiento
    const fmtD = (id, d) => { const v = c.trans[id][d], t = []; v.forEach((x, k) => { if (Math.abs(x) > 1e-12) t.push({ sign: Math.sign(x), txt: `${Math.abs(Math.abs(x) - 1) < 1e-9 ? '' : U.trim(Math.abs(x), 4)}${c.names[c.nR + k]}` }); }); return F.join(t); };
    h += `<table class="rtbl"><thead><tr><th>Nudo</th><th>u (horizontal)</th><th>v (vertical)</th><th>θ</th></tr></thead><tbody>` +
      c.endNodes.map(id => `<tr><td>${c.lab(id)}</td><td>${fmtD(id, 0)}</td><td>${fmtD(id, 1)}</td><td>${c.rot.indexOf(id) >= 0 ? c.names[c.rot.indexOf(id)] : (c.supAt(id) && SUP()[c.supAt(id).type].z ? '0' : 'libre (articulado)')}</td></tr>`).join('') + '</tbody></table>';
    steps.push({ title: 'Restricciones cinemáticas y coordenadas', html: h });
    // configuraciones
    let hg = '<p>Cada coordenada se ilustra dándole el valor 1 con las demás en cero:</p><div class="supgrid">';
    for (let j = 0; j < c.n; j++) {
      const v = unit(c, j);
      hg += `<figure class="supcell">${ARM.render.snapshot(model, modeRes(c, v, false), { w: 440, h: 300, diagram: 'def', loads: false, notes: dofNotes(c, v, j) })}<figcaption><b>q<sub>${j + 1}</sub> = ${c.names[j]} = 1</b></figcaption></figure>`;
    }
    hg += '</div>';
    steps.push({ title: 'Configuraciones de las coordenadas', html: hg + (c.nT ? chordHtml(c).replace(/<figure[\s\S]*?<\/figure>/g, '') : '') });
    // matriz de compatibilidad
    const rowsA = [], rowLab = [], kBlocks = [], MF = [];
    c.elements.forEach(e => {
      if (e.kind === 'rr') { rowsA.push(e.phi[0], e.phi[1]); rowLab.push(`φ<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>`, `φ<sub>${c.lab(e.E)}${c.lab(e.S)}</sub>`); MF.push(e.FEMm[0], e.FEMm[1]); kBlocks.push({ e, k: e.kloc }); }
      else if (e.kind === 'rh') { rowsA.push(e.phi[0]); rowLab.push(`φ<sub>${c.lab(e.S)}${c.lab(e.E)}</sub>`); MF.push(e.FEMm[0]); kBlocks.push({ e, k: e.kloc }); }
      else if (e.kind === 'hr') { rowsA.push(e.phi[1]); rowLab.push(`φ<sub>${c.lab(e.E)}${c.lab(e.S)}</sub>`); MF.push(e.FEMm[1]); kBlocks.push({ e, k: e.kloc }); }
    });
    const qLab = c.names.map((nm, j) => `q<sub>${j + 1}</sub>`);
    let ha = '<p>Las deformaciones de cada barra son los giros de sus extremos respecto a la cuerda: φ<sub>i</sub> = θ<sub>i</sub> − ψ y φ<sub>j</sub> = θ<sub>j</sub> − ψ. Escritas en función de las coordenadas forman la matriz de compatibilidad: {φ} = [A]{q}.</p>';
    ha += `<div class="matrow">${F.matBlock('[A]', rowsA.map(r => r.map(v => U.trim(v, 4).replace('-', F.MINUS))), { top: qLab, right: rowLab })}</div>`;
    ha += '<p class="rnote">En una barra con un extremo articulado solo cuenta el extremo rígido (el giro del extremo articulado se elimina por condensación).</p>';
    steps.push({ title: 'Matriz de compatibilidad [A]', html: ha });
    // rigidez de barras
    let hk = '<p>Rigidez de cada barra en sus deformaciones: {M} = [k]{φ} + {M<sub>F</sub>}, con [k] = (2EI/L)[2 1; 1 2] o [3EI/L] si un extremo es articulado.</p><div class="matrow">';
    kBlocks.forEach(({ e, k }) => { hk += F.matBlock(`[k]<sub>${e.name}</sub>`, k.map(r => r.map(v => U.trim(v, 4))), { factor: '<i>EI</i>·' }); });
    hk += '</div>';
    steps.push({ title: 'Rigidez de las barras [k]', html: hk });
    // K global
    let hK = '<p>Matriz de rigidez de la estructura en las coordenadas independientes:</p>' + F.eqLine('', '[K] = [A]<sup>T</sup>[k][A]', '');
    hK += `<div class="matrow">${F.matBlock('[K]', c.K.map(r => r.map(v => U.trim(v, 4).replace('-', F.MINUS))), { factor: '<i>EI</i>·', top: qLab })}</div>`;
    steps.push({ title: 'Matriz de rigidez [K]', html: hK });
    // cargas
    const Qn = c.eqs.map(q => (q.kind === 'θ' ? q.ext : q.W));
    const AtMF = c.n ? Array.from({ length: c.n }, (_, j) => rowsA.reduce((s, r, i) => s + r[j] * MF[i], 0)) : [];
    let hq = '<p>Cargas en las coordenadas {Q}: en los giros, el momento aplicado en el nudo; en los desplazamientos, el trabajo de las cargas en esa configuración (Σ P·δ). Los momentos de empotramiento {M<sub>F</sub>} de las barras pasan a las coordenadas con [A]<sup>T</sup>:</p>';
    hq += `<div class="matrow">${F.matBlock('{Q}', Qn.map(v => [n3(v)]), { right: qLab })}${F.matBlock('{M<sub>F</sub>}', MF.map(v => [n3(v)]), { right: rowLab })}${F.matBlock('[A]<sup>T</sup>{M<sub>F</sub>}', AtMF.map(v => [n3(v)]))}</div>`;
    hq += F.eqLine('', '[K]{q} = {Q} − [A]<sup>T</sup>{M<sub>F</sub>}', '');
    steps.push({ title: 'Vector de cargas', html: femHtml(c) + hq });
    steps.push({ title: 'Solución', html: resultsHtml(c).replace(/θ<sub>/g, 'θ<sub>') });
    // deformaciones y momentos
    const phiV = rowsA.map(r => r.reduce((s, v, j) => s + v * c.z[j], 0));
    let hm = '<p>{φ} = [A]{q} y {M} = [k]{φ} + {M<sub>F</sub>}:</p>';
    hm += `<div class="matrow">${F.matBlock('<i>EI</i>{φ}', phiV.map(v => [n4(v)]), { right: rowLab })}</div>`;
    hm += `<table class="rtbl"><thead><tr><th>Momento</th><th>Valor (${mu()})</th></tr></thead><tbody>${endMomentsTable(c)}</tbody></table>` + chkJoints(c) + checkHtml(c);
    steps.push({ title: 'Deformaciones y momentos en los extremos', html: hm });
    shearSteps(c).forEach(s => steps.push(s));
    return { steps, figure: { reactions: false }, debug: dbg(c) };
  }

  ARM.stepsSlope = { check: (m, r, c) => checkCommon(m, r, c, ['viga', 'portico']), build: pdBuild, util: { core, modeRes } };
  ARM.stepsDirectStiff = { check: (m, r, c) => checkCommon(m, r, c, ['viga']), build: rdBuild };
  ARM.stepsKinematic = { check: (m, r, c) => checkCommon(m, r, c, ['portico']), build: rcBuild };
})(window.ARM = window.ARM || {});
