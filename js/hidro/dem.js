/* FEYStruc — modo Hidrología: delimitación automática de cuencas desde curvas de nivel.
   1) Modelo de elevación en malla: las curvas se rasterizan y las celdas sin dato se llenan con el valor más cercano y
      luego se suavizan (Laplace). 2) Se rellenan las depresiones (inundación por prioridad). 3) Dirección de flujo D8 y
      área acumulada. 4) Desde el punto de salida (ajustado a la celda de mayor acumulación cercana) se toman las celdas
      que drenan hacia él: su contorno es la divisoria. 5) Red de drenaje con un umbral de área, orden de Strahler y
      cauce principal (camino de mayor acumulación hasta la divisoria). */
(function (ARM) {
  'use strict';
  const NB = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

  function heapPush(h, v, k) { h.push([v, k]); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
  function heapPop(h) { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; }

  /** malla de elevaciones a partir de las curvas de nivel { lines: [{z, pts}], bbox } */
  function build(cn, maxN = 220) {
    const b = cn.bbox, w = b.x1 - b.x0, hh = b.y1 - b.y0, cell = Math.max(w, hh) / maxN;
    const nx = Math.ceil(w / cell) + 1, ny = Math.ceil(hh / cell) + 1, n = nx * ny;
    const sum = new Float64Array(n), cnt = new Uint16Array(n);
    cn.lines.forEach(l => {
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const a = l.pts[i], c = l.pts[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]), st = Math.max(1, Math.ceil(L / (cell * 0.5)));
        for (let k = 0; k <= st; k++) {
          const x = a[0] + (c[0] - a[0]) * k / st, y = a[1] + (c[1] - a[1]) * k / st, ix = Math.round((x - b.x0) / cell), iy = Math.round((y - b.y0) / cell);
          if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) continue;
          const id = iy * nx + ix; sum[id] += l.z; cnt[id]++;
        }
      }
    });
    const z = new Float64Array(n), known = new Uint8Array(n), q = [];
    for (let i = 0; i < n; i++) if (cnt[i]) { z[i] = sum[i] / cnt[i]; known[i] = 1; q.push(i); }
    // valor más cercano (BFS desde las celdas con dato)
    const seen = known.slice();
    for (let h = 0; h < q.length; h++) {
      const id = q[h], x = id % nx, y = (id / nx) | 0;
      for (const [dx, dy] of NB) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (!seen[j]) { seen[j] = 1; z[j] = z[id]; q.push(j); } }
    }
    // suavizado de Laplace solo en las celdas sin dato
    for (let it = 0; it < 250; it++) {
      for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const id = y * nx + x; if (!known[id]) z[id] = (z[id - 1] + z[id + 1] + z[id - nx] + z[id + nx]) / 4; }
    }
    return { nx, ny, cell, x0: b.x0, y0: b.y0, z };
  }
  /** relleno de depresiones, direcciones D8 y acumulación */
  function hydro(G) {
    const { nx, ny, z } = G, n = nx * ny, fz = new Float64Array(z), done = new Uint8Array(n), h = [], eps = 1e-4;
    for (let x = 0; x < nx; x++) { [0, ny - 1].forEach(y => { const id = y * nx + x; if (!done[id]) { done[id] = 1; heapPush(h, fz[id], id); } }); }
    for (let y = 0; y < ny; y++) { [0, nx - 1].forEach(x => { const id = y * nx + x; if (!done[id]) { done[id] = 1; heapPush(h, fz[id], id); } }); }
    const order = [];
    while (h.length) {
      const [, id] = heapPop(h); order.push(id);
      const x = id % nx, y = (id / nx) | 0;
      for (const [dx, dy] of NB) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (done[j]) continue; done[j] = 1; if (fz[j] <= fz[id]) fz[j] = fz[id] + eps; heapPush(h, fz[j], j); }
    }
    const dir = new Int32Array(n).fill(-1);
    for (let id = 0; id < n; id++) {
      const x = id % nx, y = (id / nx) | 0; let best = 0, bj = -1;
      for (const [dx, dy] of NB) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X, s = (fz[id] - fz[j]) / Math.hypot(dx, dy); if (s > best) { best = s; bj = j; } }
      dir[id] = bj;
    }
    const acc = new Float64Array(n).fill(1);
    for (let k = order.length - 1; k >= 0; k--) { const id = order[k]; if (dir[id] >= 0) acc[dir[id]] += acc[id]; }
    Object.assign(G, { fz, dir, acc, order });
    return G;
  }
  /** contorno de una máscara 0/1 (cuadrados de marcha) → polígono mayor en coordenadas del mundo */
  function outline(G, mask) {
    const { nx, ny, cell, x0, y0 } = G, segs = [], v = (x, y) => (x < 0 || y < 0 || x >= nx || y >= ny ? 0 : mask[y * nx + x]);
    for (let y = -1; y < ny; y++) for (let x = -1; x < nx; x++) {
      const c = [[x, y, v(x, y)], [x + 1, y, v(x + 1, y)], [x + 1, y + 1, v(x + 1, y + 1)], [x, y + 1, v(x, y + 1)]], pts = [];
      for (let e = 0; e < 4; e++) { const a = c[e], bb = c[(e + 1) % 4]; if (a[2] !== bb[2]) pts.push([(a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2]); }
      if (pts.length === 2) segs.push(pts); else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
    }
    const key = p => p[0] * 2 + ',' + p[1] * 2, ends = new Map();
    segs.forEach((s, k) => [0, 1].forEach(e => { const kk = key(s[e]); if (!ends.has(kk)) ends.set(kk, []); ends.get(kk).push(k); }));
    const used = new Array(segs.length).fill(false), loops = [];
    segs.forEach((s, k) => {
      if (used[k]) return; used[k] = true;
      const line = [s[0], s[1]];
      for (;;) { const p = line[line.length - 1], nxt = (ends.get(key(p)) || []).find(q => !used[q]); if (nxt == null) break; used[nxt] = true; const t = segs[nxt]; line.push(key(t[0]) === key(p) ? t[1] : t[0]); }
      loops.push(line);
    });
    const big = loops.reduce((a, l) => (l.length > a.length ? l : a), []);
    // simplifica: quita puntos alineados
    const out = [];
    big.forEach((p, i) => { const a = big[(i - 1 + big.length) % big.length], c = big[(i + 1) % big.length]; if ((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0]) !== 0) out.push([x0 + p[0] * cell, y0 + p[1] * cell]); });
    if (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-9) out.pop();
    return out;
  }
  /** delimita la cuenca que drena hacia el punto (x, y); thr = área mínima para formar cauce (m²) */
  function delineate(G, x, y, thr) {
    const { nx, ny, cell, x0, y0, dir, acc } = G, n = nx * ny;
    let ix = Math.round((x - x0) / cell), iy = Math.round((y - y0) / cell);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return null;
    // ajuste a la celda de mayor acumulación en un radio de 5 celdas
    let best = iy * nx + ix;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const X = ix + dx, Y = iy + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny || dx * dx + dy * dy > 25) continue; const j = Y * nx + X; if (acc[j] > acc[best]) best = j; }
    const out = best, mask = new Uint8Array(n), q = [out];
    mask[out] = 1;
    for (let h = 0; h < q.length; h++) {
      const id = q[h], cx = id % nx, cy = (id / nx) | 0;
      for (const [dx, dy] of NB) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (!mask[j] && dir[j] === id) { mask[j] = 1; q.push(j); } }
    }
    const cellA = cell * cell, cnt = q.length;
    if (cnt < 4) return null;
    const P = id => [x0 + (id % nx) * cell, y0 + ((id / nx) | 0) * cell];
    // red de drenaje y orden de Strahler (de aguas arriba hacia abajo: orden inverso de q)
    const tcell = Math.max(2, thr / cellA), st = new Uint8Array(n), ord = new Uint8Array(n);
    q.forEach(id => { if (acc[id] >= tcell) st[id] = 1; });
    const ups = id => { const cx = id % nx, cy = (id / nx) | 0, r = []; for (const [dx, dy] of NB) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (st[j] && dir[j] === id) r.push(j); } return r; };
    for (let k = q.length - 1; k >= 0; k--) {
      const id = q[k]; if (!st[id]) continue;
      const u = ups(id);
      if (!u.length) ord[id] = 1;
      else { const mx = Math.max(...u.map(j => ord[j])), c = u.filter(j => ord[j] === mx).length; ord[id] = c >= 2 ? mx + 1 : mx; }
    }
    // tramos: desde cada cabecera o salida de confluencia hasta la siguiente confluencia o la salida
    const starts = q.filter(id => st[id] && (ups(id).length !== 1 || ord[ups(id)[0]] !== ord[id]));
    const rivers = [], N = {}, Lo = {};
    starts.forEach(s => {
      const pts = [P(s)]; let c = s, len = 0;
      for (;;) {
        const d = dir[c];
        if (d < 0 || !mask[d] || c === out) break;
        const p0 = P(c), p1 = P(d); len += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); pts.push(p1);
        if (ord[d] !== ord[s] || ups(d).length >= 2) break;
        c = d;
      }
      if (pts.length > 1) rivers.push({ pts, order: ord[s], len });
      // un río de orden i empieza en una cabecera o donde se unen dos de orden i − 1 (no donde le llega uno menor)
      const o = ord[s], u = ups(s), isNew = !u.length || Math.max(...u.map(j => ord[j])) < o;
      if (isNew) N[o] = (N[o] || 0) + 1;
      Lo[o] = (Lo[o] || 0) + len;
    });
    // cauce principal: desde la salida, aguas arriba por la celda de mayor acumulación hasta la divisoria
    const main = [P(out)]; let c = out;
    for (;;) {
      const cx = c % nx, cy = (c / nx) | 0; let bj = -1;
      for (const [dx, dy] of NB) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (mask[j] && dir[j] === c && (bj < 0 || acc[j] > acc[bj])) bj = j; }
      if (bj < 0) break;
      main.push(P(bj)); c = bj;
    }
    main.reverse(); // de aguas arriba hacia la salida
    let zmax = -Infinity, zsum = 0;
    q.forEach(id => { zmax = Math.max(zmax, G.z[id]); zsum += G.z[id]; });
    const hyps = Array.from(q, id => G.z[id]).sort((a, b) => b - a);
    return { outlet: P(out), basin: outline(G, mask), rivers, main, A: cnt * cellA, zOut: G.z[out], zmax, zmean: zsum / cnt, N, Lo, hyps, maxOrder: ord[out] || Math.max(0, ...Object.keys(N).map(Number)) };
  }
  /** cota en un punto del modelo (bilineal) */
  function zAt(G, x, y) {
    const fx = (x - G.x0) / G.cell, fy = (y - G.y0) / G.cell, ix = Math.floor(fx), iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= G.nx - 1 || iy >= G.ny - 1) return null;
    const tx = fx - ix, ty = fy - iy, Z = (i, j) => G.z[j * G.nx + i];
    return Z(ix, iy) * (1 - tx) * (1 - ty) + Z(ix + 1, iy) * tx * (1 - ty) + Z(ix, iy + 1) * (1 - tx) * ty + Z(ix + 1, iy + 1) * tx * ty;
  }
  ARM.hidroDEM = { build, hydro, delineate, zAt };
})(window.ARM = window.ARM || {});
