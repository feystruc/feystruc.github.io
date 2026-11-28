/* Armazón — paso a paso: métodos de energía para desplazamientos (estructuras isostáticas).
   Trabajo virtual:  1·Δ = Σ F·u·L/(AE)  (armaduras)   ·   1·Δ = Σ ∫ M·m/(EI) dx  (vigas y pórticos)
   Castigliano:      Δ = ∂U/∂P = Σ F·(∂F/∂P)·L/(AE)   ·   Σ ∫ M·(∂M/∂P)/(EI) dx
   Se pueden pedir varios desplazamientos o giros a la vez: el sistema real se resuelve una vez y
   cada desplazamiento tiene su propio sistema virtual (carga o par unitario). Todos los sistemas se
   resuelven por estática (reacciones por equilibrio y cortes, o método de los nudos), con el mismo
   origen de x en cada barra para el sistema real y los virtuales. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const n3 = v => F.num(v, 3), n4 = v => F.num(v, 4);
  const lu = () => U.u('length'), fu = () => U.u('force'), mu = () => U.u('moment');
  const fL = v => U.fromSI('length', v), fF = v => U.fromSI('force', v), fM = v => U.fromSI('moment', v);
  const SUBS = '₀₁₂₃₄₅₆₇₈₉', sub = k => String(k).replace(/\d/g, d => SUBS[d]);

  const DIRS = {
    x: { name: 'desplazamiento horizontal', short: 'Δx', unit: 'carga unitaria →', load: 'carga', pos: 'hacia la derecha', neg: 'hacia la izquierda' },
    y: { name: 'desplazamiento vertical', short: 'Δy', unit: 'carga unitaria ↓', load: 'carga', pos: 'hacia abajo', neg: 'hacia arriba' },
    r: { name: 'giro', short: 'θ', unit: 'par unitario ↻', load: 'par', pos: 'horario', neg: 'antihorario' },
  };

  function kindOf(cls, model) {
    if (cls.type === 'armadura') return 'truss';
    if (cls.type === 'viga' && model.members.every(b => Math.abs(F.geom(b).s) < 1e-9)) return 'beam';
    return 'frame';
  }

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (!res.ok || cls.status === 'inestable' || cls.status === 'geom') return 'La estructura es inestable o tiene datos por revisar.';
    if (cls.status !== 'iso') return 'Solo para estructuras isostáticas; en las hiperestáticas se usa dentro del método de las fuerzas.';
    if (cls.type === 'armadura' && model.memberLoads.length) return 'En armaduras las cargas deben estar en los nudos.';
    return null;
  }

  /* ---------- puntos y direcciones disponibles ---------- */
  function points(model, kind) {
    const used = F.usedNodes(model), pts = [];
    model.nodes.filter(n => used.has(n.id)).forEach(n => {
      const frames = M.membersAt(n.id).filter(b => b.type !== 'truss');
      const hinge = frames.length > 0 && frames.every(b => (b.n1 === n.id ? b.rel[0] : b.rel[1]));
      const dirs = kind === 'truss' ? ['x', 'y'] : kind === 'beam' ? ['y'] : ['x', 'y'];
      if (kind !== 'truss' && frames.length && !hinge) dirs.push('r');
      pts.push({ key: 'n' + n.id, node: n.id, label: M.nodeLabel(n.id), dirs, x: n.x, y: n.y });
    });
    if (kind !== 'truss') model.members.forEach(b => {
      if (b.type === 'truss') return;
      const g = F.geom(b);
      pts.push({ key: 'm' + b.id, member: b.id, label: 'centro de ' + M.memberLabel(b.id), short: '½' + M.memberLabel(b.id), dirs: kind === 'beam' ? ['y', 'r'] : ['x', 'y', 'r'], x: g.a.x + g.c * g.L / 2, y: g.a.y + g.s * g.L / 2 });
    });
    return pts;
  }
  const dvec = d => (d === 'x' ? [1, 0] : d === 'y' ? [0, -1] : null);

  /** Desplazamiento según el motor (positivo en el sentido de la carga unitaria). */
  function engineDisp(res, pt, d) {
    if (pt.node != null) {
      const ds = res.disp.get(pt.node);
      if (!ds) return 0;
      return d === 'r' ? -ds.rz : dvec(d)[0] * ds.dx + dvec(d)[1] * ds.dy;
    }
    const mr = res.members.find(m => m.id === pt.member);
    const k = Math.round((mr.defl.length - 1) / 2), p = mr.defl[k];
    if (d === 'r') {
      const p0 = mr.defl[k - 1], p1 = mr.defl[k + 1];
      return -(p1.v - p0.v) / (p1.x - p0.x);
    }
    const gx = p.u * mr.c - p.v * mr.s, gy = p.u * mr.s + p.v * mr.c;
    return dvec(d)[0] * gx + dvec(d)[1] * gy;
  }

  function defaults(model, res, kind, pts) {
    let best = null;
    pts.forEach(pt => pt.dirs.forEach(d => {
      if (d === 'r') return;
      const v = Math.abs(engineDisp(res, pt, d));
      if (!best || v > best.v * (1 + 1e-9)) best = { pt, d, v };
    }));
    return best ? { pt: best.pt.key, dir: best.d } : { pt: pts[0].key, dir: pts[0].dirs[0] };
  }

  /** Lista ordenada de desplazamientos pedidos (opts.sel = ['n3:y', 'm5:r', …]). */
  function selections(model, res, kind, pts, opts) {
    const parse = key => {
      const [k, d] = key.split(':');
      const pt = pts.find(p => p.key === k);
      return pt && pt.dirs.indexOf(d) >= 0 ? { key, pt, d } : null;
    };
    let sel = (opts.sel || []).map(parse).filter(Boolean);
    if (!sel.length) { const def = defaults(model, res, kind, pts); sel = [parse(def.pt + ':' + def.dir)]; }
    opts.sel = sel.map(s => s.key);
    sel.sort((a, b) => pts.indexOf(a.pt) - pts.indexOf(b.pt) || 'xyr'.indexOf(a.d) - 'xyr'.indexOf(b.d));
    return sel;
  }

  function symOf(s, kind) {
    const lab = s.pt.node != null ? s.pt.label : s.pt.short;
    if (s.d === 'r') return `θ<sub>${lab}</sub>`;
    if (kind === 'beam') return `Δ<sub>${lab}</sub>`;
    return `Δ<sub>${lab}${s.pt.node != null ? '' : ','}${s.d}</sub>`;
  }

  /* ---------- sistemas de carga ---------- */
  function virtualModel(model, pt, d) {
    const vm = JSON.parse(JSON.stringify(model));
    vm.nodalLoads = []; vm.memberLoads = [];
    const one = U.toSI('force', 1), oneM = U.toSI('moment', 1);
    let id = (vm.nextId || 1000) + 1;
    if (pt.node != null) {
      vm.nodalLoads.push({ id: id++, node: pt.node, Fx: d === 'x' ? one : 0, Fy: d === 'y' ? -one : 0, M: d === 'r' ? -oneM : 0 });
    } else {
      const b = vm.members.find(m => m.id === pt.member), g = F.geom(M.member(b.id));
      if (d === 'r') vm.memberLoads.push({ id: id++, member: b.id, kind: 'moment', M: -oneM, a: g.L / 2 });
      else vm.memberLoads.push({ id: id++, member: b.id, kind: 'point', dir: d === 'x' ? 'right' : 'down', P: one, a: g.L / 2 });
    }
    return vm;
  }

  /** Carga real en el punto y en la dirección elegidos (Castigliano), en unidades de pantalla.
      Solo cuentan las cargas paralelas a esa dirección; si no hay, P es ficticia (P = 0). */
  function realP(model, pt, d) {
    let P = 0;
    if (pt.node != null) {
      model.nodalLoads.forEach(l => { if (l.node !== pt.node) return; P += d === 'x' ? fF(l.Fx || 0) : d === 'y' ? -fF(l.Fy || 0) : -fM(l.M || 0); });
    } else {
      const b = M.member(pt.member), g = F.geom(b);
      model.memberLoads.forEach(l => {
        if (l.member !== b.id || Math.abs(l.a - g.L / 2) > 1e-6 * g.L) return;
        if (d === 'r' && l.kind === 'moment') P += -fM(l.M);
        if (d !== 'r' && l.kind === 'point') {
          const u = ARM.solver.dirVec(l.dir, g.c, g.s), dv = dvec(d), dot = u[0] * dv[0] + u[1] * dv[1];
          if (Math.abs(Math.abs(dot) - 1) < 1e-9) P += fF(l.P) * dot;
        }
      });
    }
    return P;
  }

  /** Extremo desde el que conviene medir x: el de la porción con menos fuerzas. */
  function defaultSide(model, res, b) {
    const S = ARM.stepsSections.util;
    const a = S.sideForces(model, res, b, b.n1), c = S.sideForces(model, res, b, b.n2);
    const na = a ? a.list.length : 1e9, nc = c ? c.list.length : 1e9;
    return nc < na ? 'R' : 'L';
  }

  /* ---------- cálculo ---------- */
  function compute(model, res, cls, opts) {
    const kind = kindOf(cls, model);
    const pts = points(model, kind);
    const sels = selections(model, res, kind, pts, opts);
    const S = ARM.stepsSections.util, Q = ARM.polyQ, J = ARM.stepsJoints;
    const mat = model.material, efac = U.toSI('force', 1) * U.toSI('length', 1) ** 2;
    const frames = model.members.filter(b => b.type !== 'truss');
    const prop = b => { const E = b.E > 0 ? b.E : mat.E, A = b.A > 0 ? b.A : mat.A, I = b.I > 0 ? b.I : mat.I; return { EA: fF(E * A), EI: E * I / efac }; };
    const side = {};
    frames.forEach(b => { side[b.id] = (opts.sides && opts.sides[b.id]) || opts.allSide || defaultSide(model, res, b); });
    const cutsOf = (m, r, names) => {
      const cuts = {};
      frames.forEach(b => { cuts[b.id] = S.memberCut(m, r, b, side[b.id], { only: ['M'], names }); });
      return cuts;
    };
    const real = { model, res };
    if (kind === 'truss') real.joints = J.solveJoints(model, res);
    else real.cuts = cutsOf(model, res, null);

    const out = { kind, pts, side, real, frames, results: [] };
    const symB = ARM.stiff.base(model);
    sels.forEach((s, k) => {
      const vm = virtualModel(model, s.pt, s.d), resV = ARM.solver.analyze(vm);
      const v = { vm, res: resV };
      if (kind === 'truss') v.joints = J.solveJoints(vm, resV, { sym: 'u' });
      else v.cuts = cutsOf(vm, resV, { M: 'm' });
      const r = { k, s, sym: symOf(s, kind), v, members: [], sumB: 0, sumA: 0, sumT: 0, P: realP(model, s.pt, s.d) };
      model.members.forEach(b => {
        const g = F.geom(b), pr = prop(b);
        if (b.type === 'truss') {
          const Fr = kind === 'truss' ? fF(real.joints.force.get(b.id)) : fF(res.members.find(m => m.id === b.id).ends.Ni);
          const u = kind === 'truss' ? fF(v.joints.force.get(b.id)) : fF(resV.members.find(m => m.id === b.id).ends.Ni);
          const L = fL(g.L), term = Fr * u * L / pr.EA;
          r.sumT += term;
          r.members.push({ b, truss: true, F: Fr, u, L, EA: pr.EA, term });
          return;
        }
        const cR = real.cuts[b.id], cV = v.cuts[b.id], sd = side[b.id], Lm = cR.Lm;
        const bp = S.breakpoints(cR.items.concat(cV.items), Lm);
        const segs = [];
        for (let i = 0; i < bp.length - 1; i++) {
          const tR = S.tramo(cR.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? cR.initR : cR.initL);
          const tV = S.tramo(cV.items, Lm, bp[i], bp[i + 1], sd, sd === 'R' ? cV.initR : cV.initL);
          const IB = Q.defint(Q.mul(tR.e.M, tV.e.M), tR.x0, tR.x1), IA = Q.defint(Q.mul(tR.e.N, tV.e.N), tR.x0, tR.x1);
          segs.push({ x0: tR.x0, x1: tR.x1, M: tR.e.M, m: tV.e.M, IB, IA });
        }
        if (sd === 'R') segs.reverse();
        const sB = segs.reduce((a, q) => a + q.IB, 0) / pr.EI, sA = segs.reduce((a, q) => a + q.IA, 0) / pr.EA;
        r.sumB += sB; r.sumA += sA;
        r.members.push({ b, truss: false, Lm, EI: pr.EI, EA: pr.EA, segs, sB, sA, side: sd, from: cR.from });
      });
      r.total = r.sumB + r.sumA + r.sumT;
      r.main = kind === 'truss' ? r.sumT : r.sumB + r.sumT;
      r.engine = s.d === 'r' ? engineDisp(res, s.pt, s.d) : fL(engineDisp(res, s.pt, s.d));
      // con EI simbólico el análisis matricial toma las barras axialmente rígidas: se compara sin Σ∫N·n/EA
      const cmp = symB === 'EI' ? r.main : r.total;
      r.ok = Math.abs(cmp - r.engine) <= 2e-3 * Math.abs(r.engine) + 1e-12;
      r.model = model; r.symBase = symB;
      out.results.push(r);
    });
    const fr = frames.map(prop), tr = model.members.filter(b => b.type === 'truss').map(prop);
    out.uniformEI = fr.every(p => Math.abs(p.EI - fr[0].EI) < 1e-9 * fr[0].EI);
    out.uniformEA = tr.every(p => Math.abs(p.EA - tr[0].EA) < 1e-9 * tr[0].EA);
    out.EI = fr.length ? fr[0].EI : 0;
    out.EA = tr.length ? tr[0].EA : 0;
    out.mixed = kind !== 'truss' && tr.length > 0;
    // EI / AE simbólicos: rigidez de referencia (unidades de pantalla) y múltiplo n de cada barra
    out.sym = symB;
    if (symB) {
      const rf = ARM.stiff.ref(model);
      out.refEI = rf.EI / efac; out.refEA = fF(rf.EA);
      out.nI = EI => EI / out.refEI; out.nA = EA => EA / out.refEA;
      out.uniformEI = fr.every(p => Math.abs(p.EI / out.refEI - 1) < 1e-9);
      out.uniformEA = tr.every(p => Math.abs(p.EA / out.refEA - 1) < 1e-9);
    }
    return out;
  }

  /* ---------- opciones ---------- */
  function applyOption(opts, val) {
    const p = val.split(':');
    if (p[0] === 't') {
      const key = p[1] + ':' + p[2];
      opts.sel = opts.sel || [];
      const i = opts.sel.indexOf(key);
      if (i < 0) opts.sel.push(key);
      else if (opts.sel.length > 1) opts.sel.splice(i, 1);
    } else if (p[0] === 's') {
      opts.sides = opts.sides || {};
      opts.sides[p[1]] = p[2];
    } else if (p[0] === 'sall') {
      opts.sides = {};
      opts.allSide = p[1];
    }
    return opts;
  }

  /* ---------- presentación común ---------- */
  const resultTxt = (r, val) => {
    if (r.symBase) return ARM.stiff.textDisp(r.model, val, r.s.d === 'r' ? 'rot' : 'disp', r.symBase, 4);
    if (r.s.d === 'r') return `${F.num(val, 6)} rad`;
    return `${F.num(U.fromSI('disp', U.toSI('length', val)), 4)} ${U.u('disp')}`;
  };
  const senseTxt = (r, val, short, P) => {
    if (Math.abs(val) < 1e-15) return '';
    const D = DIRS[r.s.d];
    if (short) return val > 0 ? D.pos : D.neg;
    const ref = P ? `de ${P}` : r.s.d === 'r' ? 'del par unitario' : 'de la carga unitaria';
    return val > 0 ? `(${D.pos}, en el sentido ${ref})` : `(${D.neg}, contrario al sentido ${ref})`;
  };
  const descOf = r => `${DIRS[r.s.d].name} en ${r.s.pt.label}`;

  function selControls(c, opts) {
    const on = new Set(opts.sel);
    const groups = c.pts.map(p => {
      const btns = ['x', 'y', 'r'].filter(d => p.dirs.indexOf(d) >= 0)
        .map(d => `<button data-ropt="t:${p.key}:${d}" class="${on.has(p.key + ':' + d) ? 'on' : ''}" title="${DIRS[d].name} en ${p.label}">${DIRS[d].short}</button>`).join('');
      return `<span class="selpt"><b title="${p.label}">${p.short || p.label}</b><span class="seg mini">${btns}</span></span>`;
    }).join('');
    return `<div class="rctl ctlbar selbar"><span>Calcular:</span><div class="selgrid">${groups}</div><em>Marca uno o varios desplazamientos o giros; el informe y el PDF incluyen todos.</em></div>`;
  }
  function selList(c, mode) {
    return '<ol class="rlist">' + c.results.map(r => `<li><b>${r.sym}</b>: ${descOf(r)} — ${mode === 'ca' ? `${DIRS[r.s.d].load} ${pSym(c, r)} ${DIRS[r.s.d].unit.slice(-1)}` : DIRS[r.s.d].unit}</li>`).join('') + '</ol>';
  }
  const pSym = (c, r) => (c.results.length > 1 ? `<i>P</i>${sub(r.k + 1)}` : '<i>P</i>');

  function sideBar(c, opts) {
    const all = opts.allSide && !(opts.sides && Object.keys(opts.sides).length) ? opts.allSide : null;
    return `<div class="rctl ctlbar"><span>Origen de x:</span><div class="seg">` +
      `<button data-ropt="sall:L" class="${all === 'L' ? 'on' : ''}">Todas desde el nodo inicial</button>` +
      `<button data-ropt="sall:R" class="${all === 'R' ? 'on' : ''}">Todas desde el nodo final</button></div>` +
      `<em>Por defecto se mide desde el extremo con menos fuerzas; puedes cambiarlo en cada barra.</em></div>`;
  }

  function memberBlock(c, b, cut, controls) {
    const A = M.nodeLabel(b.n1), B = M.nodeLabel(b.n2), sd = c.side[b.id], g = F.geom(b);
    const ctl = controls ? `<span class="rctl seg mini"><button data-ropt="s:${b.id}:L" class="${sd !== 'R' ? 'on' : ''}">Desde ${A}</button><button data-ropt="s:${b.id}:R" class="${sd === 'R' ? 'on' : ''}">Desde ${B}</button></span>` : '';
    return `<div class="mem-block"><div class="seg-head"><h3>Barra ${M.memberLabel(b.id)} <small>x desde ${cut.from}, L = ${F.qu('length', g.L)}</small></h3>${ctl}</div>${cut.html}</div>`;
  }

  function jointsHtml(Jr, sym) {
    const rows = Array.from(Jr.force).map(([id, v]) => {
      const vv = fF(v), st = Math.abs(vv) < 1e-9 ? 'cero' : vv > 0 ? 'T' : 'C';
      return `<tr><td>${M.memberLabel(id)}</td><td>${n4(vv)}</td><td>${st}</td></tr>`;
    }).join('');
    return '<h3>Barras de fuerza cero</h3>' + Jr.zeroHtml +
      (Jr.reactHtml ? '<h3>Reacciones</h3>' + Jr.reactHtml : '') +
      '<h3>Equilibrio de los nudos</h3>' + Jr.html +
      (Jr.chk ? '<h3>Comprobación</h3>' + Jr.chk : '') +
      `<table class="rtbl"><thead><tr><th>Barra</th><th>${sym} (${fu()})</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function engineTrussTable(c, rr, sym) {
    const rows = c.real.model.members.filter(b => b.type === 'truss').map(b => {
      const mr = rr.members.find(m => m.id === b.id);
      return `<tr><td>${M.memberLabel(b.id)}</td><td>${n4(fF(mr.ends.Ni))}</td></tr>`;
    }).join('');
    return `<p class="rnote">Barras de armadura (fuerza axial ${sym}, tracción +). En una estructura mixta se toman del equilibrio de toda la estructura (rigidez matricial):</p>` +
      `<table class="rtbl"><thead><tr><th>Barra</th><th>${sym} (${fu()})</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /** Pasos del sistema real (reacciones y cortes, o método de los nudos). */
  function realSteps(c, model, res, cls, opts, mode) {
    const S = ARM.stepsSections.util;
    if (c.kind === 'truss') {
      return [{ title: 'Sistema real: fuerzas en las barras (método de los nudos)', html:
        '<p class="rnote">Fuerzas F producidas por las cargas reales, con tracción positiva.</p>' + jointsHtml(c.real.joints, 'F') }];
    }
    const rb = S.reactionsBlock(model, res, cls);
    let h = sideBar(c, opts) + S.CONV +
      `<p class="rnote">En cada barra se mide <i>x</i> desde el extremo indicado y se corta a esa distancia. El mismo origen se usa después en ${mode === 'ca' ? 'los momentos debidos a P' : 'cada sistema virtual'}, porque los dos momentos deben estar en la misma coordenada para multiplicarse e integrarse.</p>`;
    c.frames.forEach(b => { h += memberBlock(c, b, c.real.cuts[b.id], true); });
    if (c.mixed) h += engineTrussTable(c, res, 'F');
    return [
      { title: 'Sistema real: reacciones', html: rb.html },
      { title: 'Sistema real: momentos M(x) por barra (método de cortes)', html: h },
    ];
  }

  /** Estática de un sistema unitario (figura, reacciones y cortes o nudos). */
  function unitHtml(c, r, cls, mode) {
    const S = ARM.stepsSections.util;
    const D = DIRS[r.s.d];
    const cap = mode === 'ca'
      ? `${pSym(c, r)} = 1 (${D.unit.split(' ')[0]} ${D.unit.slice(-1)}) en ${r.s.pt.label}, sin las demás cargas.`
      : `Sistema virtual: ${D.unit} en ${r.s.pt.label}, sin las cargas reales.`;
    let h = `<figure class="rfig">${ARM.render.snapshot(r.v.vm, r.v.res, { w: 680, h: 320, reactions: true })}<figcaption>${cap}</figcaption></figure>`;
    if (c.kind === 'truss') return h + jointsHtml(r.v.joints, mode === 'ca' ? '∂F/∂P' : 'u');
    h += '<h3>Reacciones</h3>' + S.reactionsBlock(r.v.vm, r.v.res, cls).html;
    h += `<h3>Momentos m(x) por barra</h3><p class="rnote">Con el mismo origen de x que en el sistema real. ${mode === 'ca' ? `Estos momentos son las derivadas ∂M/∂${pSym(c, r)}.` : 'm(x) es el momento debido a la carga unitaria.'}</p>`;
    c.frames.forEach(b => { h += memberBlock(c, b, r.v.cuts[b.id], false); });
    if (c.mixed) h += engineTrussTable(c, r.v.res, 'u');
    return h;
  }

  function memberTables(c, r, mode) {
    const Q = ARM.polyQ, P = pSym(c, r);
    let h = '';
    r.members.forEach(m => {
      if (m.truss) return;
      h += `<div class="mem-block"><h3>Barra ${M.memberLabel(m.b.id)}${F.secTag(m.b)} <small>x desde ${m.from}${c.uniformEI ? '' : c.sym ? ` · ${ARM.stiff.mult(c.nI(m.EI), 'EI')}` : ` · EI = ${F.sig(m.EI, 6)} ${fu()}·${lu()}²`}</small></h3>`;
      h += `<table class="rtbl walk"><thead><tr><th>Tramo (${lu()})</th>${mode === 'vt' ? `<th>M(x) (${mu()})</th><th>m(x)</th>` : `<th>M = M₀ + ${P}·m</th><th>∂M/∂${P}</th>`}<th>∫ M·${mode === 'vt' ? 'm' : `(∂M/∂${P})`} dx</th></tr></thead><tbody>`;
      m.segs.forEach(sg => {
        let Mtxt = Q.str(sg.M);
        if (mode === 'ca') {
          const a = Q.str(Q.add(sg.M, sg.m, -r.P)), b = Q.str(sg.m);
          Mtxt = b === '0' ? a : `${a === '0' ? '' : `(${a}) + `}${P}·(${b})`;
        }
        h += `<tr><td>${n3(sg.x0)} – ${n3(sg.x1)}</td><td>${Mtxt}</td><td>${Q.str(sg.m)}</td><td>${n4(sg.IB)}</td></tr>`;
      });
      h += `</tbody></table><p class="rvals">Σ = ${n4(m.segs.reduce((a, s) => a + s.IB, 0))}${c.uniformEI ? '' : c.sym ? ` → ÷ ${U.trim(c.nI(m.EI), 4)} = ${n4(m.sB * c.refEI)}` : ` → ÷ EI = ${F.sig(m.sB, 6)}`}</p></div>`;
    });
    return h;
  }

  function trussTable(c, r, mode) {
    const P = pSym(c, r);
    const list = r.members.filter(m => m.truss);
    const sy = c.sym === 'AE';
    const rows = list.map(m => `<tr><td>${M.memberLabel(m.b.id)}${F.secTag(m.b)}</td><td>${n3(m.L)}</td>${c.uniformEA ? '' : `<td>${sy ? ARM.stiff.mult(c.nA(m.EA), 'AE') : F.sig(m.EA, 6)}</td>`}` +
      (mode === 'ca' ? `<td>${n3(m.F - r.P * m.u)} ${m.u >= 0 ? '+' : '−'} ${n4(Math.abs(m.u))}${P}</td>` : '') +
      `<td>${n3(m.F)}</td><td>${n4(m.u)}</td><td>${n4(m.F * m.u * m.L)}</td>${c.uniformEA ? '' : `<td>${sy ? n4(m.term * c.refEA) : F.sig(m.term, 6)}</td>`}</tr>`).join('');
    const sum = list.reduce((a, m) => a + m.F * m.u * m.L, 0);
    const hdF = mode === 'vt' ? `F (${fu()})` : `F (${P} = ${n3(r.P)})`;
    const hdU = mode === 'vt' ? 'u' : `∂F/∂${P}`;
    const span = (c.uniformEA ? 4 : 5) + (mode === 'ca' ? 1 : 0);
    return `<table class="rtbl"><thead><tr><th>Barra</th><th>L (${lu()})</th>${c.uniformEA ? '' : `<th>${sy ? 'AE' : `AE (${fu()})`}</th>`}${mode === 'ca' ? `<th>F = F₀ + ${P}·u</th>` : ''}<th>${hdF}</th><th>${hdU}</th><th>F·${mode === 'vt' ? 'u' : `(∂F/∂${P})`}·L</th>${c.uniformEA ? '' : `<th>F·u·L/${sy ? 'n' : 'AE'}</th>`}</tr></thead><tbody>${rows}</tbody>` +
      `<tfoot><tr><td colspan="${span}"><b>Σ</b></td><td><b>${n4(sum)}</b></td>${c.uniformEA ? '' : `<td><b>${sy ? n4(r.sumT * c.refEA) : F.sig(r.sumT, 6)}</b></td>`}</tr></tfoot></table>`;
  }

  function resultBlock(c, r, mode) {
    let h = '';
    const P = pSym(c, r);
    const lhs = mode === 'ca' ? `${r.sym} = ∂U/∂${P}` : `1·${r.sym}`;
    const um = mode === 'vt' ? 'u' : `(∂F/∂${P})`, mm = mode === 'vt' ? 'm' : `(∂M/∂${P})`;
    if (c.kind === 'truss') {
      const sum = r.members.filter(m => m.truss).reduce((a, m) => a + m.F * m.u * m.L, 0);
      if (c.sym) h += c.uniformEA ? F.eqLine('', `${lhs} = (1/AE)·Σ F·${um}·L = ${n4(sum)}/AE`, '') : F.eqLine('', `${lhs} = (1/AE)·Σ F·${um}·L/n = ${n4(r.sumT * c.refEA)}/AE`, '');
      else h += c.uniformEA ? F.eqLine('', `${lhs} = (1/AE)·Σ F·${um}·L = ${n4(sum)} / ${F.sig(c.EA, 6)}`, '') : F.eqLine('', `${lhs} = Σ F·u·L/(AE)`, '');
    } else {
      const sumI = r.members.filter(m => !m.truss).reduce((a, m) => a + m.segs.reduce((s, sg) => s + sg.IB, 0), 0);
      if (c.sym) h += c.uniformEI ? F.eqLine('', `${lhs} = (1/EI)·Σ ∫ M·${mm} dx = ${n4(sumI)}/EI`, '') : F.eqLine('', `${lhs} = (1/EI)·Σ (1/n)∫ M·${mm} dx = ${n4(r.sumB * c.refEI)}/EI`, '');
      else h += c.uniformEI ? F.eqLine('', `${lhs} = (1/EI)·Σ ∫ M·${mm} dx = ${n4(sumI)} / ${F.sig(c.EI, 6)}`, '') : F.eqLine('', `${lhs} = Σ (1/EI)∫ M·m dx`, '');
      if (c.mixed) h += `<p class="rnote">Barras de armadura: + Σ F·u·L/(AE) = ${F.sig(r.sumT, 6)}.</p>`;
    }
    h += `<div class="eqres">⇒ <b>${r.sym} = ${resultTxt(r, r.main)}</b> ${senseTxt(r, r.main, false, mode === 'ca' ? P : null)}</div>`;
    if (c.sym === 'EI') h += '<p class="rnote">EI queda indicado; se desprecian las deformaciones axiales.</p>';
    else if (c.sym === 'AE') h += '<p class="rnote">AE queda indicado.</p>';
    else if (c.kind !== 'truss' && Math.abs(r.sumA) > 1e-15) {
      h += `<p class="rnote">Se desprecian las deformaciones axiales. Si se incluyeran (Σ ∫ N·n/(EA) dx = ${resultTxt(r, r.sumA)}), el total sería ${resultTxt(r, r.total)}.</p>`;
    }
    h += r.ok ? '<p class="rnote">Coincide con el análisis por rigidez matricial.</p>' : `<p class="rwarn">Diferencia con el análisis matricial (${resultTxt(r, r.engine)}).</p>`;
    return h;
  }

  function summary(c) {
    const rows = c.results.map(r => `<tr><td>${r.sym}</td><td>${descOf(r)}</td><td>${resultTxt(r, r.main)}</td><td>${senseTxt(r, r.main, true) || '—'}</td></tr>`).join('');
    return `<table class="rtbl"><thead><tr><th></th><th>Desplazamiento</th><th>Valor</th><th>Sentido</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  const numbered = (c, r, t) => (c.results.length > 1 ? `${t} ${r.k + 1}` : t);

  /* ======================= trabajo virtual ======================= */
  function vtBuild(model, res, cls, opts = {}) {
    const c = compute(model, res, cls, opts);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    const principle = c.kind === 'truss'
      ? F.eqLine('', '1·Δ = Σ <i>F</i>·<i>u</i>·<i>L</i> / (<i>AE</i>)', '')
      : F.eqLine('', '1·Δ = Σ ∫ <i>M</i>·<i>m</i> / (<i>EI</i>) d<i>x</i>', '');
    steps.push({ title: c.results.length > 1 ? 'Desplazamientos buscados' : 'Desplazamiento buscado', html: selControls(c, opts) + selList(c, 'vt') +
      `<p>Para cada uno se aplica una carga unitaria (o un par unitario) en el punto y en la dirección buscados, sin las cargas reales (sistema virtual), y se iguala el trabajo virtual externo con el interno:</p>` + principle +
      `<p class="rnote">${c.kind === 'truss' ? 'F: fuerzas reales; u: fuerzas por la carga unitaria; L, A, E de cada barra.' : 'M: momentos reales; m: momentos por la carga unitaria; se usa la misma convención de signos y el mismo origen de x en ambos sistemas.'} Un resultado positivo indica que el desplazamiento tiene el sentido de la carga unitaria.</p>` });
    realSteps(c, model, res, cls, opts, 'vt').forEach(s => steps.push(s));
    c.results.forEach(r => {
      steps.push({ title: `${numbered(c, r, 'Sistema virtual')}: ${DIRS[r.s.d].unit} en ${r.s.pt.label}`, html: unitHtml(c, r, cls, 'vt') });
      const body = c.kind === 'truss' ? trussTable(c, r, 'vt')
        : '<p class="rnote">En cada tramo se multiplican M(x) y m(x) y se integra. Los tramos cambian donde cambian las cargas reales o la virtual.</p>' + memberTables(c, r, 'vt') + (c.mixed ? trussTable(c, r, 'vt') : '');
      steps.push({ title: `Trabajo virtual: ${r.sym}`, html: body + resultBlock(c, r, 'vt') });
    });
    if (c.results.length > 1) steps.push({ title: 'Resumen', html: summary(c) });
    return { steps, figure: { reactions: true }, debug: dbg(c) };
  }

  /* ======================= Castigliano ======================= */
  function caBuild(model, res, cls, opts = {}) {
    const c = compute(model, res, cls, opts);
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    const isT = c.kind === 'truss';
    const rows = c.results.map(r => {
      const fict = Math.abs(r.P) < 1e-12, D = DIRS[r.s.d];
      return `<tr><td>${pSym(c, r)}</td><td>${r.sym}</td><td>${D.load} ${D.unit.slice(-1)} en ${r.s.pt.label}</td><td>${fict ? 'ficticia: al final ' + pSym(c, r) + ' = 0' : `real: ${pSym(c, r)} = ${n3(r.P)} ${r.s.d === 'r' ? mu() : fu()}`}</td></tr>`;
    }).join('');
    steps.push({ title: c.results.length > 1 ? 'Desplazamientos buscados' : 'Desplazamiento buscado', html: selControls(c, opts) + selList(c, 'ca') +
      '<p>Por el segundo teorema de Castigliano, cada desplazamiento es la derivada de la energía de deformación respecto a una carga <i>P</i> aplicada en ese punto y en esa dirección:</p>' +
      (isT ? F.eqLine('', 'Δ = ∂<i>U</i>/∂<i>P</i> = Σ <i>F</i>·(∂<i>F</i>/∂<i>P</i>)·<i>L</i> / (<i>AE</i>)', '') : F.eqLine('', 'Δ = ∂<i>U</i>/∂<i>P</i> = Σ ∫ <i>M</i>·(∂<i>M</i>/∂<i>P</i>) / (<i>EI</i>) d<i>x</i>', '')) +
      `<table class="rtbl"><thead><tr><th>Carga</th><th>Desplazamiento</th><th>Dónde</th><th>Valor</th></tr></thead><tbody>${rows}</tbody></table>` +
      '<p class="rnote">Si en el punto no hay carga en esa dirección, se agrega una carga ficticia P, se deriva y al final se hace P = 0. Si hay una carga real, se trata como variable y luego se sustituye su valor.</p>' +
      `<p class="rnote">Por superposición, ${isT ? 'F = F₀ + P·u' : 'M = M₀ + P·m'}: ${isT ? 'F₀' : 'M₀'} es el efecto de las demás cargas y ${isT ? 'u' : 'm'}, el de P = 1. Entonces ${isT ? '∂F/∂P = u' : '∂M/∂P = m'}.</p>` });
    realSteps(c, model, res, cls, opts, 'ca').forEach(s => steps.push(s));
    c.results.forEach(r => {
      const P = pSym(c, r);
      steps.push({ title: `Efecto de ${P} = 1: ${isT ? '∂F' : '∂M'}/∂${P}`, html: unitHtml(c, r, cls, 'ca') });
      const note = Math.abs(r.P) < 1e-12
        ? `<p class="rnote">${P} es ficticia: ${isT ? 'F₀ = F' : 'M₀ = M'} (cargas reales) y se evalúa con ${P} = 0.</p>`
        : `<p class="rnote">${P} es la carga real de ${n3(r.P)} ${r.s.d === 'r' ? mu() : fu()}: ${isT ? 'F₀ = F − P·u' : 'M₀ = M − P·m'} es el efecto de las demás cargas, y se evalúa con ${P} = ${n3(r.P)}.</p>`;
      const body = isT ? trussTable(c, r, 'ca') : memberTables(c, r, 'ca') + (c.mixed ? trussTable(c, r, 'ca') : '');
      steps.push({ title: `Derivada de la energía respecto a ${P}: ${r.sym}`, html: note + body + resultBlock(c, r, 'ca') });
    });
    if (c.results.length > 1) steps.push({ title: 'Resumen', html: summary(c) });
    return { steps, figure: { reactions: true }, debug: dbg(c) };
  }

  function dbg(c) {
    return { c, results: c.results.map(r => ({ key: r.s.key, main: r.main, total: r.total, engine: r.engine, ok: r.ok })), ok: c.results.every(r => r.ok), main: c.results[0].main };
  }

  ARM.stepsVirtualWork = { check, build: vtBuild, applyOption };
  ARM.stepsCastigliano = { check, build: caBuild, applyOption };
})(window.ARM = window.ARM || {});
