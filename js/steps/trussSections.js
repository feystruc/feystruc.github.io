/* Armazón — paso a paso: método de las secciones (armaduras planas isostáticas).
   Se pasa una sección que corta como máximo tres barras de fuerza desconocida y se aplica
   equilibrio a una de las partes: ΣM respecto a la intersección de dos barras cortadas
   (da la tercera directamente) o ΣF perpendicular a dos barras paralelas. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt;
  const fsym = b => F.sym('F', M.memberLabel(b.id));
  const fsub = b => `<tspan font-style="italic">F</tspan><tspan baseline-shift="sub" font-size="9.5">${M.memberLabel(b.id)}</tspan>`;
  const NAMES = 'abcdefghijklmnopqrstuvwxyz';
  const r1 = v => Math.round(v * 10) / 10;

  function check(model, res, cls) { return ARM.stepsJoints.check(model, res, cls); }

  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  function intersect(p1, u1, p2, u2) {
    const den = cross(u1, u2);
    if (Math.abs(den) < 1e-9) return null;
    const t = cross([p2[0] - p1[0], p2[1] - p1[1]], u2) / den;
    return [p1[0] + t * u1[0], p1[1] + t * u1[1]];
  }

  /* ---------- búsqueda de secciones ---------- */
  function enumerate(model) {
    const used = F.usedNodes(model);
    const nodes = model.nodes.filter(n => used.has(n.id));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const size = Math.max(x1 - x0, y1 - y0, 1e-6);
    const mids = model.members.map(b => { const a = M.node(b.n1), c = M.node(b.n2); return [(a.x + c.x) / 2, (a.y + c.y) / 2]; });
    const out = [], seen = new Set();
    const connected = (set, cutIds) => {
      const ids = Array.from(set);
      if (!ids.length) return false;
      const vis = new Set([ids[0]]), st = [ids[0]];
      while (st.length) {
        const n = st.pop();
        M.membersAt(n).forEach(b => {
          if (cutIds.has(b.id)) return;
          const o = b.n1 === n ? b.n2 : b.n1;
          if (set.has(o) && !vis.has(o)) { vis.add(o); st.push(o); }
        });
      }
      return vis.size === set.size;
    };
    for (let i = 0; i < mids.length; i++) {
      for (let j = i + 1; j < mids.length; j++) {
        const P0 = mids[i], d = [mids[j][0] - P0[0], mids[j][1] - P0[1]], dl = Math.hypot(d[0], d[1]);
        if (dl < 1e-9 * size) continue;
        const ud = [d[0] / dl, d[1] / dl];
        const A = new Set(), B = new Set();
        let onLine = false;
        nodes.forEach(n => { const c = cross(ud, [n.x - P0[0], n.y - P0[1]]); if (Math.abs(c) < 1e-6 * size) onLine = true; else (c > 0 ? A : B).add(n.id); });
        if (onLine || !A.size || !B.size) continue;
        const cut = model.members.filter(b => A.has(b.n1) !== A.has(b.n2));
        if (cut.length < 2 || cut.length > 3) continue;
        const cutIds = new Set(cut.map(b => b.id));
        const key = cut.map(b => b.id).sort((a, b) => a - b).join(',') + '|' + Array.from(A.size <= B.size ? A : B).sort((a, b) => a - b).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        if (!connected(A, cutIds) || !connected(B, cutIds)) continue;
        out.push({ cut, A, B, P0, ud });
      }
    }
    return out;
  }

  /** ¿Se puede obtener la barra t de la sección con una sola ecuación? → descripción de la ecuación */
  function eqFor(sec, part, t) {
    const info = sec.cut.map(b => {
      const inP = part.has(b.n1) ? b.n1 : b.n2, out = inP === b.n1 ? b.n2 : b.n1;
      const a = M.node(inP), o = M.node(out), L = Math.hypot(o.x - a.x, o.y - a.y);
      return { b, p: [a.x, a.y], u: [(o.x - a.x) / L, (o.y - a.y) / L], node: inP };
    });
    const me = info.find(x => x.b.id === t.id), others = info.filter(x => x.b.id !== t.id);
    if (others.length === 2) {
      const O = intersect(others[0].p, others[0].u, others[1].p, others[1].u);
      if (O) {
        if (Math.abs(cross([me.p[0] - O[0], me.p[1] - O[1]], me.u)) < 1e-9) return null; // concurrentes
        return { kind: 'M', O, info, me, others };
      }
      const n = [-others[0].u[1], others[0].u[0]];
      if (Math.abs(me.u[0] * n[0] + me.u[1] * n[1]) < 1e-9) return null;
      return { kind: 'F', n, info, me, others };
    }
    // dos barras cortadas: momento respecto a un punto de la otra
    const ot = others[0];
    if (Math.abs(cross([me.p[0] - ot.p[0], me.p[1] - ot.p[1]], me.u)) > 1e-9) return { kind: 'M', O: ot.p, info, me, others };
    const n = [-ot.u[1], ot.u[0]];
    if (Math.abs(me.u[0] * n[0] + me.u[1] * n[1]) < 1e-9) return null;
    return { kind: 'F', n, info, me, others };
  }

  /* ---------- figura de la sección ---------- */
  function sectionSVG(model, sec, part, label, ext) {
    const W = 640, H = 300;
    const used = F.usedNodes(model), nodes = model.nodes.filter(n => used.has(n.id));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const bw = Math.max(x1 - x0, 1e-6), bh = Math.max(y1 - y0, 1e-6);
    const s = Math.min((W - 180) / bw, (H - 130) / bh);
    const ox = W / 2 - (x0 + x1) / 2 * s, oy = H / 2 + (y0 + y1) / 2 * s + 6;
    const T = (x, y) => [ox + x * s, oy - y * s];
    const A = ARM.stepsSections.util.arrowSVG, txt = ARM.stepsSections.util.txt;
    let g = '';
    // barras
    model.members.forEach(b => {
      const a = M.node(b.n1), c = M.node(b.n2), [ax, ay] = T(a.x, a.y), [cx, cy] = T(c.x, c.y);
      const inA = part.has(b.n1), inC = part.has(b.n2);
      if (inA && inC) g += `<line x1="${r1(ax)}" y1="${r1(ay)}" x2="${r1(cx)}" y2="${r1(cy)}" class="sc-in"/>`;
      else if (!inA && !inC) g += `<line x1="${r1(ax)}" y1="${r1(ay)}" x2="${r1(cx)}" y2="${r1(cy)}" class="sc-out"/>`;
      else g += `<line x1="${r1(ax)}" y1="${r1(ay)}" x2="${r1(cx)}" y2="${r1(cy)}" class="sc-out"/>`;
    });
    if (sec.circle != null) return circleSVG();
    // línea de corte
    const span = Math.hypot(bw, bh) * 0.75 + 1;
    const pa = [sec.P0[0] - sec.ud[0] * span, sec.P0[1] - sec.ud[1] * span], pb = [sec.P0[0] + sec.ud[0] * span, sec.P0[1] + sec.ud[1] * span];
    // recortar al rectángulo ampliado
    const clip = (p, q) => {
      const xmin = x0 - bw * 0.15 - 0.5, xmax = x1 + bw * 0.15 + 0.5, ymin = y0 - bh * 0.35 - 0.5, ymax = y1 + bh * 0.35 + 0.5;
      let t0 = 0, t1 = 1;
      const dx = q[0] - p[0], dy = q[1] - p[1];
      [[-dx, p[0] - xmin], [dx, xmax - p[0]], [-dy, p[1] - ymin], [dy, ymax - p[1]]].forEach(([pp, qq]) => {
        if (Math.abs(pp) < 1e-12) return;
        const r = qq / pp;
        if (pp < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
      });
      return [[p[0] + t0 * dx, p[1] + t0 * dy], [p[0] + t1 * dx, p[1] + t1 * dy]];
    };
    const [ca, cb] = clip(pa, pb), [sax, say] = T(ca[0], ca[1]), [sbx, sby] = T(cb[0], cb[1]);
    g += `<line x1="${r1(sax)}" y1="${r1(say)}" x2="${r1(sbx)}" y2="${r1(sby)}" class="fb-cut"/>` + txt(sax, say - 6, label, 'sc-lab') + txt(sbx, sby - 6, label, 'sc-lab');
    // parte considerada: tramos de barras cortadas hasta el corte y fuerzas internas
    sec.cut.forEach(b => {
      const inP = part.has(b.n1) ? b.n1 : b.n2, out = inP === b.n1 ? b.n2 : b.n1;
      const a = M.node(inP), o = M.node(out);
      const u = [o.x - a.x, o.y - a.y], L = Math.hypot(u[0], u[1]), uu = [u[0] / L, u[1] / L];
      const X = intersect([a.x, a.y], uu, sec.P0, sec.ud) || [(a.x + o.x) / 2, (a.y + o.y) / 2];
      const [px, py] = T(a.x, a.y), [qx, qy] = T(X[0], X[1]);
      g += `<line x1="${r1(px)}" y1="${r1(py)}" x2="${r1(qx)}" y2="${r1(qy)}" class="sc-in"/>`;
      const sx = uu[0], sy = -uu[1];
      g += A(qx, qy, qx + sx * 40, qy + sy * 40, 'fb-in');
      g += txt(qx + sx * 50, qy + sy * 50 + 4, fsub(b), 'sc-f');
    });
    // cargas y reacciones en la parte
    ext.forEach(e => {
      if (!part.has(e.node)) return;
      const n = M.node(e.node), [x, y] = T(n.x, n.y);
      const cls = e.R ? 'fb-re' : 'fb-ld', tcls = e.R ? 'fb-tr' : 'fb-tl';
      if (Math.abs(e.fy) > 1e-9) {
        const up = e.fy > 0, y0b = e.R ? y + 22 : y;
        g += up ? A(x, y0b + 40, x, y0b + 4, cls) : A(x, y0b - 44, x, y0b - 4, cls);
        g += txt(x + 4, up ? y0b + 54 : y0b - 50, n3(Math.abs(e.fy)) + ' ' + U.u('force'), tcls);
      }
      if (Math.abs(e.fx) > 1e-9) {
        const rt = e.fx > 0;
        g += rt ? A(x - 48, y + (e.R ? 22 : 0), x - 6, y + (e.R ? 22 : 0), cls) : A(x + 48, y + (e.R ? 22 : 0), x + 6, y + (e.R ? 22 : 0), cls);
        g += txt(rt ? x - 54 : x + 54, y + (e.R ? 22 : 0) + 4, n3(Math.abs(e.fx)) + ' ' + U.u('force'), tcls, rt ? 'end' : 'start');
      }
    });
    // nodos
    nodes.forEach(n => {
      const [x, y] = T(n.x, n.y), on = part.has(n.id);
      g += `<circle cx="${r1(x)}" cy="${r1(y)}" r="3.6" class="${on ? 'sc-node' : 'sc-node off'}"/>` + (on ? txt(x - 8, y - 8, M.nodeLabel(n.id), 'fb-node', 'end') : '');
    });
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><figcaption>Sección ${label}–${label}: se analiza la parte resaltada. Las fuerzas de las barras cortadas se suponen de tracción (salen de la parte).</figcaption></figure>`;

    function circleSVG() {
      const n = M.node(sec.circle), [cx, cy] = T(n.x, n.y), R = 30;
      let h = g + `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${R}" class="fb-cut" fill="none"/>` + txt(cx + R + 4, cy - R + 4, label, 'sc-lab', 'start');
      sec.cut.forEach(b => {
        const o = M.node(b.n1 === sec.circle ? b.n2 : b.n1), [ox2, oy2] = T(o.x, o.y);
        const L = Math.hypot(ox2 - cx, oy2 - cy), ux = (ox2 - cx) / L, uy = (oy2 - cy) / L;
        h += `<line x1="${r1(cx)}" y1="${r1(cy)}" x2="${r1(cx + ux * R)}" y2="${r1(cy + uy * R)}" class="sc-in"/>`;
        h += A(cx + ux * R, cy + uy * R, cx + ux * (R + 38), cy + uy * (R + 38), 'fb-in') + txt(cx + ux * (R + 50), cy + uy * (R + 50) + 4, fsub(b), 'sc-f');
      });
      ext.forEach(e => {
        if (e.node !== sec.circle) return;
        if (Math.abs(e.fy) > 1e-9) { const up = e.fy > 0; h += up ? A(cx, cy + 46, cx, cy + 6, e.R ? 'fb-re' : 'fb-ld') : A(cx, cy - 46, cx, cy - 6, e.R ? 'fb-re' : 'fb-ld'); h += txt(cx + 6, up ? cy + 58 : cy - 50, n3(Math.abs(e.fy)) + ' ' + U.u('force'), e.R ? 'fb-tr' : 'fb-tl', 'start'); }
        if (Math.abs(e.fx) > 1e-9) { const rt = e.fx > 0; h += rt ? A(cx - 50, cy, cx - 6, cy, e.R ? 'fb-re' : 'fb-ld') : A(cx + 50, cy, cx + 6, cy, e.R ? 'fb-re' : 'fb-ld'); }
      });
      nodes.forEach(nd => { const [x, y] = T(nd.x, nd.y); h += `<circle cx="${r1(x)}" cy="${r1(y)}" r="3.6" class="${nd.id === sec.circle ? 'sc-node' : 'sc-node off'}"/>`; });
      h += txt(cx - 8, cy - 8, M.nodeLabel(sec.circle), 'fb-node', 'end');
      return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${h}</svg><figcaption>Sección cerrada ${label}–${label} alrededor del nudo ${M.nodeLabel(sec.circle)} (ninguna sección recta corta esta barra sin pasar por nudos). Las fuerzas se suponen de tracción.</figcaption></figure>`;
    }
  }
  const n3 = v => F.num(v, 3);

  /* ---------- ecuaciones ---------- */
  function writeEq(eq, ext, part, known) {
    // términos de las barras cortadas
    const terms = [];
    let cst = 0, coefT = 0;
    const isM = eq.kind === 'M';
    eq.info.forEach(x => {
      const c = isM ? cross([x.p[0] - eq.O[0], x.p[1] - eq.O[1]], x.u) : x.u[0] * eq.n[0] + x.u[1] * eq.n[1];
      if (Math.abs(c) < 1e-9) return;
      const mag = isM ? `(${F.q('length', Math.abs(c))})` : (Math.abs(Math.abs(c) - 1) < 1e-9 ? '' : `(${F.ratio(c)})`);
      if (x.b.id === eq.me.b.id) { coefT = c; terms.push({ sign: Math.sign(c), txt: isM ? fsym(x.b) + mag : mag + fsym(x.b) }); }
      else if (known.has(x.b.id)) {
        const v = known.get(x.b.id), vd = U.fromSI('force', v);
        cst += c * v;
        terms.push({ sign: Math.sign(c), txt: isM ? `${F.paren(F.num(vd), vd)}${mag}` : `${mag}${F.paren(F.num(vd), vd)}` });
      }
    });
    ext.forEach(e => {
      if (!part.has(e.node)) return;
      const n = M.node(e.node);
      if (isM) {
        const ay = n.x - eq.O[0], ax = n.y - eq.O[1];
        if (Math.abs(e.fy) > 1e-12 && Math.abs(ay) > 1e-9) { const v = e.fy * ay; cst += v; terms.push({ sign: Math.sign(v), txt: `${F.q('force', Math.abs(e.fy))}(${F.q('length', Math.abs(ay))})` }); }
        if (Math.abs(e.fx) > 1e-12 && Math.abs(ax) > 1e-9) { const v = -e.fx * ax; cst += v; terms.push({ sign: Math.sign(v), txt: `${F.q('force', Math.abs(e.fx))}(${F.q('length', Math.abs(ax))})` }); }
      } else {
        const v = e.fx * eq.n[0] + e.fy * eq.n[1];
        if (Math.abs(v) > 1e-12) { cst += v; terms.push({ sign: Math.sign(v), txt: F.q('force', Math.abs(v)) }); }
      }
    });
    return { terms, cst, coefT };
  }

  function pointName(model, O) {
    const n = model.nodes.find(nd => Math.abs(nd.x - O[0]) < 1e-6 && Math.abs(nd.y - O[1]) < 1e-6);
    return n ? M.nodeLabel(n.id) : `O (${F.q('length', O[0])}, ${F.q('length', O[1])})`;
  }

  /* ---------- opciones: barras a determinar ---------- */
  function applyOption(opts, val) {
    const p = val.split(':');
    if (p[0] === 'all') opts.sel = null;
    else if (p[0] === 'm') {
      const all = opts._all || [];
      const sel = new Set(opts.sel || all);
      const id = +p[1];
      if (sel.has(id)) sel.delete(id); else sel.add(id);
      opts.sel = sel.size ? Array.from(sel) : null;
    }
    return opts;
  }

  /** Secciones elegidas para determinar las barras `sel` (todas si no se indica):
      { sol, ext, chosen: [{ cut, part, targets, P0, ud, circle }], uncovered }. */
  function plan(model, res, sel0) {
    const sol = ARM.stepsEquilibrium.solve(model);
    // fuerzas externas por nudo
    const ext = [];
    model.nodalLoads.forEach(l => { if (l.Fx || l.Fy) ext.push({ node: l.node, fx: l.Fx || 0, fy: l.Fy || 0 }); });
    if (sol.ok) {
      const per = new Map();
      sol.unk.forEach(u => { const v = sol.solved.get(u.id); const o = per.get(u.node) || { fx: 0, fy: 0 }; o.fx += v * u.d[0]; o.fy += v * u.d[1]; per.set(u.node, o); });
      per.forEach((o, node) => ext.push({ node, fx: o.fx, fy: o.fy, R: true }));
    } else res.reactions.forEach(r => ext.push({ node: r.node, fx: r.Rx, fy: r.Ry, R: true }));
    const sel = new Set(sel0 || model.members.map(b => b.id));

    // elegir secciones (cobertura voraz)
    const cands = enumerate(model);
    const extCount = set => ext.filter(e => set.has(e.node) && (Math.abs(e.fx) > 1e-9 || Math.abs(e.fy) > 1e-9)).length;
    cands.forEach(c => {
      const ca = extCount(c.A), cb = extCount(c.B);
      c.part = ca < cb || (ca === cb && c.A.size <= c.B.size) ? c.A : c.B;
      c.solvable = c.cut.filter(b => !!eqFor(c, c.part, b));
    });
    const uncovered = new Set(sel);
    const chosen = [];
    let guard = 0;
    while (uncovered.size && guard++ < 100) {
      let best = null, bestScore = -Infinity;
      cands.forEach(c => {
        const gain = c.solvable.filter(b => uncovered.has(b.id)).length;
        if (!gain) return;
        const score = gain * 1000 - c.part.size * 10 - Math.abs(c.ud[0]) * 40 + (c.cut.length === 3 ? 1 : 0);
        if (score > bestScore) { bestScore = score; best = c; }
      });
      if (!best) break;
      best.targets = best.solvable.filter(b => uncovered.has(b.id));
      best.targets.forEach(b => uncovered.delete(b.id));
      chosen.push(best);
    }
    // barras que ninguna sección recta corta: sección cerrada alrededor de un nudo (≤ 3 barras)
    Array.from(uncovered).forEach(id => {
      if (!uncovered.has(id)) return;
      const b = M.member(id);
      for (const nid of [b.n1, b.n2]) {
        const at = M.membersAt(nid);
        if (at.length > 3) continue;
        const sec = { cut: at, part: new Set([nid]), circle: nid };
        const ok = at.filter(m => uncovered.has(m.id) && !!eqFor(sec, sec.part, m));
        if (!ok.some(m => m.id === id)) continue;
        sec.targets = ok;
        ok.forEach(m => uncovered.delete(m.id));
        chosen.push(sec);
        break;
      }
    });
    return { sol, ext, chosen, uncovered, sel };
  }

  function build(model, res, cls, opts = {}) {
    opts._all = model.members.map(b => b.id);
    const { sol, ext, chosen, uncovered, sel } = plan(model, res, opts.sel || opts._all);
    const steps = [{ title: 'Clasificación e hipótesis', html: ARM.reportUtil.classHtml(cls) +
      '<p class="rnote">Hipótesis: nudos articulados, cargas solo en los nudos; cada barra trabaja a fuerza axial.</p>' }];
    if (sol.ok) {
      const rs = ARM.stepsEquilibrium.reactionSteps(model, sol);
      steps.push({ title: 'Reacciones en los apoyos', html: rs[0].html + rs[2].html + rs[3].html });
    }
    // barras a determinar
    const chips = model.members.map(b => `<button data-ropt="m:${b.id}" class="${sel.has(b.id) ? 'on' : ''}">${M.memberLabel(b.id)}</button>`).join('');
    const ctl = `<div class="rctl ctlbar"><span>Barras a determinar:</span><div class="chips">${chips}</div><button class="btn" data-ropt="all:">Todas</button></div>`;

    let html = ctl + '<p class="rnote">Cada sección corta como máximo tres barras de fuerza desconocida. Se suponen todas en <b>tracción</b>; un resultado negativo indica <b>compresión</b>. Para cada barra se usa una ecuación que la contiene sola: momentos respecto a la intersección de las otras dos barras cortadas, o suma de fuerzas perpendicular a ellas si son paralelas.</p>';
    const known = new Map(), found = new Map();
    let k = 1;
    chosen.forEach((sec, si) => {
      const label = NAMES[si % 26];
      const partNodes = Array.from(sec.part).map(id => M.nodeLabel(id)).join(', ');
      html += `<div class="mem-block"><h3>Sección ${label}–${label} <small>corta ${sec.cut.map(b => M.memberLabel(b.id)).join(', ')}</small></h3>`;
      html += sectionSVG(model, sec, sec.part, label, ext);
      html += `<p>Se analiza la parte con los nodos ${partNodes}.</p>`;
      sec.targets.forEach(t => {
        const eq = eqFor(sec, sec.part, t);
        let lab;
        if (eq.kind === 'M') {
          const others = eq.others.map(x => M.memberLabel(x.b.id)).join(' y ');
          lab = `+↺ ΣM<sub>${pointName(model, eq.O).replace(/ \(.*/, '')}</sub> = 0`;
          html += `<p class="rnote">Para ${fsym(t)}: momentos respecto a ${pointName(model, eq.O)}, ${eq.others.length === 2 ? `intersección de las líneas de ${others}` : `punto de la barra ${others}`}, que así no aparece${eq.others.length === 2 ? 'n' : ''}.</p>`;
        } else {
          const nx = eq.n[0], ny = eq.n[1];
          lab = Math.abs(nx) < 1e-9 ? '+↑ ΣF<sub>y</sub> = 0' : Math.abs(ny) < 1e-9 ? '+→ ΣF<sub>x</sub> = 0' : 'ΣF<sub>⊥</sub> = 0';
          if (Math.abs(nx) < 1e-9 && ny < 0) eq.n = [0, 1];
          if (Math.abs(ny) < 1e-9 && nx < 0) eq.n = [1, 0];
          html += `<p class="rnote">Para ${fsym(t)}: las otras barras cortadas son paralelas; se suman las fuerzas en la dirección perpendicular a ellas.</p>`;
        }
        const w2 = writeEq(eq, ext, sec.part, known);
        const v = -w2.cst / w2.coefT;
        known.set(t.id, v); found.set(t.id, v);
        const st = Math.abs(v) < 1e-9 ? ' (fuerza cero)' : v > 0 ? ` → <b>${F.qu('force', v)} (T)</b>` : ` → <b>${F.qu('force', -v)} (C)</b>`;
        html += F.eqLine(`(${k++}) ${lab}`, F.join(w2.terms) + ' = 0', '') + `<div class="eqres">⇒ ${fsym(t)} = ${F.qu('force', v)}${st}</div>`;
      });
      html += '</div>';
    });
    if (uncovered.size) {
      html += `<p class="rwarn">No se encontró una sección adecuada para: ${Array.from(uncovered).map(id => M.memberLabel(id)).join(', ')}. Esas barras se resuelven mejor con el método de los nudos.</p>`;
    }
    steps.push({ title: 'Secciones y ecuaciones', html });

    // resumen + contraste con el motor
    let maxDiff = 0, maxF = 0;
    const rows = model.members.filter(b => found.has(b.id)).map(b => {
      const v = found.get(b.id), mr = res.members.find(m => m.id === b.id);
      if (mr) maxDiff = Math.max(maxDiff, Math.abs(mr.ends.Ni - v));
      maxF = Math.max(maxF, Math.abs(v));
      const s = Math.abs(v) < 1e-9 ? 'Fuerza cero' : v > 0 ? 'Tracción (T)' : 'Compresión (C)';
      return `<tr><td>${M.memberLabel(b.id)}</td><td>${F.q('force', Math.abs(v))}</td><td>${s}</td></tr>`;
    }).join('');
    steps.push({ title: 'Resumen', html: `<table class="rtbl"><thead><tr><th>Barra</th><th>Fuerza (${U.u('force')})</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table>` +
      (maxDiff > 1e-6 * (1 + maxF) ? '<p class="rwarn">Atención: hay diferencias con el análisis matricial.</p>' : '<p class="rnote">Coincide con el análisis por rigidez matricial.</p>') });
    return { steps, figure: { reactions: true }, debug: { found, uncovered: Array.from(uncovered), sections: chosen.length } };
  }

  ARM.stepsTrussSections = { check, build, applyOption, plan, eqFor, writeEq };
})(window.ARM = window.ARM || {});
