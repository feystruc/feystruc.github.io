/* Armazón — motor de cálculo: método matricial de rigidez para estructuras planas
   (Kassimali, cap. 17). Elemento de marco con 3 GL por nodo; las barras de armadura
   y las rótulas se tratan con liberación de momento por condensación estática.

   Convenciones:
   - Ejes globales X → derecha, Y → arriba, giros antihorarios positivos.
   - Fuerzas de extremo de barra Q en ejes locales (x del nodo inicial al final).
   - Fuerzas internas con la convención de viga (Kassimali §5.1): N tracción +,
     V + si empuja hacia arriba la parte izquierda, M + si comprime la fibra superior. */
(function (ARM) {
  'use strict';

  const SUPPORTS = {
    fixed:  { t: 1, n: 1, z: 1, name: 'Empotramiento', r: 3 },
    pin:    { t: 1, n: 1, z: 0, name: 'Articulación', r: 2 },
    roller: { t: 0, n: 1, z: 0, name: 'Rodillo', r: 1 },
    guided: { t: 0, n: 1, z: 1, name: 'Empotramiento deslizante', r: 2 },
  };

  const DIRS = {
    down: 'Vertical hacia abajo', up: 'Vertical hacia arriba', right: 'Horizontal a la derecha', left: 'Horizontal a la izquierda', perp: 'Perpendicular a la barra',
  };

  /** Vector unitario global de una dirección de carga sobre una barra (c, s = cos, sen). */
  function dirVec(dir, c, s) {
    switch (dir) {
      case 'up': return [0, 1];
      case 'right': return [1, 0];
      case 'left': return [-1, 0];
      case 'perp': return [s, -c];
      default: return [0, -1];
    }
  }

  function zeros(n, m) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = new Float64Array(m); return a; }

  /** Matriz de rigidez local del elemento de marco (Kassimali ec. 17.6). */
  function localK(E, A, I, L) {
    const ea = E * A / L, ei = E * I;
    const a = 12 * ei / L ** 3, b = 6 * ei / L ** 2, c = 4 * ei / L, d = 2 * ei / L;
    return [
      [ea, 0, 0, -ea, 0, 0],
      [0, a, b, 0, -a, b],
      [0, b, c, 0, -b, d],
      [-ea, 0, 0, ea, 0, 0],
      [0, -a, -b, 0, a, -b],
      [0, b, d, 0, -b, c],
    ];
  }

  /** Matriz de transformación [T] (Kassimali ec. 17.19). */
  function transT(c, s) {
    return [
      [c, s, 0, 0, 0, 0],
      [-s, c, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0],
      [0, 0, 0, c, s, 0],
      [0, 0, 0, -s, c, 0],
      [0, 0, 0, 0, 0, 1],
    ];
  }

  /** Cargas de barra expresadas en ejes locales. */
  function memberItems(loads, c, s, L) {
    const items = [];
    const clamp = v => Math.min(Math.max(+v || 0, 0), L);
    for (const ld of loads) {
      const g = dirVec(ld.dir, c, s);
      const ux = g[0] * c + g[1] * s, uy = -g[0] * s + g[1] * c;
      if (ld.kind === 'point') {
        items.push({ t: 'P', a: clamp(ld.a), px: ld.P * ux, py: ld.P * uy, src: ld.id });
      } else if (ld.kind === 'moment') {
        items.push({ t: 'M', a: clamp(ld.a), M: ld.M, src: ld.id });
      } else if (ld.kind === 'dist') {
        let a = clamp(ld.a), b = clamp(ld.b == null ? L : ld.b);
        let w1 = ld.w1, w2 = ld.w2;
        if (b < a) { const t = a; a = b; b = t; const w = w1; w1 = w2; w2 = w; }
        if (b - a < 1e-9) continue;
        items.push({ t: 'W', a, b, px1: w1 * ux, px2: w2 * ux, py1: w1 * uy, py2: w2 * uy, src: ld.id });
      }
    }
    return items;
  }

  const GAUSS4 = [
    [-0.8611363115940526, 0.3478548451374538], [-0.3399810435848563, 0.6521451548625461],
    [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538],
  ];

  /** Fuerzas de empotramiento {Qf} (cargas nodales equivalentes con funciones de Hermite,
      exactas para barras prismáticas). */
  function fixedEndForces(items, L) {
    const Q = [0, 0, 0, 0, 0, 0];
    const add = (x, px, py, m) => {
      const z = x / L, z2 = z * z, z3 = z2 * z;
      Q[0] -= px * (1 - z); Q[3] -= px * z;
      Q[1] -= py * (1 - 3 * z2 + 2 * z3);
      Q[2] -= py * L * (z - 2 * z2 + z3);
      Q[4] -= py * (3 * z2 - 2 * z3);
      Q[5] -= py * L * (z3 - z2);
      if (m) {
        Q[1] -= m * (6 * z2 - 6 * z) / L;
        Q[2] -= m * (1 - 4 * z + 3 * z2);
        Q[4] -= m * (6 * z - 6 * z2) / L;
        Q[5] -= m * (3 * z2 - 2 * z);
      }
    };
    for (const it of items) {
      if (it.t === 'P') add(it.a, it.px, it.py, 0);
      else if (it.t === 'M') add(it.a, 0, 0, it.M);
      else {
        const h = (it.b - it.a) / 2, mid = (it.a + it.b) / 2;
        for (const [g, w] of GAUSS4) {
          const x = mid + h * g, t = (x - it.a) / (it.b - it.a);
          add(x, (it.px1 + (it.px2 - it.px1) * t) * w * h, (it.py1 + (it.py2 - it.py1) * t) * w * h, 0);
        }
      }
    }
    return Q;
  }

  function inv2(m) {
    if (m.length === 1) return [[1 / m[0][0]]];
    const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
    return [[m[1][1] / det, -m[0][1] / det], [-m[1][0] / det, m[0][0] / det]];
  }

  /** Condensación estática de los GL liberados (rótulas). */
  function condense(k, Qf, rel) {
    if (!rel.length) return { k, Qf, inv: null };
    const keep = [0, 1, 2, 3, 4, 5].filter(i => rel.indexOf(i) < 0);
    const inv = inv2(rel.map(i => rel.map(j => k[i][j])));
    const kc = zeros(6, 6), Qc = [0, 0, 0, 0, 0, 0];
    for (const i of keep) {
      for (const j of keep) {
        let v = k[i][j];
        for (let p = 0; p < rel.length; p++) for (let q = 0; q < rel.length; q++) v -= k[i][rel[p]] * inv[p][q] * k[rel[q]][j];
        kc[i][j] = v;
      }
      let f = Qf[i];
      for (let p = 0; p < rel.length; p++) for (let q = 0; q < rel.length; q++) f -= k[i][rel[p]] * inv[p][q] * Qf[rel[q]];
      Qc[i] = f;
    }
    return { k: kc.map(r => Array.from(r)), Qf: Qc, inv };
  }

  /** Fuerzas internas (convención de viga) a la distancia x del nodo inicial. */
  function internalAt(mr, x) {
    const Q = mr.Q;
    let N = -Q[0], V = Q[1], M = -Q[2] + x * Q[1];
    for (const it of mr.items) {
      if (it.t === 'P') {
        if (it.a < x) { N -= it.px; V += it.py; M += it.py * (x - it.a); }
      } else if (it.t === 'M') {
        if (it.a < x) M -= it.M;
      } else if (x > it.a) {
        const xe = Math.min(x, it.b), t = xe - it.a, Lw = it.b - it.a, D = x - it.a;
        const kx = (it.px2 - it.px1) / Lw, ky = (it.py2 - it.py1) / Lw;
        N -= it.px1 * t + kx * t * t / 2;
        V += it.py1 * t + ky * t * t / 2;
        M += it.py1 * (D * t - t * t / 2) + ky * (D * t * t / 2 - t * t * t / 3);
      }
    }
    return { N, V, M };
  }

  /** Muestreo de N, V, M a lo largo de la barra, con saltos y puntos de V = 0. */
  function sampleMember(mr, n = 80) {
    const L = mr.L, eps = L * 1e-7;
    const xs = new Set();
    for (let k = 0; k <= n; k++) xs.add(L * k / n);
    const jumps = [];
    for (const it of mr.items) {
      const pts = it.t === 'W' ? [it.a, it.b] : [it.a];
      for (const p of pts) {
        if (p > eps) xs.add(p - eps);
        if (p < L - eps) xs.add(p + eps);
        jumps.push(p);
      }
    }
    let arr = Array.from(xs).sort((a, b) => a - b);
    let S = arr.map(x => Object.assign({ x }, internalAt(mr, x)));
    // raíces de V (máximos/mínimos de M) en tramos continuos
    const extra = [];
    for (let i = 0; i < S.length - 1; i++) {
      const A = S[i], B = S[i + 1];
      if (B.x - A.x < 3 * eps) continue; // salto
      if ((A.V > 0 && B.V < 0) || (A.V < 0 && B.V > 0)) {
        let lo = A.x, hi = B.x, vlo = A.V;
        for (let k = 0; k < 50; k++) {
          const mid = (lo + hi) / 2, vm = internalAt(mr, mid).V;
          if ((vm > 0) === (vlo > 0)) { lo = mid; vlo = vm; } else hi = mid;
        }
        const xr = (lo + hi) / 2;
        extra.push(Object.assign({ x: xr, root: true }, internalAt(mr, xr)));
      }
    }
    if (extra.length) S = S.concat(extra).sort((a, b) => a.x - b.x);
    return S;
  }

  /** Elástica local: u(x) axial y v(x) transversal, por integración de M/EI y N/EA. */
  function deflection(mr, n = 120) {
    const L = mr.L, EI = mr.E * mr.I, EA = mr.E * mr.A, u = mr.u;
    const out = [];
    let th = u[2], v = u[1], ax = u[0];
    let prev = internalAt(mr, 0), xPrev = 0;
    const vs = [v], as = [ax], xs = [0];
    for (let k = 1; k <= n; k++) {
      const x = L * k / n, f = internalAt(mr, x), h = x - xPrev;
      const thNew = th + h * (prev.M + f.M) / (2 * EI);
      v += h * (th + thNew) / 2;
      ax += h * (prev.N + f.N) / (2 * EA);
      th = thNew; prev = f; xPrev = x;
      vs.push(v); as.push(ax); xs.push(x);
    }
    const ev = u[4] - vs[n], eu = u[3] - as[n];
    for (let k = 0; k <= n; k++) out.push({ x: xs[k], u: as[k] + eu * xs[k] / L, v: vs[k] + ev * xs[k] / L });
    return out;
  }

  function extremes(S, key) {
    let max = -Infinity, min = Infinity, xmax = 0, xmin = 0;
    for (const p of S) {
      if (p[key] > max) { max = p[key]; xmax = p.x; }
      if (p[key] < min) { min = p[key]; xmin = p.x; }
    }
    return { max, min, xmax, xmin };
  }

  /* ======================= análisis ======================= */
  function analyze(model) {
    const res = { ok: false, errors: [], warnings: [], mechanism: null };
    const nodesAll = model.nodes;
    const used = new Set();
    model.members.forEach(b => { used.add(b.n1); used.add(b.n2); });
    const nodes = nodesAll.filter(n => used.has(n.id));
    if (!model.members.length) { res.errors.push('Dibuja al menos una barra.'); return res; }
    if (nodes.length < nodesAll.length) res.warnings.push('Hay nodos sin barras; se ignoran en el análisis.');

    const idx = new Map(nodes.map((n, i) => [n.id, i]));
    const nn = nodes.length, nd = 3 * nn;
    const K = zeros(nd, nd), P = new Float64Array(nd), Pf = new Float64Array(nd);
    const mat = model.material;
    const mems = [];
    // EI simbólico en vigas y pórticos: barras axialmente rígidas (solo interviene EI)
    const axFac = ARM.stiff && ARM.stiff.axialRigid(model) ? ARM.stiff.RIGID : 1;

    for (const b of model.members) {
      const i = idx.get(b.n1), j = idx.get(b.n2);
      const a = nodes[i], c2 = nodes[j];
      const dx = c2.x - a.x, dy = c2.y - a.y, L = Math.hypot(dx, dy);
      if (L < 1e-9) { res.errors.push('La barra ' + ARM.M.memberLabel(b.id) + ' tiene longitud cero.'); continue; }
      const c = dx / L, s = dy / L;
      const E = b.E > 0 ? b.E : mat.E, A = b.A > 0 ? b.A : mat.A;
      const truss = b.type === 'truss';
      const rel = [];
      if (truss || b.rel[0]) rel.push(2);
      if (truss || b.rel[1]) rel.push(5);
      let I = b.I > 0 ? b.I : mat.I;
      if (!(I > 0)) I = rel.length === 2 ? 1 : NaN;
      if (!(E > 0) || !(A > 0) || !(I > 0)) { res.errors.push('Revisa E, A e I de la barra ' + ARM.M.memberLabel(b.id) + '.'); continue; }
      const loads = model.memberLoads.filter(l => l.member === b.id);
      const items = memberItems(loads, c, s, L);
      const k0 = localK(E, A * axFac, I, L), Qf0 = fixedEndForces(items, L);
      const cd = condense(k0, Qf0, rel);
      const T = transT(c, s);
      const code = [3 * i, 3 * i + 1, 3 * i + 2, 3 * j, 3 * j + 1, 3 * j + 2];
      // K global del elemento = Tᵀ k T ; Ff = Tᵀ Qf
      const kT = zeros(6, 6);
      for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) { let v = 0; for (let p = 0; p < 6; p++) v += cd.k[r][p] * T[p][q]; kT[r][q] = v; }
      for (let r = 0; r < 6; r++) {
        let f = 0;
        for (let p = 0; p < 6; p++) f += T[p][r] * cd.Qf[p];
        Pf[code[r]] += f;
        for (let q = 0; q < 6; q++) { let v = 0; for (let p = 0; p < 6; p++) v += T[p][r] * kT[p][q]; K[code[r]][code[q]] += v; }
      }
      mems.push({ id: b.id, b, i, j, L, c, s, E, A: A * axFac, I, truss, rel, k0, Qf0, k: cd.k, Qf: cd.Qf, inv: cd.inv, T, code, items });
    }
    if (res.errors.length) return res;

    for (const l of model.nodalLoads) {
      const i = idx.get(l.node);
      if (i == null) { res.warnings.push('Una carga está en un nodo sin barras y se ignora.'); continue; }
      P[3 * i] += l.Fx || 0; P[3 * i + 1] += l.Fy || 0; P[3 * i + 2] += l.M || 0;
    }

    // apoyos
    const restr = new Uint8Array(nd); // 1 = apoyo, 2 = giro auxiliar (nodo articulado)
    const rotNodes = [];
    for (const sp of model.supports) {
      const i = idx.get(sp.node);
      if (i == null) continue;
      const f = SUPPORTS[sp.type];
      if (!f) continue;
      const ang = (sp.angle || 0) * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
      if (f.t && f.n) { restr[3 * i] = 1; restr[3 * i + 1] = 1; }
      else if (Math.abs(sa) < 1e-9) { if (f.n) restr[3 * i + 1] = 1; if (f.t) restr[3 * i] = 1; }
      else if (Math.abs(ca) < 1e-9) { if (f.n) restr[3 * i] = 1; if (f.t) restr[3 * i + 1] = 1; }
      else { rotNodes.push({ i, c: ca, s: sa }); if (f.t) restr[3 * i] = 1; if (f.n) restr[3 * i + 1] = 1; }
      if (f.z) restr[3 * i + 2] = 1;
    }
    // giros sin rigidez (todas las barras articuladas en el nodo) → GL auxiliar
    for (let i = 0; i < nn; i++) {
      const d = 3 * i + 2;
      if (restr[d]) continue;
      if (Math.abs(K[d][d]) < 1e-14) {
        restr[d] = 2;
        if (Math.abs(P[d]) > 1e-12) {
          res.errors.push('El momento aplicado en el nodo ' + ARM.M.nodeLabel(nodes[i].id) + ' no puede resistirse: todas las barras están articuladas en ese nodo.');
        }
      }
    }
    if (res.errors.length) return res;

    // apoyos inclinados: transformar los GL del nodo a ejes (t, n) del apoyo
    for (const r of rotNodes) {
      const a = 3 * r.i, b = a + 1;
      for (let q = 0; q < nd; q++) { const x = K[a][q], y = K[b][q]; K[a][q] = r.c * x + r.s * y; K[b][q] = -r.s * x + r.c * y; }
      for (let q = 0; q < nd; q++) { const x = K[q][a], y = K[q][b]; K[q][a] = r.c * x + r.s * y; K[q][b] = -r.s * x + r.c * y; }
      let x = P[a], y = P[b]; P[a] = r.c * x + r.s * y; P[b] = -r.s * x + r.c * y;
      x = Pf[a]; y = Pf[b]; Pf[a] = r.c * x + r.s * y; Pf[b] = -r.s * x + r.c * y;
    }

    const free = [], fixedD = [];
    for (let d = 0; d < nd; d++) (restr[d] ? fixedD : free).push(d);
    const nf = free.length;
    const D = new Float64Array(nd);
    if (nf) {
      const S = zeros(nf, nf), rhs = new Float64Array(nf), diag = new Float64Array(nf);
      for (let a = 0; a < nf; a++) {
        rhs[a] = P[free[a]] - Pf[free[a]];
        for (let b = 0; b < nf; b++) S[a][b] = K[free[a]][free[b]];
        diag[a] = S[a][a];
      }
      // eliminación de Gauss sin pivoteo (S es simétrica y definida positiva si la estructura es estable)
      for (let p = 0; p < nf; p++) {
        const piv = S[p][p];
        if (!(piv > 1e-10 * Math.abs(diag[p])) || !(diag[p] > 0)) {
          const d = free[p], ni = Math.floor(d / 3), comp = d % 3;
          res.mechanism = { node: nodes[ni].id, comp };
          const what = comp === 0 ? 'desplazarse en X' : comp === 1 ? 'desplazarse en Y' : 'girar';
          res.errors.push('Estructura inestable (mecanismo): el nodo ' + ARM.M.nodeLabel(nodes[ni].id) + ' puede ' + what + ' libremente. Revisa apoyos y rótulas.');
          res.K = K; res.nodes = nodes; res.mems = mems;
          return res;
        }
        const rowP = S[p];
        for (let r = p + 1; r < nf; r++) {
          const f = S[r][p] / piv;
          if (f === 0) continue;
          const row = S[r];
          for (let q = p; q < nf; q++) row[q] -= f * rowP[q];
          rhs[r] -= f * rhs[p];
        }
      }
      const x = new Float64Array(nf);
      for (let p = nf - 1; p >= 0; p--) {
        let v = rhs[p];
        for (let q = p + 1; q < nf; q++) v -= S[p][q] * x[q];
        x[p] = v / S[p][p];
      }
      free.forEach((d, a) => { D[d] = x[a]; });
    }

    // reacciones (en ejes del apoyo)
    const Rt = new Float64Array(nd);
    for (const d of fixedD) {
      if (restr[d] !== 1) continue;
      let v = Pf[d] - P[d];
      const row = K[d];
      for (let q = 0; q < nd; q++) v += row[q] * D[q];
      Rt[d] = v;
    }
    // volver a ejes globales
    for (const r of rotNodes) {
      const a = 3 * r.i, b = a + 1;
      let t = D[a], n = D[b]; D[a] = r.c * t - r.s * n; D[b] = r.s * t + r.c * n;
      t = Rt[a]; n = Rt[b]; Rt[a] = r.c * t - r.s * n; Rt[b] = r.s * t + r.c * n;
    }

    // desplazamientos nodales
    const disp = new Map();
    let maxT = 0;
    nodes.forEach((n, i) => {
      const o = { dx: D[3 * i], dy: D[3 * i + 1], rz: D[3 * i + 2], aux: restr[3 * i + 2] === 2 };
      disp.set(n.id, o);
      maxT = Math.max(maxT, Math.hypot(o.dx, o.dy));
    });

    // reacciones por apoyo
    const reactions = [];
    for (const sp of model.supports) {
      const i = idx.get(sp.node);
      if (i == null || !SUPPORTS[sp.type]) continue;
      reactions.push({ node: sp.node, type: sp.type, Rx: Rt[3 * i], Ry: Rt[3 * i + 1], M: restr[3 * i + 2] === 1 ? Rt[3 * i + 2] : 0, hasM: !!SUPPORTS[sp.type].z });
    }

    // fuerzas de extremo y diagramas
    const members = [];
    let maxV = 0;
    for (const mr of mems) {
      const ug = mr.code.map(d => D[d]);
      const u = [0, 0, 0, 0, 0, 0];
      for (let r = 0; r < 6; r++) { let v = 0; for (let p = 0; p < 6; p++) v += mr.T[r][p] * ug[p]; u[r] = v; }
      // giros reales en extremos articulados
      if (mr.rel.length) {
        const keep = [0, 1, 2, 3, 4, 5].filter(q => mr.rel.indexOf(q) < 0);
        const rhs = mr.rel.map(r => { let v = mr.Qf0[r]; for (const q of keep) v += mr.k0[r][q] * u[q]; return v; });
        mr.rel.forEach((r, p) => { let v = 0; for (let q = 0; q < mr.rel.length; q++) v -= mr.inv[p][q] * rhs[q]; u[r] = v; });
      }
      const Q = [0, 0, 0, 0, 0, 0];
      for (let r = 0; r < 6; r++) { let v = mr.Qf[r]; for (let p = 0; p < 6; p++) v += mr.k[r][p] * u[p]; Q[r] = v; }
      mr.u = u; mr.Q = Q;
      const samples = sampleMember(mr);
      const defl = deflection(mr);
      defl.forEach(p => { maxV = Math.max(maxV, Math.hypot(p.u, p.v)); });
      members.push({
        id: mr.id, L: mr.L, c: mr.c, s: mr.s, E: mr.E, A: mr.A, I: mr.I, truss: mr.truss, rel: mr.rel,
        Q, u, items: mr.items, samples, defl,
        ends: { Ni: -Q[0], Vi: Q[1], Mi: -Q[2], Nj: Q[3], Vj: -Q[4], Mj: Q[5] },
        ext: { N: extremes(samples, 'N'), V: extremes(samples, 'V'), M: extremes(samples, 'M') },
        k: mr.k, k0: mr.k0, T: mr.T, Qf: mr.Qf, code: mr.code,
      });
    }

    // comprobación de equilibrio global: Σ cargas + Σ reacciones = 0
    let Fx = 0, Fy = 0, Mz = 0;
    const addF = (x, y, fx, fy) => { Fx += fx; Fy += fy; Mz += x * fy - y * fx; };
    for (const l of model.nodalLoads) {
      const n = idx.has(l.node) ? nodes[idx.get(l.node)] : null;
      if (!n) continue;
      addF(n.x, n.y, l.Fx || 0, l.Fy || 0); Mz += l.M || 0;
    }
    for (const mr of mems) {
      const a = nodes[mr.i];
      const pos = x => [a.x + mr.c * x, a.y + mr.s * x];
      const glob = (px, py) => [px * mr.c - py * mr.s, px * mr.s + py * mr.c];
      for (const it of mr.items) {
        if (it.t === 'P') { const [x, y] = pos(it.a), [gx, gy] = glob(it.px, it.py); addF(x, y, gx, gy); }
        else if (it.t === 'M') Mz += it.M;
        else {
          const h = (it.b - it.a) / 2, mid = (it.a + it.b) / 2;
          for (const [g, w] of GAUSS4) {
            const xx = mid + h * g, t = (xx - it.a) / (it.b - it.a);
            const [x, y] = pos(xx);
            const [gx, gy] = glob((it.px1 + (it.px2 - it.px1) * t) * w * h, (it.py1 + (it.py2 - it.py1) * t) * w * h);
            addF(x, y, gx, gy);
          }
        }
      }
    }
    for (const r of reactions) { const n = nodes[idx.get(r.node)]; addF(n.x, n.y, r.Rx, r.Ry); Mz += r.M; }

    Object.assign(res, {
      ok: true, nodes, disp, reactions, members, maxDisp: Math.max(maxT, maxV),
      check: { Fx, Fy, M: Mz }, nFree: nf, K, D, restr: Array.from(restr),
    });
    return res;
  }

  ARM.solver = { analyze, internalAt, SUPPORTS, DIRS, dirVec, localK, transT, fixedEndForces, memberItems };
})(window.ARM = window.ARM || {});
