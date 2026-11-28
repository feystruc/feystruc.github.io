/* Armazón — paso a paso: método de cortes (ecuaciones de N, V y M por tramos).
   Cada tramo puede cortarse por la izquierda (x desde el extremo izquierdo, se suma la
   parte izquierda) o por la derecha (x desde el extremo derecho, se suma la parte derecha).
   En pórticos la elección es por barra: desde su nodo inicial o desde su nodo final.
   Convención de viga: N + tracción; V + si empuja hacia arriba la parte izquierda
   (o hacia abajo la derecha); M + si comprime la fibra superior. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt, P = F.P;
  const EPS = 1e-7;

  const fL = v => U.fromSI('length', v), fF = v => U.fromSI('force', v), fM = v => U.fromSI('moment', v), fW = v => U.fromSI('dist', v);
  const n3 = v => F.num(v, 3);
  const xm = a => (Math.abs(a) < 1e-9 ? '<i>x</i>' : `(<i>x</i> − ${n3(a)})`);
  const lu = () => U.u('length');
  const r1 = v => Math.round(v * 10) / 10;

  /* ======================= expresiones ======================= */
  /** Expresiones con la parte izquierda, válidas en (s0, s1). Ítems en unidades de pantalla. */
  function segment(items, s0, s1, init) {
    let N = P.zero(), V = P.zero(), Mo = P.zero();
    const tN = [], tV = [], tM = [];
    if (init) {
      N[0] += init.N; V[0] += init.V; Mo[0] += init.M; Mo[1] += init.V;
      if (Math.abs(init.N) > 1e-9) tN.push({ sign: Math.sign(init.N), txt: n3(Math.abs(init.N)) });
      if (Math.abs(init.V) > 1e-9) { tV.push({ sign: Math.sign(init.V), txt: n3(Math.abs(init.V)) }); tM.push({ sign: Math.sign(init.V), txt: n3(Math.abs(init.V)) + '<i>x</i>' }); }
      if (Math.abs(init.M) > 1e-9) tM.unshift({ sign: Math.sign(init.M), txt: n3(Math.abs(init.M)) });
    }
    for (const it of items) {
      if (it.t === 'P') {
        if (it.s > s0 + EPS) continue;
        if (Math.abs(it.fa) > 1e-12) { N[0] -= it.fa; tN.push({ sign: -Math.sign(it.fa), txt: n3(Math.abs(it.fa)) }); }
        if (Math.abs(it.fn) > 1e-12) {
          V[0] += it.fn; tV.push({ sign: Math.sign(it.fn), txt: n3(Math.abs(it.fn)) });
          Mo = P.add(Mo, P.shift(it.fn, it.s, 1)); tM.push({ sign: Math.sign(it.fn), txt: n3(Math.abs(it.fn)) + xm(it.s) });
        }
      } else if (it.t === 'C') {
        if (it.s > s0 + EPS) continue;
        Mo[0] -= it.M; tM.push({ sign: -Math.sign(it.M), txt: n3(Math.abs(it.M)) });
      } else if (it.t === 'W') {
        const len = it.b - it.a;
        if (it.b <= s0 + EPS) {
          [['n', it.qn1, it.qn2], ['a', it.qa1, it.qa2]].forEach(([c, q1, q2]) => {
            const R = (q1 + q2) / 2 * len;
            const S1 = q1 * (it.b * it.b - it.a * it.a) / 2 + (q2 - q1) / len * ((it.b ** 3 - it.a ** 3) / 3 - it.a * (it.b * it.b - it.a * it.a) / 2);
            if (Math.abs(R) < 1e-12 && Math.abs(S1) < 1e-12) return;
            if (c === 'a') { N[0] -= R; tN.push({ sign: -Math.sign(R), txt: n3(Math.abs(R)) }); return; }
            V[0] += R; tV.push({ sign: Math.sign(R), txt: n3(Math.abs(R)) });
            Mo = P.add(Mo, [-S1, R, 0, 0]);
            if (Math.abs(R) > 1e-12) tM.push({ sign: Math.sign(R), txt: n3(Math.abs(R)) + xm(S1 / R) });
            else tM.push({ sign: -Math.sign(S1), txt: n3(Math.abs(S1)) });
          });
        } else if (it.a <= s0 + EPS && it.b >= s1 - EPS) {
          const kn = (it.qn2 - it.qn1) / len, ka = (it.qa2 - it.qa1) / len;
          if (Math.abs(it.qn1) > 1e-12) {
            V = P.add(V, P.shift(it.qn1, it.a, 1)); Mo = P.add(Mo, P.shift(it.qn1 / 2, it.a, 2));
            tV.push({ sign: Math.sign(it.qn1), txt: n3(Math.abs(it.qn1)) + xm(it.a) });
            tM.push({ sign: Math.sign(it.qn1), txt: n3(Math.abs(it.qn1)) + xm(it.a) + '²/2' });
          }
          if (Math.abs(kn) > 1e-12) {
            V = P.add(V, P.shift(kn / 2, it.a, 2)); Mo = P.add(Mo, P.shift(kn / 6, it.a, 3));
            tV.push({ sign: Math.sign(kn), txt: n3(Math.abs(kn)) + xm(it.a) + '²/2' });
            tM.push({ sign: Math.sign(kn), txt: n3(Math.abs(kn)) + xm(it.a) + '³/6' });
          }
          if (Math.abs(it.qa1) > 1e-12) { N = P.add(N, P.shift(-it.qa1, it.a, 1)); tN.push({ sign: -Math.sign(it.qa1), txt: n3(Math.abs(it.qa1)) + xm(it.a) }); }
          if (Math.abs(ka) > 1e-12) { N = P.add(N, P.shift(-ka / 2, it.a, 2)); tN.push({ sign: -Math.sign(ka), txt: n3(Math.abs(ka)) + xm(it.a) + '²/2' }); }
        }
      }
    }
    return { N, V, M: Mo, tN, tV, tM };
  }

  /** Reflejo del eje (x' = L − s) para cortar por la derecha con las mismas fórmulas:
      con la parte derecha, N = ΣF∥, V = −ΣF⊥, M = ΣM(antihorario) respecto al corte. */
  function mirror(items, L) {
    return items.map(it => {
      if (it.t === 'P') return Object.assign({}, it, { s: L - it.s, fa: -it.fa });
      if (it.t === 'C') return Object.assign({}, it, { s: L - it.s, M: -it.M });
      return Object.assign({}, it, { a: L - it.b, b: L - it.a, qn1: it.qn2, qn2: it.qn1, qa1: -it.qa2, qa2: -it.qa1 });
    });
  }
  function negV(e) {
    e.V = e.V.map(v => -v);
    e.tV = e.tV.map(t => ({ sign: -t.sign, txt: t.txt }));
    return e;
  }

  /** Un tramo [s0, s1] (coordenada desde el inicio del eje) cortado por el lado indicado. */
  function tramo(items, L, s0, s1, side, init) {
    if (side !== 'R') {
      const e = segment(items, s0, s1, init);
      return { side: 'L', s0, s1, x0: s0, x1: s1, e, ev: (k, s) => P.val(e[k], s),
        ext: P.roots(e.V, s0, s1).map(x => ({ x, s: x, M: P.val(e.M, x) })) };
    }
    const x0 = L - s1, x1 = L - s0;
    const e = negV(segment(mirror(items, L), x0, x1, init));
    return { side: 'R', s0, s1, x0, x1, e, ev: (k, s) => P.val(e[k], L - s),
      ext: P.roots(e.V, x0, x1).map(x => ({ x, s: L - x, M: P.val(e.M, x) })) };
  }

  function breakpoints(items, L) {
    const pts = [0, L];
    items.forEach(it => { if (it.t === 'W') pts.push(it.a, it.b); else pts.push(it.s); });
    const out = [];
    pts.sort((a, b) => a - b).forEach(p => { if (p >= -EPS && p <= L + EPS && (!out.length || p - out[out.length - 1] > 1e-6)) out.push(Math.min(Math.max(p, 0), L)); });
    return out;
  }

  /* ======================= diagrama de cuerpo libre ======================= */
  function arrowSVG(x1, y1, x2, y2, cls) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, h = 8, w = 3.4;
    const bx = x2 - ux * h, by = y2 - uy * h;
    return `<g class="${cls}"><line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(bx)}" y2="${r1(by)}"/><polygon points="${r1(x2)},${r1(y2)} ${r1(bx - uy * w)},${r1(by + ux * w)} ${r1(bx + uy * w)},${r1(by - ux * w)}"/></g>`;
  }
  function arcSVG(cx, cy, r, ccw, cls) {
    const rad = d => d * Math.PI / 180, Pt = t => [cx + r * Math.cos(rad(t)), cy - r * Math.sin(rad(t))];
    const ts = -40, te = 220, [x0, y0] = Pt(ts), [x1, y1] = Pt(te);
    let tip, dir;
    if (ccw) { tip = [x1, y1]; dir = [-Math.sin(rad(te)), -Math.cos(rad(te))]; }
    else { tip = [x0, y0]; dir = [Math.sin(rad(ts)), Math.cos(rad(ts))]; }
    const h = 7, w = 3, bx = tip[0] - dir[0] * h + dir[0] * 3, by = tip[1] - dir[1] * h + dir[1] * 3, tx = tip[0] + dir[0] * 3, ty = tip[1] + dir[1] * 3;
    return `<g class="${cls}"><path d="M${r1(x0)},${r1(y0)} A${r},${r} 0 1 0 ${r1(x1)},${r1(y1)}" fill="none"/><polygon points="${r1(tx)},${r1(ty)} ${r1(bx - dir[1] * w)},${r1(by + dir[0] * w)} ${r1(bx + dir[1] * w)},${r1(by - dir[0] * w)}"/></g>`;
  }
  function txt(x, y, t, cls, anchor = 'middle') {
    return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" class="${cls}">${t}</text>`;
  }

  /** o = { side, cut, items:[{t:'P',pos,fa,fn,kind,name},{t:'C',pos,M,kind,name},{t:'W',from,to,q1,q2}], marks:[{pos,label}], local } */
  function fbdSVG(o) {
    const W = 620, H = 230, y = 112, m0 = 92;
    const sc = (W - 2 * m0) / Math.max(o.cut, 1e-9);
    const X = p => (o.side === 'L' ? m0 + p * sc : W - m0 - p * sc);
    const xo = X(0), xc = X(o.cut), dirOut = o.side === 'L' ? 1 : -1; // sentido de la normal exterior del corte
    let g = '';
    // carga distribuida
    let qmax = 0;
    o.items.forEach(it => { if (it.t === 'W') qmax = Math.max(qmax, Math.abs(it.q1), Math.abs(it.q2)); });
    o.items.filter(it => it.t === 'W').forEach(it => {
      const n = Math.max(2, Math.round(Math.abs(X(it.to) - X(it.from)) / 18));
      let top = '';
      for (let k = 0; k <= n; k++) {
        const p = it.from + (it.to - it.from) * k / n, q = it.q1 + (it.q2 - it.q1) * k / n;
        const h = 36 * Math.abs(q) / (qmax || 1), xx = X(p);
        const yt = q <= 0 ? y - h : y + h;
        top += (k ? 'L' : 'M') + r1(xx) + ',' + r1(yt);
        if (h > 7) g += q <= 0 ? arrowSVG(xx, yt, xx, y - 3, 'fb-ld') : arrowSVG(xx, yt, xx, y + 3, 'fb-ld');
      }
      g += `<path d="${top}" class="fb-ldl"/>`;
      const lab = (p, q) => { const h = 36 * Math.abs(q) / (qmax || 1); return txt(X(p), q <= 0 ? y - h - 6 : y + h + 14, n3(Math.abs(q)) + ' ' + U.u('dist'), 'fb-tl'); };
      if (Math.abs(it.q1 - it.q2) < 1e-9) g += lab((it.from + it.to) / 2, it.q1);
      else { if (Math.abs(it.q1) > 1e-9) g += lab(it.from, it.q1); if (Math.abs(it.q2) > 1e-9) g += lab(it.to, it.q2); }
    });
    // barra
    g += `<line x1="${r1(xo)}" y1="${y}" x2="${r1(xc)}" y2="${y}" class="fb-beam"/>`;
    g += `<line x1="${r1(xc)}" y1="${y - 56}" x2="${r1(xc)}" y2="${y + 56}" class="fb-cut"/>`;
    // fuerzas puntuales y pares
    o.items.forEach(it => {
      const cls = it.kind === 'R' ? 'fb-re' : it.kind === 'S' ? 'fb-st' : 'fb-ld', tcls = it.kind === 'R' ? 'fb-tr' : it.kind === 'S' ? 'fb-ts' : 'fb-tl';
      const xx = X(it.pos);
      if (it.t === 'P') {
        if (Math.abs(it.fn) > 1e-9) {
          const up = it.fn > 0;
          g += up ? arrowSVG(xx, y + 50, xx, y + 4, cls) : arrowSVG(xx, y - 50, xx, y - 4, cls);
          g += txt(xx + 5, up ? y + 64 : y - 56, (it.name ? it.name + ' = ' : '') + n3(Math.abs(it.fn)) + ' ' + U.u('force'), tcls, 'middle');
        }
        if (Math.abs(it.fa) > 1e-9) {
          const atO = Math.abs(it.pos) < 1e-9, right = it.fa > 0;
          const yy = atO ? y : y - 16;
          let a, b;
          if (atO) {
            const outside = -dirOut; // lado exterior del origen
            if ((right ? 1 : -1) === -outside) { a = xo + outside * 50; b = xo + outside * 4; } // empuja hacia la barra
            else { a = xo + outside * 4; b = xo + outside * 50; } // jala hacia afuera
          } else { a = xx - (right ? 22 : -22); b = xx + (right ? 22 : -22); }
          g += arrowSVG(a, yy, b, yy, cls);
          g += txt((a + b) / 2, yy - 7, (it.nameA ? it.nameA + ' = ' : '') + n3(Math.abs(it.fa)) + ' ' + U.u('force'), tcls);
        }
      } else if (it.t === 'C' && Math.abs(it.M) > 1e-9) {
        g += arcSVG(xx, y, 17, it.M > 0, cls);
        g += txt(xx, y - 26, (it.name ? it.name + ' = ' : '') + n3(Math.abs(it.M)) + ' ' + U.u('moment'), tcls);
      }
    });
    // fuerzas internas en el corte (sentido positivo)
    const cIn = 'fb-in';
    g += arrowSVG(xc + dirOut * 4, y, xc + dirOut * 46, y, cIn) + txt(xc + dirOut * 54, y + 4, '<tspan font-style="italic">N</tspan>', 'fb-ti', o.side === 'L' ? 'start' : 'end');
    if (o.side === 'L') g += arrowSVG(xc + 8, y - 46, xc + 8, y - 4, cIn) + txt(xc + 14, y - 40, '<tspan font-style="italic">V</tspan>', 'fb-ti', 'start');
    else g += arrowSVG(xc - 8, y + 46, xc - 8, y + 4, cIn) + txt(xc - 14, y + 46, '<tspan font-style="italic">V</tspan>', 'fb-ti', 'end');
    g += arcSVG(xc, y, 24, o.side === 'L', cIn) + txt(xc + dirOut * 30, o.side === 'L' ? y + 40 : y - 24, '<tspan font-style="italic">M</tspan>', 'fb-ti', o.side === 'L' ? 'start' : 'end');
    // marcas de nodos
    (o.marks || []).forEach(mk => { if (mk.pos <= o.cut + 1e-9) g += txt(X(mk.pos) - dirOut * 7, y + 18, mk.label, 'fb-node', o.side === 'L' ? 'end' : 'start'); });
    // cotas
    const yd = y + 84;
    g += `<line x1="${r1(xo)}" y1="${yd}" x2="${r1(xc)}" y2="${yd}" class="fb-dim"/><line x1="${r1(xo)}" y1="${yd - 5}" x2="${r1(xo)}" y2="${yd + 5}" class="fb-dim"/><line x1="${r1(xc)}" y1="${yd - 5}" x2="${r1(xc)}" y2="${yd + 5}" class="fb-dim"/>`;
    g += txt((xo + xc) / 2, yd - 4, '<tspan font-style="italic">x</tspan>', 'fb-ti');
    const ticks = new Set();
    o.items.forEach(it => { const p = it.t === 'W' ? [it.from, it.to] : [it.pos]; p.forEach(v => { if (v > 1e-6 && v < o.cut - 1e-6) ticks.add(Math.round(v * 1e6) / 1e6); }); });
    ticks.forEach(v => { g += `<line x1="${r1(X(v))}" y1="${yd - 4}" x2="${r1(X(v))}" y2="${yd + 4}" class="fb-dim"/>` + txt(X(v), yd + 15, n3(v), 'fb-tk'); });
    const ax = o.items.find(it => it.t === 'W' && (Math.abs(it.qa1 || 0) > 1e-9 || Math.abs(it.qa2 || 0) > 1e-9));
    const axTxt = ax ? ` La carga distribuida tiene además una componente paralela a la barra de ${n3(Math.abs(ax.qa1))}${Math.abs(ax.qa1 - ax.qa2) > 1e-9 ? ' a ' + n3(Math.abs(ax.qa2)) : ''} ${U.u('dist')} (no dibujada), incluida en N(x).` : '';
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><figcaption>Cuerpo libre de la parte ${o.side === 'L' ? 'izquierda' : 'derecha'} del corte${o.local ? ' (en ejes locales de la barra)' : ''}. N, V y M se dibujan en su sentido positivo.${axTxt}</figcaption></figure>`;
  }

  /** Cuerpo libre de un pórtico con su geometría real (columnas verticales, vigas horizontales):
      toda la porción del lado de `from` (barras completas, apoyos con sus reacciones y cargas) más la barra b
      desde `from` hasta el corte, a la distancia cutSI. side 'L' = porción del nodo inicial de b. */
  function frameFbdSVG(model, res, b, from, cutSI, side) {
    const sf = sideForces(model, res, b, from);
    if (!sf) return null;
    const node = id => model.nodes.find(n => n.id === id);
    const nodes = sf.nodes;
    const mems = model.members.filter(m => m.id !== b.id && (nodes.has(m.n1) || nodes.has(m.n2)));
    const g = F.geom(b), A = node(b.n1);
    const tx = g.c, ty = g.s; // eje local de b (de n1 a n2), en coordenadas del mundo
    const sCut = side === 'L' ? cutSI : g.L - cutSI; // posición del corte medida desde n1
    const Pc = { x: A.x + tx * sCut, y: A.y + ty * sCut }, F0 = node(from);
    // escala para que todo quepa
    const pts = [Pc, F0].concat([...nodes].map(node));
    let x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
    // márgenes: abajo más espacio para apoyos y reacciones
    const W = 620, H = 380, mg = 84, mT = 64, mB = 112;
    const sc = Math.min((W - 2 * mg) / Math.max(x1 - x0, 1e-9), (H - mT - mB) / Math.max(y1 - y0, 1e-9), 400);
    const ox = W / 2 - (x0 + x1) / 2 * sc, oy = mT + y1 * sc + ((H - mT - mB) - (y1 - y0) * sc) / 2;
    const S = (x, y) => [ox + x * sc, oy - y * sc];
    let gl = '', gt = '';
    // barras completas de la porción y tramo de b hasta el corte
    mems.forEach(m => { const [ax, ay] = S(node(m.n1).x, node(m.n1).y), [bx, by] = S(node(m.n2).x, node(m.n2).y); gl += `<line x1="${r1(ax)}" y1="${r1(ay)}" x2="${r1(bx)}" y2="${r1(by)}" class="fb-beam"${m.type === 'truss' ? ' style="stroke-width:2.5"' : ''}/>`; });
    const [fx0, fy0] = S(F0.x, F0.y), [cx, cy] = S(Pc.x, Pc.y);
    gl += `<line x1="${r1(fx0)}" y1="${r1(fy0)}" x2="${r1(cx)}" y2="${r1(cy)}" class="fb-beam"/>`;
    // apoyos y reacciones
    const fu = U.u('force'), mu = U.u('moment');
    const used = new Map(); // desplazamiento de textos por nodo
    model.supports.forEach(sp => { if (!nodes.has(sp.node)) return; const n = node(sp.node), [x, y] = S(n.x, n.y); gl += ARM.render.supportGlyph(sp.type, x, y, sp.angle || 0); });
    const pushForce = (n, fxv, fyv, cls, tcls, nameX, nameY) => {
      const [x, y] = S(n.x, n.y);
      if (Math.abs(fxv) > 1e-9) { const d = Math.sign(fxv); gl += arrowSVG(x - d * 54, y + 26, x - d * 8, y + 26, cls); gt += txt(x - d * 58, y + 22, `${nameX ? nameX + ' = ' : ''}${n3(Math.abs(fF(fxv)))} ${fu}`, tcls, d > 0 ? 'end' : 'start'); }
      if (Math.abs(fyv) > 1e-9) { const d = Math.sign(fyv), y2 = y + (d > 0 ? 34 : -6), y1s = y2 + d * 46; gl += arrowSVG(x + 14, y1s, x + 14, y2, cls); gt += txt(x + 20, y1s + (d > 0 ? 12 : -4), `${nameY ? nameY + ' = ' : ''}${n3(Math.abs(fF(fyv)))} ${fu}`, tcls, 'start'); }
    };
    res.reactions.forEach(r => {
      if (!nodes.has(r.node)) return;
      const n = node(r.node), L = M.nodeLabel(r.node);
      pushForce(n, r.Rx, r.Ry, 'fb-re', 'fb-tr', `${L}<tspan baseline-shift="sub" font-size="70%">x</tspan>`, `${L}<tspan baseline-shift="sub" font-size="70%">y</tspan>`);
      if (r.hasM && Math.abs(r.M) > 1e-9) { const [x, y] = S(n.x, n.y); gl += arcSVG(x, y, 20, r.M > 0, 'fb-re'); gt += txt(x - 26, y - 22, `M<tspan baseline-shift="sub" font-size="70%">${L}</tspan> = ${n3(Math.abs(fM(r.M)))} ${mu}`, 'fb-tr', 'end'); }
    });
    // cargas en nodos
    model.nodalLoads.forEach(l => {
      if (!nodes.has(l.node)) return;
      const n = node(l.node), [x, y] = S(n.x, n.y);
      if (Math.abs(l.Fx) > 1e-9) { const d = Math.sign(l.Fx); gl += arrowSVG(x - d * 50, y - 14, x - d * 6, y - 14, 'fb-ld'); gt += txt(x - d * 54, y - 18, `${n3(Math.abs(fF(l.Fx)))} ${fu}`, 'fb-tl', d > 0 ? 'end' : 'start'); }
      if (Math.abs(l.Fy) > 1e-9) { const d = Math.sign(l.Fy); gl += arrowSVG(x - 12, y + d * 52, x - 12, y + d * 6, 'fb-ld'); gt += txt(x - 16, y + d * 56 + (d > 0 ? -2 : 10), `${n3(Math.abs(fF(l.Fy)))} ${fu}`, 'fb-tl', 'end'); }
      if (Math.abs(l.M) > 1e-9) { gl += arcSVG(x, y, 16, l.M > 0, 'fb-ld'); gt += txt(x, y - 24, `${n3(Math.abs(fM(l.M)))} ${mu}`, 'fb-tl'); }
    });
    // cargas en barras (las de b solo hasta el corte)
    const segOf = m => {
      if (m.id !== b.id) return [0, F.geom(m).L];
      return side === 'L' ? [0, sCut] : [sCut, g.L];
    };
    const wAll = Math.max(1e-9, ...model.memberLoads.filter(l => l.kind === 'dist' && (l.member === b.id || mems.some(m => m.id === l.member))).map(l => Math.max(Math.abs(l.w1), Math.abs(l.w2))));
    model.memberLoads.forEach(l => {
      const m = l.member === b.id ? b : mems.find(q => q.id === l.member);
      if (!m) return;
      const gm = F.geom(m), N1 = node(m.n1), [lo, hi] = segOf(m);
      const at = s => S(N1.x + gm.c * s, N1.y + gm.s * s);
      const u = ARM.solver.dirVec(l.dir, gm.c, gm.s), ux = u[0], uy = -u[1];
      if (l.kind === 'point' || l.kind === 'moment') {
        if (l.a < lo - 1e-9 || l.a > hi + 1e-9) return;
        const [x, y] = at(l.a);
        if (l.kind === 'moment') { gl += arcSVG(x, y, 15, l.M > 0, 'fb-ld'); gt += txt(x, y - 22, `${n3(Math.abs(fM(l.M)))} ${mu}`, 'fb-tl'); return; }
        const d = Math.sign(l.P) || 1, len = 44;
        gl += d > 0 ? arrowSVG(x - ux * len, y - uy * len, x - ux * 3, y - uy * 3, 'fb-ld') : arrowSVG(x - ux * 3, y - uy * 3, x - ux * len, y - uy * len, 'fb-ld');
        gt += txt(x - ux * (len + 10), y - uy * (len + 10) + 4, `${n3(Math.abs(fF(l.P)))} ${fu}`, 'fb-tl');
        return;
      }
      const a = Math.max(l.a, lo), bb = Math.min(l.b == null ? gm.L : l.b, hi);
      if (bb - a < 1e-9) return;
      const wAt = s => l.w1 + (l.w2 - l.w1) * (s - l.a) / ((l.b == null ? gm.L : l.b) - l.a);
      const hOf = w => 30 * Math.abs(w) / wAll;
      const n = Math.max(2, Math.round(Math.hypot(...[0, 1].map(k => at(bb)[k] - at(a)[k])) / 18));
      const [p0x, p0y] = at(a), [p1x, p1y] = at(bb), h0 = hOf(wAt(a)), h1 = hOf(wAt(bb));
      gl += `<path class="fb-ldl" d="M${r1(p0x - ux * 2)},${r1(p0y - uy * 2)}L${r1(p0x - ux * h0)},${r1(p0y - uy * h0)}L${r1(p1x - ux * h1)},${r1(p1y - uy * h1)}L${r1(p1x - ux * 2)},${r1(p1y - uy * 2)}"/>`;
      for (let k = 0; k <= n; k++) {
        const s = a + (bb - a) * k / n, w = wAt(s), h = hOf(w), [x, y] = at(s);
        if (h > 7) gl += w >= 0 ? arrowSVG(x - ux * h, y - uy * h, x - ux * 2, y - uy * 2, 'fb-ld') : arrowSVG(x - ux * 2, y - uy * 2, x - ux * h, y - uy * h, 'fb-ld');
      }
      const lab = (s, w, hh) => { const [x, y] = at(s); return txt(x - ux * (hh + 10), y - uy * (hh + 10) + 4, `${n3(Math.abs(fW(w)))} ${U.u('dist')}`, 'fb-tl'); };
      if (Math.abs(wAt(a) - wAt(bb)) < 1e-9) gt += lab((a + bb) / 2, wAt(a), h0);
      else { if (Math.abs(wAt(a)) > 1e-9) gt += lab(a, wAt(a), h0); if (Math.abs(wAt(bb)) > 1e-9) gt += lab(bb, wAt(bb), h1); }
    });
    // corte y fuerzas internas en su sentido positivo
    const tsx = tx, tsy = -ty, nsx = -ty, nsy = -tx; // ejes locales en pantalla (n = t girado 90° antihorario)
    gl += `<line x1="${r1(cx - nsx * 30)}" y1="${r1(cy - nsy * 30)}" x2="${r1(cx + nsx * 30)}" y2="${r1(cy + nsy * 30)}" class="fb-cut"/>`;
    const sN = side === 'L' ? 1 : -1; // N sale de la porción; V: −n en la parte izquierda, +n en la derecha
    gl += arrowSVG(cx + tsx * sN * 4, cy + tsy * sN * 4, cx + tsx * sN * 44, cy + tsy * sN * 44, 'fb-in');
    gt += txt(cx + tsx * sN * 54, cy + tsy * sN * 54 + 5, '<tspan font-style="italic">N</tspan>', 'fb-ti');
    const vD = side === 'L' ? -1 : 1, off = 9 * sN;
    const vx0 = cx + tsx * off - nsx * vD * 42, vy0 = cy + tsy * off - nsy * vD * 42;
    gl += arrowSVG(vx0, vy0, cx + tsx * off - nsx * vD * 4, cy + tsy * off - nsy * vD * 4, 'fb-in');
    gt += txt(vx0 - nsx * vD * 10, vy0 - nsy * vD * 10 + 5, '<tspan font-style="italic">V</tspan>', 'fb-ti');
    gl += arcSVG(cx, cy, 22, side === 'L', 'fb-in');
    // M del lado opuesto a V (V entra por +n en la parte izquierda y por −n en la derecha)
    gt += txt(cx + tsx * sN * 16 + nsx * vD * 36, cy + tsy * sN * 16 + nsy * vD * 36 + 5, '<tspan font-style="italic">M</tspan>', 'fb-ti');
    // nodos y distancia x
    const lab = id => { const n = node(id), [x, y] = S(n.x, n.y); return `<circle cx="${r1(x)}" cy="${r1(y)}" r="3" class="fb-nd"/>` + txt(x - 9, y - 8, M.nodeLabel(id), 'fb-node', 'end'); };
    [...nodes].forEach(id => { gt += lab(id); });
    // distancia x: del lado de la barra opuesto a sus cargas
    const mx = (fx0 + cx) / 2, my = (fy0 + cy) / 2;
    let ls = -1; // por defecto −n (debajo de una viga dibujada de izquierda a derecha)
    model.memberLoads.filter(l => l.member === b.id && l.kind !== 'moment').forEach(l => { const u = ARM.solver.dirVec(l.dir, g.c, g.s); const un = -u[0] * g.s + u[1] * g.c; if (un > 0.2) ls = 1; }); // cargas dibujadas del lado −n si apuntan a +n
    gt += txt(mx + nsx * 18 * ls, my + nsy * 18 * ls + 4, `<tspan font-style="italic">x</tspan> = ${n3(fL(cutSI))} ${lu()}`, 'fb-tk');
    void used;
    const kind = Math.abs(g.c) < 1e-9 ? 'columna' : Math.abs(g.s) < 1e-9 ? 'viga' : 'barra';
    const full = mems.filter(m => m.type !== 'truss').map(m => M.memberLabel(m.id));
    const cap = `Cuerpo libre desde ${M.nodeLabel(from)}: ${full.length ? `${full.join(', ')} completa${full.length > 1 ? 's' : ''} y ` : ''}${kind} ${M.memberLabel(b.id)} hasta el corte. Reacciones y cargas con su sentido real; N, V y M en su sentido positivo.`;
    return `<figure class="fbd"><svg viewBox="0 0 ${W} ${H}" role="img">${gl}${gt}</svg><figcaption>${cap}</figcaption></figure>`;
  }

  /** Ítems físicos (sin reflejar) de la porción entre el origen del corte y el corte. */
  function portionItems(items, L, side, cut) {
    const out = [];
    const pos = s => (side === 'L' ? s : L - s);
    const cutS = side === 'L' ? cut : L - cut;
    items.forEach(it => {
      if (it.t === 'P' || it.t === 'C') {
        const inside = side === 'L' ? it.s <= cutS + EPS : it.s >= cutS - EPS;
        if (inside) out.push(Object.assign({}, it, { pos: pos(it.s) }));
      } else {
        const a = side === 'L' ? it.a : Math.max(it.a, cutS), b = side === 'L' ? Math.min(it.b, cutS) : it.b;
        if (b - a < 1e-9) return;
        const len = it.b - it.a, q = s => it.qn1 + (it.qn2 - it.qn1) * (s - it.a) / len, qa = s => it.qa1 + (it.qa2 - it.qa1) * (s - it.a) / len;
        out.push({ t: 'W', from: pos(a), to: pos(b), q1: q(a), q2: q(b), qa1: qa(a), qa2: qa(b) });
      }
    });
    return out;
  }

  /* ======================= ecuaciones de equilibrio del corte ======================= */
  const negT = terms => terms.map(t => ({ sign: -t.sign, txt: t.txt }));
  /** "X − a + b" (la incógnita primero) */
  function lead(name, terms) {
    const j = F.join(terms);
    if (j === '0') return name;
    return name + (j.charAt(0) === F.MINUS ? ' ' + F.MINUS + ' ' + j.slice(1) : ' + ' + j);
  }
  /** "a − b − X" (la incógnita restada al final) */
  function trail(terms, name) {
    const j = F.join(terms);
    return j === '0' ? F.MINUS + name : j + ' ' + F.MINUS + ' ' + name;
  }
  /** Ecuación de equilibrio de la porción que define N, V o M en el corte.
      Parte izquierda: N + ΣF∥ = 0, ΣF⊥ − V = 0, M − Σ(horarios) = 0 (antihorario +).
      Parte derecha:  ΣF∥ − N = 0, V + ΣF⊥ = 0, Σ(antihorarios) − M = 0. */
  function cutEquation(k, side, e, local, name) {
    const lab = {
      N: local ? 'ΣF<sub>∥</sub> = 0' : '+→ ΣF<sub>x</sub> = 0',
      V: local ? 'ΣF<sub>⊥</sub> = 0' : '+↑ ΣF<sub>y</sub> = 0',
      M: '+↺ ΣM<sub>corte</sub> = 0',
    }[k];
    const nm = `<i>${name || k}</i>`, t = e['t' + k];
    let body;
    if (k === 'V') body = side === 'R' ? lead(nm, negT(t)) : trail(t, nm);
    else body = side === 'R' ? trail(t, nm) : lead(nm, negT(t));
    return F.eqLine(lab + ':', body + ' = 0', '');
  }

  /* ======================= desarrollo de tramos ======================= */
  function develop(cfg) {
    // cfg: { items, L, sides(i)→'L'|'R', initL, initR, nameL, nameR, posLabel, controls, marks, local,
    //        bp (puntos de corte propios), only (['M'] → solo esas ecuaciones), reverse (tramos en orden inverso),
    //        names ({ M: 'm' } → nombre de la fuerza interna en las ecuaciones) }
    const bp = cfg.bp || breakpoints(cfg.items, cfg.L);
    const nmOf = k => (cfg.names && cfg.names[k]) || k;
    const segs = [];
    let html = '';
    const anyN = cfg.items.some(it => (it.t === 'P' && Math.abs(it.fa) > 1e-9) || (it.t === 'W' && (Math.abs(it.qa1) > 1e-9 || Math.abs(it.qa2) > 1e-9))) ||
      (cfg.initL && Math.abs(cfg.initL.N) > 1e-9) || (cfg.initR && Math.abs(cfg.initR.N) > 1e-9);
    const keys = cfg.only || (anyN ? ['N', 'V', 'M'] : ['V', 'M']);
    const unitOf = k => U.u(k === 'M' ? 'moment' : 'force');
    const both = (terms, p) => { const a = F.join(terms), b = F.poly(p, 'x', 3); return a === b ? a : a + ' = ' + b; };
    const order = [];
    for (let i = 0; i < bp.length - 1; i++) order.push(i);
    if (cfg.reverse) order.reverse();
    order.forEach((i, num) => {
      const s0 = bp[i], s1 = bp[i + 1], side = cfg.sides(i);
      const tr = tramo(cfg.items, cfg.L, s0, s1, side, side === 'R' ? cfg.initR : cfg.initL);
      segs.push(tr);
      const from = side === 'R' ? cfg.nameR : cfg.nameL;
      const ctl = cfg.controls ? `<span class="rctl seg mini"><button data-ropt="i:${i}:L" class="${side !== 'R' ? 'on' : ''}">Izq.</button><button data-ropt="i:${i}:R" class="${side === 'R' ? 'on' : ''}">Der.</button></span>` : '';
      html += `<div class="seg-block"><div class="seg-head"><h4>Tramo ${num + 1}: ${n3(tr.x0)} ≤ <i>x</i> ≤ ${n3(tr.x1)} ${lu()}` +
        ` <small>${cfg.posLabel ? `(${cfg.posLabel(s0)} a ${cfg.posLabel(s1)}) · ` : ''}corte por la ${side === 'R' ? 'derecha' : 'izquierda'}, x desde ${from}</small></h4>${ctl}</div>`;
      // cuerpo libre
      const cut = (tr.x0 + tr.x1) / 2;
      const fb = portionItems(cfg.items, cfg.L, side, cut);
      if (side === 'R' && cfg.fbR) fb.push(...cfg.fbR);
      if (side !== 'R' && cfg.fbL) fb.push(...cfg.fbL);
      const marks = (cfg.marks || []).map(mk => ({ pos: side === 'R' ? cfg.L - mk.s : mk.s, label: mk.label }));
      html += (cfg.fbd && cfg.fbd(side, cut)) || fbdSVG({ side, cut, items: fb, marks, local: cfg.local });
      const e = tr.e;
      keys.forEach(k => {
        html += cutEquation(k, side, e, cfg.local, nmOf(k));
        html += F.eqLine(`<i>${nmOf(k)}</i>(<i>x</i>) =`, both(e['t' + k], e[k]), unitOf(k));
      });
      const v = (k, x) => n3(P.val(e[k], x));
      const vk = keys.filter(k => k !== 'N');
      html += `<p class="rvals">${vk.map(k => `<i>${nmOf(k)}</i>(${n3(tr.x0)}) = ${v(k, tr.x0)} · <i>${nmOf(k)}</i>(${n3(tr.x1)}) = ${v(k, tr.x1)}`).join(' · ')}</p>`;
      if (keys.indexOf('V') >= 0) tr.ext.forEach(x => { html += `<p class="rvals">V = 0 en <i>x</i> = ${n3(x.x)} ${lu()} ⇒ <b>M = ${n3(x.M)} ${U.u('moment')}</b> (${x.M >= 0 ? 'máximo' : 'mínimo'} local)</p>`; });
      html += '</div>';
    });
    segs.sort((a, b) => a.s0 - b.s0);
    return { segs, html, anyN };
  }

  /* ======================= gráficas del informe ======================= */
  function chartSVG(segs, key, title, unit, cls, L) {
    const W = 640, H = 190, pl = 46, pr = 14, pt = 38, pb = 28;
    const pts = [];
    segs.forEach(sg => {
      const n = 40;
      for (let k = 0; k <= n; k++) { const x = sg.s0 + (sg.s1 - sg.s0) * k / n; pts.push({ x, y: sg.ev(key, x) }); }
    });
    let ymax = 0, ymin = 0;
    pts.forEach(p => { ymax = Math.max(ymax, p.y); ymin = Math.min(ymin, p.y); });
    const span = (ymax - ymin) || 1;
    const X = x => pl + (W - pl - pr) * x / (L || 1), Y = yv => pt + (H - pt - pb) * (ymax - yv) / span;
    let d = `M${r1(X(0))},${r1(Y(0))}`;
    pts.forEach(p => { d += `L${r1(X(p.x))},${r1(Y(p.y))}`; });
    d += `L${r1(X(L))},${r1(Y(0))}Z`;
    let lab = '';
    const seen = [];
    const put = (x, yv) => {
      if (Math.abs(yv) < 1e-6 * (Math.abs(ymax) + Math.abs(ymin) + 1e-12)) return;
      const px = X(x), py = Y(yv);
      if (seen.some(s => Math.abs(s[0] - px) < 34 && Math.abs(s[1] - py) < 12)) return;
      seen.push([px, py]);
      lab += `<circle cx="${r1(px)}" cy="${r1(py)}" r="2.4" class="pt"/><text x="${r1(px)}" y="${r1(yv >= 0 ? py - 5 : py + 12)}" text-anchor="${px < 60 ? 'start' : px > W - 60 ? 'end' : 'middle'}" class="cv">${n3(yv)}</text>`;
    };
    if (key === 'M') segs.forEach(sg => sg.ext.forEach(x => put(x.s, x.M)));
    segs.forEach(sg => { put(sg.s0 + 1e-9, sg.ev(key, sg.s0)); put(sg.s1 - 1e-9, sg.ev(key, sg.s1)); });
    let ticks = '';
    [0].concat(segs.map(s => s.s1)).forEach(x => { ticks += `<line x1="${r1(X(x))}" y1="${pt - 4}" x2="${r1(X(x))}" y2="${H - pb + 3}" class="tk"/><text x="${r1(X(x))}" y="${H - 8}" text-anchor="middle" class="cx">${n3(x)}</text>`; });
    return `<figure class="rchart ${cls}"><svg viewBox="0 0 ${W} ${H}"><text x="6" y="14" class="ct">${title} (${unit})</text>${ticks}<path d="${d}" class="ca"/><path d="${d.replace(/Z$/, '')}" class="cl"/><line x1="${pl}" y1="${r1(Y(0))}" x2="${W - pr}" y2="${r1(Y(0))}" class="c0"/>${lab}</svg></figure>`;
  }

  /* ======================= vigas ======================= */
  function beamAxis(model) {
    const used = F.usedNodes(model);
    const g = F.geom(model.members[0]);
    let e = [g.c, g.s];
    if (e[0] < -1e-9 || (Math.abs(e[0]) < 1e-9 && e[1] < 0)) e = [-e[0], -e[1]];
    const nodes = model.nodes.filter(n => used.has(n.id));
    let O = nodes[0];
    nodes.forEach(n => { if ((n.x - O.x) * e[0] + (n.y - O.y) * e[1] < 0) O = n; });
    const proj = (x, y) => (x - O.x) * e[0] + (y - O.y) * e[1];
    let Ltot = 0, End = O;
    nodes.forEach(n => { const p = proj(n.x, n.y); if (p > Ltot) { Ltot = p; End = n; } });
    return { e, nrm: [-e[1], e[0]], O, End, proj, L: Ltot, nodes };
  }

  function beamItems(model, res, ax) {
    const items = [];
    const comp = (vx, vy) => [vx * ax.e[0] + vy * ax.e[1], vx * ax.nrm[0] + vy * ax.nrm[1]];
    res.reactions.forEach(r => {
      const n = M.node(r.node), s = fL(ax.proj(n.x, n.y)), [fa, fn] = comp(r.Rx, r.Ry), L = M.nodeLabel(r.node);
      items.push({ t: 'P', s, fa: fF(fa), fn: fF(fn), kind: 'R', name: L + 'y', nameA: L + 'x' });
      if (r.hasM && Math.abs(r.M) > 1e-12) items.push({ t: 'C', s, M: fM(r.M), kind: 'R', name: 'M' + L });
    });
    model.nodalLoads.forEach(l => {
      const n = M.node(l.node), s = fL(ax.proj(n.x, n.y)), [fa, fn] = comp(l.Fx || 0, l.Fy || 0);
      if (Math.abs(fa) + Math.abs(fn) > 1e-12) items.push({ t: 'P', s, fa: fF(fa), fn: fF(fn) });
      if (l.M) items.push({ t: 'C', s, M: fM(l.M) });
    });
    model.memberLoads.forEach(l => {
      const b = M.member(l.member);
      if (!b) return;
      const g = F.geom(b), sgn = Math.sign(g.c * ax.e[0] + g.s * ax.e[1]) || 1;
      const s0 = ax.proj(g.a.x, g.a.y);
      const u = ARM.solver.dirVec(l.dir, g.c, g.s), [ua, un] = comp(u[0], u[1]);
      const at = a => fL(s0 + sgn * Math.min(Math.max(a, 0), g.L));
      if (l.kind === 'point') items.push({ t: 'P', s: at(l.a), fa: fF(l.P * ua), fn: fF(l.P * un) });
      else if (l.kind === 'moment') items.push({ t: 'C', s: at(l.a), M: fM(l.M) });
      else {
        let A = at(l.a), B = at(l.b == null ? g.L : l.b), w1 = l.w1, w2 = l.w2;
        if (B < A) { const t = A; A = B; B = t; const w = w1; w1 = w2; w2 = w; }
        if (B - A < 1e-9) return;
        items.push({ t: 'W', a: A, b: B, qn1: fW(w1 * un), qn2: fW(w2 * un), qa1: fW(w1 * ua), qa2: fW(w2 * ua) });
      }
    });
    return items;
  }

  /* ======================= pórticos ======================= */
  /** Fuerzas de la porción unida al nodo `from` de la barra b (sin la barra). */
  function sideForces(model, res, b, from) {
    const other = from === b.n1 ? b.n2 : b.n1;
    const nodes = new Set([from]), members = new Set([b.id]);
    const stack = [from];
    let loop = false;
    while (stack.length) {
      const n = stack.pop();
      for (const m of M.membersAt(n)) {
        if (members.has(m.id)) continue;
        members.add(m.id);
        const o = m.n1 === n ? m.n2 : m.n1;
        if (o === other) { loop = true; continue; }
        if (!nodes.has(o)) { nodes.add(o); stack.push(o); }
      }
    }
    members.delete(b.id);
    if (loop) return null;
    const S0 = M.node(from);
    let Rx = 0, Ry = 0, Mz = 0;
    const list = [], tx = [], ty = [], tm = [];
    const add = (x, y, fx, fy) => {
      const dx = x - S0.x, dy = y - S0.y;
      Rx += fx; Ry += fy; Mz += dx * fy - dy * fx;
      if (Math.abs(fx) > 1e-12) tx.push({ sign: Math.sign(fx), txt: F.q('force', Math.abs(fx)) });
      if (Math.abs(fy) > 1e-12) ty.push({ sign: Math.sign(fy), txt: F.q('force', Math.abs(fy)) });
      if (Math.abs(fy) > 1e-12 && Math.abs(dx) > 1e-9) tm.push({ sign: Math.sign(fy * dx), txt: `${F.q('force', Math.abs(fy))}(${F.q('length', Math.abs(dx))})` });
      if (Math.abs(fx) > 1e-12 && Math.abs(dy) > 1e-9) tm.push({ sign: Math.sign(-fx * dy), txt: `${F.q('force', Math.abs(fx))}(${F.q('length', Math.abs(dy))})` });
    };
    const couple = m => { Mz += m; if (Math.abs(m) > 1e-12) tm.push({ sign: Math.sign(m), txt: F.q('moment', Math.abs(m)) }); };
    res.reactions.forEach(r => {
      if (!nodes.has(r.node)) return;
      const n = M.node(r.node), L = M.nodeLabel(r.node);
      add(n.x, n.y, r.Rx, r.Ry);
      if (r.hasM) couple(r.M);
      list.push(`reacción en ${L}: ${F.sym(L, 'x')} = ${F.qu('force', r.Rx)}, ${F.sym(L, 'y')} = ${F.qu('force', r.Ry)}${r.hasM ? `, ${F.sym('M', L)} = ${F.qu('moment', r.M)}` : ''}`);
    });
    F.knownLoads(model).forEach(l => {
      const inside = l.member != null ? members.has(l.member) : nodes.has(l.node);
      if (!inside) return;
      if (l.kind === 'M') couple(l.M); else add(l.p[0], l.p[1], l.F[0], l.F[1]);
      list.push(l.desc);
    });
    return { nodes, Rx, Ry, Mz, list, tx, ty, tm };
  }

  /** Cortes de una barra con x desde el nodo elegido (side 'L' = nodo inicial, 'R' = nodo final).
      Las fuerzas en ese extremo salen del equilibrio de la porción de estructura del otro lado.
      cfg: { only, bp(items, L) } */
  function memberCut(model, res, b, side, cfg = {}) {
    const g = F.geom(b), A = M.nodeLabel(b.n1), B = M.nodeLabel(b.n2), Lm = fL(g.L);
    const horiz = Math.abs(g.s) < 1e-9 && g.c > 0;
    const from = side === 'R' ? b.n2 : b.n1, fromL = side === 'R' ? B : A;
    const sf = sideForces(model, res, b, from);
    const mr = res.members.find(m => m.id === b.id);
    let Qa, Qn, Qm;
    if (sf) { Qa = sf.Rx * g.c + sf.Ry * g.s; Qn = -sf.Rx * g.s + sf.Ry * g.c; Qm = sf.Mz; }
    else if (side !== 'R') { Qa = -mr.ends.Ni; Qn = mr.ends.Vi; Qm = -mr.ends.Mi; }
    else { Qa = mr.ends.Nj; Qn = -mr.ends.Vj; Qm = mr.ends.Mj; }
    let initL = null, initR = null, fbL = null, fbR = null;
    const fbEnd = [{ t: 'P', pos: 0, fa: fF(Qa), fn: fF(Qn), kind: 'S' }, { t: 'C', pos: 0, M: fM(Qm), kind: 'S' }];
    if (side !== 'R') { initL = { N: fF(-Qa), V: fF(Qn), M: fM(-Qm) }; fbL = fbEnd; }
    else { initR = { N: fF(Qa), V: fF(Qn), M: fM(Qm) }; fbR = fbEnd; }
    const keys = cfg.only || ['N', 'V', 'M'];
    const fx = horiz ? 'ΣF<sub>x</sub>' : 'ΣF<sub>∥</sub>', fy = horiz ? 'ΣF<sub>y</sub>' : 'ΣF<sub>⊥</sub>';
    let html = '';
    if (sf) {
      const nodesTxt = Array.from(sf.nodes).map(id => M.nodeLabel(id)).join(', ');
      html += `<p>Fuerzas en el extremo ${fromL}: equilibrio de la porción del lado de ${fromL} (nodos ${nodesTxt}, sin la barra ${M.memberLabel(b.id)}), sobre la que actúan:</p>` +
        (sf.list.length ? '<ul class="rlist">' + sf.list.map(t => `<li>${t}</li>`).join('') + '</ul>' : '<p class="rnote">No hay fuerzas en esa porción.</p>');
      if (sf.list.length) {
        const sum = (terms, v, kind) => F.join(terms) + (terms.length > 1 || (terms[0] && terms[0].txt.indexOf('(') >= 0) ? ` = ${F.q(kind, v)}` : '');
        if (!horiz || keys.indexOf('N') >= 0) html += F.eqLine('+→ ΣF<sub>x</sub> =', sum(sf.tx, sf.Rx, 'force'), U.u('force'));
        html += F.eqLine('+↑ ΣF<sub>y</sub> =', sum(sf.ty, sf.Ry, 'force'), U.u('force'));
        html += F.eqLine(`+↺ ΣM<sub>${fromL}</sub> =`, sum(sf.tm, sf.Mz, 'moment'), U.u('moment'));
        if (!horiz) {
          const c = g.c, s = g.s, k = v => F.num(v, 4);
          const proj = (a, ca, bb, cb) => {
            const t = [];
            if (Math.abs(ca) > 1e-9) t.push({ sign: Math.sign(ca), txt: `(${F.q('force', a)})(${k(Math.abs(ca))})` });
            if (Math.abs(cb) > 1e-9) t.push({ sign: Math.sign(cb), txt: `(${F.q('force', bb)})(${k(Math.abs(cb))})` });
            return F.join(t);
          };
          const ang = U.fix(Math.atan2(s, c) * 180 / Math.PI, 2);
          html += `<p class="rnote">Componentes en los ejes de la barra (θ = ${ang}°): ΣF<sub>∥</sub> = ΣF<sub>x</sub> cos θ + ΣF<sub>y</sub> sen θ; ΣF<sub>⊥</sub> = −ΣF<sub>x</sub> sen θ + ΣF<sub>y</sub> cos θ.</p>`;
          if (keys.indexOf('N') >= 0) html += F.eqLine('ΣF<sub>∥</sub> =', `${proj(sf.Rx, c, sf.Ry, s)} = ${F.q('force', Qa)}`, U.u('force'));
          html += F.eqLine('ΣF<sub>⊥</sub> =', `${proj(sf.Rx, -s, sf.Ry, c)} = ${F.q('force', Qn)}`, U.u('force'));
        }
      }
    } else {
      html += `<p class="rnote">La barra forma parte de un marco cerrado; las fuerzas en ${fromL} se toman del equilibrio global (rigidez matricial).</p>`;
    }
    const init = side === 'R' ? initR : initL;
    const N0 = init.N, V0 = side === 'R' ? -init.V : init.V, M0 = init.M;
    const nm = k => `<i>${(cfg.names && cfg.names[k]) || k}</i>`;
    if (side === 'R') {
      if (keys.indexOf('N') >= 0) html += F.eqLine(`${nm('N')}(0) = ${fx} =`, n3(N0), U.u('force'));
      html += F.eqLine(`${nm('V')}(0) = −${fy} =`, n3(V0), U.u('force')) + F.eqLine(`${nm('M')}(0) = ΣM<sub>${fromL}</sub> =`, n3(M0), U.u('moment'));
    } else {
      if (keys.indexOf('N') >= 0) html += F.eqLine(`${nm('N')}(0) = −${fx} =`, n3(N0), U.u('force'));
      html += F.eqLine(`${nm('V')}(0) = ${fy} =`, n3(V0), U.u('force')) + F.eqLine(`${nm('M')}(0) = −ΣM<sub>${fromL}</sub> =`, n3(M0), U.u('moment'));
    }
    const items = memberItems(model, b);
    const dv = develop({ items, L: Lm, sides: () => side, initL, initR, fbL, fbR, nameL: A, nameR: B, controls: false,
      marks: [{ s: 0, label: A }, { s: Lm, label: B }], local: !horiz, only: cfg.only, names: cfg.names, bp: cfg.bp ? cfg.bp(items, Lm) : null, reverse: side === 'R',
      // cuerpo libre con la geometría real: la porción completa del lado elegido hasta el corte
      fbd: (sd, cut) => frameFbdSVG(model, res, b, sd === 'R' ? b.n2 : b.n1, U.toSI('length', cut), sd) });
    return { html: html + dv.html, segs: dv.segs, items, Lm, initL, initR, side, anyN: dv.anyN, from: fromL };
  }

  /** Cortes de una viga completa (eje recto), con x desde su extremo izquierdo. cfg: { sides(i), controls, bp, only } */
  function beamCuts(model, res, cfg = {}) {
    const ax = beamAxis(model);
    const items = beamItems(model, res, ax);
    const L = fL(ax.L);
    const nodeAt = s => { const n = ax.nodes.find(nd => Math.abs(fL(ax.proj(nd.x, nd.y)) - s) < 1e-6); return n ? M.nodeLabel(n.id) : `x = ${n3(s)}`; };
    const marks = ax.nodes.map(n => ({ s: fL(ax.proj(n.x, n.y)), label: M.nodeLabel(n.id) }));
    const dv = develop({ items, L, sides: cfg.sides || (() => 'L'), nameL: M.nodeLabel(ax.O.id), nameR: M.nodeLabel(ax.End.id), posLabel: nodeAt,
      controls: !!cfg.controls, marks, only: cfg.only, bp: cfg.bp });
    return Object.assign(dv, { ax, items, L, nodeAt });
  }

  function memberItems(model, b) {
    const g = F.geom(b), items = [];
    model.memberLoads.filter(l => l.member === b.id).forEach(l => {
      const u = ARM.solver.dirVec(l.dir, g.c, g.s), ua = u[0] * g.c + u[1] * g.s, un = -u[0] * g.s + u[1] * g.c;
      const cl = a => fL(Math.min(Math.max(a, 0), g.L));
      if (l.kind === 'point') items.push({ t: 'P', s: cl(l.a), fa: fF(l.P * ua), fn: fF(l.P * un) });
      else if (l.kind === 'moment') items.push({ t: 'C', s: cl(l.a), M: fM(l.M) });
      else {
        const A = cl(l.a), B = cl(l.b == null ? g.L : l.b);
        if (B - A < 1e-9) return;
        items.push({ t: 'W', a: A, b: B, qn1: fW(l.w1 * un), qn2: fW(l.w2 * un), qa1: fW(l.w1 * ua), qa2: fW(l.w2 * ua) });
      }
    });
    return items;
  }

  /* ======================= interfaz del método ======================= */
  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (cls.type !== 'viga' && cls.type !== 'portico') return 'Solo para vigas y pórticos (sin barras de armadura).';
    if (cls.status === 'inestable' || cls.status === 'geom' || !res.ok) return 'La estructura es inestable o tiene datos por revisar.';
    return null;
  }

  /** Opciones: { all: 'L'|'R', sides: { índice: 'L'|'R' } } */
  function applyOption(opts, val) {
    const p = val.split(':');
    if (p[0] === 'all') { opts.all = p[1] === 'auto' ? undefined : p[1]; opts.sides = {}; }
    else if (p[0] === 'i') { opts.sides = opts.sides || {}; opts.sides[+p[1]] = p[2]; }
    return opts;
  }
  const sideOf = (opts, i) => (opts.sides && opts.sides[i]) || opts.all || 'L';

  function reactionsBlock(model, res, cls) {
    if (cls.status === 'iso') {
      const sol = ARM.stepsEquilibrium.solve(model);
      if (sol.ok) {
        const rs = ARM.stepsEquilibrium.reactionSteps(model, sol);
        return { title: 'Reacciones por equilibrio', html: rs[0].html + rs[2].html + rs[3].html };
      }
    }
    const rows = res.reactions.map(r => `<tr><td>${M.nodeLabel(r.node)}</td><td>${F.q('force', r.Rx)}</td><td>${F.q('force', r.Ry)}</td><td>${r.hasM ? F.q('moment', r.M) : '—'}</td></tr>`).join('');
    const why = cls.status === 'iso'
      ? 'Las reacciones no se pueden plantear por equilibrio simple (hay lazos cerrados); se toman del análisis por rigidez matricial.'
      : 'La estructura es hiperestática: las reacciones no salen solo del equilibrio. Se toman del análisis por rigidez matricial.';
    return { title: 'Reacciones', html: `<p class="rnote">${why}</p>
      <table class="rtbl"><thead><tr><th>Nodo</th><th>Rx (${U.u('force')})</th><th>Ry (${U.u('force')})</th><th>M (${U.u('moment')})</th></tr></thead><tbody>${rows}</tbody></table>` };
  }

  const CONV = '<p class="rnote">Convención de signos: N + tracción; V + cuando las fuerzas de la parte izquierda empujan hacia arriba (o las de la parte derecha hacia abajo); M + cuando comprime la fibra superior. En cada corte se plantea el equilibrio de la porción elegida, con N, V y M dibujados en su sentido positivo.</p>';

  function build(model, res, cls, opts = {}) {
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }, reactionsBlock(model, res, cls)];
    const allBar = (l, r) => `<div class="rctl ctlbar"><span>Sentido de los cortes:</span><div class="seg">` +
      `<button data-ropt="all:L" class="${opts.all !== 'R' && !hasMix(opts) ? 'on' : ''}">${l}</button>` +
      `<button data-ropt="all:R" class="${opts.all === 'R' && !hasMix(opts) ? 'on' : ''}">${r}</button></div>` +
      `<em>También puedes elegirlo en cada ${cls.type === 'viga' ? 'tramo' : 'barra'}.</em></div>`;

    if (cls.type === 'viga') {
      const dv = beamCuts(model, res, { sides: i => sideOf(opts, i), controls: true });
      const ax = dv.ax, items = dv.items, Ld = dv.L;
      steps.push({ title: 'Tramos y sentido de los cortes', html:
        `<p>Las expresiones cambian donde hay cargas concentradas, apoyos o cambios de carga distribuida: ${breakpoints(items, Ld).map(n3).join(', ')} ${lu()} (medidos desde ${M.nodeLabel(ax.O.id)}).</p>` +
        `<p>Cada tramo se puede cortar por la <b>izquierda</b> (x desde ${M.nodeLabel(ax.O.id)}, se suman las fuerzas de la parte izquierda) o por la <b>derecha</b> (x desde ${M.nodeLabel(ax.End.id)}, se suman las de la parte derecha). El resultado es el mismo; conviene elegir la parte con menos fuerzas.</p>` + CONV });
      steps.push({ title: 'Ecuaciones por tramos', html: allBar('Todos de izquierda a derecha', 'Todos de derecha a izquierda') + dv.html });
      let charts = '';
      if (dv.anyN) charts += chartSVG(dv.segs, 'N', 'Fuerza axial N', U.u('force'), 'cN', Ld);
      charts += chartSVG(dv.segs, 'V', 'Cortante V', U.u('force'), 'cV', Ld) + chartSVG(dv.segs, 'M', 'Momento flector M', U.u('moment'), 'cM', Ld);
      steps.push({ title: 'Diagramas', html: charts + `<p class="rnote">Eje horizontal: distancia desde ${M.nodeLabel(ax.O.id)} (${lu()}), sin importar el sentido de cada corte. El momento se grafica positivo hacia arriba (lado de compresión).</p>` });
      let mMax = null, mMin = null, vAbs = null;
      dv.segs.forEach(sg => {
        [{ s: sg.s0, m: sg.ev('M', sg.s0) }, { s: sg.s1, m: sg.ev('M', sg.s1) }].concat(sg.ext.map(e => ({ s: e.s, m: e.M })))
          .forEach(c => { if (!mMax || c.m > mMax.m) mMax = c; if (!mMin || c.m < mMin.m) mMin = c; });
        [sg.s0, sg.s1].forEach(s => { const v = sg.ev('V', s); if (!vAbs || Math.abs(v) > Math.abs(vAbs.v)) vAbs = { s, v }; });
      });
      const tolM = 1e-6 * (Math.abs(mMax.m) + Math.abs(mMin.m) + 1);
      const from = M.nodeLabel(ax.O.id);
      steps.push({ title: 'Resumen', html: `<ul class="rlist">
        <li>${mMax.m > tolM ? `Momento máximo positivo: <b>${n3(mMax.m)} ${U.u('moment')}</b> a ${n3(mMax.s)} ${lu()} de ${from}` : 'No hay momento positivo.'}</li>
        <li>${mMin.m < -tolM ? `Momento máximo negativo: <b>${n3(mMin.m)} ${U.u('moment')}</b> a ${n3(mMin.s)} ${lu()} de ${from}` : 'No hay momento negativo.'}</li>
        <li>Cortante máximo (en valor absoluto): <b>${n3(vAbs.v)} ${U.u('force')}</b> a ${n3(vAbs.s)} ${lu()} de ${from}</li></ul>` });
      return { steps, figure: { reactions: true }, debug: { beam: true, segs: dv.segs, origin: ax.O.id } };
    }

    // ---- pórticos: barra por barra, en orden desde la izquierda ----
    const auto = !opts.all || opts.all === 'auto';
    const fbar = `<div class="rctl ctlbar"><span>Sentido de los cortes:</span><div class="seg">` +
      `<button data-ropt="all:auto" class="${auto && !hasMix(opts) ? 'on' : ''}">En orden desde la izquierda</button>` +
      `<button data-ropt="all:L" class="${opts.all === 'L' && !hasMix(opts) ? 'on' : ''}">Todas desde el nodo inicial</button>` +
      `<button data-ropt="all:R" class="${opts.all === 'R' && !hasMix(opts) ? 'on' : ''}">Todas desde el nodo final</button></div>` +
      '<em>También puedes elegirlo en cada barra.</em></div>';
    let html = fbar + CONV +
      '<p class="rnote">Las barras se recorren desde la izquierda: columnas (verticales) y vigas (horizontales). Las columnas se cortan de abajo hacia arriba, así que su cuerpo libre es solo lo que queda debajo del corte. Las vigas se cortan desde el lado ya recorrido, y el cuerpo libre muestra toda esa porción con su forma real (por ejemplo, la columna completa y la viga hasta el corte). N, V y M se refieren a los ejes de la barra cortada: x desde el nodo donde empieza el corte.</p>';
    const dbg = [];
    frameOrder(model).forEach(({ b, from, mi }) => {
      const g = F.geom(b), A = M.nodeLabel(b.n1), B = M.nodeLabel(b.n2);
      // columnas: siempre de abajo hacia arriba (el cuerpo libre es solo lo que queda debajo del corte)
      if (Math.abs(g.c) < 1e-9) from = g.s > 0 ? b.n1 : b.n2;
      const side = (opts.sides && opts.sides[mi]) || (auto ? (from === b.n2 ? 'R' : 'L') : opts.all);
      const kind = Math.abs(g.c) < 1e-9 ? 'Columna' : Math.abs(g.s) < 1e-9 ? 'Viga' : 'Barra';
      const ctl = `<span class="rctl seg mini"><button data-ropt="i:${mi}:L" class="${side !== 'R' ? 'on' : ''}">Desde ${A}</button><button data-ropt="i:${mi}:R" class="${side === 'R' ? 'on' : ''}">Desde ${B}</button></span>`;
      html += `<div class="mem-block"><div class="seg-head"><h3>${kind} ${M.memberLabel(b.id)} <small>de ${A} a ${B}, L = ${F.qu('length', g.L)}${kind === 'Barra' ? `, ángulo ${U.fix(Math.atan2(g.s, g.c) * 180 / Math.PI, 2)}°` : ''}</small></h3>${ctl}</div>`;
      const mc = memberCut(model, res, b, side);
      dbg.push({ member: b.id, segs: mc.segs });
      html += mc.html + '</div>';
    });
    steps.push({ title: 'Ecuaciones por barra', html });
    steps.push({ title: 'Diagramas', html: ['N', 'V', 'M'].map(k => `<figure class="rfig"><figcaption>${k === 'N' ? 'Fuerza axial' : k === 'V' ? 'Cortante' : 'Momento flector (lado de compresión)'}</figcaption>${ARM.render.snapshot(model, res, { diagram: k, w: 680, h: 300, loads: false })}</figure>`).join('') });
    return { steps, figure: { reactions: true }, debug: { beam: false, members: dbg } };
  }
  function hasMix(opts) { return opts.sides && Object.keys(opts.sides).length > 0 && (opts.all === 'auto' || !opts.all || Object.keys(opts.sides).some(k => opts.sides[k] !== opts.all)); }

  /** Orden de las barras de un pórtico: recorrido desde el nodo de más a la izquierda (y más bajo);
      cada barra se alcanza desde un nodo ya recorrido (`from`), que es donde empieza su corte. */
  function frameOrder(model) {
    const ns = model.nodes.filter(n => model.members.some(b => b.n1 === n.id || b.n2 === n.id));
    const out = [], seen = new Set(), done = new Set();
    const idx = new Map(model.members.map((b, i) => [b.id, i]));
    const pick = () => ns.filter(n => !seen.has(n.id)).sort((a, c) => (Math.abs(a.x - c.x) > 1e-9 ? a.x - c.x : a.y - c.y))[0];
    let start;
    while ((start = pick())) {
      const queue = [start.id]; seen.add(start.id);
      while (queue.length) {
        const n = queue.shift(), P0 = model.nodes.find(q => q.id === n);
        // primero las barras que suben (columnas), luego hacia la derecha
        const adj = model.members.filter(b => !done.has(b.id) && (b.n1 === n || b.n2 === n)).map(b => {
          const o = model.nodes.find(q => q.id === (b.n1 === n ? b.n2 : b.n1));
          return { b, o, ang: Math.atan2(o.y - P0.y, o.x - P0.x) };
        }).sort((p, q) => (Math.abs(q.ang - Math.PI / 2) < 1e-6) - (Math.abs(p.ang - Math.PI / 2) < 1e-6) || p.o.x - q.o.x || q.o.y - p.o.y);
        adj.forEach(({ b, o }) => {
          done.add(b.id);
          out.push({ b, from: n, mi: idx.get(b.id) });
          if (!seen.has(o.id)) { seen.add(o.id); queue.push(o.id); }
        });
      }
    }
    return out;
  }

  ARM.stepsSections = {
    check, build, applyOption,
    // piezas reutilizables por otros métodos (áreas, doble integración, trabajo virtual…)
    util: { segment, mirror, tramo, breakpoints, develop, fbdSVG, portionItems, chartSVG, arrowSVG, arcSVG, txt, beamAxis, beamItems, memberItems, sideForces, memberCut, beamCuts, reactionsBlock, CONV },
  };
})(window.ARM = window.ARM || {});
