/* Armazón — paso a paso: deflexiones en vigas.
   Doble integración:  EI·d²v/dx² = M(x), constantes por condiciones de borde y continuidad.
   Viga conjugada:     carga M/EI sobre la viga conjugada; θ = V̄ y v = M̄.
   Convención: v positiva hacia arriba, θ = dv/dx positiva antihoraria, M + comprime arriba. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const MINUS = '−';
  const fL = v => U.fromSI('length', v);
  const lu = () => U.u('length'), fu = () => U.u('force'), mu = () => U.u('moment');
  const n3 = v => F.num(v, 3);
  const n4 = v => F.num(v, 4);
  const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const sub = k => String(k).replace(/\d/g, d => SUBS[d]);
  const cName = k => `<i>C</i>${sub(k)}`;
  const intg = (a, b) => `<span class="intg">∫<span class="lims"><sup>${b}</sup><sub>${a}</sub></span></span>`;
  const evb = (a, b) => `<span class="lims evb"><sup>${b}</sup><sub>${a}</sub></span>`;

  /* ---------- polinomios de grado arbitrario ---------- */
  const Q = {
    pad: (c, n = 7) => { const o = c.slice(); while (o.length < n) o.push(0); return o; },
    integ: c => { const o = [0]; c.forEach((v, k) => { o[k + 1] = v / (k + 1); }); return Q.pad(o); },
    val: (c, x) => c.reduce((s, v, k) => s + v * Math.pow(x, k), 0),
    add: (a, b, k = 1) => { const n = Math.max(a.length, b.length, 7); return Q.pad(a, n).map((v, i) => v + k * (Q.pad(b, n)[i] || 0)); },
    mul: (a, b) => { const o = new Array(a.length + b.length).fill(0); a.forEach((x, i) => b.forEach((y, j) => { o[i + j] += x * y; })); return o; },
    defint: (c, a, b) => { const I = Q.integ(c); return Q.val(I, b) - Q.val(I, a); },
    str(c, v = 'x', dec = 4) {
      const t = [];
      c.forEach((k, p) => {
        if (Math.abs(k) < 0.5 * Math.pow(10, -dec)) return;
        const mag = Math.abs(k), coef = p > 0 && Math.abs(mag - 1) < 1e-9 ? '' : U.trim(mag, U.sdec(mag, dec));
        const pw = p === 0 ? '' : `<i>${v}</i>` + (p === 1 ? '' : String(p).replace(/\d/g, d => SUPS[d]));
        t.push({ sign: Math.sign(k), txt: coef + pw });
      });
      return F.join(t);
    },
    roots(c, a, b) {
      const out = [], N = 400;
      let x0 = a, f0 = Q.val(c, a);
      for (let i = 1; i <= N; i++) {
        const x1 = a + (b - a) * i / N, f1 = Q.val(c, x1);
        if (f0 * f1 < 0) {
          let lo = x0, hi = x1, flo = f0;
          for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2, fm = Q.val(c, m); if ((fm > 0) === (flo > 0)) { lo = m; flo = fm; } else hi = m; }
          out.push((lo + hi) / 2);
        }
        x0 = x1; f0 = f1;
      }
      const eps = (b - a) * 1e-6;
      return out.filter(x => x > a + eps && x < b - eps);
    },
  };

  /* ---------- preparación común ---------- */
  function prepare(model, res) {
    const S = ARM.stepsSections.util;
    const ax = S.beamAxis(model);
    const items = S.beamItems(model, res, ax);
    const L = fL(ax.L);
    const nodePos = ax.nodes.map(n => ({ id: n.id, s: fL(ax.proj(n.x, n.y)) }));
    const raw = S.breakpoints(items, L).concat(nodePos.map(p => p.s)).sort((a, b) => a - b);
    const bp = [];
    raw.forEach(p => { if (!bp.length || p - bp[bp.length - 1] > 1e-6) bp.push(p); });
    const nodeAt = s => { const p = nodePos.find(q => Math.abs(q.s - s) < 1e-6); return p ? M.node(p.id) : null; };
    const name = s => { const n = nodeAt(s); return n ? M.nodeLabel(n.id) : `x = ${n3(s)}`; };
    const efac = U.toSI('force', 1) * U.toSI('length', 1) ** 2;
    const mat = model.material;
    const tr = [];
    for (let i = 0; i < bp.length - 1; i++) {
      const s0 = bp[i], s1 = bp[i + 1], mid = (s0 + s1) / 2;
      const t = S.tramo(items, L, s0, s1, 'L');
      const b = model.members.find(m => {
        const a = fL(ax.proj(M.node(m.n1).x, M.node(m.n1).y)), c = fL(ax.proj(M.node(m.n2).x, M.node(m.n2).y));
        return mid > Math.min(a, c) - 1e-9 && mid < Math.max(a, c) + 1e-9;
      });
      const E = b && b.E > 0 ? b.E : mat.E, I = b && b.I > 0 ? b.I : mat.I;
      tr.push({ i, s0, s1, M: Q.pad(t.e.M), EI: E * I / efac, EIsi: E * I, member: b });
    }
    const uniform = tr.every(t => Math.abs(t.EI - tr[0].EI) < 1e-9 * tr[0].EI);
    const hingeAt = s => {
      const n = nodeAt(s);
      if (!n) return false;
      return M.membersAt(n.id).some(b => b.type !== 'truss' && (b.n1 === n.id ? b.rel[0] : b.rel[1]));
    };
    const supportAt = s => { const n = nodeAt(s); return n ? M.support(n.id) : null; };
    return { S, ax, items, L, bp, tr, uniform, nodeAt, name, hingeAt, supportAt, efac };
  }

  /** Restricciones de flexión de un apoyo: {v, th} o null si no se admite. */
  function bendRestr(sp) {
    if (!sp) return { v: false, th: false };
    const f = ARM.solver.SUPPORTS[sp.type], s = Math.sin((sp.angle || 0) * Math.PI / 180), c = Math.cos((sp.angle || 0) * Math.PI / 180);
    if (f.t && f.n) return { v: true, th: !!f.z };
    if (Math.abs(s) < 1e-9) return { v: !!f.n, th: !!f.z };
    if (Math.abs(c) < 1e-9) return { v: !!f.t, th: !!f.z };
    return null;
  }

  function baseCheck(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (cls.type !== 'viga') return 'Solo para vigas.';
    if (cls.status === 'inestable' || cls.status === 'geom' || !res.ok) return 'La estructura es inestable o tiene datos por revisar.';
    if (!model.members.every(b => Math.abs(F.geom(b).s) < 1e-9)) return 'Por ahora solo para vigas horizontales.';
    for (const sp of model.supports) if (!bendRestr(sp)) return 'No admite apoyos inclinados.';
    return null;
  }

  /** Paso con los cortes que dan M(x) en cada tramo (parte izquierda, x desde el extremo izquierdo). */
  function cutsStep(P, model, res) {
    const dv = P.S.beamCuts(model, res, { bp: P.bp, only: ['M'] });
    const brk = P.bp.slice(1, -1).map(s => P.name(s));
    return { title: 'Momento flector por tramos (método de cortes)', html:
      `<p>Los tramos cambian en ${brk.length ? brk.join(', ') : 'los extremos'}: donde hay apoyos, nodos, cargas concentradas o cambios de carga distribuida. En cada tramo se corta la viga a una distancia <i>x</i> de ${M.nodeLabel(P.ax.O.id)} y se plantea el equilibrio de momentos de la parte izquierda respecto al corte.</p>` +
      P.S.CONV + dv.html };
  }

  function eiHtml(P, model) {
    const mat = model.material;
    const t0 = P.tr[0];
    if (SYMD) {
      const ref = ARM.stiff.ref(model).EI / P.efac, ns = P.tr.map(t => t.EI / ref);
      if (ns.every(v => Math.abs(v - 1) < 1e-9)) return '<p>Rigidez a flexión constante <i>EI</i>, que queda indicada: los giros y deflexiones se expresan en términos de <i>EI</i>.</p>';
      return '<p>La rigidez a flexión cambia entre barras (queda indicada en términos de <i>EI</i>):</p><ul class="rlist">' + P.tr.map((t, i) => `<li>Tramo ${t.i + 1}: <i>EI</i>${sub(t.i + 1)} = ${ARM.stiff.mult(ns[i], '<i>EI</i>')}</li>`).join('') + '</ul>';
    }
    if (P.uniform) {
      const E = t0.member && t0.member.E > 0 ? t0.member.E : mat.E, I = t0.member && t0.member.I > 0 ? t0.member.I : mat.I;
      return `<p>Rigidez a flexión constante: <i>EI</i> = ${F.qu('E', E, 4)} × ${F.qu('I', I, 2)} = <b>${F.sig(t0.EI, 6)} ${fu()}·${lu()}²</b>.</p>`;
    }
    return '<p>La rigidez a flexión cambia entre barras:</p><ul class="rlist">' + P.tr.map(t => `<li>Tramo ${t.i + 1}: <i>EI</i>${sub(t.i + 1)} = ${F.sig(t.EI, 6)} ${fu()}·${lu()}²</li>`).join('') + '</ul>';
  }

  /* EI simbólico: modelo activo mientras se arma el informe (null si los valores son numéricos) */
  let SYMD = null;
  const setSym = model => { SYMD = ARM.stiff.base(model) === 'EI' ? model : null; };

  /** Valores reales (unidades de pantalla) → texto de giro y deflexión */
  const thTxt = th => (SYMD ? ARM.stiff.textDisp(SYMD, th, 'rot', 'EI', 4) : `${F.num(th, 6)} rad`);
  const vTxt = vLen => (SYMD ? ARM.stiff.textDisp(SYMD, vLen, 'disp', 'EI', 4) : `${F.num(U.fromSI('disp', U.toSI('length', vLen)), 4)} ${U.u('disp')}`);

  function deflChart(P, fnV, fnT) {
    if (SYMD) {
      const m = SYMD, cv = v => ARM.stiff.coef(m, U.toSI('length', v), 'disp', 'EI'), ct = t => ARM.stiff.coef(m, t, 'rot', 'EI');
      const segs = P.tr.map(t => ({ s0: t.s0, s1: t.s1, ext: [], ev: (k, s) => (k === 'v' ? cv(fnV(t, s)).v : ct(fnT(t, s)).v) }));
      return P.S.chartSVG(segs, 'v', 'Elástica v', cv(1).unit + '/EI', 'cD', P.L) + P.S.chartSVG(segs, 't', 'Giro θ', ct(1).unit + '/EI', 'cT', P.L);
    }
    const segs = P.tr.map(t => ({ s0: t.s0, s1: t.s1, ext: [], ev: (k, s) => (k === 'v' ? U.fromSI('disp', U.toSI('length', fnV(t, s))) : fnT(t, s)) }));
    return P.S.chartSVG(segs, 'v', 'Elástica v', U.u('disp'), 'cD', P.L) + P.S.chartSVG(segs, 't', 'Giro θ', 'rad', 'cT', P.L);
  }

  function compareEngine(P, res, vAt, thAt) {
    let dv = 0, dt = 0, vmax = 0, tmax = 0;
    P.ax.nodes.forEach(n => {
      const s = fL(P.ax.proj(n.x, n.y)), d = res.disp.get(n.id);
      if (!d) return;
      const v = U.toSI('length', vAt(s));
      dv = Math.max(dv, Math.abs(v - d.dy)); vmax = Math.max(vmax, Math.abs(d.dy));
      if (!d.aux && !P.hingeAt(s)) { dt = Math.max(dt, Math.abs(thAt(s) - d.rz)); tmax = Math.max(tmax, Math.abs(d.rz)); }
    });
    const ok = dv <= 1e-6 * (vmax + 1e-9) + 1e-12 && dt <= 1e-6 * (tmax + 1e-9) + 1e-12;
    return { ok, dv, dt, html: ok ? '<p class="rnote">Los giros y deflexiones en los nodos coinciden con el análisis por rigidez matricial.</p>' : '<p class="rwarn">Atención: hay diferencias con el análisis matricial.</p>' };
  }

  /* ======================= doble integración ======================= */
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

  /** Fila de una condición: constantes C₁… y redundantes (names[k] para k ≥ nC). */
  function rowText(row, rhs, nC, names) {
    const t = [];
    for (let j = 0; j < row.length; j++) {
      const c = row[j];
      if (Math.abs(c) < 1e-12) continue;
      const nm = j < nC ? cName(j + 1) : names[j - nC];
      t.push({ sign: Math.sign(c), txt: (Math.abs(Math.abs(c) - 1) < 1e-9 ? '' : U.trim(Math.abs(c), U.sdec(Math.abs(c), 4)) + (j < nC ? '' : '·')) + nm });
    }
    return F.join(t) + ' = ' + n4(rhs);
  }
  /** p₀ + Σ nombre·p_k (polinomios con incógnitas redundantes). */
  function symPoly(p0, list) {
    let s = Q.str(p0);
    list.forEach(({ name, p }) => {
      const t = Q.str(p);
      if (t === '0') return;
      const single = !/ [+−] /.test(t);
      let term;
      if (single && t.charAt(0) === MINUS) term = { neg: true, txt: `${name}·${t.slice(1)}` };
      else term = { neg: false, txt: single ? `${name}·${t}` : `${name}·(${t})` };
      if (s === '0') s = (term.neg ? MINUS : '') + term.txt;
      else s += (term.neg ? ' ' + MINUS + ' ' : ' + ') + term.txt;
    });
    return s;
  }

  function diCheck(model, res, cls) {
    const b = baseCheck(model, res, cls);
    if (b) return b;
    if (cls.status === 'hiper' && cls.i > 6) return `Tiene ${cls.i} redundantes; el desarrollo paso a paso admite hasta 6.`;
    return null;
  }

  /** Viga hiperestática: redundantes, primaria y sistemas unitarios con sus cortes (x desde el extremo izquierdo). */
  function hyperSetup(model, res, cls, opts, P) {
    const FU = ARM.stepsForces.util;
    const c = { i: cls.i, ok: false };
    c.cands = FU.candidates(model, 'beam').filter(k => k.kind === 'R');
    if (!opts.red) {
      const a = FU.autoSelect(model, cls, FU.ordered(model, 'beam', c.cands));
      opts.red = a ? a.map(k => k.key) : [];
      c.autoFailed = !a;
    }
    const byKey = new Map(c.cands.map(k => [k.key, k]));
    c.reds = opts.red.map(k => byKey.get(k)).filter(Boolean).sort((a, b) => c.cands.indexOf(a) - c.cands.indexOf(b));
    if (c.reds.length !== cls.i) {
      c.why = c.autoFailed ? 'No se encontró automáticamente un conjunto de redundantes válido; elígelas a mano.' : `Elige exactamente ${cls.i} ${cls.i === 1 ? 'reacción redundante' : 'reacciones redundantes'} (hay ${c.reds.length}).`;
      return c;
    }
    const Pr = FU.primaryOf(model, c.reds);
    if (!Pr.ok) { c.why = Pr.why; return c; }
    c.pm = Pr.pm; c.resP = Pr.res; c.clsP = Pr.cls;
    const mk = (m, r, name) => FU.withModel(m, () => {
      const dv = P.S.beamCuts(m, r, { bp: P.bp, only: ['M'], names: { M: name } });
      return { model: m, res: r, html: dv.html, polys: dv.segs.map(sg => Q.pad(sg.e.M.slice())), reac: P.S.reactionsBlock(m, r, Pr.cls).html, fig: FU.snap(m, r) };
    });
    c.O = mk(c.pm, c.resP, 'M<sub>O</sub>');
    c.units = [];
    for (let j = 0; j < c.reds.length; j++) {
      const um = FU.unitModel(model, c.pm, c.reds[j]);
      const ru = FU.withModel(um, () => ARM.solver.analyze(um));
      if (!ru.ok) { c.why = 'No se pudo resolver la primaria con la redundante unitaria.'; return c; }
      const s = mk(um, ru, `m<sub>${j + 1}</sub>`);
      s.rd = c.reds[j];
      c.units.push(s);
    }
    c.bend = c.units.map(s => s.polys.some(p => p.some(v => Math.abs(v) > 1e-12)));
    c.engineX = c.reds.map(rd => { const r = res.reactions.find(q => q.node === rd.node); return !r ? 0 : rd.comp === 'z' ? U.fromSI('moment', r.M) : U.fromSI('force', r.Rx * rd.d[0] + r.Ry * rd.d[1]); });
    c.ok = true;
    return c;
  }

  function diBuild(model, res, cls, opts = {}) {
    setSym(model);
    const P = prepare(model, res);
    const S = P.S, n = P.tr.length, nC = 2 * n;
    const hyper = cls.status === 'hiper';
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }];
    const ei = t => (P.uniform ? '<i>EI</i>' : `<i>EI</i>${sub(t.i + 1)}`);
    let H = null, xs = [], names = [];
    if (hyper) {
      const FU = ARM.stepsForces.util;
      H = hyperSetup(model, res, cls, opts, P);
      let hr = `<p>La viga es hiperestática de grado <b>${cls.i}</b>: el equilibrio no basta para hallar todas las reacciones. Se eligen ${cls.i === 1 ? 'una reacción redundante' : cls.i + ' reacciones redundantes'} y M(x) se escribe en función de ellas; las condiciones de borde de sus apoyos dan las ecuaciones que faltan.</p>` + FU.chipsHtml(H, opts);
      const title = 'Redundantes, sistema primario y sistemas secundarios';
      if (!H.ok) { steps.push({ title, html: hr + `<div class="rwarn">${H.why}</div>` }); return { steps, figure: { reactions: false }, debug: { H } }; }
      xs = H.reds.map((r, j) => j).filter(j => H.bend[j]);
      names = xs.map(j => H.reds[j].html);
      hr += '<ul class="rlist">' + H.reds.map((r, j) => `<li>${r.html}: ${r.desc}${H.bend[j] ? '' : ' (solo produce fuerza axial: no interviene en M(x))'}.</li>`).join('') + '</ul>';
      hr += '<ul class="rlist"><li><b>Sistema primario</b>: la viga isostática que queda sin las redundantes, con las cargas reales; su momento es M<sub>O</sub>(x).</li>' +
        `<li><b>Sistema${xs.length > 1 ? 's' : ''} secundario${xs.length > 1 ? 's' : ''}</b>: la misma viga sin cargas, con ${xs.length > 1 ? 'una redundante igual a 1 en cada uno' : 'la redundante igual a 1'}; su momento es m<sub>j</sub>(x).</li></ul>`;
      hr += FU.supGallery(model, res, H.pm, H.resP, H.units.map((u, j) => Object.assign({}, u, { num: j + 1 })).filter((u, j) => H.bend[j]), H.reds.filter((r, j) => H.bend[j]), true);
      hr += `<p>Por superposición: M(x) = M<sub>O</sub>(x) + ${xs.map(j => `${H.reds[j].html}·m<sub>${j + 1}</sub>(x)`).join(' + ')}.</p>`;
      steps.push({ title, html: hr });
      steps.push({ title: 'Sistema primario: reacciones', html: `<figure class="rfig">${H.O.fig}<figcaption>Sistema primario: viga sin las redundantes, con las cargas reales.</figcaption></figure>` + H.O.reac });
      steps.push({ title: 'Sistema primario: momentos M<sub>O</sub>(x) (método de cortes)', html: `<p>Cortes a una distancia <i>x</i> de ${M.nodeLabel(P.ax.O.id)}, con la parte izquierda.</p>` + S.CONV + H.O.html });
      xs.forEach(j => {
        const s = H.units[j];
        steps.push({ title: `Sistema secundario ${j + 1} (${s.rd.html} = 1): momentos m<sub>${j + 1}</sub>(x)`, html: `<figure class="rfig">${s.fig}<figcaption>Sistema secundario ${j + 1}: viga sin cargas, con una fuerza (o par) unitaria en el sentido positivo de ${s.rd.html}.</figcaption></figure><h3>Reacciones</h3>${s.reac}<h3>Cortes</h3>${s.html}` });
      });
      const rowsM = P.tr.map(t => `<tr><td>${t.i + 1}: ${n3(t.s0)} – ${n3(t.s1)}</td><td>${symPoly(H.O.polys[t.i], xs.map(j => ({ name: H.reds[j].html, p: H.units[j].polys[t.i] })))}</td></tr>`).join('');
      steps.push({ title: 'Momento flector en función de las redundantes', html: `<table class="rtbl walk"><thead><tr><th>Tramo (${lu()})</th><th>M(x) (${mu()})</th></tr></thead><tbody>${rowsM}</tbody></table>` });
    } else {
      steps.push(S.reactionsBlock(model, res, cls));
      steps.push(cutsStep(P, model, res));
    }
    const nX = xs.length, nU = nC + nX;
    steps.push({ title: 'Ecuación diferencial de la elástica', html:
      F.eqLine('', '<i>EI</i> d²<i>v</i>/d<i>x</i>² = <i>M</i>(<i>x</i>)', '') +
      `<p class="rnote">v: deflexión, positiva hacia arriba. θ = dv/dx: giro, positivo antihorario. x se mide desde ${M.nodeLabel(P.ax.O.id)}. Se integra dos veces en cada tramo; cada integración agrega una constante.</p>` + eiHtml(P, model) });
    // momento e integración (con las redundantes como incógnitas si la viga es hiperestática)
    let h = '';
    P.tr.forEach(t => {
      t.M0 = hyper ? H.O.polys[t.i] : t.M;
      t.mj = xs.map(j => H.units[j].polys[t.i]);
      t.I1 = Q.integ(t.M0); t.I2 = Q.integ(t.I1);
      t.I1j = t.mj.map(p => Q.integ(p)); t.I2j = t.I1j.map(p => Q.integ(p));
      const k1 = 2 * t.i + 1, k2 = 2 * t.i + 2;
      const L1 = t.I1j.map((p, q) => ({ name: names[q], p })), L2 = t.I2j.map((p, q) => ({ name: names[q], p })), L0 = t.mj.map((p, q) => ({ name: names[q], p }));
      h += `<div class="seg-block"><h4>Tramo ${t.i + 1}: ${n3(t.s0)} ≤ <i>x</i> ≤ ${n3(t.s1)} ${lu()} <small>(${P.name(t.s0)} a ${P.name(t.s1)})</small></h4>` +
        F.eqLine(`${ei(t)} <i>v</i>″ = <i>M</i>(<i>x</i>) =`, symPoly(t.M0, L0), mu()) +
        F.eqLine(`${ei(t)} θ(<i>x</i>) =`, `${symPoly(t.I1, L1)} + ${cName(k1)}`, '') +
        F.eqLine(`${ei(t)} <i>v</i>(<i>x</i>) =`, `${symPoly(t.I2, L2)} + ${cName(k1)}<i>x</i> + ${cName(k2)}`, '') + '</div>';
    });
    steps.push({ title: 'Integración por tramos', html: `<p class="rnote">Se usa el M(x) de cada tramo ${hyper ? 'escrito en función de las redundantes' : 'obtenido con los cortes del paso anterior'}.</p>` + h });

    // condiciones
    const rows = [];
    const add = (desc, row, rhs, kind) => rows.push({ desc, row, rhs, kind });
    const zero = () => new Array(nU).fill(0);
    P.bp.forEach((s, j) => {
      const sp = P.supportAt(s), r = bendRestr(sp);
      const t = P.tr[Math.min(j, n - 1)], k1 = 2 * t.i, k2 = 2 * t.i + 1;
      const nm = P.name(s);
      if (r && r.v) { const row = zero(); row[k1] = s; row[k2] = 1; t.I2j.forEach((p, q) => { row[nC + q] = Q.val(p, s); }); add(`<i>v</i>(${n3(s)}) = 0 — apoyo en ${nm}`, row, -Q.val(t.I2, s), 'b'); }
      if (r && r.th) { const row = zero(); row[k1] = 1; t.I1j.forEach((p, q) => { row[nC + q] = Q.val(p, s); }); add(`θ(${n3(s)}) = 0 — empotramiento en ${nm}`, row, -Q.val(t.I1, s), 'b'); }
    });
    for (let j = 1; j < n; j++) {
      const s = P.bp[j], a = P.tr[j - 1], b = P.tr[j], k = a.EI / b.EI, nm = P.name(s);
      const rv = zero();
      rv[2 * a.i] = s; rv[2 * a.i + 1] = 1; rv[2 * b.i] -= k * s; rv[2 * b.i + 1] -= k;
      for (let q = 0; q < nX; q++) rv[nC + q] = Q.val(a.I2j[q], s) - k * Q.val(b.I2j[q], s);
      add(`continuidad de la deflexión en ${nm}: <i>v</i>${sub(j)}(${n3(s)}) = <i>v</i>${sub(j + 1)}(${n3(s)})`, rv, k * Q.val(b.I2, s) - Q.val(a.I2, s), 'c');
      if (!P.hingeAt(s)) {
        const rt = zero();
        rt[2 * a.i] = 1; rt[2 * b.i] -= k;
        for (let q = 0; q < nX; q++) rt[nC + q] = Q.val(a.I1j[q], s) - k * Q.val(b.I1j[q], s);
        add(`continuidad del giro en ${nm}: θ${sub(j)}(${n3(s)}) = θ${sub(j + 1)}(${n3(s)})`, rt, k * Q.val(b.I1, s) - Q.val(a.I1, s), 'c');
      }
    }
    // elegir nU ecuaciones independientes
    const chosen = [], extra = [];
    const basis = [];
    const scaleRow = r => Math.max(1e-300, ...r.row.map(Math.abs));
    rows.forEach(r => {
      const v = r.row.map(x => x / scaleRow(r));
      basis.forEach(bv => { const p = bv.p; if (Math.abs(v[p]) > 0) { const f = v[p] / bv.v[p]; for (let q = 0; q < nU; q++) v[q] -= f * bv.v[q]; } });
      let p = -1, best = 1e-9;
      v.forEach((x, q) => { if (Math.abs(x) > best) { best = Math.abs(x); p = q; } });
      if (p >= 0 && chosen.length < nU) { basis.push({ v, p }); chosen.push(r); } else extra.push(r);
    });
    if (chosen.length < nU) return { steps, msg: 'No hay suficientes condiciones de borde para determinar las constantes de integración.' };
    const sol = solveLinear(chosen.map(r => r.row), chosen.map(r => r.rhs));
    if (!sol) return { steps, msg: 'El sistema de constantes es singular.' };
    const C = sol.slice(0, nC), Xb = sol.slice(nC);
    const allNames = Array.from({ length: nC }, (_, j) => cName(j + 1)).concat(names);
    let hc = '<ol class="rlist">' + chosen.map(r => `<li>${r.desc}<br>${F.eqLine('', rowText(r.row, r.rhs, nC, names), '')}</li>`).join('') + '</ol>';
    hc += '<p>Resolviendo el sistema:</p><div class="eqres">' + sol.map((v, j) => `${allNames[j]} = ${n4(v)}`).join(' · ') + '</div>';
    if (extra.length) {
      hc += '<p class="rnote">Condiciones adicionales, que deben cumplirse con los valores hallados:</p>' +
        extra.map(r => { const lhs = r.row.reduce((s, c, j) => s + c * sol[j], 0); return F.eqLine('', `${r.desc}: ${rowText(r.row, r.rhs, nC, names).replace(/ = .*$/, '')} = ${n4(lhs)}`, Math.abs(lhs - r.rhs) < 1e-6 * (1 + Math.abs(r.rhs)) ? '✓' : '✗'); }).join('');
    }
    steps.push({ title: 'Condiciones de borde y de continuidad', html: `<p class="rnote">Hay ${nC} constantes (${n} tramo${n > 1 ? 's' : ''})${nX ? ` y ${nX} ${nX === 1 ? 'redundante' : 'redundantes'}: ${nU} incógnitas` : ''}. Se usan las deflexiones y giros nulos en los apoyos y la continuidad entre tramos${P.bp.slice(1, -1).some(s => P.hingeAt(s)) ? ' (en una rótula el giro no es continuo)' : ''}.</p>` + hc });

    // redundantes y reacciones finales
    if (hyper) {
      const Xall = H.reds.map((r, j) => { const q = xs.indexOf(j); return q >= 0 ? Xb[q] : H.engineX[j]; });
      const unk = F.reactionUnknowns(model);
      const reacOf = (s, u) => { const r = s.res.reactions.find(q => q.node === u.node); return !r ? 0 : u.kind === 'M' ? U.fromSI('moment', r.M) : U.fromSI('force', r.Rx * u.d[0] + r.Ry * u.d[1]); };
      const rowsR = unk.map(u => {
        const jr = H.reds.findIndex(rd => rd.uid === u.id);
        const fin = jr >= 0 ? Xall[jr] : reacOf(H.O, u) + H.units.reduce((a, s, j) => a + Xall[j] * reacOf(s, u), 0);
        const eng = (() => { const r = res.reactions.find(q => q.node === u.node); return !r ? 0 : u.kind === 'M' ? U.fromSI('moment', r.M) : U.fromSI('force', r.Rx * u.d[0] + r.Ry * u.d[1]); })();
        const dir = u.kind === 'M' ? (fin >= 0 ? '↺' : '↻') : u.d[0] === 1 ? (fin >= 0 ? '→' : '←') : u.d[1] === 1 ? (fin >= 0 ? '↑' : '↓') : '';
        return { u, fin, eng, jr, html: `<tr><td>${u.html}${jr >= 0 ? ' (redundante)' : ''}</td><td>${n3(fin)}</td><td>${Math.abs(fin) < 1e-9 ? '—' : dir}</td></tr>` };
      });
      const axial = H.reds.filter((r, j) => !H.bend[j]);
      const okR = rowsR.every(r => Math.abs(r.fin - r.eng) <= 1e-6 * (1 + Math.max(...rowsR.map(q => Math.abs(q.eng)))));
      steps.push({ title: 'Reacciones', html: `<p>Las demás reacciones salen por superposición: <i>R</i> = <i>R</i><sub>O</sub> + Σ <i>X</i><sub>j</sub>·<i>R</i><sub>j</sub> (reacciones del sistema primario y de cada sistema secundario).</p>` +
        `<table class="rtbl"><thead><tr><th>Reacción</th><th>Valor</th><th>Sentido</th></tr></thead><tbody>${rowsR.map(r => r.html).join('')}</tbody></table>` +
        (axial.length ? `<p class="rnote">${axial.map(r => r.html).join(', ')} solo produce fuerza axial; su valor sale de la compatibilidad axial (análisis matricial).</p>` : '') +
        (okR ? '<p class="rnote">Coinciden con el análisis por rigidez matricial.</p>' : '<p class="rwarn">Hay diferencias con el análisis matricial.</p>') });
      H.Xall = Xall; H.rowsR = rowsR; H.okR = okR;
    }

    // ecuaciones finales
    P.tr.forEach(t => {
      let T = Q.add(t.I1, [C[2 * t.i]]), V = Q.add(t.I2, [C[2 * t.i + 1], C[2 * t.i]]);
      Xb.forEach((x, q) => { T = Q.add(T, t.I1j[q], x); V = Q.add(V, t.I2j[q], x); });
      t.T = T; t.V = V;
    });
    const vAt = (t, s) => Q.val(t.V, s) / t.EI, tAt = (t, s) => Q.val(t.T, s) / t.EI;
    let hf = '';
    P.tr.forEach(t => {
      hf += `<div class="seg-block"><h4>Tramo ${t.i + 1}: ${n3(t.s0)} ≤ <i>x</i> ≤ ${n3(t.s1)} ${lu()}</h4>` +
        F.eqLine(`${ei(t)} θ(<i>x</i>) =`, Q.str(t.T), '') + F.eqLine(`${ei(t)} <i>v</i>(<i>x</i>) =`, Q.str(t.V), '') + '</div>';
    });
    const eqStep = { title: 'Ecuaciones del giro y de la elástica', html: hf };
    steps.push(eqStep);

    // valores (solo para la comprobación con el análisis matricial; el ejercicio termina en las ecuaciones)
    const vNode = s => { const t = P.tr.find(q => s >= q.s0 - 1e-9 && s <= q.s1 + 1e-9) || P.tr[P.tr.length - 1]; return vAt(t, s); };
    const tNode = s => { const t = P.tr.find(q => s >= q.s0 - 1e-9 && s <= q.s1 + 1e-9) || P.tr[P.tr.length - 1]; return tAt(t, s); };
    let rowsH = '';
    P.bp.forEach((s, j) => {
      const tl = j > 0 ? P.tr[j - 1] : null, tr2 = j < n ? P.tr[j] : null;
      const th = tr2 ? tAt(tr2, s) : tAt(tl, s), v = tr2 ? vAt(tr2, s) : vAt(tl, s);
      const thL = tl && tr2 && Math.abs(tAt(tl, s) - th) > 1e-9 * (1 + Math.abs(th)) ? ` (izq.: ${thTxt(tAt(tl, s))})` : '';
      rowsH += `<tr><td>${P.name(s)}</td><td>${n3(s)}</td><td>${thTxt(th)}${thL}</td><td>${vTxt(v)}</td></tr>`;
    });
    let vmax = { v: 0, s: 0 };
    P.tr.forEach(t => {
      [t.s0, t.s1].concat(Q.roots(t.T, t.s0, t.s1)).forEach(s => { const v = vAt(t, s); if (Math.abs(v) > Math.abs(vmax.v)) vmax = { v, s, root: true }; });
    });
    const cmp = compareEngine(P, res, vNode, tNode);
    eqStep.html += `<p class="rnote">θ(<i>x</i>) = (EI θ)/EI y <i>v</i>(<i>x</i>) = (EI v)/EI.</p>` + cmp.html;
    void rowsH; void vmax;
    return { steps, figure: { reactions: !hyper }, debug: { P, vNode, tNode, cmp, H } };
  }

  /* ======================= viga conjugada ======================= */
  function vcCheck(model, res, cls) {
    const b = baseCheck(model, res, cls);
    if (b) return b;
    if (cls.status !== 'iso') return 'Solo para vigas isostáticas (la conjugada de una hiperestática es inestable).';
    const P = prepare(model, res);
    for (const s of P.bp) {
      const end = Math.abs(s) < 1e-6 || Math.abs(s - P.L) < 1e-6;
      const sp = P.supportAt(s), r = bendRestr(sp), h = P.hingeAt(s);
      if (!end && r && r.th) return 'No admite empotramientos intermedios.';
      if (!end && h && r && r.v) return 'No admite una rótula sobre un apoyo intermedio.';
      if (r && !r.v && r.th) return 'No admite apoyos deslizantes verticales.';
    }
    return null;
  }

  function vcBuild(model, res, cls) {
    setSym(model);
    const P = prepare(model, res);
    const S = P.S, n = P.tr.length;
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }, S.reactionsBlock(model, res, cls)];
    // trabajar con M y "/EI": EI constante, o EI simbólico (cada tramo con M/n, n = múltiplo de EI)
    const refEI = SYMD ? ARM.stiff.ref(model).EI / P.efac : 0;
    const nOf = t => (SYMD ? t.EI / refEI : 1);
    const allOne = SYMD && P.tr.every(t => Math.abs(nOf(t) - 1) < 1e-9);
    const sym = !!SYMD || P.uniform;
    const EIdiv = SYMD ? refEI : P.tr[0].EI;
    const per = sym ? '/<i>EI</i>' : '';
    steps.push(cutsStep(P, model, res));
    const bar = s => `<span class="ov">${s}</span>`;
    // cargas M/EI por tramo: resultante y centroide
    P.tr.forEach(t => {
      const q = SYMD ? t.M.map(c => c / nOf(t)) : sym ? t.M : t.M.map(c => c / t.EI);
      t.q = q;
      const I0 = Q.integ(q), I1 = Q.integ(Q.pad([0].concat(q)));
      t.A = Q.val(I0, t.s1) - Q.val(I0, t.s0);
      t.Sx = Q.val(I1, t.s1) - Q.val(I1, t.s0); // ∫ x q dx
      t.xc = Math.abs(t.A) > 1e-12 ? t.Sx / t.A : (t.s0 + t.s1) / 2;
    });
    steps.push({ title: 'Diagrama M/EI (carga de la viga conjugada)', html:
      eiHtml(P, model) +
      '<p>El diagrama M/EI de la viga real se aplica como carga sobre la viga conjugada: las ordenadas positivas actúan hacia arriba y las negativas hacia abajo. En cada tramo se calcula su resultante (área) y la posición de su centroide.</p>' +
      `<table class="rtbl"><thead><tr><th>Tramo</th><th>M(x) (${mu()})</th><th>Área${SYMD && !allOne ? ' de M/n' : sym ? ' de M' : ' de M/EI'}</th><th>x̄ (${lu()})</th><th>Carga</th></tr></thead><tbody>` +
      P.tr.map(t => `<tr><td>${t.i + 1} (${P.name(t.s0)}–${P.name(t.s1)})${SYMD && !allOne ? ` <small>${ARM.stiff.mult(nOf(t), 'EI')}</small>` : ''}</td><td>${Q.str(t.M)}</td><td>${n4(t.A)}${per}</td><td>${n3(t.xc)}</td><td>${Math.abs(t.A) < 1e-12 ? '—' : t.A > 0 ? '↑' : '↓'}</td></tr>`).join('') +
      '</tbody></table>' + (sym ? '<p class="rnote">Las cantidades de la viga conjugada quedan divididas entre EI; se sustituye EI al final.</p>' : '') });

    // resultantes y centroides por integración
    const pre = sym ? '<i>EI</i>·' : '';
    let hw = `<p>La resultante de la carga elástica en cada tramo es la integral del diagrama M/EI, y su línea de acción pasa por el centroide, que es el cociente de dos integrales (<i>x</i> se mide desde ${M.nodeLabel(P.ax.O.id)}):</p>` +
      F.eqLine('', `<i>W</i> = ${intg('<i>a</i>', '<i>b</i>')} (<i>M</i>/<i>EI</i>) d<i>x</i> &nbsp;&nbsp;&nbsp; <i>x̄</i> = ${intg('<i>a</i>', '<i>b</i>')} <i>x</i>·(<i>M</i>/<i>EI</i>) d<i>x</i> ÷ ${intg('<i>a</i>', '<i>b</i>')} (<i>M</i>/<i>EI</i>) d<i>x</i>`, '');
    P.tr.forEach(t => {
      const k = t.i + 1, a = n3(t.s0), b = n3(t.s1);
      const I0 = Q.integ(t.q), xq = Q.pad([0].concat(t.q)), I1 = Q.integ(xq);
      const f0a = Q.val(I0, t.s0), f0b = Q.val(I0, t.s1), f1a = Q.val(I1, t.s0), f1b = Q.val(I1, t.s1);
      const integrand = SYMD && !allOne ? `<small>(M/n, n = ${n3(nOf(t))})</small> ` : '';
      hw += `<div class="seg-block"><h4>Tramo ${k}: ${P.name(t.s0)} a ${P.name(t.s1)} <small>(${a} ≤ <i>x</i> ≤ ${b} ${lu()})</small></h4>`;
      if (Math.abs(t.A) < 1e-12 && Math.abs(t.Sx) < 1e-12) { hw += '<p class="rnote">M = 0 en este tramo: no hay carga elástica.</p></div>'; return; }
      hw += F.eqLine(`${pre}<i>W</i>${sub(k)} =`, `${integrand}${intg(a, b)} (${Q.str(t.q)}) d<i>x</i> = [${Q.str(I0)}]${evb(a, b)} = ${n4(f0b)} ${MINUS} ${F.paren(n4(f0a), f0a)} = <b>${n4(t.A)}</b>`, sym ? `→ <i>W</i>${sub(k)} = ${n4(t.A)}/<i>EI</i>` : '') +
        F.eqLine(`${pre}${intg(a, b)} <i>x</i>·(<i>M</i>/<i>EI</i>) d<i>x</i> =`, `${intg(a, b)} (${Q.str(xq)}) d<i>x</i> = [${Q.str(I1)}]${evb(a, b)} = ${n4(f1b)} ${MINUS} ${F.paren(n4(f1a), f1a)} = <b>${n4(t.Sx)}</b>`, '');
      if (Math.abs(t.A) > 1e-12) {
        hw += F.eqLine(`<i>x̄</i>${sub(k)} =`, `${n4(t.Sx)} ÷ ${F.paren(n4(t.A), t.A)} = <b>${n3(t.xc)}</b>`, lu()) +
          `<p class="rnote">Resultante ${n4(Math.abs(t.A))}${per} ${t.A > 0 ? 'hacia arriba' : 'hacia abajo'}, a ${n3(t.xc)} ${lu()} de ${M.nodeLabel(P.ax.O.id)}${sym ? ' (EI se simplifica en el cociente)' : ''}.</p>`;
      } else hw += `<p class="rnote">La resultante es nula: el tramo equivale a un par de ${n4(Math.abs(t.Sx))}${per} ${t.Sx > 0 ? 'antihorario' : 'horario'}.</p>`;
      hw += '</div>';
    });
    steps.push({ title: 'Resultantes y centroides de la carga M/EI (integrales)', html: hw });

    // apoyos de la viga conjugada
    const conj = []; // {s, kind: 'free'|'fixed'|'simple'|'hinge'|'support', real}
    P.bp.forEach(s => {
      const end = Math.abs(s) < 1e-6 || Math.abs(s - P.L) < 1e-6;
      const sp = P.supportAt(s), r = bendRestr(sp), h = P.hingeAt(s);
      const realTxt = r && r.th ? 'empotramiento' : r && r.v ? 'apoyo simple' : h ? 'rótula interna' : end ? 'extremo libre' : null;
      if (!realTxt) return;
      let kind;
      if (end) kind = r && r.th ? 'free' : r && r.v ? 'simple' : 'fixed';
      else kind = r && r.v ? 'hinge' : 'simple';
      conj.push({ s, kind, realTxt });
    });
    const CT = { free: 'extremo libre', fixed: 'empotramiento', simple: 'apoyo simple', hinge: 'rótula interna' };
    steps.push({ title: 'Viga conjugada', html:
      '<p>Los apoyos se transforman para que se cumpla θ = V̄ y v = M̄: empotramiento ↔ extremo libre, apoyo simple en extremo ↔ apoyo simple, apoyo intermedio ↔ rótula, rótula ↔ apoyo intermedio.</p>' +
      `<table class="rtbl"><thead><tr><th>Punto</th><th>Viga real</th><th>Viga conjugada</th></tr></thead><tbody>${conj.map(c => `<tr><td>${P.name(c.s)}</td><td>${c.realTxt}</td><td>${CT[c.kind]}</td></tr>`).join('')}</tbody></table>` +
      conjSVG(P, conj, sym) });

    // incógnitas y ecuaciones de la conjugada
    const unk = [];
    conj.forEach(c => {
      const L = P.name(c.s);
      if (c.kind === 'simple' || c.kind === 'fixed') unk.push({ id: 'R' + c.s, kind: 'F', s: c.s, html: bar(`<i>R</i>`) + `<sub>${L}</sub>` });
      if (c.kind === 'fixed') unk.push({ id: 'M' + c.s, kind: 'C', s: c.s, html: bar(`<i>M</i>`) + `<sub>${L}</sub>` });
    });
    // momento de la carga de un tramo respecto a P0: ∫ q (x − P0) dx = W(x̄ − P0), o el par ∫ x q dx si W = 0
    const loadTerms = (P0, list, isM) => list.filter(t => Math.abs(t.A) > 1e-12 || (isM && Math.abs(t.Sx) > 1e-12)).map(t => {
      if (Math.abs(t.A) <= 1e-12) return { sign: Math.sign(t.Sx), txt: n4(Math.abs(t.Sx)), val: t.Sx };
      const v = isM ? t.A * (t.xc - P0) : t.A;
      return { sign: Math.sign(v), txt: isM ? `${n4(Math.abs(t.A))}(${n3(Math.abs(t.xc - P0))})` : n4(Math.abs(t.A)), val: v };
    }).filter(x => Math.abs(x.val) > 1e-12);
    const eqs = [];
    // ΣF
    eqs.push({ label: '+↑ ΣF̄<sub>y</sub> = 0', coefs: Object.fromEntries(unk.filter(u => u.kind === 'F').map(u => [u.id, 1])), terms: loadTerms(0, P.tr, false), style: 'F' });
    // ΣM respecto a cada apoyo con fuerza
    unk.filter(u => u.kind === 'F').forEach(u0 => {
      const coefs = {};
      unk.forEach(u => { const c = u.kind === 'F' ? u.s - u0.s : 1; if (Math.abs(c) > 1e-12) coefs[u.id] = c; });
      eqs.push({ label: `+↺ ΣM̄<sub>${P.name(u0.s)}</sub> = 0`, coefs, terms: loadTerms(u0.s, P.tr, true), style: 'M', P0: u0.s });
    });
    // condiciones en rótulas de la conjugada (M̄ = 0, parte izquierda)
    conj.filter(c => c.kind === 'hinge').forEach(c => {
      const coefs = {};
      unk.forEach(u => { if (u.s < c.s - 1e-9) { const k = u.kind === 'F' ? c.s - u.s : -1; if (Math.abs(k) > 1e-12) coefs[u.id] = k; } });
      const left = P.tr.filter(t => t.s1 <= c.s + 1e-9);
      const terms = left.filter(t => Math.abs(t.A) > 1e-12 || Math.abs(t.Sx) > 1e-12).map(t => {
        if (Math.abs(t.A) <= 1e-12) return { sign: -Math.sign(t.Sx), txt: n4(Math.abs(t.Sx)), val: -t.Sx };
        const v = t.A * (c.s - t.xc); return { sign: Math.sign(v), txt: `${n4(Math.abs(t.A))}(${n3(Math.abs(c.s - t.xc))})`, val: v };
      }).filter(x => Math.abs(x.val) > 1e-12);
      eqs.push({ label: `${bar('<i>M</i>')}<sub>${P.name(c.s)}</sub> = 0 <small>(rótula de la conjugada, parte izquierda)</small>`, coefs, terms, style: 'M', cond: true });
    });
    eqs.forEach(e => { e.cst = e.terms.reduce((a, t) => a + t.val, 0); });
    const solved = new Map(), used = new Set(), log = [];
    const uns = e => Object.keys(e.coefs).filter(id => Math.abs(e.coefs[id]) > 1e-12 && !solved.has(id));
    const body = e => {
      const t = [];
      unk.forEach(u => {
        const c = e.coefs[u.id];
        if (c == null) return;
        const known = solved.has(u.id), v = solved.get(u.id);
        const nm = known ? F.paren(n4(v), v) : u.html;
        if (e.style === 'M' && u.kind === 'F') t.push({ sign: Math.sign(c), txt: `${nm}(${n3(Math.abs(c))})` });
        else t.push({ sign: Math.sign(c), txt: nm });
      });
      return F.join(t.concat(e.terms)) + ' = 0';
    };
    let guard = 0, globalUsed = 0;
    const hingesC = conj.filter(c => c.kind === 'hinge');
    while (!hingesC.length && solved.size < unk.length && guard++ < 20) {
      const av = eqs.filter(e => !used.has(e) && (e.cond || globalUsed < 2));
      const one = av.filter(e => uns(e).length === 1).sort((a, b) => (a.style === 'M' ? 0 : 1) - (b.style === 'M' ? 0 : 1));
      if (one.length) {
        const e = one[0], id = uns(e)[0];
        const txt = body(e);
        let rest = e.cst;
        for (const k in e.coefs) if (k !== id) rest += e.coefs[k] * (solved.get(k) || 0);
        const v = -rest / e.coefs[id];
        solved.set(id, v); used.add(e); if (!e.cond) globalUsed++;
        log.push({ eqs: [[e, txt]], res: [`${unk.find(u => u.id === id).html} = ${n4(v)}${per}`] });
        continue;
      }
      // sistema simultáneo con las restantes
      const ids = unk.filter(u => !solved.has(u.id)).map(u => u.id);
      const grp = [];
      av.forEach(e => { if (grp.length < ids.length && uns(e).length && (e.cond || globalUsed + grp.filter(g => !g.cond).length < 2)) grp.push(e); });
      if (grp.length < ids.length) break;
      const A = grp.map(e => ids.map(id => e.coefs[id] || 0));
      const bv = grp.map(e => { let r = e.cst; for (const k in e.coefs) if (ids.indexOf(k) < 0) r += e.coefs[k] * (solved.get(k) || 0); return -r; });
      const x = solveLinear(A, bv);
      if (!x) break;
      const texts = grp.map(e => [e, body(e)]);
      ids.forEach((id, k) => solved.set(id, x[k]));
      grp.forEach(e => { used.add(e); if (!e.cond) globalUsed++; });
      log.push({ eqs: texts, simul: true, res: ids.map((id, k) => `${unk.find(u => u.id === id).html} = ${n4(x[k])}${per}`) });
    }
    // con articulaciones: se separa la viga conjugada en partes y se resuelve parte por parte
    let partHtml = '';
    if (hingesC.length) {
      const cutsP = [0].concat(hingesC.map(c => c.s), [P.L]);
      const hu = hingesC.map(c => ({ id: 'H' + c.s, kind: 'F', s: c.s, hinge: true, html: bar('<i>F</i>') + `<sub>${P.name(c.s)}</sub>` }));
      const parts = [];
      for (let i = 0; i < cutsP.length - 1; i++) {
        const a = cutsP[i], b = cutsP[i + 1], forces = [];
        hu.forEach(h => { if (Math.abs(h.s - a) < 1e-9) forces.push({ u: h, m: -1 }); });
        unk.forEach(u => { if (u.s > a - 1e-9 && u.s < b + 1e-9) forces.push({ u, m: 1 }); });
        hu.forEach(h => { if (Math.abs(h.s - b) < 1e-9) forces.push({ u: h, m: 1 }); });
        parts.push({ k: i + 1, a, b, forces, loads: P.tr.filter(t => t.s0 > a - 1e-9 && t.s1 < b + 1e-9) });
      }
      const mkEq = (pt, P0) => { // P0 == null → ΣF
        const coefs = {};
        pt.forces.forEach(({ u, m }) => { const c = P0 == null ? (u.kind === 'F' ? m : 0) : (u.kind === 'F' ? m * (u.s - P0) : m); if (Math.abs(c) > 1e-12) coefs[u.id] = c; });
        const terms = loadTerms(P0 == null ? 0 : P0, pt.loads, P0 != null);
        return { label: P0 == null ? '+↑ ΣF̄<sub>y</sub> = 0' : `+↺ ΣM̄<sub>${P.name(P0)}</sub> = 0`, coefs, terms, cst: terms.reduce((s, t) => s + t.val, 0), style: P0 == null ? 'F' : 'M', pt };
      };
      const all = unk.concat(hu), nameOf = id => all.find(u => u.id === id).html;
      const bodyP = e => {
        const t = [];
        e.pt.forces.forEach(({ u }) => {
          const c = e.coefs[u.id]; if (c == null) return;
          const known = solved.has(u.id), v = solved.get(u.id), nm = known ? F.paren(n4(v), v) : u.html;
          t.push({ sign: Math.sign(c), txt: e.style === 'M' && u.kind === 'F' ? `${nm}(${n3(Math.abs(c))})` : nm });
        });
        return F.join(t.concat(e.terms)) + ' = 0';
      };
      const unsP = e => Object.keys(e.coefs).filter(id => !solved.has(id));
      const unsPart = pt => [...new Set(pt.forces.map(f => f.u.id))].filter(id => !solved.has(id));
      const hn = hingesC.map(c => P.name(c.s)).join(', ');
      partHtml = `<p>La viga conjugada tiene ${hingesC.length === 1 ? 'una articulación' : 'articulaciones'} en ${hn}: se separa ahí en ${parts.length} partes. En cada articulación se transmite solo una fuerza vertical (${hu.map(h => h.html).join(', ')}), igual y de sentido contrario en las dos partes que une; no transmite momento. Se empieza por la parte que tiene solo dos incógnitas y la fuerza hallada en la articulación pasa a la parte vecina con sentido contrario.</p>` +
        '<p>Se usan las resultantes <i>W</i> y sus posiciones <i>x̄</i> obtenidas con las integrales.</p>' + (sym ? '<p class="rnote">Todas las cantidades están divididas entre EI.</p>' : '');
      const done = new Set();
      let kk = 1, g2 = 0;
      while (done.size < parts.length && g2++ < 20) {
        const pt = parts.find(p => !done.has(p) && unsPart(p).length <= 2);
        if (!pt) break;
        const pts = [...new Set(pt.forces.filter(f => f.u.kind === 'F' && !solved.has(f.u.id)).map(f => f.u.s).concat([pt.a, pt.b]))];
        const cands = pts.map(p0 => mkEq(pt, p0)).concat([mkEq(pt, null)]);
        let hp2 = `<div class="seg-block"><h4>Parte ${pt.k}: ${P.name(pt.a)} a ${P.name(pt.b)} <small>(${n3(pt.a)} ≤ <i>x</i> ≤ ${n3(pt.b)} ${lu()})</small></h4>` + conjPartSVG(P, pt, conj, sym, solved);
        let used2 = 0;
        while (unsPart(pt).length && used2 < 2) {
          const e = cands.find(c => unsP(c).length === 1);
          if (!e) break;
          const id = unsP(e)[0], txt = bodyP(e);
          let rest = e.cst; for (const q in e.coefs) if (q !== id) rest += e.coefs[q] * (solved.get(q) || 0);
          const v = -rest / e.coefs[id];
          solved.set(id, v); used2++;
          hp2 += F.eqLine(`(${kk++}) ${e.label}`, txt, `⇒ ${nameOf(id)} = <b>${n4(v)}${per}</b>`);
        }
        const left = unsPart(pt);
        if (left.length === 2) {
          const grp = [mkEq(pt, pt.a), mkEq(pt, null)];
          const A = grp.map(e => left.map(id => e.coefs[id] || 0)), bv = grp.map(e => { let r = e.cst; for (const q in e.coefs) if (left.indexOf(q) < 0) r += e.coefs[q] * (solved.get(q) || 0); return -r; });
          const x = solveLinear(A, bv);
          if (!x) break;
          grp.forEach(e => { hp2 += F.eqLine(`(${kk++}) ${e.label}`, bodyP(e), ''); });
          left.forEach((id, j) => solved.set(id, x[j]));
          hp2 += `<p class="rnote">Resolviendo simultáneamente:</p><div class="eqres">${left.map((id, j) => `⇒ ${nameOf(id)} = ${n4(x[j])}${per}`).join('<br>')}</div>`;
        } else if (left.length) break;
        const hOut = pt.forces.find(f => f.u.hinge && f.m === 1 && parts.some(p => !done.has(p) && p !== pt));
        if (hOut) hp2 += `<p class="rnote">En la parte siguiente, ${hOut.u.html} = ${n4(solved.get(hOut.u.id))}${per} actúa con sentido contrario.</p>`;
        const hIn = pt.forces.find(f => f.u.hinge && f.m === -1 && parts.some(p => !done.has(p) && p !== pt));
        if (hIn) hp2 += `<p class="rnote">En la parte anterior, ${hIn.u.html} = ${n4(solved.get(hIn.u.id))}${per} actúa con sentido contrario.</p>`;
        done.add(pt);
        partHtml += hp2 + '</div>';
      }
    }
    if (unk.some(u => !solved.has(u.id))) return { steps, msg: 'No se pudieron obtener las reacciones de la viga conjugada.' };
    let he = '<p>Se usan las resultantes <i>W</i> y sus posiciones <i>x̄</i> obtenidas con las integrales del paso anterior.</p>' + (sym ? '<p class="rnote">Todas las cantidades están divididas entre EI.</p>' : '');
    let k = 1;
    log.forEach(st => {
      st.eqs.forEach(([e, txt]) => { he += F.eqLine(`(${k++}) ${e.label}`, txt, ''); });
      if (st.simul) he += '<p class="rnote">Resolviendo simultáneamente:</p>';
      he += `<div class="eqres">${st.res.map(r => '⇒ ' + r).join('<br>')}</div>`;
    });
    if (hingesC.length) he = partHtml;
    steps.push({ title: 'Reacciones de la viga conjugada', html: he });

    // V̄ y M̄ en un punto (parte izquierda); en el extremo derecho se toma el límite por la izquierda
    const incl = (u, x) => (x >= P.L - 1e-9 ? u.s < x - 1e-9 : u.s <= x + 1e-9);
    const Vbar = x => {
      let v = 0;
      unk.forEach(u => { if (u.kind === 'F' && incl(u, x)) v += solved.get(u.id); });
      P.tr.forEach(t => {
        if (t.s1 <= x + 1e-9) v += t.A;
        else if (t.s0 < x) { const I0 = Q.integ(t.q); v += Q.val(I0, x) - Q.val(I0, t.s0); }
      });
      return v;
    };
    const Mbar = x => {
      let m = 0;
      unk.forEach(u => { if (incl(u, x)) m += u.kind === 'F' ? solved.get(u.id) * (x - u.s) : -solved.get(u.id); });
      P.tr.forEach(t => {
        let a = t.s0, b = Math.min(t.s1, x);
        if (b <= a + 1e-12) return;
        const I0 = Q.integ(t.q), I1 = Q.integ(Q.pad([0].concat(t.q)));
        const A = Q.val(I0, b) - Q.val(I0, a), Sx = Q.val(I1, b) - Q.val(I1, a);
        m += A * x - Sx;
      });
      return m;
    };
    const eiOf = x => { const t = P.tr.find(q => x >= q.s0 - 1e-9 && x <= q.s1 + 1e-9) || P.tr[P.tr.length - 1]; return t.EI; };
    const thReal = x => (sym ? Vbar(x) / EIdiv : Vbar(x));
    const vReal = x => (sym ? Mbar(x) / EIdiv : Mbar(x));

    // cortes en cada punto de la viga conjugada (parte izquierda): θ = V̄ y v = M̄
    let hp = `<p>Se corta la viga conjugada en cada punto y se plantea el equilibrio de la parte izquierda. En <i>x</i> = 0 solo intervienen las reacciones de ese punto; en los demás, las reacciones y las resultantes <i>W</i> que quedan a la izquierda del corte, cada una con su brazo hasta el corte (<i>x</i> ${MINUS} <i>x̄</i>). En el corte actúan ${bar('<i>V</i>')} y ${bar('<i>M</i>')}, positivos como en la figura. En la viga real: <b>θ = V̄</b> y <b>v = M̄</b>.</p>` +
      (sym ? '<p class="rnote">Las cantidades de la viga conjugada están divididas entre EI; se sustituye EI en el resultado.</p>' : '');
    const thR = val => (sym ? thTxt(val / EIdiv) : thTxt(val));
    const vR = val => vTxt(sym ? val / EIdiv : val);
    const pointCuts = [];
    const arm = (x, s) => (Math.abs(s) < 1e-9 ? n3(x) : `${n3(x)} ${MINUS} ${n3(s)}`);
    const val = v => (Math.abs(v) < 1e-12 ? '0' : `${n4(v)}${per}`);
    P.bp.forEach(x => {
      const nm = P.name(x), isEnd = x >= P.L - 1e-9 && x > 1e-9;
      const ul = unk.filter(u => incl(u, x) && Math.abs(solved.get(u.id)) > 1e-12);
      const lt = P.tr.filter(t => t.s1 <= x + 1e-9 && (Math.abs(t.A) > 1e-12 || Math.abs(t.Sx) > 1e-12));
      const ft = [], mt = [];
      let V = 0, Mv = 0;
      ul.forEach(u => {
        const r = solved.get(u.id);
        if (u.kind === 'F') {
          V += r; ft.push({ sign: Math.sign(r), txt: n4(Math.abs(r)) });
          const d = x - u.s; Mv += r * d;
          if (Math.abs(d) > 1e-9) mt.push({ sign: -Math.sign(r), txt: `${n4(Math.abs(r))}(${arm(x, u.s)})` });
        } else { Mv -= r; mt.push({ sign: Math.sign(r), txt: n4(Math.abs(r)) }); }
      });
      lt.forEach(t => {
        if (Math.abs(t.A) > 1e-12) {
          const d = x - t.xc;
          V += t.A; ft.push({ sign: Math.sign(t.A), txt: n4(Math.abs(t.A)) });
          Mv += t.A * d; if (Math.abs(d) > 1e-9) mt.push({ sign: -Math.sign(t.A), txt: `${n4(Math.abs(t.A))}(${arm(x, t.xc)})` });
        } else { Mv -= t.Sx; mt.push({ sign: Math.sign(t.Sx), txt: n4(Math.abs(t.Sx)) }); }
      });
      const atR = ul.find(u => u.kind === 'F' && Math.abs(u.s - x) < 1e-9 && x > 1e-9);
      pointCuts.push({ x, nm, V, M: Mv, VL: atR ? V - solved.get(atR.id) : null });
      const sb = P.nodeAt(x) ? `<sub>${nm}</sub>` : '';
      const Vn = `${bar('<i>V</i>')}${sb}`, Mn = `${bar('<i>M</i>')}${sb}`;
      const at = ul.find(u => u.kind === 'F' && Math.abs(u.s - x) < 1e-9 && x > 1e-9);
      hp += `<div class="seg-block"><h4>Corte en ${nm} <small>(<i>x</i> = ${n3(x)} ${lu()}${isEnd ? ', justo a la izquierda del extremo' : ''})</small></h4>` +
        conjPointSVG(P, ul, lt, solved, x, sym) +
        F.eqLine('+↑ ΣF̄<sub>y</sub> = 0:', `${F.join(ft.concat([{ sign: -1, txt: Vn }]))} = 0`, `⇒ ${Vn} = <b>${val(V)}</b>`) +
        F.eqLine('+↺ ΣM̄<sub>corte</sub> = 0:', `${F.join(mt.concat([{ sign: 1, txt: Mn }]))} = 0`, `⇒ ${Mn} = <b>${val(Mv)}</b>`) +
        F.eqLine(`θ${sb} = ${Vn} =`, thR(V), '') +
        (at ? `<p class="rnote">Justo a la izquierda de ${nm} (sin ${at.html}): ${Vn} = ${n4(V)} ${MINUS} ${F.paren(n4(solved.get(at.id)), solved.get(at.id))} = ${n4(V - solved.get(at.id))}${per} → θ = ${thR(V - solved.get(at.id))}; el giro cambia bruscamente en la rótula.</p>` : '') +
        F.eqLine(`<i>v</i>${sb} = ${Mn} =`, vR(Mv), '') + '</div>';
    });
    void eiOf;
    // deflexión máxima: V̄ = 0
    let vmax = { v: 0, s: 0 };
    P.tr.forEach(t => {
      const cand = [t.s0, t.s1];
      for (let i = 1; i < 200; i++) {
        const a = t.s0 + (t.s1 - t.s0) * (i - 1) / 200, b = t.s0 + (t.s1 - t.s0) * i / 200;
        if (Vbar(a + 1e-12) * Vbar(b - 1e-12) < 0) { let lo = a, hi = b; for (let kk = 0; kk < 50; kk++) { const m = (lo + hi) / 2; if ((Vbar(m) > 0) === (Vbar(lo + 1e-12) > 0)) lo = m; else hi = m; } cand.push((lo + hi) / 2); }
      }
      cand.forEach(s => { const v = vReal(s); if (Math.abs(v) > Math.abs(vmax.v)) vmax = { v, s }; });
    });
    steps.push({ title: 'Cortes en la viga conjugada: giros y deflexiones', html: hp });
    const hasL = pointCuts.some(pc => pc.VL != null);
    const thS = v => (Math.abs(v) < 1e-12 ? '0' : `${thR(Math.abs(v))} ${v > 0 ? '↺' : '↻'}`);
    const vS = v => (Math.abs(v) < 1e-12 ? '0' : `${vR(Math.abs(v))} ${v > 0 ? '↑' : '↓'}`);
    const rowsS = pointCuts.map(pc => `<tr><td>${pc.nm}</td><td>${thS(pc.V)}${pc.VL != null ? `<br><small>a la izquierda: ${thS(pc.VL)}</small>` : ''}</td><td>${vS(pc.M)}</td></tr>`).join('');
    steps.push({ title: 'Resumen de giros y deflexiones', html:
      `<table class="rtbl"><thead><tr><th>Punto</th><th>Giro θ</th><th>Deflexión v</th></tr></thead><tbody>${rowsS}</tbody></table>` +
      '<p class="rnote">↺ giro antihorario, ↻ giro horario; ↑ deflexión hacia arriba, ↓ hacia abajo.' + (hasL ? ' En una rótula de la viga real el giro es distinto a cada lado.' : '') + '</p>' +
      `<p>Deflexión máxima (donde V̄ = 0 o en un extremo): <b>${vTxt(vmax.v)}</b> a ${n3(vmax.s)} ${lu()} de ${M.nodeLabel(P.ax.O.id)}.</p>` });
    const cmp = compareEngine(P, res, vReal, thReal);
    steps.push({ title: 'Elástica', html: deflChart(P, (t, s) => vReal(s), (t, s) => thReal(s)) + cmp.html });
    return { steps, figure: { reactions: true }, debug: { P, vReal, thReal, cmp, pointCuts, EIdiv, sym } };
  }

  /** Dibujo de la viga conjugada con su carga M/EI. */
  function conjSVG(P, conj, sym) {
    const W = 640, H = 230, y = 120, m0 = 60;
    const X = s => m0 + (W - 2 * m0) * s / P.L;
    let qmax = 0;
    P.tr.forEach(t => { for (let k = 0; k <= 20; k++) qmax = Math.max(qmax, Math.abs(Q.val(t.q, t.s0 + (t.s1 - t.s0) * k / 20))); });
    const Y = q => y - 60 * q / (qmax || 1);
    let g = '';
    P.tr.forEach(t => {
      let d = `M${X(t.s0).toFixed(1)},${y}`;
      for (let k = 0; k <= 30; k++) { const s = t.s0 + (t.s1 - t.s0) * k / 30; d += `L${X(s).toFixed(1)},${Y(Q.val(t.q, s)).toFixed(1)}`; }
      d += `L${X(t.s1).toFixed(1)},${y}Z`;
      g += `<path d="${d}" class="cj-q"/>`;
    });
    g += `<line x1="${X(0)}" y1="${y}" x2="${X(P.L)}" y2="${y}" class="fb-beam"/>`;
    conj.forEach(c => {
      const x = X(c.s);
      if (c.kind === 'simple') g += ARM.render.supportGlyph('pin', x, y + 2, 0);
      else if (c.kind === 'fixed') g += ARM.render.supportGlyph('fixed', x, y, c.s < P.L / 2 ? -90 : 90);
      else if (c.kind === 'hinge') g += `<circle cx="${x}" cy="${y}" r="5" class="hinge"/>`;
      g += `<text x="${x}" y="${y + 40}" text-anchor="middle" class="fb-node">${P.name(c.s)}</text>`;
    });
    P.tr.forEach(t => {
      if (Math.abs(t.A) < 1e-12) return;
      const x = X(t.xc), up = t.A > 0;
      g += ARM.stepsSections.util.arrowSVG(x, up ? y + 2 : y - 2, x, up ? y - 70 : y + 70, 'cj-r');
      g += `<text x="${x + 4}" y="${up ? y - 76 : y + 84}" text-anchor="middle" class="cj-t">${n3(Math.abs(t.A))}${sym ? '/EI' : ''}</text>`;
    });
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><figcaption>Viga conjugada cargada con M/EI (área sombreada) y las resultantes de cada tramo.</figcaption></figure>`;
  }

  /** Cuerpo libre de la parte izquierda de la viga conjugada cortada en x (punto clave). */
  function conjPointSVG(P, ul, lt, solved, x, sym) {
    const SU = ARM.stepsSections.util;
    const zero = x < 1e-9;
    const W = 620, H = zero ? 215 : 270, y = 118, m0 = zero ? 230 : 90, xr = zero ? m0 + 80 : W - 150;
    const X = s => (zero ? m0 : m0 + (xr - m0) * s / x);
    const per = sym ? '/EI' : '';
    const sb = s => `<tspan baseline-shift="sub" font-size="70%">${s}</tspan>`;
    let g = '';
    if (!zero) {
      let qmax = 0;
      P.tr.forEach(tp => { if (tp.s1 > x + 1e-9) return; for (let k = 0; k <= 20; k++) qmax = Math.max(qmax, Math.abs(Q.val(tp.q, tp.s0 + (tp.s1 - tp.s0) * k / 20))); });
      const Y = q => y - 50 * q / (qmax || 1);
      P.tr.forEach(tp => {
        if (tp.s1 > x + 1e-9) return;
        let d = `M${X(tp.s0).toFixed(1)},${y}`;
        for (let k = 0; k <= 30; k++) { const s = tp.s0 + (tp.s1 - tp.s0) * k / 30; d += `L${X(s).toFixed(1)},${Y(Q.val(tp.q, s)).toFixed(1)}`; }
        g += `<path d="${d}L${X(tp.s1).toFixed(1)},${y}Z" class="cj-q"/>`;
      });
    }
    g += `<line x1="${X(0)}" y1="${y}" x2="${xr}" y2="${y}" class="fb-beam"/>`;
    g += `<line x1="${xr}" y1="${y - 62}" x2="${xr}" y2="${y + 62}" class="fb-cut"/>`;
    P.bp.forEach(s => { if (P.nodeAt(s) && (s < x - 1e-9 || (zero && s < 1e-9))) g += SU.txt(X(s) - 8, y + 16, P.name(s), 'fb-node', 'end'); });
    if (!zero && x < P.L - 1e-9 && P.nodeAt(x)) g += SU.txt(xr - 8, y + 16, P.name(x), 'fb-node', 'end');
    ul.forEach(u => {
      const r = solved.get(u.id), xx = X(u.s);
      const lab = `${u.kind === 'F' ? 'R̄' : 'M̄'}${sb(P.name(u.s))} = ${n3(Math.abs(r))}${per}`;
      if (u.kind === 'F') {
        const up = r > 0, xa = Math.abs(u.s - x) < 1e-9 && !zero ? xx - 12 : xx;
        g += up ? SU.arrowSVG(xa, y + 56, xa, y + 4, 'fb-re') : SU.arrowSVG(xa, y - 56, xa, y - 4, 'fb-re');
        g += SU.txt(xa - 6, up ? y + 72 : y - 62, lab, 'fb-tr', 'end');
      } else { g += SU.arcSVG(xx, y, 18, r > 0, 'fb-re'); g += SU.txt(xx, y - 30, lab, 'fb-tr'); }
    });
    let kw = 0;
    lt.forEach(tp => {
      if (Math.abs(tp.A) < 1e-12) return;
      const xx = X(tp.xc), up = tp.A > 0, st = (kw++ % 2) * 15;
      g += SU.arrowSVG(xx, up ? y + 2 : y - 2, xx, up ? y - 62 : y + 62, 'cj-r');
      g += SU.txt(xx, up ? y - 68 - st : y + 90 + st, `W${sub(tp.i + 1)} = ${n3(Math.abs(tp.A))}${per}`, 'cj-t');
    });
    const cs = P.nodeAt(x) ? sb(P.name(x)) : '';
    g += SU.arrowSVG(xr + 8, y - 48, xr + 8, y - 4, 'fb-in') + SU.txt(xr + 14, y - 40, `V̄${cs}`, 'fb-ti', 'start');
    g += SU.arcSVG(xr, y, 24, true, 'fb-in') + SU.txt(xr + 30, y + 40, `M̄${cs}`, 'fb-ti', 'start');
    const yd = y + 136;
    if (zero) g += SU.txt((m0 + xr) / 2, y + 86,`<tspan font-style="italic">x</tspan> = 0: corte junto a ${P.name(0)}`, 'fb-ti');
    else {
      const x0 = X(0);
      g += `<line x1="${x0}" y1="${yd}" x2="${xr}" y2="${yd}" class="fb-dim"/><line x1="${x0}" y1="${yd - 5}" x2="${x0}" y2="${yd + 5}" class="fb-dim"/><line x1="${xr}" y1="${yd - 5}" x2="${xr}" y2="${yd + 5}" class="fb-dim"/>` +
        SU.txt((x0 + xr) / 2, yd - 4, `<tspan font-style="italic">x</tspan> = ${n3(x)} ${lu()}`, 'fb-ti');
    }
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><figcaption>Parte izquierda de la viga conjugada cortada en ${P.name(x)}${lt.length ? ', con la carga M/EI y sus resultantes' : ''}.</figcaption></figure>`;
  }

  /** Cuerpo libre de una parte de la viga conjugada separada en sus articulaciones. */
  function conjPartSVG(P, pt, conj, sym, solved) {
    const SU = ARM.stepsSections.util;
    const W = 620, H = 260, y = 118, m0 = 100, xr = W - 100;
    const X = s => m0 + (xr - m0) * (s - pt.a) / (pt.b - pt.a);
    const per = sym ? '/EI' : '';
    const sb = s => `<tspan baseline-shift="sub" font-size="70%">${s}</tspan>`;
    let g = '', qmax = 0;
    pt.loads.forEach(tp => { for (let k = 0; k <= 20; k++) qmax = Math.max(qmax, Math.abs(Q.val(tp.q, tp.s0 + (tp.s1 - tp.s0) * k / 20))); });
    const Y = q => y - 50 * q / (qmax || 1);
    pt.loads.forEach(tp => {
      let d = `M${X(tp.s0).toFixed(1)},${y}`;
      for (let k = 0; k <= 30; k++) { const s = tp.s0 + (tp.s1 - tp.s0) * k / 30; d += `L${X(s).toFixed(1)},${Y(Q.val(tp.q, s)).toFixed(1)}`; }
      g += `<path d="${d}L${X(tp.s1).toFixed(1)},${y}Z" class="cj-q"/>`;
    });
    g += `<line x1="${X(pt.a)}" y1="${y}" x2="${X(pt.b)}" y2="${y}" class="fb-beam"/>`;
    conj.forEach(c => { if (c.kind === 'hinge' && (Math.abs(c.s - pt.a) < 1e-9 || Math.abs(c.s - pt.b) < 1e-9)) g += `<circle cx="${X(c.s)}" cy="${y}" r="5" class="hinge"/>`; });
    P.bp.forEach(s => { if (P.nodeAt(s) && s > pt.a - 1e-9 && s < pt.b + 1e-9) g += SU.txt(X(s) + (s > pt.b - 1e-9 ? 10 : -10), y + 18, P.name(s), 'fb-node', s > pt.b - 1e-9 ? 'start' : 'end'); });
    pt.forces.forEach(({ u, m }) => {
      const xx = X(u.s), known = u.hinge && solved.has(u.id);
      const nm = `${u.hinge ? 'F̄' : u.kind === 'F' ? 'R̄' : 'M̄'}${sb(P.name(u.s))}${known ? ` = ${n3(Math.abs(solved.get(u.id)))}${per}` : ''}`;
      if (u.kind === 'F') {
        // incógnitas hacia arriba; la fuerza de una articulación ya hallada se dibuja con su sentido real
        let up = m > 0;
        if (known) up = solved.get(u.id) * m > 0;
        g += up ? SU.arrowSVG(xx, y + 56, xx, y + 4, u.hinge ? 'fb-in' : 'fb-re') : SU.arrowSVG(xx, y - 56, xx, y - 4, u.hinge ? 'fb-in' : 'fb-re');
        g += SU.txt(xx, up ? y + 72 : y - 62, nm, u.hinge ? 'fb-ti' : 'fb-tr');
      } else { g += SU.arcSVG(xx, y, 18, true, 'fb-re'); g += SU.txt(xx, y - 30, nm, 'fb-tr'); }
    });
    let kw = 0;
    pt.loads.forEach(tp => {
      if (Math.abs(tp.A) < 1e-12) return;
      const xx = X(tp.xc), up = tp.A > 0, st = (kw++ % 2) * 15;
      g += SU.arrowSVG(xx, up ? y + 2 : y - 2, xx, up ? y - 62 : y + 62, 'cj-r');
      g += SU.txt(xx, up ? y - 68 - st : y + 90 + st, `W${sub(tp.i + 1)} = ${n3(Math.abs(tp.A))}${per}`, 'cj-t');
    });
    const yd = y + 126, x0 = X(pt.a), x1 = X(pt.b);
    g += `<line x1="${x0}" y1="${yd}" x2="${x1}" y2="${yd}" class="fb-dim"/><line x1="${x0}" y1="${yd - 5}" x2="${x0}" y2="${yd + 5}" class="fb-dim"/><line x1="${x1}" y1="${yd - 5}" x2="${x1}" y2="${yd + 5}" class="fb-dim"/>` +
      SU.txt((x0 + x1) / 2, yd - 4, `${n3(pt.b - pt.a)} ${lu()}`, 'fb-ti');
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><figcaption>Parte ${pt.k} de la viga conjugada (${P.name(pt.a)} a ${P.name(pt.b)}). Las reacciones desconocidas se suponen hacia arriba (o antihorarias); un resultado negativo indica el sentido contrario.</figcaption></figure>`;
  }

  ARM.polyQ = Q;
  ARM.stepsDoubleInt = { check: diCheck, build: diBuild, applyOption: (o, v) => ARM.stepsForces.applyOption(o, v) };
  ARM.stepsConjugate = { check: vcCheck, build: vcBuild };
})(window.ARM = window.ARM || {});
