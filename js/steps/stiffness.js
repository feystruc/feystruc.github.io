/* Armazón — paso a paso: método matricial de rigidez.
   Formulación según el tipo: armadura (2 GL/nodo: x, y), viga (2 GL/nodo: v, θ, sin
   deformación axial) y marco (3 GL/nodo). Grados de libertad libres numerados primero
   y restringidos después; ensamblaje por números de código. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt, S = ARM.solver;

  const COMP = {
    truss: ['x', 'y'],
    beam: ['y', 'r'],
    frame: ['x', 'y', 'r'],
  };
  const COMP_NAME = { x: 'desplazamiento horizontal', y: 'desplazamiento vertical', r: 'giro' };
  const COMP_IDX = { x: 0, y: 1, r: 2 }; // índice en el elemento de marco de 6 GL
  const kindOf = c => (c === 'r' ? 'r' : 't');

  function formulation(model, cls) {
    if (cls.type === 'armadura' && !model.memberLoads.length) return 'truss';
    if (cls.type === 'viga') {
      const horiz = model.members.every(b => Math.abs(F.geom(b).s) < 1e-9);
      const noAxial = model.nodalLoads.every(l => !l.Fx) &&
        model.memberLoads.every(l => l.kind === 'moment' || l.dir === 'down' || l.dir === 'up' || l.dir === 'perp');
      const aligned = model.supports.every(sp => Math.abs(Math.sin((sp.angle || 0) * Math.PI / 180)) < 1e-9 || !(sp.type === 'roller' || sp.type === 'guided'));
      if (horiz && noAxial && aligned) return 'beam';
    }
    return 'frame';
  }

  /** Restricciones de un nodo (x, y, r). Con un apoyo inclinado (rodillo o deslizante sobre una superficie
      inclinada) los GL de traslación se toman en los ejes del apoyo: x → t (paralelo a la superficie),
      y → n (normal), e incl = ángulo en radianes. */
  function restraints(sp) {
    const f = S.SUPPORTS[sp.type];
    const ang = (sp.angle || 0) * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
    const r = { x: 0, y: 0, r: f.z, incl: null };
    if (f.t && f.n) { r.x = 1; r.y = 1; }
    else if (Math.abs(s) < 1e-9) { r.y = f.n; r.x = f.t; }
    else if (Math.abs(c) < 1e-9) { r.x = f.n; r.y = f.t; }
    else { r.x = f.t; r.y = f.n; r.incl = ang; }
    return r;
  }

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (!res.ok) return 'La estructura es inestable o tiene datos por revisar.';
    if (ARM.stiff.base(model) === 'EI' && formulation(model, cls) === 'frame') return 'Con EI simbólico no se puede: en pórticos el método matricial combina EA y EI, así que necesita valores numéricos.';
    return null;
  }

  /* ---------- conversión de unidades por grado de libertad ---------- */
  const fF = c => (kindOf(c) === 't' ? U.toSI('force', 1) : U.toSI('moment', 1));   // fila (fuerza)
  const fD = c => (kindOf(c) === 't' ? U.toSI('length', 1) : 1);                    // columna (desplazamiento)
  /* EI o AE simbólicos (vigas y armaduras): matrices como EI·[ ] o AE·[ ] y desplazamientos como EI·d */
  let SK = null;
  const kDisp = (v, ci, cj) => F.sig(v * fD(cj) / fF(ci) / (SK ? SK.disp : 1));
  const fDisp = (v, c) => F.sig(v / fF(c));
  const dDisp = (v, c) => F.sig(v / fD(c) * (SK ? SK.disp : 1), 5);
  const fUnit = c => (kindOf(c) === 't' ? U.u('force') : U.u('moment'));
  const dUnit = c => (kindOf(c) === 't' ? U.u('length') : 'rad');

  function solveSys(A, b) {
    const n = b.length, a = A.map((r, i) => r.slice().concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      [a[c], a[p]] = [a[p], a[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
    }
    return a.map((r, i) => r[n] / r[i]);
  }

  function build(model, res, cls) {
    const form = formulation(model, cls);
    const comps = COMP[form];
    const sb = ARM.stiff.base(model);
    SK = sb && form !== 'frame' ? { b: sb, disp: ARM.stiff.refDisp(model, sb) } : null;
    const fac = o => (SK ? Object.assign({ factor: SK.b + '·' }, o || {}) : o);
    const pv = s => (SK ? SK.b + '·' + s : s);
    const dU = c => (SK ? ARM.stiff.coef(model, 1, kindOf(c) === 't' ? 'disp' : 'rot', SK.b).unit + '/' + SK.b : dUnit(c));
    const used = F.usedNodes(model);
    const nodes = model.nodes.filter(n => used.has(n.id));
    const mat = model.material;

    // ---- grados de libertad ----
    const dof = new Map(); // nodeId → {c: number|null}
    const rigidAt = id => M.membersAt(id).some(b => b.type !== 'truss' && !(b.n1 === id ? b.rel[0] : b.rel[1]));
    const list = [];
    const incl = new Map(); // nodo con apoyo inclinado → ángulo (rad)
    nodes.forEach(n => {
      const sp = M.support(n.id), rs = sp && S.SUPPORTS[sp.type] ? restraints(sp) : { x: 0, y: 0, r: 0 };
      if (rs.incl != null) incl.set(n.id, rs.incl);
      comps.forEach(c => {
        let st = rs[c] ? 'R' : 'F';
        if (c === 'r' && !rs.r && !rigidAt(n.id)) st = 'A'; // giro sin rigidez: no es GL
        list.push({ node: n.id, c, st });
      });
    });
    let k = 0;
    list.forEach(d => { if (d.st === 'F') d.num = ++k; });
    const NDOF = k;
    list.forEach(d => { if (d.st === 'R') d.num = ++k; });
    list.forEach(d => { if (!dof.has(d.node)) dof.set(d.node, {}); dof.get(d.node)[d.c] = d.st === 'A' ? null : d.num; });
    const NR = k - NDOF;
    const dofList = list.filter(d => d.st !== 'A').sort((a, b) => a.num - b.num);
    const compOf = num => dofList.find(d => d.num === num).c;
    const numLabel = d => `${d.num}`;
    const compName = (id, c) => (incl.has(id) && c !== 'r' ? (c === 'x' ? 'desplazamiento paralelo a la superficie del apoyo' : 'desplazamiento normal a la superficie del apoyo') : COMP_NAME[c]);
    const degTxt = a => U.fix(a * 180 / Math.PI, 2) + '°';
    void numLabel;

    const steps = [];
    const formTxt = { truss: 'elemento de armadura: 2 grados de libertad por nodo (desplazamientos horizontal y vertical)',
      beam: 'elemento de viga: 2 grados de libertad por nodo (desplazamiento vertical y giro); se desprecia la deformación axial',
      frame: 'elemento de marco: 3 grados de libertad por nodo (desplazamientos horizontal y vertical, y giro)' }[form];
    steps.push({ title: 'Clasificación y tipo de elemento', html: ARM.reportUtil.classHtml(cls) + `<p>Se usa el ${formTxt}.</p>` });

    // ---- modelo analítico ----
    const nodeRows = nodes.map((n, i) => {
      const d = dof.get(n.id), inc = incl.has(n.id);
      const tag = c => (inc && c !== 'r' ? ` <small>(${c === 'x' ? 't' : 'n'})</small>` : '');
      return `<tr><td>${i + 1} (${M.nodeLabel(n.id)})${inc ? ' *' : ''}</td><td>${F.q('length', n.x)}</td><td>${F.q('length', n.y)}</td>` +
        comps.map(c => `<td>${d[c] == null ? '—' : (d[c] > NDOF ? `<span class="rst">${d[c]}</span>` : `<b>${d[c]}</b>`)}${tag(c)}</td>`).join('') + '</tr>';
    }).join('');
    const inclTxt = incl.size ? '<p class="rnote">* Apoyo inclinado: ' + Array.from(incl).map(([id, a]) => `en ${M.nodeLabel(id)} la superficie forma ${degTxt(a)} con la horizontal`).join('; ') +
      '. En ese nodo los grados de libertad de traslación se toman en los ejes del apoyo: <i>t</i>, paralelo a la superficie (libre), y <i>n</i>, normal a ella (restringido). Así la restricción queda en un solo grado de libertad y la reacción es la fuerza normal.</p>' : '';
    const anySec = (model.sections || []).length > 0;
    const memRows = model.members.map((b, i) => {
      const g = F.geom(b), sc = M.sectionOf(b);
      return `<tr><td>${i + 1} (${M.memberLabel(b.id)})</td><td>${M.nodeLabel(b.n1)}</td><td>${M.nodeLabel(b.n2)}</td><td>${F.q('length', g.L)}</td><td>${F.num(g.c, 4)}</td><td>${F.num(g.s, 4)}</td>${anySec ? `<td>${sc ? sc.name : '—'}</td>` : ''}</tr>`;
    }).join('');
    const compHdr = comps.map(c => `<th>${c === 'x' ? 'GL x' : c === 'y' ? 'GL y' : 'GL θ'}</th>`).join('');
    steps.push({ title: 'Modelo analítico y números de código', html:
      `<table class="rtbl"><thead><tr><th>Nodo</th><th>x (${U.u('length')})</th><th>y (${U.u('length')})</th>${compHdr}</tr></thead><tbody>${nodeRows}</tbody></table>
      <p>Grados de libertad libres: <b>NGL = ${NDOF}</b> (numerados primero). Restricciones de apoyo: <b>NR = ${NR}</b> (numeradas de ${NDOF + 1} a ${NDOF + NR}).</p>` + inclTxt +
      (list.some(d => d.st === 'A') ? '<p class="rnote">"—": giro de un nodo donde todas las barras están articuladas; no aporta rigidez y no se toma como grado de libertad.</p>' : '') +
      `<table class="rtbl"><thead><tr><th>Barra</th><th>Inicio</th><th>Fin</th><th>L (${U.u('length')})</th><th>cos θ</th><th>sen θ</th>${anySec ? '<th>Sección</th>' : ''}</tr></thead><tbody>${memRows}</tbody></table>` });

    // ---- matrices de cada barra ----
    const Sm = Array.from({ length: NDOF }, () => new Array(NDOF).fill(0));
    const Pf = new Array(NDOF).fill(0);
    const elems = [];
    let mhtml = '';
    model.members.forEach((b, mi) => {
      const g = F.geom(b);
      const E = b.E > 0 ? b.E : mat.E, A = b.A > 0 ? b.A : mat.A;
      const truss = b.type === 'truss';
      const rel = [];
      if (truss || b.rel[0]) rel.push(2);
      if (truss || b.rel[1]) rel.push(5);
      let I = b.I > 0 ? b.I : mat.I;
      if (!(I > 0)) I = 1;
      const loads = model.memberLoads.filter(l => l.member === b.id);
      const items = S.memberItems(loads, g.c, g.s, g.L);
      const k6 = S.localK(E, A, I, g.L), Qf6 = S.fixedEndForces(items, g.L);
      // condensación (rótulas) con la misma rutina que el motor
      const keep = [0, 1, 2, 3, 4, 5].filter(i => rel.indexOf(i) < 0);
      let kc = k6.map(r => r.slice()), Qc = Qf6.slice();
      if (rel.length) {
        const sub = rel.map(i => rel.map(j => k6[i][j]));
        const inv = sub.length === 1 ? [[1 / sub[0][0]]] : (() => { const d = sub[0][0] * sub[1][1] - sub[0][1] * sub[1][0]; return [[sub[1][1] / d, -sub[0][1] / d], [-sub[1][0] / d, sub[0][0] / d]]; })();
        kc = k6.map(() => new Array(6).fill(0)); Qc = new Array(6).fill(0);
        for (const i of keep) {
          for (const j of keep) { let v = k6[i][j]; rel.forEach((p, a) => rel.forEach((q, c) => { v -= k6[i][p] * inv[a][c] * k6[q][j]; })); kc[i][j] = v; }
          let f = Qf6[i]; rel.forEach((p, a) => rel.forEach((q, c) => { f -= k6[i][p] * inv[a][c] * Qf6[q]; })); Qc[i] = f;
        }
      }
      // índices del elemento según la formulación
      const idx = form === 'truss' ? [0, 1, 3, 4] : form === 'beam' ? [1, 2, 4, 5] : [0, 1, 2, 3, 4, 5];
      const ecomps = form === 'truss' ? ['x', 'y', 'x', 'y'] : form === 'beam' ? ['y', 'r', 'y', 'r'] : ['x', 'y', 'r', 'x', 'y', 'r'];
      const T6 = S.transT(g.c, g.s);
      let k, T, Qf;
      if (form === 'truss') {
        // local de armadura: solo términos axiales
        k = [[1, 0, -1, 0], [0, 0, 0, 0], [-1, 0, 1, 0], [0, 0, 0, 0]].map(r => r.map(v => v * E * A / g.L));
        T = [[g.c, g.s, 0, 0], [-g.s, g.c, 0, 0], [0, 0, g.c, g.s], [0, 0, -g.s, g.c]];
        Qf = [0, 0, 0, 0];
      } else {
        k = idx.map(i => idx.map(j => kc[i][j]));
        Qf = idx.map(i => Qc[i]);
        T = idx.map(i => idx.map(j => T6[i][j]));
      }
      const n = idx.length;
      const mul = (A1, B1) => A1.map((r, i) => B1[0].map((_, j) => r.reduce((s, _v, p) => s + A1[i][p] * B1[p][j], 0)));
      const tr = A1 => A1[0].map((_, j) => A1.map(r => r[j]));
      // extremo en un apoyo inclinado: {v_global} = [N]{v_apoyo} → [T′] = [T][N]
      const Tm = T;
      let Nmat = null;
      const a1 = incl.get(b.n1), a2 = incl.get(b.n2);
      if (a1 != null || a2 != null) {
        Nmat = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
        const put = (o, a) => { const ca = Math.cos(a), sa = Math.sin(a); Nmat[o][o] = ca; Nmat[o][o + 1] = -sa; Nmat[o + 1][o] = sa; Nmat[o + 1][o + 1] = ca; };
        if (a1 != null) put(0, a1);
        if (a2 != null) put(n / 2, a2);
        T = mul(Tm, Nmat);
      }
      const K = mul(mul(tr(T), k), T);
      const Ff = tr(T).map(r => r.reduce((s, v, p) => s + v * Qf[p], 0));
      const nd1 = dof.get(b.n1), nd2 = dof.get(b.n2);
      const code = form === 'truss' ? [nd1.x, nd1.y, nd2.x, nd2.y] : form === 'beam' ? [nd1.y, nd1.r, nd2.y, nd2.r] : [nd1.x, nd1.y, nd1.r, nd2.x, nd2.y, nd2.r];
      // ensamblaje
      for (let i = 0; i < n; i++) {
        if (code[i] == null || code[i] > NDOF) continue;
        Pf[code[i] - 1] += Ff[i];
        for (let j = 0; j < n; j++) if (code[j] != null && code[j] <= NDOF) Sm[code[i] - 1][code[j] - 1] += K[i][j];
      }
      elems.push({ b, g, k, T, K, Qf, Ff, code, ecomps, n, E, A, I, Nmat });
      const codeLab = code.map(c => (c == null ? '—' : String(c)));
      const isIdent = T.every((r, i) => r.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) < 1e-12));
      const tn = Nmat ? '[T′]' : '[T]';
      const inclHtml = Nmat
        ? `<p class="rnote">El extremo ${[a1 != null ? M.nodeLabel(b.n1) : null, a2 != null ? M.nodeLabel(b.n2) : null].filter(Boolean).join(' y ')} está en un apoyo inclinado: sus desplazamientos se expresan en los ejes del apoyo (t, n) con [N], de modo que {v<sub>global</sub>} = [N]{v} y la transformación de la barra es [T′] = [T][N].</p>` +
          '<div class="matrow">' + F.matBlock('[T]', Tm.map(r => r.map(v => F.num(v, 4)))) + F.matBlock('[N]', Nmat.map(r => r.map(v => F.num(v, 4)))) + '</div>' +
          F.matBlock('[T′] = [T][N]', T.map(r => r.map(v => F.num(v, 4))))
        : '';
      const relTxt = truss ? '' : rel.length === 2 ? 'Articulada en ambos extremos: matriz modificada (sin rigidez a flexión).' : rel.length ? `Articulada en el ${rel[0] === 2 ? 'inicio' : 'final'}: matriz de rigidez modificada por la rótula.` : '';
      const secB = M.sectionOf(b);
      mhtml += `<div class="mem-block"><h3>Barra ${mi + 1} (${M.memberLabel(b.id)}) <small>${M.nodeLabel(b.n1)} → ${M.nodeLabel(b.n2)}${secB ? ` · sección ${secB.name}` : ''}</small></h3>
        <p class="rvals">L = ${F.qu('length', g.L)} · cos θ = ${F.num(g.c, 4)} · sen θ = ${F.num(g.s, 4)} · ${SK ? ARM.stiff.mult(SK.b === 'AE' ? ARM.stiff.nA(model, b) : ARM.stiff.nI(model, b), SK.b) : `E = ${F.qu('E', E, 4)} · A = ${F.qu('A', A, 4)}${form !== 'truss' ? ` · I = ${F.qu('I', I, 2)}` : ''}`}</p>` +
        (relTxt ? `<p class="rnote">${relTxt}</p>` : '') +
        (form === 'truss' && !SK ? `<p class="rnote">Rigidez axial: EA/L = ${F.sig(E * A / g.L / (U.toSI('force', 1) / U.toSI('length', 1)))} ${U.u('force')}/${U.u('length')}</p>` : '') +
        (SK ? `<p class="rnote">${SK.b} queda indicado: la matriz se escribe como ${SK.b}·[ ]${SK.b === 'AE' ? ', con AE/L' : ''}.</p>` : '') +
        F.matBlock('[k]', k.map((r, i) => r.map((v, j) => kDisp(v, ecomps[i], ecomps[j]))), fac()) +
        (Nmat ? inclHtml : isIdent ? '<p class="rnote">Los ejes locales coinciden con los globales: [T] = [I] y [K] = [k].</p>' : F.matBlock('[T]', T.map(r => r.map(v => F.num(v, 4))))) +
        (isIdent ? '' : F.matBlock(`[K] = ${tn}ᵀ[k]${tn}`, K.map((r, i) => r.map((v, j) => kDisp(v, ecomps[i], ecomps[j]))), fac({ top: codeLab, right: codeLab }))) +
        (isIdent ? F.matBlock('[K]', K.map((r, i) => r.map((v, j) => kDisp(v, ecomps[i], ecomps[j]))), fac({ top: codeLab, right: codeLab })) : '') +
        (Qf.some(v => Math.abs(v) > 1e-12)
          ? `<p class="rnote">Fuerzas de empotramiento por las cargas de la barra (ejes locales):</p>` +
            F.matBlock('{Q<sub>f</sub>}', Qf.map((v, i) => [fDisp(v, ecomps[i])])) +
            (isIdent ? '' : F.matBlock(`{F<sub>f</sub>} = ${tn}ᵀ{Q<sub>f</sub>}`, Ff.map((v, i) => [fDisp(v, ecomps[i])]), { right: codeLab }))
          : '') +
        '</div>';
    });
    steps.push({ title: 'Matrices de rigidez de las barras', html: `<p class="rnote">Unidades: fuerzas en ${U.u('force')}, momentos en ${U.u('moment')}, longitudes en ${U.u('length')}, giros en rad. Los números junto a [K] son los números de código de cada fila y columna.</p>` + mhtml });

    // ---- vector de cargas nodales ----
    const P = new Array(NDOF).fill(0);
    /** Componentes de una carga nodal en los GL del nodo (ejes del apoyo si es inclinado). */
    const nodeComps = l => {
      const a = incl.get(l.node), fx = l.Fx || 0, fy = l.Fy || 0;
      if (a == null) return { x: fx, y: fy, r: l.M || 0 };
      const ca = Math.cos(a), sa = Math.sin(a);
      return { x: fx * ca + fy * sa, y: -fx * sa + fy * ca, r: l.M || 0 };
    };
    model.nodalLoads.forEach(l => {
      const d = dof.get(l.node);
      if (!d) return;
      const put = (c, v) => { if (d[c] != null && d[c] <= NDOF && v) P[d[c] - 1] += v; };
      const lc = nodeComps(l);
      if (form !== 'beam') put('x', lc.x);
      put('y', lc.y);
      if (form !== 'truss') put('r', lc.r);
    });
    const labs = Array.from({ length: NDOF }, (_, i) => String(i + 1));
    const dcomp = labs.map((_, i) => compOf(i + 1));
    if (!NDOF) {
      steps.push({ title: 'Ensamblaje', html: '<p>Todos los grados de libertad están restringidos: no hay desplazamientos desconocidos.</p>' });
    } else {
      steps.push({ title: 'Ensamblaje de la matriz de rigidez de la estructura', html:
        '<p>Cada término K<sub>ij</sub> de las barras se suma en la posición (código i, código j) de [S], solo para códigos ≤ NGL.</p>' +
        F.matBlock('[S]', Sm.map((r, i) => r.map((v, j) => kDisp(v, dcomp[i], dcomp[j]))), fac({ top: labs, right: labs })) +
        '<div class="matrow">' +
        F.matBlock('{P}', P.map((v, i) => [fDisp(v, dcomp[i])]), { right: labs }) +
        F.matBlock('{P<sub>f</sub>}', Pf.map((v, i) => [fDisp(v, dcomp[i])]), { right: labs }) + '</div>' +
        '<p class="rnote">{P}: cargas aplicadas en los nodos. {P<sub>f</sub>}: suma de las fuerzas de empotramiento de las barras.' +
        (incl.size ? ' En el nodo con apoyo inclinado, la carga se descompone en los ejes del apoyo: P<sub>t</sub> = F<sub>x</sub> cos α + F<sub>y</sub> sen α, P<sub>n</sub> = −F<sub>x</sub> sen α + F<sub>y</sub> cos α.' : '') + '</p>' });
    }

    // ---- solución ----
    const rhs = P.map((v, i) => v - Pf[i]);
    const d = NDOF ? solveSys(Sm, rhs) : [];
    if (NDOF) {
      const dl = dofList.filter(x => x.num <= NDOF);
      steps.push({ title: 'Desplazamientos de los nodos', html:
        '<p>Se resuelve [S]{d} = {P} − {P<sub>f</sub>}' + (SK ? `; como [S] = ${SK.b}·[S′], queda ${SK.b}·{d} = [S′]<sup>−1</sup>({P} − {P<sub>f</sub>})` : '') + ':</p><div class="matrow">' +
        F.matBlock('{P} − {P<sub>f</sub>}', rhs.map((v, i) => [fDisp(v, dcomp[i])]), { right: labs }) +
        F.matBlock(pv('{d}'), d.map((v, i) => [dDisp(v, dcomp[i])]), { right: labs }) + '</div>' +
        '<ul class="rlist">' + dl.map(x => `<li><i>d</i><sub>${x.num}</sub> = ${dDisp(d[x.num - 1], x.c)} ${dU(x.c)} — ${compName(x.node, x.c)} del nodo ${M.nodeLabel(x.node)}</li>`).join('') + '</ul>' +
        (incl.size ? '<p class="rnote">En el apoyo inclinado, el desplazamiento global es u = d<sub>t</sub> cos α, v = d<sub>t</sub> sen α (d<sub>n</sub> = 0).</p>' : '') });
    }

    // ---- fuerzas en los extremos ----
    const R = new Array(NR).fill(0);
    let fhtml = '';
    elems.forEach((el, mi) => {
      const v = el.code.map(c => (c != null && c <= NDOF ? d[c - 1] : 0));
      const u = el.T.map(r => r.reduce((s, t, p) => s + t * v[p], 0));
      const Q = el.k.map((r, i) => r.reduce((s, kv, p) => s + kv * u[p], el.Qf[i]));
      const Fg = el.T[0].map((_, j) => el.T.reduce((s, r, p) => s + r[j] * Q[p], 0));
      el.code.forEach((c, i) => { if (c != null && c > NDOF) R[c - NDOF - 1] += Fg[i]; });
      const codeLab = el.code.map(c => (c == null ? '—' : String(c)));
      const isIdent = el.T.every((r, i) => r.every((t, j) => Math.abs(t - (i === j ? 1 : 0)) < 1e-12));
      let extra = '';
      if (form === 'truss') {
        const Nv = Q[2];
        extra = `<p class="eqres">Fuerza axial: ${F.sym('Q', '3')} = <b>${F.qu('force', Math.abs(Nv))} ${Math.abs(Nv) < 1e-9 ? '(cero)' : Nv > 0 ? '(tracción)' : '(compresión)'}</b></p>`;
      }
      const tn = el.Nmat ? '[T′]' : '[T]';
      fhtml += `<div class="mem-block"><h3>Barra ${mi + 1} (${M.memberLabel(el.b.id)})</h3><div class="matrow">` +
        F.matBlock(pv('{v}'), v.map((x, i) => [dDisp(x, el.ecomps[i])]), { right: codeLab }) +
        (isIdent ? '' : F.matBlock(pv(`{u} = ${tn}{v}`), u.map((x, i) => [dDisp(x, el.ecomps[i])]))) +
        F.matBlock('{Q} = [k]{u} + {Q<sub>f</sub>}', Q.map((x, i) => [fDisp(x, el.ecomps[i])])) +
        (isIdent ? '' : F.matBlock(`{F} = ${tn}ᵀ{Q}`, Fg.map((x, i) => [fDisp(x, el.ecomps[i])]), { right: codeLab })) +
        '</div>' + extra + '</div>';
    });
    steps.push({ title: 'Fuerzas en los extremos de las barras', html: '<p class="rnote">{v}: desplazamientos de los extremos en ejes globales (según los números de código; los restringidos valen 0). {Q}: fuerzas en ejes locales (positivas en el sentido de los ejes locales; momentos antihorarios).</p>' + fhtml });

    // ---- reacciones ----
    model.nodalLoads.forEach(l => {
      const dn = dof.get(l.node);
      if (!dn) return;
      const sub = (c, val) => { if (dn[c] != null && dn[c] > NDOF && val) R[dn[c] - NDOF - 1] -= val; };
      const lc = nodeComps(l);
      if (form !== 'beam') sub('x', lc.x);
      sub('y', lc.y);
      if (form !== 'truss') sub('r', lc.r);
    });
    const rl = dofList.filter(x => x.num > NDOF);
    let maxDiff = 0;
    const rrows = rl.map(x => {
      const val = R[x.num - NDOF - 1];
      const er = res.reactions.find(r => r.node === x.node);
      const a = incl.get(x.node);
      let engV = null;
      if (er) {
        if (x.c === 'r') engV = er.M;
        else if (a == null) engV = x.c === 'x' ? er.Rx : er.Ry;
        else engV = x.c === 'x' ? er.Rx * Math.cos(a) + er.Ry * Math.sin(a) : -er.Rx * Math.sin(a) + er.Ry * Math.cos(a);
        maxDiff = Math.max(maxDiff, Math.abs(engV - val));
      }
      const lab = M.nodeLabel(x.node);
      let nm = x.c === 'x' ? F.sym(lab, 'x') : x.c === 'y' ? F.sym(lab, 'y') : F.sym('M', lab);
      let extra = '';
      if (a != null && x.c !== 'r') {
        nm = x.c === 'y' ? `${F.sym('R', lab)} <small>(normal al apoyo)</small>` : `${F.sym('R', lab + ',t')}`;
        if (x.c === 'y') extra = ` → ${F.sym(lab, 'x')} = ${F.q('force', -val * Math.sin(a))}, ${F.sym(lab, 'y')} = ${F.q('force', val * Math.cos(a))} ${U.u('force')}`;
      }
      return `<tr><td>${x.num}</td><td>${nm}</td><td>${fDisp(val, x.c)} ${fUnit(x.c)}${extra}</td></tr>`;
    }).join('');
    // desplazamientos contra el motor (en los ejes de cada GL)
    let dDiff = 0, dMax = 0;
    dofList.filter(x => x.num <= NDOF).forEach(x => {
      const ds = res.disp.get(x.node);
      if (!ds) return;
      const a = incl.get(x.node);
      let e;
      if (x.c === 'r') e = ds.rz;
      else if (a == null) e = x.c === 'x' ? ds.dx : ds.dy;
      else e = x.c === 'x' ? ds.dx * Math.cos(a) + ds.dy * Math.sin(a) : -ds.dx * Math.sin(a) + ds.dy * Math.cos(a);
      if (x.c === 'r' && ds.aux) return;
      dDiff = Math.max(dDiff, Math.abs(e - d[x.num - 1]));
      dMax = Math.max(dMax, Math.abs(e));
    });
    const okR = maxDiff <= 1e-6 * (1 + Math.max(...R.map(Math.abs), 0)), okD = dDiff <= 1e-6 * (dMax + 1e-12);
    steps.push({ title: 'Reacciones en los apoyos', html: '<p>Cada reacción es la suma de las fuerzas {F} de las barras en ese número de código restringido (menos la carga aplicada directamente en el apoyo, si la hay).</p>' +
      `<table class="rtbl"><thead><tr><th>Código</th><th>Reacción</th><th>Valor</th></tr></thead><tbody>${rrows}</tbody></table>` +
      (okR ? `<p class="rnote">Positivas en el sentido de los ejes globales (→, ↑, ↺)${incl.size ? ' o, en el apoyo inclinado, de la normal n' : ''}. Coinciden con el análisis completo.</p>` : '<p class="rwarn">Hay diferencias con el motor de cálculo (deformación axial considerada allí).</p>') });

    return { steps, figure: { reactions: true }, debug: { okR, okD, maxDiff, dDiff, form, incl: incl.size } };
  }

  ARM.stepsStiffness = { check, build, formulation };
})(window.ARM = window.ARM || {});
