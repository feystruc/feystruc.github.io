/* Armazón — dibujo del lienzo (SVG): grilla, estructura, cargas, apoyos y diagramas. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M;

  const V = { s: 50, ox: 200, oy: 400, w: 800, h: 600 };
  const f = v => Math.round(v * 10) / 10;
  const toS = (x, y) => [V.ox + x * V.s, V.oy - y * V.s];
  const toW = (sx, sy) => [(sx - V.ox) / V.s, (V.oy - sy) / V.s];

  /* ---------- primitivas ---------- */
  function head(x, y, ux, uy, size) {
    const bx = x - ux * size, by = y - uy * size, w = size * 0.42;
    return `<polygon points="${f(x)},${f(y)} ${f(bx - uy * w)},${f(by + ux * w)} ${f(bx + uy * w)},${f(by - ux * w)}"/>`;
  }
  function arrow(x1, y1, x2, y2, size = 8) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2 - ux * size * 0.8)}" y2="${f(y2 - uy * size * 0.8)}"/>` + head(x2, y2, ux, uy, size);
  }
  function arc(cx, cy, r, ccw) {
    const rad = d => d * Math.PI / 180, P = t => [cx + r * Math.cos(rad(t)), cy - r * Math.sin(rad(t))];
    const ts = -40, te = 220;
    const [x0, y0] = P(ts), [x1, y1] = P(te);
    let s = `<path d="M${f(x0)},${f(y0)} A${r},${r} 0 1 0 ${f(x1)},${f(y1)}" fill="none"/>`;
    if (ccw) s += head(x1 - Math.sin(rad(te)) * 3, y1 - Math.cos(rad(te)) * 3, -Math.sin(rad(te)), -Math.cos(rad(te)), 7);
    else s += head(x0 + Math.sin(rad(ts)) * 3, y0 + Math.cos(rad(ts)) * 3, Math.sin(rad(ts)), Math.cos(rad(ts)), 7);
    return s;
  }
  function text(x, y, t, cls = '', anchor = 'middle') {
    return `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" class="${cls}">${t}</text>`;
  }
  function label(x, y, t, cls = '') {
    // texto con halo para legibilidad sobre líneas
    return `<text x="${f(x)}" y="${f(y)}" text-anchor="middle" dominant-baseline="middle" class="halo ${cls}">${t}</text>` +
      `<text x="${f(x)}" y="${f(y)}" text-anchor="middle" dominant-baseline="middle" class="${cls}">${t}</text>`;
  }

  /* ---------- grilla ---------- */
  function grid(model) {
    const step = model.grid > 0 ? model.grid : 1;
    const mult = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
    let k = 0;
    while (step * mult[k] * V.s < 16 && k < mult.length - 1) k++;
    const st = step * mult[k];
    const [x0, y1] = toW(0, 0), [x1, y0] = toW(V.w, V.h);
    let minor = '', major = '', labels = '';
    const fmt = v => U.trim(U.fromSI('length', v), 3);
    for (let i = Math.floor(x0 / st); i <= Math.ceil(x1 / st); i++) {
      const sx = f(V.ox + i * st * V.s);
      if (i % 5 === 0) { major += `M${sx},0V${V.h}`; labels += text(sx + 3, V.h - 6, fmt(i * st), 'ruler', 'start'); }
      else minor += `M${sx},0V${V.h}`;
    }
    for (let i = Math.floor(y0 / st); i <= Math.ceil(y1 / st); i++) {
      const sy = f(V.oy - i * st * V.s);
      if (i % 5 === 0) { major += `M0,${sy}H${V.w}`; if (i !== 0) labels += text(4, sy - 3, fmt(i * st), 'ruler', 'start'); }
      else minor += `M0,${sy}H${V.w}`;
    }
    const [ax, ay] = toS(0, 0);
    return `<path class="grid-minor" d="${minor}"/><path class="grid-major" d="${major}"/>` +
      `<path class="grid-axis" d="M${f(ax)},0V${V.h}M0,${f(ay)}H${V.w}"/>` + labels;
  }

  /* ---------- geometría auxiliar ---------- */
  function memberGeom(b) {
    const a = M.node(b.n1), c = M.node(b.n2);
    const L = Math.hypot(c.x - a.x, c.y - a.y) || 1e-12;
    return { a, c2: c, L, c: (c.x - a.x) / L, s: (c.y - a.y) / L };
  }
  const ptAt = (g, x) => toS(g.a.x + g.c * x, g.a.y + g.s * x);

  /* ---------- apoyos ---------- */
  function supportGlyph(type, sx, sy, ang, extra = '') {
    let g = `<g class="g-support ${extra}" transform="translate(${f(sx)},${f(sy)}) rotate(${-ang})">`;
    const ground = (y, x0, x1) => {
      let h = `<line class="ground" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`;
      for (let x = x0 + 4; x <= x1 + 0.1; x += 6) h += `<line class="hatch" x1="${x}" y1="${y}" x2="${x - 5}" y2="${y + 6}"/>`;
      return h;
    };
    if (type === 'fixed') {
      g += `<line class="wall" x1="-17" y1="0" x2="17" y2="0"/>`;
      for (let x = -13; x <= 17; x += 6) g += `<line class="hatch" x1="${x}" y1="1" x2="${x - 6}" y2="8"/>`;
    } else if (type === 'pin') {
      g += `<polygon class="tri" points="0,0 -10,15 10,15"/>` + ground(15, -16, 16);
    } else if (type === 'roller') {
      g += `<polygon class="tri" points="0,0 -10,13 10,13"/>` +
        `<circle class="wheel" cx="-5.5" cy="16.5" r="3.4"/><circle class="wheel" cx="5.5" cy="16.5" r="3.4"/>` + ground(20, -16, 16);
    } else if (type === 'guided') {
      g += `<line class="wall" x1="-14" y1="0" x2="14" y2="0"/>` +
        `<circle class="wheel" cx="-7" cy="4.5" r="3.4"/><circle class="wheel" cx="7" cy="4.5" r="3.4"/>` + ground(8, -16, 16);
    }
    return g + '</g>';
  }

  /* ---------- cargas ---------- */
  function loadText(kind, v) { return U.showTrim(kind, Math.abs(v), 3); }

  /** Largo de flecha de una fuerza concentrada, proporcional entre todas las fuerzas del modelo (18 a 56 px). */
  function pointLen(model) {
    const all = [];
    model.nodalLoads.forEach(l => { all.push(Math.abs(l.Fx || 0), Math.abs(l.Fy || 0)); });
    model.memberLoads.forEach(l => { if (l.kind === 'point') all.push(Math.abs(l.P)); });
    const pmax = Math.max(0, ...all) || 1;
    return P => Math.max(18, 56 * Math.abs(P) / pmax);
  }

  function nodalLoads(model, dim) {
    let s = `<g class="g-load${dim ? ' dim' : ''}">`;
    const lenP = pointLen(model);
    for (const l of model.nodalLoads) {
      const n = M.node(l.node);
      if (!n) continue;
      const [x, y] = toS(n.x, n.y);
      const gap = 5;
      if (Math.abs(l.Fx) > 1e-12) {
        const d = Math.sign(l.Fx), len = lenP(l.Fx);
        s += arrow(x - d * (len + gap), y, x - d * gap, y);
        s += text(x - d * (len + gap + 4), y - 6, loadText('force', l.Fx), 'ltxt', d > 0 ? 'end' : 'start');
      }
      if (Math.abs(l.Fy) > 1e-12) {
        const d = Math.sign(l.Fy), len = lenP(l.Fy);
        s += arrow(x, y + d * (len + gap), x, y + d * gap);
        s += text(x + 6, y + d * (len + gap) + (d > 0 ? 10 : -4), loadText('force', l.Fy), 'ltxt', 'start');
      }
      if (Math.abs(l.M) > 1e-12) {
        s += arc(x, y, 17, l.M > 0);
        s += text(x + 20, y - 18, loadText('moment', l.M), 'ltxt', 'start');
      }
    }
    return s + '</g>';
  }

  function memberLoads(model, dim) {
    let s = `<g class="g-load${dim ? ' dim' : ''}">`;
    // una sola escala para todas las cargas distribuidas: la mayor mide H px y las demás en proporción
    const wAll = Math.max(0, ...model.memberLoads.filter(l => l.kind === 'dist').map(l => Math.max(Math.abs(l.w1), Math.abs(l.w2)))) || 1;
    const hOf = w => (Math.abs(w) < 1e-12 ? 0 : Math.max(8, 32 * Math.abs(w) / wAll)); // altura máxima de una carga
    const lenP = pointLen(model);
    for (const l of model.memberLoads) {
      const b = M.member(l.member);
      if (!b) continue;
      const g = memberGeom(b);
      const vec = ARM.solver.dirVec(l.dir, g.c, g.s);
      const ux = vec[0], uy = -vec[1]; // dirección de la carga en pantalla
      if (l.kind === 'point') {
        const a = Math.min(Math.max(l.a, 0), g.L);
        const [x, y] = ptAt(g, a), d = Math.sign(l.P) || 1, len = lenP(l.P);
        if (d > 0) s += arrow(x - ux * (len + 3), y - uy * (len + 3), x - ux * 3, y - uy * 3);
        else s += arrow(x - ux * 3, y - uy * 3, x - ux * (len + 3), y - uy * (len + 3));
        s += label(x - ux * (len + 14), y - uy * (len + 14), loadText('force', l.P), 'ltxt');
      } else if (l.kind === 'moment') {
        const a = Math.min(Math.max(l.a, 0), g.L);
        const [x, y] = ptAt(g, a);
        s += arc(x, y, 15, l.M > 0);
        s += label(x, y - 28, loadText('moment', l.M), 'ltxt');
      } else {
        const a = Math.min(Math.max(l.a, 0), g.L), bb = Math.min(Math.max(l.b == null ? g.L : l.b, 0), g.L);
        if (bb - a < 1e-9) continue;
        const lenPx = (bb - a) * V.s, n = Math.max(2, Math.min(40, Math.round(lenPx / 20)));
        // dentro de una carga la altura es exactamente proporcional (el triángulo llega a cero)
        const wl = Math.max(Math.abs(l.w1), Math.abs(l.w2)) || 1, H = hOf(wl), hAt = w => H * Math.abs(w) / wl;
        // contorno cerrado: borde en el inicio, línea superior recta entre extremos y borde en el final
        const [q0x, q0y] = ptAt(g, a), [q1x, q1y] = ptAt(g, bb);
        const hA = hAt(l.w1), hB = hAt(l.w2);
        let top = `M${f(q0x - ux * 2)},${f(q0y - uy * 2)}L${f(q0x - ux * hA)},${f(q0y - uy * hA)}`;
        if (l.w1 * l.w2 < 0) { // cambia de signo: pasa por cero en el punto donde w = 0
          const t0 = l.w1 / (l.w1 - l.w2), [zx, zy] = ptAt(g, a + (bb - a) * t0);
          top += `L${f(zx)},${f(zy)}`;
        }
        top += `L${f(q1x - ux * hB)},${f(q1y - uy * hB)}L${f(q1x - ux * 2)},${f(q1y - uy * 2)}`;
        for (let k = 0; k <= n; k++) {
          const x = a + (bb - a) * k / n, w = l.w1 + (l.w2 - l.w1) * k / n;
          const [px, py] = ptAt(g, x), h = hAt(w);
          const tx = px - ux * h, ty = py - uy * h;
          if (h > 7) s += w >= 0 ? arrow(tx, ty, px - ux * 2, py - uy * 2, 6) : arrow(px - ux * 2, py - uy * 2, tx, ty, 6);
        }
        s += `<path class="dtop" d="${top}"/>`;
        const [p0x, p0y] = ptAt(g, a), [p1x, p1y] = ptAt(g, bb);
        const h1 = hAt(l.w1), h2 = hAt(l.w2);
        if (Math.abs(l.w1 - l.w2) < 1e-12) {
          const [mx, my] = ptAt(g, (a + bb) / 2);
          s += label(mx - ux * (H + 11), my - uy * (H + 11), loadText('dist', l.w1), 'ltxt');
        } else {
          if (Math.abs(l.w1) > 1e-12) s += label(p0x - ux * (h1 + 11), p0y - uy * (h1 + 11), loadText('dist', l.w1), 'ltxt');
          if (Math.abs(l.w2) > 1e-12) s += label(p1x - ux * (h2 + 11), p1y - uy * (h2 + 11), loadText('dist', l.w2), 'ltxt');
        }
      }
    }
    return s + '</g>';
  }

  /* ---------- cotas ---------- */
  /** Separación de la cota (px, con signo sobre la normal n de la barra): la guardada al arrastrarla
      (b.dim) o, por defecto, del lado donde no se dibujan las cargas de la barra. */
  function dimOffset(model, b, g, nx, ny) {
    if (typeof b.dim === 'number') return b.dim;
    let pos = false, neg = false;
    for (const l of model.memberLoads) {
      if (l.member !== b.id) continue;
      if (l.kind === 'moment') { neg = true; continue; }
      const v = ARM.solver.dirVec(l.dir, g.c, g.s), side = -(v[0] * nx - v[1] * ny); // las cargas se dibujan del lado −u
      if (side > 0.2) pos = true; else if (side < -0.2) neg = true;
    }
    if (!pos) return 40;
    if (!neg) return -40;
    return 78;
  }
  function dimension(model, b, g, x1, y1, x2, y2, nx, ny, st) {
    const o = dimOffset(model, b, g, nx, ny), sg = Math.sign(o) || 1;
    const ax = x1 + nx * o, ay = y1 + ny * o, bx = x2 + nx * o, by = y2 + ny * o;
    const e0 = 5 * sg, e1 = o + 5 * sg; // líneas de extensión: de 5 px fuera de la barra a 5 px pasada la cota
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, tx = (x2 - x1) / L, ty = (y2 - y1) / L, k = 7;
    const tick = (x, y) => `<line class="dim-t" x1="${f(x - (tx + nx) * k / 2)}" y1="${f(y - (ty + ny) * k / 2)}" x2="${f(x + (tx + nx) * k / 2)}" y2="${f(y + (ty + ny) * k / 2)}"/>`;
    let s = `<g class="dim${st.dragDim === b.id ? ' on' : ''}">` +
      `<line class="dim-e" x1="${f(x1 + nx * e0)}" y1="${f(y1 + ny * e0)}" x2="${f(x1 + nx * e1)}" y2="${f(y1 + ny * e1)}"/>` +
      `<line class="dim-e" x1="${f(x2 + nx * e0)}" y1="${f(y2 + ny * e0)}" x2="${f(x2 + nx * e1)}" y2="${f(y2 + ny * e1)}"/>` +
      `<line class="dim-l" x1="${f(ax)}" y1="${f(ay)}" x2="${f(bx)}" y2="${f(by)}"/>` + tick(ax, ay) + tick(bx, by) + '</g>';
    s += label((ax + bx) / 2, (ay + by) / 2, U.showTrim('length', g.L, 3), 'len');
    if (st.dims) st.dims.push({ id: b.id, ax, ay, bx, by, nx, ny, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 });
    return s;
  }

  /* ---------- estructura ---------- */
  function structure(model, st) {
    let s = '';
    const sel = st.sel || {}, hov = st.hover || {};
    // barras
    for (const b of model.members) {
      const g = memberGeom(b);
      const [x1, y1] = toS(g.a.x, g.a.y), [x2, y2] = toS(g.c2.x, g.c2.y);
      const isSel = (sel.kind === 'member' && sel.id === b.id) || (sel.kind === 'members' && sel.ids.indexOf(b.id) >= 0), isHov = hov.kind === 'member' && hov.id === b.id;
      if (isSel || isHov) s += `<line class="halo-line${isSel ? ' sel' : ''}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
      if (st.faded && st.diagram === 'N' && b.type === 'truss') continue; // la reemplaza la barra coloreada
      s += `<line class="mem${b.type === 'truss' ? ' truss' : ''}${st.faded ? ' faded' : ''}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
    }
    // etiquetas y longitudes de barras
    for (const b of model.members) {
      if (st.faded) break;
      const g = memberGeom(b);
      const [x1, y1] = toS(g.a.x, g.a.y), [x2, y2] = toS(g.c2.x, g.c2.y);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, L = Math.hypot(x2 - x1, y2 - y1) || 1;
      let nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
      if (ny < 0 || (Math.abs(ny) < 1e-9 && nx < 0)) { nx = -nx; ny = -ny; } // normal hacia abajo/derecha
      if (model.view.showLengths && L > 40) s += dimension(model, b, g, x1, y1, x2, y2, nx, ny, st);
      if (model.view.showMemberLabels && L > 30) s += label(mx - nx * 13, my - ny * 13, M.memberLabel(b.id), 'mlabel');
    }
    // rótulas (según las barras del modelo dibujado: en un tramo aislado de un informe no se muestran las del modelo completo)
    const own = new Map(model.members.map(b => [b.id, b]));
    for (const n of model.nodes) {
      const frames = M.membersAt(n.id).filter(b => b.type !== 'truss' && own.has(b.id)).map(b => own.get(b.id));
      const [x, y] = toS(n.x, n.y);
      const allRel = frames.length > 0 && frames.every(b => b.rel[b.n1 === n.id ? 0 : 1]);
      if (frames.length >= 2 && allRel && !M.support(n.id)) { s += `<circle class="hinge" cx="${f(x)}" cy="${f(y)}" r="5.5"/>`; continue; }
      for (const b of frames) {
        const end = b.n1 === n.id ? 0 : 1;
        if (!b.rel[end]) continue;
        const g = memberGeom(b), dir = end === 0 ? 1 : -1;
        const hx = x + dir * g.c * 10, hy = y - dir * g.s * 10;
        s += `<circle class="hinge" cx="${f(hx)}" cy="${f(hy)}" r="4.2"/>`;
      }
    }
    // apoyos
    for (const sp of model.supports) {
      const n = M.node(sp.node);
      if (!n) continue;
      const [x, y] = toS(n.x, n.y);
      s += supportGlyph(sp.type, x, y, sp.angle || 0);
    }
    return s;
  }

  function nodesLayer(model, st) {
    let s = '';
    const sel = st.sel || {}, hov = st.hover || {};
    for (const n of model.nodes) {
      const [x, y] = toS(n.x, n.y);
      const bs = M.membersAt(n.id);
      const trussOnly = bs.length > 0 && bs.every(b => b.type === 'truss');
      const isSel = sel.kind === 'node' && sel.id === n.id, isHov = hov.kind === 'node' && hov.id === n.id;
      if (isSel || isHov) s += `<circle class="halo-node${isSel ? ' sel' : ''}" cx="${f(x)}" cy="${f(y)}" r="9"/>`;
      s += `<circle class="node${trussOnly ? ' pinned' : ''}${bs.length ? '' : ' orphan'}" cx="${f(x)}" cy="${f(y)}" r="${trussOnly ? 4 : 3.6}"/>`;
      s += label(x + 11, y - 11, M.nodeLabel(n.id), 'nlabel');
    }
    return s;
  }

  /* ---------- resultados ---------- */
  const KIND = { N: 'force', V: 'force', M: 'moment' };

  /* Barrido: el diagrama se construye barra por barra. Se recorre la estructura desde el nudo de más a la izquierda
     (y más abajo); en cada nudo se sigue de largo y, al terminar una rama, se vuelve al último nudo con barras
     pendientes. A cada barra le toca una fracción del tiempo proporcional a su longitud. */
  const sweepCache = new WeakMap();
  function sweepPlan(res) {
    if (sweepCache.has(res)) return sweepCache.get(res);
    const list = [], at = new Map();
    res.members.forEach(mr => {
      const b = M.member(mr.id);
      if (!b || !M.node(b.n1) || !M.node(b.n2)) return;
      const it = { id: mr.id, n1: b.n1, n2: b.n2, L: Math.max(mr.L, 1e-9) };
      list.push(it);
      [b.n1, b.n2].forEach(n => { if (!at.has(n)) at.set(n, []); at.get(n).push(it); });
    });
    const seen = new Set(), order = [];
    const pickStart = () => {
      let best = null;
      list.forEach(it => {
        if (seen.has(it.id)) return;
        [it.n1, it.n2].forEach(n => { const p = M.node(n); if (!best || p.x < best.p.x - 1e-9 || (Math.abs(p.x - best.p.x) <= 1e-9 && p.y < best.p.y)) best = { n, p }; });
      });
      return best ? best.n : null;
    };
    let start;
    while ((start = pickStart()) != null) {
      const stack = [{ n: start, dir: [1, 0] }];
      while (stack.length) {
        const top = stack[stack.length - 1], here = M.node(top.n);
        let best = null, bs = -Infinity;
        for (const it of at.get(top.n) || []) {
          if (seen.has(it.id)) continue;
          const o = M.node(it.n1 === top.n ? it.n2 : it.n1), dx = o.x - here.x, dy = o.y - here.y, L = Math.hypot(dx, dy) || 1;
          const sc = (dx * top.dir[0] + dy * top.dir[1]) / L; // la barra que sigue más derecho
          if (sc > bs) { bs = sc; best = it; }
        }
        if (!best) { stack.pop(); continue; }
        seen.add(best.id);
        const fwd = best.n1 === top.n, other = fwd ? best.n2 : best.n1, o = M.node(other);
        order.push({ id: best.id, rev: !fwd, L: best.L });
        const dx = o.x - here.x, dy = o.y - here.y, L = Math.hypot(dx, dy) || 1;
        stack.push({ n: other, dir: [dx / L, dy / L] });
      }
    }
    const tot = order.reduce((a, o) => a + o.L, 0) || 1, map = new Map();
    let acc = 0;
    order.forEach(o => { const t0 = acc / tot; acc += o.L; map.set(o.id, { t0, t1: acc / tot, rev: o.rev }); });
    sweepCache.set(res, map);
    return map;
  }

  function diagrams(model, res, st) {
    const key = st.diagram;
    if (!KIND[key] || !res || !res.ok) return '';
    let maxAbs = 0;
    res.members.forEach(mr => mr.samples.forEach(p => { maxAbs = Math.max(maxAbs, Math.abs(p[key])); }));
    st.diagMax = maxAbs;
    if (maxAbs < 1e-9) return '';
    const k = 55 * st.diagScale / maxAbs, sign = (key === 'M' && st.tensionSide) ? -1 : 1;
    const T = st.diagT == null ? 1 : st.diagT, plan = T < 1 ? sweepPlan(res) : null;
    let s = '';
    let labels = '', pens = '';
    for (const mr of res.members) {
      const b = M.member(mr.id);
      if (!b) continue;
      const g = memberGeom(b);
      const nx = -mr.s, ny = mr.c; // +y local en coordenadas del mundo
      // tramo ya construido [lo, hi] durante el barrido
      let lo = 0, hi = mr.L, rev = false;
      if (plan) {
        const w = plan.get(mr.id);
        const p = w ? Math.max(0, Math.min(1, (T - w.t0) / Math.max(w.t1 - w.t0, 1e-9))) : 1;
        if (p <= 0) continue;
        rev = !!(w && w.rev);
        if (rev) lo = mr.L * (1 - p); else hi = mr.L * p;
      }
      const partial = lo > 1e-9 * mr.L || hi < mr.L * (1 - 1e-9);
      const seenX = x => x >= lo - 1e-9 * mr.L && x <= hi + 1e-9 * mr.L;
      if (key === 'N' && mr.truss && Math.abs(mr.ends.Ni - mr.ends.Nj) < 1e-9 * (1 + maxAbs)) {
        // armadura: barra coloreada por tracción (T) o compresión (C)
        const Nv = mr.ends.Ni;
        const t = Math.abs(Nv) < 1e-6 * maxAbs ? 'zero' : Nv > 0 ? 'ten' : 'comp';
        const [x1, y1] = ptAt(g, lo), [x2, y2] = ptAt(g, hi);
        s += `<line class="tN ${t}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke-width="${f(2.2 + 5 * Math.abs(Nv) / maxAbs)}"/>`;
        if (partial) { const [px, py] = rev ? [x1, y1] : [x2, y2]; pens += `<circle class="dg-pen pen-t-${t}" cx="${f(px)}" cy="${f(py)}" r="4"/>`; continue; }
        const txt = t === 'zero' ? '0' : U.show('force', Math.abs(Nv), 2, false) + (t === 'ten' ? ' T' : ' C');
        labels += label((x1 + x2) / 2, (y1 + y2) / 2, txt, 'dtxt tlab ' + t);
        continue;
      }
      const pts = mr.samples.map(p => {
        const [sx, sy] = ptAt(g, p.x), o = sign * p[key] * k;
        return { bx: sx, by: sy, x: sx + nx * o, y: sy - ny * o, v: p[key], xx: p.x };
      });
      let drawn = pts;
      if (partial) {
        // punto del diagrama en la abscisa xc (interpolado entre muestras)
        const cutAt = xc => {
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], c = pts[i + 1];
            if (c.xx > a.xx && xc >= a.xx && xc <= c.xx) {
              const v = a.v + (c.v - a.v) * (xc - a.xx) / (c.xx - a.xx), [sx, sy] = ptAt(g, xc), o = sign * v * k;
              return { bx: sx, by: sy, x: sx + nx * o, y: sy - ny * o, v, xx: xc };
            }
          }
          return null;
        };
        drawn = pts.filter(p => seenX(p.xx));
        const a = cutAt(lo), c = cutAt(hi);
        if (lo > 0 && a && (!drawn.length || drawn[0].xx > lo)) drawn.unshift(a);
        if (hi < mr.L && c && (!drawn.length || drawn[drawn.length - 1].xx < hi)) drawn.push(c);
        if (drawn.length < 2) continue;
        const tip = rev ? drawn[0] : drawn[drawn.length - 1];
        pens += `<line class="dg-front dg-${key}" x1="${f(tip.bx)}" y1="${f(tip.by)}" x2="${f(tip.x)}" y2="${f(tip.y)}"/><circle class="dg-pen pen-${key}" cx="${f(tip.x)}" cy="${f(tip.y)}" r="4"/>`;
      }
      let d = `M${f(drawn[0].bx)},${f(drawn[0].by)}`;
      drawn.forEach(p => { d += `L${f(p.x)},${f(p.y)}`; });
      d += `L${f(drawn[drawn.length - 1].bx)},${f(drawn[drawn.length - 1].by)}Z`;
      s += `<path class="dg dg-${key}" d="${d}"/>`;
      // valores: extremos de la barra y máximos interiores
      const cand = [pts[0], pts[pts.length - 1]];
      let iMax = null, iMin = null;
      pts.forEach(p => {
        if (p.xx < mr.L * 0.03 || p.xx > mr.L * 0.97) return;
        if (!iMax || p.v > iMax.v) iMax = p;
        if (!iMin || p.v < iMin.v) iMin = p;
      });
      const endMax = Math.max(pts[0].v, pts[pts.length - 1].v), endMin = Math.min(pts[0].v, pts[pts.length - 1].v);
      if (iMax && iMax.v > endMax + 0.01 * maxAbs) cand.push(iMax);
      if (iMin && iMin.v < endMin - 0.01 * maxAbs) cand.push(iMin);
      for (const p of cand) {
        if (Math.abs(p.v) < 0.005 * maxAbs) continue;
        if (partial && !seenX(p.xx)) continue; // el valor aparece cuando el barrido pasa por él
        const o = Math.sign(sign * p.v) || 1;
        labels += label(p.x + nx * o * 11, p.y - ny * o * 11, U.show(KIND[key], p.v, 2, false), 'dtxt dtxt-' + key);
      }
    }
    return s + pens + labels;
  }

  function structureSize(model) {
    if (!model.nodes.length) return 1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    model.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    return Math.max(Math.hypot(x1 - x0, y1 - y0), 1e-6);
  }

  /* ---------- deformada animada ---------- */
  /** Rampa de color tipo mapa de calor (azul → verde → rojo), t en [0, 1]. */
  const heat = t => `hsl(${f(240 * (1 - Math.max(0, Math.min(1, t))))},85%,50%)`;
  /** Rampa divergente para N, con los colores del diagrama N: compresión (rojo) ← 0 (gris) → tracción (azul), t en [-1, 1]. */
  const diverge = t => {
    const a = Math.min(1, Math.abs(t));
    return t >= 0 ? `hsl(218,${f(20 + 65 * a)}%,${f(62 - 12 * a)}%)` : `hsl(4,${f(20 + 65 * a)}%,${f(62 - 12 * a)}%)`;
  };
  /** Valor de M o N de la barra en la abscisa x (muestra más cercana). */
  function valAt(mr, key, x) {
    const sm = mr.samples;
    let best = sm[0];
    for (const p of sm) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    return best[key];
  }
  /** Qué colorear en la deformada: 'M', 'N' o 'none' (auto: N si son solo armaduras, M si hay barras rígidas). */
  function colorKey(model, st) {
    if (st.colorBy === 'none' || st.colorBy === 'M' || st.colorBy === 'N') return st.colorBy;
    if (st.colorBy === undefined) return 'none'; // informes: como siempre
    return model.members.length && model.members.every(b => b.type === 'truss') ? 'N' : 'M';
  }
  /** Giros de los extremos de barra que llegan a cada nudo (agrupados: un valor si el nudo es rígido, varios si hay rótula). */
  function nodeRotations(model, res) {
    const out = new Map();
    for (const mr of res.members) {
      if (mr.truss) continue;
      const b = M.member(mr.id);
      if (!b) continue;
      [[b.n1, mr.u[2], b, 0], [b.n2, mr.u[5], b, 1]].forEach(([nid, th, bb, end]) => {
        if (!out.has(nid)) out.set(nid, []);
        out.get(nid).push({ th, b: bb, end });
      });
    }
    return out;
  }
  function dispText(model, v, k) {
    const b = ARM.stiff && ARM.stiff.base(model);
    if (b) return ARM.stiff.text(model, v, k, b, 3);
    return k === 'rot' ? U.trim(v, 6) + ' rad' : U.show('disp', v, 3);
  }

  function deformed(model, res, st) {
    if (st.diagram !== 'def' || !res || !res.ok) return '';
    if (!(res.maxDisp > 1e-15)) { st.defFactor = 0; return ''; }
    const factor = 0.08 * structureSize(model) / res.maxDisp * st.defScale;
    st.defFactor = factor;
    const t = st.animT == null ? 1 : st.animT, k = factor * t;
    const ck = colorKey(model, st);
    let maxC = 0;
    if (ck !== 'none') res.members.forEach(mr => mr.samples.forEach(p => { maxC = Math.max(maxC, Math.abs(p[ck])); }));
    const colored = ck !== 'none' && maxC > 1e-9;
    let s = '';
    const wp = (g, p) => toS(g.a.x + g.c * p.x + k * (p.u * g.c - p.v * g.s), g.a.y + g.s * p.x + k * (p.u * g.s + p.v * g.c));
    for (const mr of res.members) {
      const b = M.member(mr.id);
      if (!b) continue;
      const g = memberGeom(b);
      if (!colored) {
        let d = '';
        mr.defl.forEach((p, i) => { const [sx, sy] = wp(g, p); d += (i ? 'L' : 'M') + f(sx) + ',' + f(sy); });
        s += `<path class="defl" d="${d}"/>`;
        continue;
      }
      // barra coloreada por tramos según M (|M|) o N (signo)
      for (let i = 1; i < mr.defl.length; i++) {
        const p0 = mr.defl[i - 1], p1 = mr.defl[i];
        const v = valAt(mr, ck, (p0.x + p1.x) / 2);
        const col = ck === 'N' ? diverge(v / maxC) : heat(Math.abs(v) / maxC);
        const [x0, y0] = wp(g, p0), [x1, y1] = wp(g, p1);
        s += `<line class="defl-c" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${col}"/>`;
      }
    }
    if (colored) s += legend(ck, maxC);
    if (st.animMarks) s += motionMarks(model, res, st, k);
    return s;
  }

  /** Flechas de desplazamiento y diales de giro en los nudos, con sus valores. */
  function motionMarks(model, res, st, k) {
    let s = '', txt = '';
    let maxD = 0, maxR = 0;
    res.disp.forEach(o => { maxD = Math.max(maxD, Math.hypot(o.dx, o.dy)); });
    const rots = nodeRotations(model, res);
    rots.forEach(list => list.forEach(r => { maxR = Math.max(maxR, Math.abs(r.th)); }));
    for (const n of model.nodes) {
      const o = res.disp.get(n.id);
      if (!o) continue;
      const [x0, y0] = toS(n.x, n.y), [x1, y1] = toS(n.x + k * o.dx, n.y + k * o.dy);
      const d = Math.hypot(o.dx, o.dy);
      const moved = Math.hypot(x1 - x0, y1 - y0);
      if (d > 0.02 * maxD && moved > 7) s += `<g class="a-move">${arrow(x0, y0, x1, y1, 7)}</g>`;
      if (d > 0.02 * maxD && st.animValues !== false) {
        const right = x1 > V.w * 0.62;
        txt += label(x1 + (right ? -44 : 44), y1 - 14, 'δ = ' + dispText(model, d, 'disp'), 'atxt atxt-d');
      }
      // giros
      const list = rots.get(n.id);
      if (!list || !(maxR > 0)) continue;
      const groups = [];
      list.forEach(r => { const gg = groups.find(q => Math.abs(q.th - r.th) <= 1e-6 * maxR); if (gg) gg.items.push(r); else groups.push({ th: r.th, items: [r] }); });
      const dial = (cx, cy, rr, th, lab, lx, ly) => {
        if (Math.abs(th) < 0.02 * maxR) return;
        const a = Math.max(-2.8, Math.min(2.8, k * th)); // giro dibujado = el de la deformada (exagerado igual)
        const P = ang => [cx + rr * Math.cos(ang), cy - rr * Math.sin(ang)];
        const [ax, ay] = P(0), [bx, by] = P(a);
        s += `<circle class="rot-ring" cx="${f(cx)}" cy="${f(cy)}" r="${rr}"/>`;
        if (Math.abs(a) > 0.03) s += `<path class="rot-wedge" d="M${f(cx)},${f(cy)}L${f(ax)},${f(ay)}A${rr},${rr} 0 ${Math.abs(a) > Math.PI ? 1 : 0} ${a > 0 ? 0 : 1} ${f(bx)},${f(by)}Z"/>`;
        s += `<line class="rot-ref" x1="${f(cx)}" y1="${f(cy)}" x2="${f(ax)}" y2="${f(ay)}"/><line class="rot-needle" x1="${f(cx)}" y1="${f(cy)}" x2="${f(bx)}" y2="${f(by)}"/>`;
        if (lab && st.animValues !== false) txt += label(lx, ly, lab, 'atxt atxt-r');
      };
      if (groups.length === 1) dial(x1, y1, 15, groups[0].th, 'θ = ' + dispText(model, groups[0].th, 'rot'), x1, y1 + 27);
      else groups.forEach(gq => gq.items.forEach(r => {
        // rótula: un dial por extremo de barra, a un lado del nudo sobre la barra
        const g = memberGeom(r.b), dir = r.end === 0 ? 1 : -1;
        const cx = x1 + dir * g.c * 24, cy = y1 - dir * g.s * 24;
        dial(cx, cy, 9, r.th, 'θ = ' + dispText(model, r.th, 'rot'), cx + dir * g.c * 8, cy - dir * g.s * 8 + 20);
      }));
    }
    return s + txt;
  }

  /** Leyenda de colores de la deformada. */
  function legend(ck, maxC) {
    const w = 150, h = 9, x = V.w - w - 24, y = 70, id = 'lg' + ck; // arriba a la derecha, bajo las coordenadas
    const stops = ck === 'N' ? [-1, -0.5, 0, 0.5, 1].map(v => [(v + 1) / 2, diverge(v)]) : [0, 0.25, 0.5, 0.75, 1].map(v => [v, heat(v)]);
    let s = `<defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`;
    s += `<g class="legend"><rect class="lg-bg" x="${x - 8}" y="${y - 22}" width="${w + 16}" height="${h + 44}" rx="8"/>`;
    s += `<text class="lg-t" x="${x}" y="${y - 8}">${ck === 'N' ? 'Fuerza axial N' : 'Momento |M|'}</text>`;
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="url(#${id})"/>`;
    const kind = ck === 'N' ? 'force' : 'moment';
    if (ck === 'N') s += text(x, y + h + 13, 'C ' + U.showTrim(kind, maxC, 2), 'lg-v', 'start') + text(x + w, y + h + 13, 'T ' + U.showTrim(kind, maxC, 2), 'lg-v', 'end');
    else s += text(x, y + h + 13, '0', 'lg-v', 'start') + text(x + w, y + h + 13, U.showTrim(kind, maxC, 2), 'lg-v', 'end');
    return s + '</g>';
  }

  function reactions(model, res, st) {
    if (!st.showReactions || !res || !res.ok) return '';
    let s = '<g class="g-react">';
    let maxR = 0;
    res.reactions.forEach(r => { maxR = Math.max(maxR, Math.abs(r.Rx), Math.abs(r.Ry)); });
    const tol = Math.max(1e-9, maxR * 1e-9);
    for (const r of res.reactions) {
      const n = M.node(r.node);
      if (!n) continue;
      const [x, y] = toS(n.x, n.y);
      const len = 42;
      if (Math.abs(r.Ry) > tol) {
        const y0 = y + 28;
        s += r.Ry > 0 ? arrow(x, y0 + len, x, y0) : arrow(x, y0, x, y0 + len);
        s += label(x + 4, y0 + len + 11, U.show('force', Math.abs(r.Ry), 2), 'rtxt');
      }
      if (Math.abs(r.Rx) > tol) {
        const yy = y + 28;
        s += r.Rx > 0 ? arrow(x - 18 - len, yy, x - 18, yy) : arrow(x + 18 + len, yy, x + 18, yy);
        s += label(r.Rx > 0 ? x - 18 - len - 4 : x + 18 + len + 4, yy - 11, U.show('force', Math.abs(r.Rx), 2), 'rtxt');
      }
      if (r.hasM && Math.abs(r.M) > tol) {
        s += arc(x, y, 24, r.M > 0);
        s += label(x - 34, y - 26, U.show('moment', Math.abs(r.M), 2), 'rtxt');
      }
    }
    return s + '</g>';
  }

  function probe(model, res, st) {
    if (!st.probe || !res || !res.ok) return '';
    const b = M.member(st.probe.mid);
    if (!b) return '';
    const g = memberGeom(b);
    const [x, y] = ptAt(g, st.probe.x);
    return `<circle class="probe" cx="${f(x)}" cy="${f(y)}" r="5"/>`;
  }

  function previews(model, st) {
    let s = '';
    if ((st.tool === 'member' || st.tool === 'truss') && st.cursor) {
      const [cx, cy] = toS(st.cursor.x, st.cursor.y);
      if (st.pending) {
        const [px, py] = toS(st.pending.x, st.pending.y);
        s += `<line class="rubber" x1="${f(px)}" y1="${f(py)}" x2="${f(cx)}" y2="${f(cy)}"/>`;
        const L = Math.hypot(st.cursor.x - st.pending.x, st.cursor.y - st.pending.y);
        if (L > 1e-9) s += label((px + cx) / 2, (py + cy) / 2 - 14, U.showTrim('length', L, 3), 'len');
        s += `<circle class="snap" cx="${f(px)}" cy="${f(py)}" r="4"/>`;
      }
      s += `<circle class="snap" cx="${f(cx)}" cy="${f(cy)}" r="5"/>`;
    }
    if (st.tool === 'support' && st.hover && st.hover.kind === 'node') {
      const n = M.node(st.hover.id);
      if (n) { const [x, y] = toS(n.x, n.y); s += supportGlyph(st.supportType, x, y, M.defaultSupportAngle(n.id, st.supportType), 'ghost'); }
    }
    return s;
  }

  /** Dibuja todo el lienzo. */
  function draw(svg, model, res, st) {
    V.w = svg.clientWidth || 800; V.h = svg.clientHeight || 600;
    // método animado: el reproductor compone la figura de cada paso
    if (st.player) { st.dims = []; svg.innerHTML = grid(model) + st.player.frame(); return; }
    const showRes = res && res.ok && st.diagram !== 'none';
    const dimLoads = showRes && st.diagram !== 'def';
    st.faded = showRes;
    st.dims = []; // posiciones de las cotas en pantalla, para poder arrastrarlas
    const parts = [
      grid(model),
      showRes ? diagrams(model, res, st) : '',
      structure(model, st),
      showRes ? deformed(model, res, st) : '',
      memberLoads(model, dimLoads),
      nodalLoads(model, dimLoads),
      reactions(model, res, st),
      nodesLayer(model, st),
      probe(model, res, st),
      previews(model, st),
    ];
    svg.innerHTML = parts.join('');
  }

  function fit(model, svg) {
    V.w = svg.clientWidth || 800; V.h = svg.clientHeight || 600;
    if (!model.nodes.length) { V.s = 60; V.ox = 90; V.oy = V.h - 120; return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    model.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const bw = Math.max(x1 - x0, 1), bh = Math.max(y1 - y0, 1);
    const padX = Math.min(200, V.w * 0.28), padY = Math.min(240, V.h * 0.32);
    V.s = Math.min((V.w - padX) / bw, (V.h - padY) / bh);
    V.s = Math.max(4, Math.min(V.s, 400));
    V.ox = V.w / 2 - (x0 + x1) / 2 * V.s;
    V.oy = V.h / 2 + (y0 + y1) / 2 * V.s + 10;
  }

  /** Marcas sobre la figura: {x, y, text, du:[dx,dy] (desplazamiento SI, se escala como la deformada),
      line:[x1,y1,x2,y2] (barra cortada, a trazos), ox, oy (desplazamiento del texto en px)}. */
  function notes(list, st) {
    let s = '';
    const fct = st.defFactor || 0;
    list.forEach(n => {
      if (n.line) {
        const [a1, b1] = toS(n.line[0], n.line[1]), [a2, b2] = toS(n.line[2], n.line[3]);
        s += `<line class="ncut" x1="${f(a1)}" y1="${f(b1)}" x2="${f(a2)}" y2="${f(b2)}"/>`;
      }
      const du = n.du || [0, 0];
      const [x0, y0] = toS(n.x, n.y), [x1, y1] = toS(n.x + fct * du[0], n.y + fct * du[1]);
      const moved = Math.hypot(x1 - x0, y1 - y0) > 3;
      if (moved) s += `<line class="nmove" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}"/><circle class="ndot" cx="${f(x1)}" cy="${f(y1)}" r="3"/>`;
      else s += `<circle class="ndot" cx="${f(x0)}" cy="${f(y0)}" r="3"/>`;
      const bx = moved ? (x0 + x1) / 2 : x0, by = moved ? (y0 + y1) / 2 : y0;
      const right = bx > V.w * 0.6, anchor = right ? 'end' : 'start';
      const tx = f(bx + (n.ox != null ? n.ox : right ? -10 : 10)), ty = f(by + (n.oy != null ? n.oy : -14));
      s += `<text x="${tx}" y="${ty}" text-anchor="${anchor}" dominant-baseline="middle" class="halo ntxt">${n.text}</text><text x="${tx}" y="${ty}" text-anchor="${anchor}" dominant-baseline="middle" class="ntxt">${n.text}</text>`;
    });
    return s;
  }

  /** Imagen SVG independiente de la estructura (para informes). */
  function snapshot(model, res, opts = {}) {
    const W = opts.w || 680, H = opts.h || 300;
    const save = Object.assign({}, V);
    V.w = W; V.h = H;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    model.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    if (!isFinite(x0)) { x0 = 0; x1 = 1; y0 = 0; y1 = 1; }
    const bw = Math.max(x1 - x0, 1e-6), bh = Math.max(y1 - y0, 1e-6);
    V.s = Math.min((W - 170) / bw, (H - 150) / bh);
    if (!isFinite(V.s) || V.s <= 0) V.s = 50;
    V.ox = W / 2 - (x0 + x1) / 2 * V.s;
    V.oy = H / 2 + (y0 + y1) / 2 * V.s;
    const st = { sel: null, hover: null, tool: 'select', diagram: opts.diagram || 'none', showReactions: !!opts.reactions, diagScale: 0.9, defScale: 1, tensionSide: false };
    const showRes = res && res.ok && st.diagram !== 'none';
    st.faded = showRes;
    const vshow = model.view.showLengths;
    // cotas parciales (posición de las cargas): junto a la barra; la cota total se aleja para dejarles espacio
    const restore = [];
    const chain = opts.chain && opts.chain.at && opts.chain.at.length ? chainDim(model, opts.chain, restore) : '';
    const parts = [
      showRes ? diagrams(model, res, st) : '',
      structure(model, st),
      chain,
      showRes ? deformed(model, res, st) : '',
      opts.loads === false ? '' : memberLoads(model, showRes && st.diagram !== 'def'),
      opts.loads === false ? '' : nodalLoads(model, showRes && st.diagram !== 'def'),
      reactions(model, res, st),
      nodesLayer(model, st),
      opts.notes ? notes(opts.notes, st) : '',
    ];
    model.view.showLengths = vshow;
    restore.forEach(([b, d]) => { if (d === undefined) delete b.dim; else b.dim = d; });
    Object.assign(V, save);
    return `<svg class="fig" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img">${parts.join('')}</svg>`;
  }
  /** Cadena de cotas entre los extremos a y b (coordenadas del modelo) con cortes en las abscisas ch.at (medidas desde a).
      Se dibuja del mismo lado que la cota total de la barra, a 40 px; la cota total pasa a 72 px. */
  function chainDim(model, ch, restore) {
    const [x1, y1] = toS(ch.a[0], ch.a[1]), [x2, y2] = toS(ch.b[0], ch.b[1]);
    const Lw = Math.hypot(ch.b[0] - ch.a[0], ch.b[1] - ch.a[1]), Ls = Math.hypot(x2 - x1, y2 - y1);
    if (!(Lw > 0) || !(Ls > 0)) return '';
    let nx = -(y2 - y1) / Ls, ny = (x2 - x1) / Ls;
    if (ny < 0 || (Math.abs(ny) < 1e-9 && nx < 0)) { nx = -nx; ny = -ny; }
    const cuts = [0].concat(ch.at.filter(x => x > 1e-6 * Lw && x < Lw * (1 - 1e-6)).sort((p, q) => p - q), [Lw])
      .filter((x, i, arr) => i === 0 || x - arr[i - 1] > 1e-6 * Lw);
    if (cuts.length < 3) return ''; // solo los extremos: basta la cota total
    const b0 = model.members[0];
    const sg = b0 ? Math.sign(dimOffset(model, b0, memberGeom(b0), nx, ny)) || 1 : 1;
    model.members.forEach(b => { restore.push([b, b.dim]); b.dim = sg * 72; });
    const o = sg * 40, tx = (x2 - x1) / Ls, ty = (y2 - y1) / Ls, k = 7;
    const P = x => [x1 + (x2 - x1) * x / Lw, y1 + (y2 - y1) * x / Lw];
    const tick = (x, y) => `<line class="dim-t" x1="${f(x - (tx + nx) * k / 2)}" y1="${f(y - (ty + ny) * k / 2)}" x2="${f(x + (tx + nx) * k / 2)}" y2="${f(y + (ty + ny) * k / 2)}"/>`;
    let s = '<g class="dim">', labels = '';
    const [ax, ay] = P(0), [bx, by] = P(Lw);
    s += `<line class="dim-l" x1="${f(ax + nx * o)}" y1="${f(ay + ny * o)}" x2="${f(bx + nx * o)}" y2="${f(by + ny * o)}"/>`;
    cuts.forEach((x, i) => {
      const [px, py] = P(x);
      if (i > 0 && i < cuts.length - 1) s += `<line class="dim-e" x1="${f(px + nx * sg * 5)}" y1="${f(py + ny * sg * 5)}" x2="${f(px + nx * (o + sg * 5))}" y2="${f(py + ny * (o + sg * 5))}"/>`;
      s += tick(px + nx * o, py + ny * o);
      if (i > 0) {
        const xm = (cuts[i - 1] + x) / 2, [mx, my] = P(xm), segPx = (x - cuts[i - 1]) * Ls / Lw;
        const lift = segPx < 34 ? sg * 12 : 0; // tramo corto: el número va un poco más afuera
        labels += label(mx + nx * (o + lift), my + ny * (o + lift), U.showTrim('length', x - cuts[i - 1], 3), 'len');
      }
    });
    return s + '</g>' + labels;
  }

  ARM.render = { V, toS, toW, draw, fit, memberGeom, structureSize, supportGlyph, snapshot, heat, diverge, colorKey, valAt, nodeRotations, dispText,
    // piezas para componer figuras (reproductor de métodos)
    parts: { f, arrow, arc, label, text, ptAt, structure, diagrams, deformed, memberLoads, nodalLoads, reactions, nodesLayer } };
})(window.ARM = window.ARM || {});
