/* FEYStruc — barra aislada: diagrama de cuerpo libre (fuerzas en los extremos y cargas, con su equilibrio)
   y esfuerzos en una sección: σ = N/A − M·y/I y τ = V(c² − y²)/(2I) (sección rectangular equivalente). */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M;
  const $ = id => document.getElementById(id);
  const f1 = v => Math.round(v * 10) / 10;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const st = { id: null, tab: 'fbd', x: null, h: null };

  /* ---------- primitivas ---------- */
  function arrow(x1, y1, x2, y2, cls) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, h = 9, w = 3.8;
    const bx = x2 - ux * h, by = y2 - uy * h;
    return `<g class="${cls}"><line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(bx)}" y2="${f1(by)}"/><polygon points="${f1(x2)},${f1(y2)} ${f1(bx - uy * w)},${f1(by + ux * w)} ${f1(bx + uy * w)},${f1(by - ux * w)}"/></g>`;
  }
  function arc(cx, cy, r, ccw, cls) {
    const rad = d => d * Math.PI / 180, P = t => [cx + r * Math.cos(rad(t)), cy - r * Math.sin(rad(t))];
    const ts = -40, te = 220, [x0, y0] = P(ts), [x1, y1] = P(te);
    let tip, dir;
    if (ccw) { tip = [x1, y1]; dir = [-Math.sin(rad(te)), -Math.cos(rad(te))]; }
    else { tip = [x0, y0]; dir = [Math.sin(rad(ts)), Math.cos(rad(ts))]; }
    const h = 8, w = 3.4, bx = tip[0] - dir[0] * h, by = tip[1] - dir[1] * h;
    return `<g class="${cls}"><path d="M${f1(x0)},${f1(y0)} A${r},${r} 0 1 0 ${f1(x1)},${f1(y1)}" fill="none"/><polygon points="${f1(tip[0] + dir[0] * 2)},${f1(tip[1] + dir[1] * 2)} ${f1(bx - dir[1] * w)},${f1(by + dir[0] * w)} ${f1(bx + dir[1] * w)},${f1(by - dir[0] * w)}"/></g>`;
  }
  const tx = (x, y, t, cls, a = 'middle') => `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${a}" class="${cls}">${t}</text>`;
  const sF = v => U.show('force', Math.abs(v), 2), sM = v => U.show('moment', Math.abs(v), 2), sW = v => U.show('dist', Math.abs(v), 2);
  const nF = v => U.show('force', v, 3, false), nM = v => U.show('moment', v, 3, false);

  function data() {
    const res = ARM.app.result();
    if (!res || !res.ok) return null;
    const mr = res.members.find(m => m.id === st.id), b = M.member(st.id);
    if (!mr || !b) return null;
    return { res, mr, b };
  }

  /* ---------- cuerpo libre ---------- */
  function fbdSVG(d) {
    const { mr, b } = d, Q = mr.Q, L = mr.L;
    const W = 900, H = 380, xL = 170, xR = 730, y = 196, sc = (xR - xL) / L, X = s => xL + s * sc;
    const n1 = M.nodeLabel(b.n1), n2 = M.nodeLabel(b.n2);
    let g = '', t = '';
    // cargas distribuidas (componente perpendicular)
    let wmax = 0;
    mr.items.forEach(it => { if (it.t === 'W') wmax = Math.max(wmax, Math.abs(it.py1), Math.abs(it.py2)); });
    let axialW = false;
    mr.items.forEach(it => {
      if (it.t === 'W') {
        if (Math.abs(it.px1) > 1e-9 || Math.abs(it.px2) > 1e-9) axialW = true;
        if (!(wmax > 0)) return;
        const n = Math.max(2, Math.round((it.b - it.a) * sc / 22));
        let top = '';
        for (let k = 0; k <= n; k++) {
          const s = it.a + (it.b - it.a) * k / n, w = it.py1 + (it.py2 - it.py1) * k / n, h = 42 * Math.abs(w) / wmax, xx = X(s);
          const yt = w <= 0 ? y - 8 - h : y + 8 + h;
          top += (k ? 'L' : 'M') + f1(xx) + ',' + f1(yt);
          if (h > 7) g += w <= 0 ? arrow(xx, yt, xx, y - 9, 'iv-ld') : arrow(xx, yt, xx, y + 9, 'iv-ld');
        }
        g += `<path d="${top}" class="iv-ldl"/>`;
        const mid = (it.a + it.b) / 2, wm = (it.py1 + it.py2) / 2, hm = 42 * Math.max(Math.abs(it.py1), Math.abs(it.py2)) / wmax;
        t += tx(X(mid), wm <= 0 ? y - 16 - hm : y + 26 + hm, Math.abs(it.py1 - it.py2) < 1e-9 ? sW(it.py1) : `${sW(it.py1)} → ${sW(it.py2)}`, 'iv-tl');
      } else if (it.t === 'P') {
        const F = Math.hypot(it.px, it.py);
        if (F < 1e-12) return;
        const ux = it.px / F, uy = -it.py / F, len = 62, xx = X(it.a);
        g += arrow(xx - ux * (len + 9), y - uy * (len + 9), xx - ux * 9, y - uy * 9, 'iv-ld');
        t += tx(xx - ux * (len + 22), y - uy * (len + 22) + 4, sF(F), 'iv-tl');
      } else if (it.t === 'M' && Math.abs(it.M) > 1e-12) {
        g += arc(X(it.a), y, 20, it.M > 0, 'iv-ld');
        t += tx(X(it.a), y - 30, sM(it.M), 'iv-tl');
      }
    });
    // barra
    g += `<line x1="${xL}" y1="${y}" x2="${xR}" y2="${y}" class="iv-bar${mr.truss ? ' truss' : ''}"/>`;
    g += `<circle cx="${xL}" cy="${y}" r="4.5" class="iv-nd"/><circle cx="${xR}" cy="${y}" r="4.5" class="iv-nd"/>`;
    t += tx(xL - 12, y - 14, n1, 'iv-node', 'end') + tx(xR + 12, y - 14, n2, 'iv-node', 'start');
    // fuerzas de los nudos sobre la barra (ejes locales)
    const end = (x0, out, Nv, Vv, Mv) => {
      // axial: positivo = +x′ (hacia n2)
      if (Math.abs(Nv) > 1e-9) {
        const a = x0 + out * 72, c = x0 + out * 10;
        g += (Nv > 0) === (out < 0) ? arrow(a, y, c, y, 'iv-en') : arrow(c, y, a, y, 'iv-en');
        t += tx((a + c) / 2, y - 10, sF(Nv), 'iv-te');
      }
      if (Math.abs(Vv) > 1e-9) {
        const up = Vv > 0, xx = x0 + out * 30;
        g += up ? arrow(xx, y + 76, xx, y + 12, 'iv-en') : arrow(xx, y - 76, xx, y - 12, 'iv-en');
        t += tx(xx + out * 8, up ? y + 92 : y - 84, sF(Vv), 'iv-te', out < 0 ? 'end' : 'start');
      }
      if (Math.abs(Mv) > 1e-9) {
        g += arc(x0, y, 30, Mv > 0, 'iv-en');
        t += tx(x0 - out * 6, y + 52, sM(Mv), 'iv-te', out < 0 ? 'start' : 'end');
      }
    };
    end(xL, -1, Q[0], Q[1], Q[2]);
    end(xR, 1, Q[3], Q[4], Q[5]);
    // cota
    const yd = H - 34;
    g += `<line x1="${xL}" y1="${yd}" x2="${xR}" y2="${yd}" class="iv-dim"/><line x1="${xL}" y1="${yd - 6}" x2="${xL}" y2="${yd + 6}" class="iv-dim"/><line x1="${xR}" y1="${yd - 6}" x2="${xR}" y2="${yd + 6}" class="iv-dim"/>`;
    t += tx((xL + xR) / 2, yd - 6, 'L = ' + U.showTrim('length', L, 3), 'iv-tk');
    // ejes locales y orientación real
    const ang = Math.atan2(mr.s, mr.c);
    g += arrow(34, H - 40, 84, H - 40, 'iv-ax') + arrow(34, H - 40, 34, H - 90, 'iv-ax');
    t += tx(90, H - 36, 'x′', 'iv-axt', 'start') + tx(34, H - 96, 'y′', 'iv-axt');
    const cx0 = 60, cy0 = 60, rr = 34;
    g += `<circle cx="${cx0}" cy="${cy0}" r="${rr + 8}" class="iv-inset"/><line x1="${f1(cx0 - rr * Math.cos(ang))}" y1="${f1(cy0 + rr * Math.sin(ang))}" x2="${f1(cx0 + rr * Math.cos(ang))}" y2="${f1(cy0 - rr * Math.sin(ang))}" class="iv-bar sm"/>`;
    t += tx(cx0, cy0 + rr + 24, `en la estructura: ${U.trim(ang * 180 / Math.PI, 1)}°`, 'iv-tk');
    return `<svg viewBox="0 0 ${W} ${H}" class="iv-svg" role="img" aria-label="Diagrama de cuerpo libre de la barra">${g}${t}</svg>`;
  }

  function equilibrium(d) {
    const { mr } = d, Q = mr.Q, L = mr.L;
    let Px = 0, Py = 0, Mi = 0;
    const tPx = [], tPy = [], tM = [];
    mr.items.forEach(it => {
      if (it.t === 'P') { Px += it.px; Py += it.py; Mi += it.a * it.py; if (Math.abs(it.px) > 1e-12) tPx.push(it.px); if (Math.abs(it.py) > 1e-12) { tPy.push(it.py); tM.push(it.a * it.py); } }
      else if (it.t === 'M') { Mi += it.M; tM.push(it.M); }
      else {
        const Lw = it.b - it.a;
        const Rx = (it.px1 + it.px2) / 2 * Lw, Ry = (it.py1 + it.py2) / 2 * Lw;
        // momento respecto a i de una carga trapezoidal: ∫ x·q(x) dx
        const ky = (it.py2 - it.py1) / Lw, mI = it.py1 * (it.b * it.b - it.a * it.a) / 2 + ky * ((it.b ** 3 - it.a ** 3) / 3 - it.a * (it.b * it.b - it.a * it.a) / 2);
        Px += Rx; Py += Ry; Mi += mI;
        if (Math.abs(Rx) > 1e-12) tPx.push(Rx);
        if (Math.abs(Ry) > 1e-12) { tPy.push(Ry); tM.push(mI); }
      }
    });
    const sx = Q[0] + Q[3] + Px, sy = Q[1] + Q[4] + Py, sm = Q[2] + Q[5] + Q[4] * L + Mi;
    const scale = Math.max(1e-9, ...Q.map(Math.abs));
    const ok = v => Math.abs(v) < 1e-6 * scale;
    const term = (v, kind) => (v < 0 ? ' − ' : ' + ') + U.show(kind, Math.abs(v), 3, false);
    const first = (v, kind) => (v < 0 ? '−' : '') + U.show(kind, Math.abs(v), 3, false);
    const rowX = first(Q[0], 'force') + term(Q[3], 'force') + tPx.map(v => term(v, 'force')).join('');
    const rowY = first(Q[1], 'force') + term(Q[4], 'force') + tPy.map(v => term(v, 'force')).join('');
    const rowM = first(Q[2], 'moment') + term(Q[5], 'moment') + (Math.abs(Q[4]) > 1e-12 ? term(Q[4] * L, 'moment') : '') + tM.map(v => term(v, 'moment')).join('');
    const res = (v, kind) => `${U.show(kind, v, 4)} ${ok(v) ? '<b class="okv">✓</b>' : '<b class="badv">✗</b>'}`;
    return `<table class="tbl iv-eq"><tr><td>+→ ΣF<sub>x′</sub></td><td class="mono">${rowX}</td><td>= ${res(sx, 'force')}</td></tr>
      <tr><td>+↑ ΣF<sub>y′</sub></td><td class="mono">${rowY}</td><td>= ${res(sy, 'force')}</td></tr>
      <tr><td>+↺ ΣM<sub>${M.nodeLabel(d.b.n1)}</sub></td><td class="mono">${rowM}</td><td>= ${res(sm, 'moment')}</td></tr></table>
      <p class="note">Unidades: fuerzas en ${U.u('force')} y momentos en ${U.u('moment')}. En ΣM, la fuerza transversal del extremo ${M.nodeLabel(d.b.n2)} aporta F<sub>y′</sub>·L y cada carga aporta su fuerza por su distancia al nudo ${M.nodeLabel(d.b.n1)}.</p>`;
  }

  function fbdHtml(d) {
    const { mr, b } = d, Q = mr.Q, n1 = M.nodeLabel(b.n1), n2 = M.nodeLabel(b.n2);
    return `${fbdSVG(d)}
      <p class="note">La barra se dibuja en sus <b>ejes locales</b>: x′ va de ${n1} a ${n2}, y′ es perpendicular (girada 90° antihoraria). Las flechas verdes son las fuerzas que los nudos ejercen sobre la barra, con su sentido real; en rojo, las cargas aplicadas.</p>
      <table class="tbl num iv-ends"><thead><tr><th>Extremo</th><th>F<sub>x′</sub> (${U.u('force')})</th><th>F<sub>y′</sub> (${U.u('force')})</th><th>M (${U.u('moment')})</th><th>N · V · M internos</th></tr></thead><tbody>
      <tr><td><b>${n1}</b></td><td>${nF(Q[0])}</td><td>${nF(Q[1])}</td><td>${nM(Q[2])}</td><td class="mono">${nF(mr.ends.Ni)} · ${nF(mr.ends.Vi)} · ${nM(mr.ends.Mi)}</td></tr>
      <tr><td><b>${n2}</b></td><td>${nF(Q[3])}</td><td>${nF(Q[4])}</td><td>${nM(Q[5])}</td><td class="mono">${nF(mr.ends.Nj)} · ${nF(mr.ends.Vj)} · ${nM(mr.ends.Mj)}</td></tr></tbody></table>
      <h4 class="iv-h">Equilibrio de la barra</h4>${equilibrium(d)}`;
  }

  /* ---------- esfuerzos en la sección ---------- */
  function section(d) {
    const { mr } = d, A = mr.A, I = mr.I;
    const hEq = Math.sqrt(12 * I / A);
    const h = st.h > 0 ? st.h : hEq, c = h / 2, bEq = A / hEq;
    return { A, I, h, c, hEq, bEq, custom: st.h > 0 };
  }
  function stressAt(d, x) {
    const f = ARM.solver.internalAt(d.mr, x), s = section(d);
    const sN = f.N / s.A, sMc = f.M * s.c / s.I;
    const top = sN - sMc, bot = sN + sMc;
    const na = Math.abs(f.M) > 1e-12 ? f.N * s.I / (s.A * f.M) : null; // σ = 0 en y = N·I/(A·M)
    const tmax = d.mr.truss ? 0 : f.V * s.c * s.c / (2 * s.I);
    return Object.assign({ x, top, bot, sN, sMc, na, tmax }, f, { sec: s });
  }
  function critical(d) {
    let best = null;
    for (const p of d.mr.samples) { const q = stressAt(d, p.x), m = Math.max(Math.abs(q.top), Math.abs(q.bot)); if (!best || m > best.m) best = { x: p.x, m }; }
    return best ? best.x : 0;
  }
  function stressSVG(d, q) {
    const W = 900, H = 400, { mr } = d, L = mr.L;
    let g = '', t = '';
    // franja superior: barra con el diagrama de M y la posición del corte
    const xL = 90, xR = 810, yb = 70, sc = (xR - xL) / L, X = s => xL + s * sc;
    let mmax = 0;
    mr.samples.forEach(p => { mmax = Math.max(mmax, Math.abs(p.M)); });
    if (mmax > 1e-9 && !mr.truss) {
      let p = `M${X(0)},${yb}`;
      mr.samples.forEach(s => { p += `L${f1(X(s.x))},${f1(yb + 34 * s.M / mmax)}`; });
      g += `<path d="${p}L${X(L)},${yb}Z" class="iv-mdg"/>`;
    }
    g += `<line x1="${xL}" y1="${yb}" x2="${xR}" y2="${yb}" class="iv-bar sm"/>`;
    g += `<line x1="${f1(X(q.x))}" y1="${yb - 40}" x2="${f1(X(q.x))}" y2="${yb + 40}" class="iv-cut"/>`;
    t += tx(X(q.x), yb - 46, `x = ${U.showTrim('length', q.x, 3)}`, 'iv-tk') + tx(xL - 10, yb + 4, M.nodeLabel(d.b.n1), 'iv-node', 'end') + tx(xR + 10, yb + 4, M.nodeLabel(d.b.n2), 'iv-node', 'start');
    // paneles: sección · σ · τ
    const top = 170, bot = 360, ym = (top + bot) / 2, hh = bot - top, s = q.sec;
    const Ys = y => ym - y / s.c * hh / 2; // y (m) → px
    // sección rectangular
    const bw = Math.max(24, Math.min(110, hh * s.bEq / s.hEq));
    const sx = 130;
    g += `<rect x="${sx - bw / 2}" y="${top}" width="${bw}" height="${hh}" class="iv-sec"/>`;
    g += `<line x1="${sx - bw / 2 - 16}" y1="${ym}" x2="${sx + bw / 2 + 16}" y2="${ym}" class="iv-cg"/>`;
    t += tx(sx, top - 12, 'Sección', 'iv-ptl') + tx(sx + bw / 2 + 20, ym + 4, 'c.g.', 'iv-tk', 'start');
    t += tx(sx - bw / 2 - 10, top + 4, `+c = ${U.showTrim('length', s.c, 3)}`, 'iv-tk', 'end') + tx(sx - bw / 2 - 10, bot + 4, `−c`, 'iv-tk', 'end');
    if (q.na != null && Math.abs(q.na) <= s.c) {
      const yn = Ys(q.na);
      g += `<line x1="${sx - bw / 2 - 26}" y1="${f1(yn)}" x2="${sx + bw / 2 + 26}" y2="${f1(yn)}" class="iv-na"/>`;
      t += tx(sx + bw / 2 + 28, yn - 6, 'eje neutro', 'iv-nat', 'start');
    }
    // σ
    const px0 = 420, pw = 150, smax = Math.max(Math.abs(q.top), Math.abs(q.bot), 1e-12);
    const XS = v => px0 + v / smax * pw;
    g += `<line x1="${px0}" y1="${top - 6}" x2="${px0}" y2="${bot + 6}" class="iv-axl"/>`;
    // polígono σ(y), separado en tracción (+) y compresión (−)
    const N = 40, ptsT = [], ptsC = [];
    for (let k = 0; k <= N; k++) {
      const y = s.c - 2 * s.c * k / N, v = q.sN - q.M * y / s.I;
      (v >= 0 ? ptsT : ptsC).push([XS(v), Ys(y)]);
    }
    const poly = (pts, cls) => { if (pts.length < 2) return ''; return `<path d="M${px0},${f1(pts[0][1])}${pts.map(p => `L${f1(p[0])},${f1(p[1])}`).join('')}L${px0},${f1(pts[pts.length - 1][1])}Z" class="${cls}"/>`; };
    g += poly(ptsT, 'iv-ten') + poly(ptsC, 'iv-comp');
    g += `<line x1="${f1(XS(q.top))}" y1="${top}" x2="${f1(XS(q.bot))}" y2="${bot}" class="iv-sl"/>`;
    const lab = v => `${v >= 0 ? '+' : '−'}${U.show('press', Math.abs(v), 2)} ${Math.abs(v) < 1e-9 * smax ? '' : v > 0 ? '(T)' : '(C)'}`;
    t += tx(XS(q.top) + (q.top >= 0 ? 8 : -8), top + 4, lab(q.top), q.top >= 0 ? 'iv-tt' : 'iv-tc', q.top >= 0 ? 'start' : 'end');
    t += tx(XS(q.bot) + (q.bot >= 0 ? 8 : -8), bot + 4, lab(q.bot), q.bot >= 0 ? 'iv-tt' : 'iv-tc', q.bot >= 0 ? 'start' : 'end');
    t += tx(px0, top - 12, 'Esfuerzo normal σ', 'iv-ptl');
    // τ
    if (!mr.truss) {
      const tx0 = 720, tw = 110, tm = Math.abs(q.tmax);
      g += `<line x1="${tx0}" y1="${top - 6}" x2="${tx0}" y2="${bot + 6}" class="iv-axl"/>`;
      if (tm > 1e-12) {
        let p = `M${tx0},${top}`;
        for (let k = 0; k <= N; k++) { const y = s.c - 2 * s.c * k / N, v = (s.c * s.c - y * y) / (s.c * s.c); p += `L${f1(tx0 + v * tw)},${f1(Ys(y))}`; }
        g += `<path d="${p}L${tx0},${bot}Z" class="iv-tau"/>`;
        t += tx(tx0 + tw + 8, ym + 4, `${U.show('press', tm, 2)}`, 'iv-tau-t', 'start');
      } else t += tx(tx0 + 8, ym + 4, '0', 'iv-tk', 'start');
      t += tx(tx0, top - 12, 'Esfuerzo cortante τ', 'iv-ptl');
    }
    return `<svg viewBox="0 0 ${W} ${H}" class="iv-svg" role="img" aria-label="Esfuerzos en la sección">${g}${t}</svg>`;
  }
  function stressHtml(d) {
    const { mr } = d, L = mr.L;
    if (st.x == null || st.x > L) st.x = critical(d);
    const q = stressAt(d, st.x), s = q.sec;
    const sym = !!ARM.stiff.base(M.model);
    const pr = v => U.show('press', v, 3);
    const fL = v => U.showTrim('length', v, 4);
    let h = `<div class="iv-ctl">
      <label class="range">Posición x <input type="range" id="ivX" min="0" max="1000" step="1" value="${Math.round(1000 * st.x / L)}"></label>
      <label class="field iv-num"><span>x (${U.u('length')})</span><input type="text" inputmode="decimal" id="ivXn" value="${U.inp(U.fromSI('length', st.x), 4)}"></label>
      <button class="btn" id="ivCrit" title="Ir al punto con el mayor esfuerzo normal">Sección crítica</button>
      ${mr.truss ? '' : `<label class="field iv-num"><span>Altura h (${U.u('length')})</span><input type="text" inputmode="decimal" id="ivH" value="${U.inp(U.fromSI('length', s.h), 4)}" title="Por defecto, la altura de la sección rectangular con el mismo A e I"></label>`}
    </div>`;
    if (sym) h += `<p class="rwarn">La rigidez está en modo simbólico: los esfuerzos usan el A y el I del material por defecto. Para valores reales, indica E, A e I numéricos.</p>`;
    h += stressSVG(d, q);
    h += `<div class="iv-calc">
      <p><b>Fuerzas internas en x = ${fL(q.x)}</b>: N = ${U.show('force', q.N, 3)}, V = ${U.show('force', q.V, 3)}, M = ${U.show('moment', q.M, 3)}.</p>
      <p>Sección: A = ${U.show('A', s.A, 4)}, I = ${U.show('I', s.I, 4)}${mr.truss ? '' : `, c = h/2 = ${fL(s.c)}${s.custom ? ' (altura indicada)' : ` (rectangular equivalente con el mismo A e I: h = √(12I/A) = ${fL(s.hEq)}, b = A/h = ${fL(s.bEq)})`}`}.</p>
      <div class="eq"><span class="eql">σ<sub>N</sub></span><span class="eqb">N/A = ${U.show('force', q.N, 3, false)} / ${U.show('A', s.A, 4, false)} = <b>${pr(q.sN)}</b></span></div>`;
    if (!mr.truss) {
      h += `<div class="eq"><span class="eql">σ<sub>M</sub></span><span class="eqb">M·c/I = ${U.show('moment', Math.abs(q.M), 3, false)} × ${U.showTrim('length', s.c, 4, false)} / ${U.show('I', s.I, 4, false)} = <b>${pr(Math.abs(q.sMc))}</b></span></div>
        <div class="eq"><span class="eql">σ arriba</span><span class="eqb">σ<sub>N</sub> − M·c/I = <b>${pr(q.top)}</b> ${q.top > 0 ? '(tracción)' : q.top < 0 ? '(compresión)' : ''}</span></div>
        <div class="eq"><span class="eql">σ abajo</span><span class="eqb">σ<sub>N</sub> + M·c/I = <b>${pr(q.bot)}</b> ${q.bot > 0 ? '(tracción)' : q.bot < 0 ? '(compresión)' : ''}</span></div>
        ${q.na != null ? `<div class="eq"><span class="eql">Eje neutro</span><span class="eqb">σ = 0 en y = N·I/(A·M) = ${fL(q.na)}${Math.abs(q.na) > s.c ? ' (fuera de la sección: toda trabaja con el mismo signo)' : ''}</span></div>` : ''}
        <div class="eq"><span class="eql">τ máx</span><span class="eqb">V·c²/(2I) = 1.5·V/A (en el eje neutro de la sección rectangular) = <b>${pr(Math.abs(q.tmax))}</b></span></div>`;
    }
    h += `<p class="note">Convención: σ positivo = tracción. M positivo comprime la fibra superior (la de y′ positiva). La fórmula de flexión supone material elástico y sección simétrica respecto al eje de flexión.</p></div>`;
    return h;
  }

  /* ---------- ventana ---------- */
  function render() {
    const card = $('modalCard'), d = data();
    if (!d) { close(); return; }
    const name = M.memberLabel(st.id);
    card.innerHTML = `<div class="iv"><div class="iv-head"><h3>Barra ${esc(name)} aislada <small>${d.mr.truss ? 'barra de armadura' : 'barra rígida'} · L = ${U.showTrim('length', d.mr.L, 3)}</small></h3><button class="tbtn icon" id="ivClose" aria-label="Cerrar">✕</button></div>
      <div class="seg wide" id="ivTabs"><button data-t="fbd" class="${st.tab === 'fbd' ? 'on' : ''}">Cuerpo libre</button><button data-t="sig" class="${st.tab === 'sig' ? 'on' : ''}">Esfuerzos en la sección</button></div>
      <div id="ivBody">${st.tab === 'fbd' ? fbdHtml(d) : stressHtml(d)}</div></div>`;
    wire();
  }
  function refreshStress() {
    const d = data();
    if (!d) return;
    const body = $('ivBody'), sc = body.scrollTop;
    const keep = document.activeElement && document.activeElement.id;
    body.innerHTML = stressHtml(d);
    body.scrollTop = sc;
    wireStress();
    if (keep === 'ivX') $('ivX').focus();
  }
  function wireStress() {
    const d = data();
    if (!d || st.tab !== 'sig') return;
    const L = d.mr.L;
    const sl = $('ivX');
    if (sl) sl.addEventListener('input', e => { st.x = L * (+e.target.value) / 1000; refreshStress(); });
    const xn = $('ivXn');
    if (xn) xn.addEventListener('change', e => { const v = ARM.panels.parseExpr(e.target.value); if (isFinite(v)) { st.x = Math.max(0, Math.min(L, U.toSI('length', v))); } refreshStress(); });
    const hb = $('ivH');
    if (hb) hb.addEventListener('change', e => { const v = ARM.panels.parseExpr(e.target.value); st.h = isFinite(v) && v > 0 ? U.toSI('length', v) : null; refreshStress(); });
    const cr = $('ivCrit');
    if (cr) cr.addEventListener('click', () => { st.x = critical(d); refreshStress(); });
  }
  function wire() {
    $('ivClose').addEventListener('click', close);
    $('ivTabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { st.tab = b.dataset.t; render(); } });
    wireStress();
  }
  function open(id, tab) {
    if (st.id !== id) { st.x = null; st.h = null; }
    st.id = id;
    if (tab) st.tab = tab;
    const md = $('modal');
    md.hidden = false;
    $('modalCard').classList.add('wide');
    render();
    md.addEventListener('click', onBackdrop);
    window.addEventListener('keydown', onKey);
  }
  function onBackdrop(e) { if (e.target === $('modal')) close(); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  function close() {
    const md = $('modal');
    md.hidden = true;
    $('modalCard').classList.remove('wide');
    $('modalCard').innerHTML = '';
    md.removeEventListener('click', onBackdrop);
    window.removeEventListener('keydown', onKey);
  }
  ARM.memberView = { open, close, stressAt };
})(window.ARM = window.ARM || {});
