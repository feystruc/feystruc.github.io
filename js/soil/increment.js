/* FEYStruc — modo Suelos: incremento de esfuerzo vertical (Boussinesq) y bulbos de presión.
   Cargas: puntual Q (kN), lineales q (kN/m), área rectangular y área circular con q0 (kPa).
   Coordenadas: x horizontal desde la carga (o desde el centro del área), z profundidad desde el nivel de aplicación. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil, F = ARM.fmt;
  const PI = Math.PI;

  /* ================= datos ================= */
  const emptyProf = () => ({ x: 0, y: 0, z1: null, z2: null, dz: null });
  function defaults() {
    return {
      mode: 'point',
      point: { Q: null, pts: [], iso: null, prof: emptyProf() },
      line: { loads: [{ x: 0, q: null }], pts: [], iso: null, prof: emptyProf() },
      rect: { B: null, L: null, q0: null, P: null, pts: [], iso: null, prof: emptyProf(), avg: { on: false, x: 0, y: 0, z1: null, z2: null } },
      circ: { D: null, q0: null, P: null, pts: [], iso: null, prof: emptyProf(), avg: { on: false, x: 0, y: 0, z1: null, z2: null } },
    };
  }
  const EXAMPLES = [
    { name: 'Carga puntual de 600 kN: Δσ bajo la carga de 1 a 7 m y bulbo de 60 kPa', mode: 'point',
      data: { Q: 600, pts: [], iso: 60, prof: { x: 0, y: 0, z1: 1, z2: 7, dz: 1 } } },
    { name: 'Dos muros paralelos (95 y 65 kN/m) separados 4 m', mode: 'line',
      data: { loads: [{ x: 0, q: 95 }, { x: 4, q: 65 }], pts: [{ x: 1.5, z: 3.5 }, { x: 2, z: 5 }], iso: null, prof: { x: 1.5, y: 0, z1: 0.5, z2: 8, dz: 0.5 } } },
    { name: 'Carga lineal de 150 kN/m: bulbo de 12 kPa', mode: 'line',
      data: { loads: [{ x: 0, q: 150 }], pts: [{ x: 1, z: 2 }, { x: 2, z: 3 }, { x: 3, z: 4 }], iso: 12, prof: emptyProf() } },
    { name: 'Zapata cuadrada 1.5 × 1.5 m con 450 kN: incremento promedio en un estrato de 1 a 3 m', mode: 'rect',
      data: { B: 1.5, L: 1.5, q0: null, P: 450, pts: [], iso: null, prof: { x: 0, y: 0, z1: 0.25, z2: 6, dz: 0.25 }, avg: { on: true, x: 0, y: 0, z1: 1, z2: 3 } } },
    { name: 'Área de 3 × 3 m con 100 kPa: promedio bajo el centro entre 3 y 5 m', mode: 'rect',
      data: { B: 3, L: 3, q0: 100, P: null, pts: [{ x: 0, y: 0, z: 4 }, { x: 1.5, y: 1.5, z: 4 }], iso: null, prof: emptyProf(), avg: { on: true, x: 0, y: 0, z1: 3, z2: 5 } } },
    { name: 'Área circular de 3 m de diámetro con 150 kPa', mode: 'circ',
      data: { D: 3, q0: 150, P: null, pts: [{ x: 0, z: 1.5 }, { x: 1.5, z: 1.5 }], iso: null, prof: { x: 0, y: 0, z1: 0.25, z2: 7.5, dz: 0.25 }, avg: { on: false, x: 0, y: 0, z1: null, z2: null } } },
  ];
  function model() {
    if (!S.model.inc) S.model.inc = defaults();
    const d = defaults(), m = S.model.inc;
    Object.keys(d).forEach(k => { if (m[k] == null) m[k] = d[k]; });
    return m;
  }

  /* ================= fórmulas ================= */
  const pointD = (Q, r, z) => 3 * Q * z * z * z / (2 * PI * Math.pow(r * r + z * z, 2.5));
  const lineD = (q, x, z) => 2 * q * z * z * z / (PI * Math.pow(x * x + z * z, 2));
  /** factor de influencia bajo la esquina de un rectángulo (ec. de Newmark), m = B/z, n = L/z */
  function Icorner(m, n) {
    if (m <= 0 || n <= 0) return 0;
    const m2 = m * m, n2 = n * n, s = Math.sqrt(m2 + n2 + 1), den = m2 + n2 + 1 - m2 * n2;
    let at = Math.atan(2 * m * n * s / den);
    if (den < 0) at += PI;
    else if (den === 0) at = PI / 2;
    return (1 / (4 * PI)) * ((2 * m * n * s / (m2 + n2 + m2 * n2 + 1)) * ((m2 + n2 + 2) / (m2 + n2 + 1)) + at);
  }
  /** rectángulo B (en x) × L (en y) centrado en el origen; punto (x, y, z): 4 rectángulos con esquina en el punto */
  function rectParts(B, L, x, y, z) {
    const ax = [B / 2 - x, B / 2 + x], by = [L / 2 - y, L / 2 + y], parts = [];
    for (const a of ax) for (const b of by) {
      const sg = Math.sign(a) * Math.sign(b);
      const A = Math.abs(a), Bb = Math.abs(b);
      parts.push({ a: A, b: Bb, sg, m: A / z, n: Bb / z, I: Icorner(A / z, Bb / z) });
    }
    return parts;
  }
  const rectD = (q0, B, L, x, y, z) => q0 * rectParts(B, L, x, y, z).reduce((s, p) => s + p.sg * p.I, 0);
  function Ic(B, L, z) {
    const m1 = L / B, n1 = z / (B / 2), r = 1 + m1 * m1 + n1 * n1;
    return (2 / PI) * ((m1 * n1 / Math.sqrt(r)) * ((1 + m1 * m1 + 2 * n1 * n1) / ((1 + n1 * n1) * (m1 * m1 + n1 * n1))) + Math.asin(m1 / (Math.sqrt(m1 * m1 + n1 * n1) * Math.sqrt(1 + n1 * n1))));
  }
  const twoOne = (q0, B, L, z) => q0 * B * L / ((B + z) * (L + z));
  const circAxis = (q0, D, z) => q0 * (1 - 1 / Math.pow(1 + Math.pow(D / (2 * z), 2), 1.5));
  // Gauss-Legendre de 8 puntos en [-1, 1]
  const GX = [-0.9602898564975363, -0.7966664774136267, -0.5255324099163290, -0.1834346424956498, 0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363];
  const GW = [0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.3626837833783620, 0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
  /** área circular de diámetro D, punto a distancia r del centro: integración numérica de Boussinesq */
  function circD(q0, D, r, z, fine) {
    if (Math.abs(r) < 1e-9) return circAxis(q0, D, z);
    const R = D / 2, nr = fine ? 8 : 3, nt = fine ? 8 : 4;
    let sum = 0;
    for (let i = 0; i < nr; i++) {
      const a = R * i / nr, b = R * (i + 1) / nr;
      for (let gi = 0; gi < 8; gi++) {
        const rho = (a + b) / 2 + (b - a) / 2 * GX[gi], wr = (b - a) / 2 * GW[gi];
        let inner = 0;
        for (let j = 0; j < nt; j++) {
          const c = PI * j / nt, d = PI * (j + 1) / nt;
          for (let gj = 0; gj < 8; gj++) {
            const th = (c + d) / 2 + (d - c) / 2 * GX[gj], wt = (d - c) / 2 * GW[gj];
            const s2 = rho * rho + r * r - 2 * rho * r * Math.cos(th) + z * z;
            inner += wt / Math.pow(s2, 2.5);
          }
        }
        sum += wr * rho * 2 * inner;
      }
    }
    return 3 * q0 * z * z * z / (2 * PI) * sum;
  }

  /* ================= análisis ================= */
  const ok = v => v != null && isFinite(v);
  /** Δσ(x, y, z) para el modo activo; devuelve null si faltan datos */
  function prepare(m) {
    const d = m[m.mode], out = { errors: [], mode: m.mode, d };
    const miss = msg => { out.errors.push(msg); out.incomplete = true; };
    if (m.mode === 'point') {
      if (!(d.Q > 0)) miss('Indica la carga puntual Q.');
      out.f = (x, y, z) => pointD(d.Q, Math.hypot(x, y), z);
      out.xc = 0;
    } else if (m.mode === 'line') {
      out.loads = d.loads.filter(l => ok(l.x) && l.q > 0);
      if (!out.loads.length) miss('Indica la carga lineal q y su posición x.');
      out.f = (x, y, z) => out.loads.reduce((s, l) => s + lineD(l.q, x - l.x, z), 0);
      out.xc = out.loads.length ? out.loads.reduce((s, l) => s + l.x, 0) / out.loads.length : 0;
    } else {
      const area = m.mode === 'rect' ? (d.B > 0 && d.L > 0 ? d.B * d.L : null) : (d.D > 0 ? PI * d.D * d.D / 4 : null);
      if (m.mode === 'rect' && !(d.B > 0 && d.L > 0)) miss('Indica las dimensiones B y L del área cargada.');
      if (m.mode === 'circ' && !(d.D > 0)) miss('Indica el diámetro D del área cargada.');
      if (d.P > 0 && area) { out.q0 = d.P / area; out.fromP = true; }
      else if (d.q0 > 0) out.q0 = d.q0;
      else miss('Indica la presión q0 sobre el área (o la carga total P).');
      out.area = area;
      out.f = m.mode === 'rect' ? (x, y, z) => rectD(out.q0, d.B, d.L, x, y, z) : (x, y, z, fine) => circD(out.q0, d.D, Math.hypot(x, y), z, fine);
      out.xc = 0;
    }
    if (out.errors.length) return out;
    // puntos
    out.pts = d.pts.map((p, i) => ({ i, x: p.x || 0, y: p.y || 0, z: p.z })).filter(p => p.z > 0).map(p => Object.assign(p, { ds: out.f(p.x, p.y, p.z, true) }));
    // perfil vertical
    const pr = d.prof;
    if (pr && pr.z2 > 0 && pr.dz > 0) {
      const z1 = pr.z1 > 0 ? pr.z1 : pr.dz, rows = [];
      for (let z = z1, k = 0; z <= pr.z2 + 1e-9 && k < 400; z = z1 + (++k) * pr.dz) rows.push({ z, ds: out.f(pr.x || 0, pr.y || 0, z, true) });
      out.prof = { x: pr.x || 0, y: pr.y || 0, rows };
    }
    // promedio en un estrato
    if (d.avg && d.avg.on && d.avg.z2 > d.avg.z1 && d.avg.z1 >= 0) {
      const a = d.avg, x = a.x || 0, y = a.y || 0, zt = Math.max(a.z1, 1e-6), zb = a.z2, zm = (zt + zb) / 2;
      const top = out.f(x, y, zt, true), mid = out.f(x, y, zm, true), bot = out.f(x, y, zb, true);
      const N = 60, hh = (zb - zt) / N;
      let s = 0;
      for (let k = 0; k <= N; k++) s += (k === 0 || k === N ? 1 : k % 2 ? 4 : 2) * out.f(x, y, zt + k * hh, true);
      out.avg = { x, y, z1: a.z1, z2: zb, zt, zm, top, mid, bot, simpson: (top + 4 * mid + bot) / 6, exact: s * hh / 3 / (zb - zt) };
      if (m.mode === 'rect') {
        // factor de Griffiths de cada rectángulo parcial: Ia(H) = (1/H)∫0^H I dz
        const Ia = (aa, bb, Hd) => { if (!(Hd > 0)) return 0; const N = 2000; let t = 0; for (let k = 0; k < N; k++) { const z = (k + 0.5) * Hd / N; t += Icorner(aa / z, bb / z); } return t / N; };
        out.avg.parts = rectParts(d.B, d.L, x, y, 1).map(p => ({ a: p.a, b: p.b, sg: p.sg, I1: Ia(p.a, p.b, a.z1), I2: Ia(p.a, p.b, zb) }));
      }
    }
    // bulbo (isóbara) definido por el usuario
    if (d.iso > 0) {
      out.iso = d.iso;
      if (m.mode === 'point') {
        const zmax = Math.sqrt(3 * d.Q / (2 * PI * d.iso));
        out.bulb = { zmax, rz: z => (z >= zmax ? 0 : z * Math.sqrt(Math.pow(3 * d.Q / (2 * PI * z * z * d.iso), 0.4) - 1)) };
      } else if (m.mode === 'line' && out.loads.length === 1) {
        const q = out.loads[0].q, zmax = 2 * q / (PI * d.iso);
        out.bulb = { zmax, rz: z => (z >= zmax ? 0 : Math.sqrt(Math.max(0, Math.sqrt(2 * q * z * z * z / (PI * d.iso)) - z * z))) };
      }
    }
    return out;
  }

  /* ================= isóbaras (marching squares) ================= */
  function contours(f, x0, x1, z0, z1, nx, nz, levels) {
    const v = [];
    for (let i = 0; i <= nx; i++) { v[i] = []; for (let j = 0; j <= nz; j++) v[i][j] = f(x0 + (x1 - x0) * i / nx, 0, z0 + (z1 - z0) * j / nz); }
    const X = i => x0 + (x1 - x0) * i / nx, Z = j => z0 + (z1 - z0) * j / nz;
    return levels.map(L => {
      const segs = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const a = v[i][j], b = v[i + 1][j], c = v[i + 1][j + 1], d = v[i][j + 1];
        const idx = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const lerp = (p, q) => (L - p) / (q - p);
        const T = () => [X(i) + (X(i + 1) - X(i)) * lerp(a, b), Z(j)];
        const R = () => [X(i + 1), Z(j) + (Z(j + 1) - Z(j)) * lerp(b, c)];
        const Bt = () => [X(i) + (X(i + 1) - X(i)) * lerp(d, c), Z(j + 1)];
        const Lf = () => [X(i), Z(j) + (Z(j + 1) - Z(j)) * lerp(a, d)];
        const E = { 1: [[Lf, Bt]], 2: [[Bt, R]], 3: [[Lf, R]], 4: [[T, R]], 5: [[T, R], [Lf, Bt]], 6: [[T, Bt]], 7: [[T, Lf]], 8: [[T, Lf]], 9: [[T, Bt]], 10: [[T, Lf], [Bt, R]], 11: [[T, R]], 12: [[Lf, R]], 13: [[Bt, R]], 14: [[Lf, Bt]] }[idx];
        E.forEach(([p, q]) => { const A = p(), Bq = q(); segs.push([A[0], A[1], Bq[0], Bq[1]]); });
      }
      return { L, segs };
    });
  }
  /** profundidad donde f(xc, 0, z) = L, por bisección (f decrece con z bajo la carga) */
  function depthOf(f, xc, L, zmax) {
    let a = zmax * 1e-3, b = zmax;
    if (f(xc, 0, b) > L || f(xc, 0, a) < L) return null;
    for (let k = 0; k < 50; k++) { const mz = (a + b) / 2; if (f(xc, 0, mz) > L) a = mz; else b = mz; }
    return (a + b) / 2;
  }

  /* ================= dibujo ================= */
  function nice(x) { const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * e; }
  const sh = (kind, v, d = 2) => U.showTrim(kind, v, d, false);
  let uid = 0;

  function figure(m, W, H, cls) {
    const r = prepare(m), d = m[m.mode];
    // geometría del dominio
    let Zd = 0, Xh = 0;
    const pts = d.pts || [];
    pts.forEach(p => { if (p.z > 0) Zd = Math.max(Zd, p.z * 1.25); Xh = Math.max(Xh, Math.abs(p.x || 0) * 1.25); });
    if (d.prof && d.prof.z2 > 0) Zd = Math.max(Zd, d.prof.z2 * 1.08);
    if (d.avg && d.avg.on && d.avg.z2 > 0) Zd = Math.max(Zd, d.avg.z2 * 1.15);
    if (m.mode === 'rect' && d.B > 0) { Zd = Math.max(Zd, 3 * Math.max(d.B, d.L || 0)); Xh = Math.max(Xh, 1.6 * d.B); }
    if (m.mode === 'circ' && d.D > 0) { Zd = Math.max(Zd, 3 * d.D); Xh = Math.max(Xh, 1.6 * d.D); }
    if (m.mode === 'line') { const xs = d.loads.filter(l => ok(l.x)).map(l => l.x); if (xs.length) { Xh = Math.max(Xh, ...xs.map(x => Math.abs(x - (r.xc || 0)) + 2)); } }
    if (r.bulb) { Zd = Math.max(Zd, r.bulb.zmax * 1.12); let w = 0; for (let k = 1; k < 40; k++) w = Math.max(w, r.bulb.rz(r.bulb.zmax * k / 40)); Xh = Math.max(Xh, w * 1.3 + (m.mode === 'line' ? Math.abs(r.loads[0].x - r.xc) : 0)); }
    if (!(Zd > 0)) Zd = 5;
    Xh = Math.max(Xh, Zd * 0.55, 2);
    const xc = r.xc || 0;
    // diseño: sección (izquierda) y gráfica Δσ–z (derecha) con la misma escala vertical
    const hasChart = !r.errors.length && (r.prof || r.pts.length);
    const mt = 56, mb = 24, ml = 46, gap = 54;
    const chartW = hasChart ? Math.max(170, Math.round(W * 0.27)) : 0;
    const secW = W - ml - 16 - (hasChart ? chartW + gap : 0);
    const k = Math.min(secW / (2 * Xh), (H - mt - mb) / Zd);
    const sx0 = ml + secW / 2 - xc * k;
    const X = x => sx0 + x * k, Y = z => mt + z * k;
    const zBot = (H - mb - mt) / k;
    const xL = xc - (secW / 2) / k, xR = xc + (secW / 2) / k;
    const id = 'ic' + (++uid);
    let g = `<defs><clipPath id="${id}"><rect x="${ml}" y="${mt}" width="${secW}" height="${H - mt - mb}"/></clipPath></defs>`;
    // terreno
    g += `<rect x="${ml}" y="${mt}" width="${secW}" height="${H - mt - mb}" class="ic-soil"/>`;
    g += `<line x1="${ml}" y1="${mt}" x2="${ml + secW}" y2="${mt}" class="ic-ground"/>`;
    // escala de profundidad
    const st = nice(U.fromSI('length', zBot) / 8), stSI = U.toSI('length', st);
    g += `<text class="sp-axt" x="${ml - 8}" y="${mt - 8}" text-anchor="end">z (${U.u('length')})</text>`;
    for (let z = stSI; z <= zBot + 1e-9; z += stSI) g += `<line x1="${ml - 4}" y1="${Y(z)}" x2="${ml}" y2="${Y(z)}" class="sp-tick"/><text class="sp-tk" x="${ml - 7}" y="${Y(z) + 3.5}" text-anchor="end">${sh('length', z)}</text>`;
    // cargas
    const ld = 'ic-load';
    if (m.mode === 'point' && d.Q > 0) {
      g += `<line x1="${X(0)}" y1="${mt - 46}" x2="${X(0)}" y2="${mt - 4}" class="${ld}"/><path d="M${X(0) - 5} ${mt - 12}l5 9 5-9z" class="ic-loada"/>`;
      g += `<text class="ic-lt" x="${X(0) + 8}" y="${mt - 34}">Q = ${U.showTrim('force', d.Q, 2)}</text>`;
    }
    if (m.mode === 'line') d.loads.forEach((l, i) => {
      if (!ok(l.x) || !(l.q > 0)) return;
      g += `<line x1="${X(l.x)}" y1="${mt - 46}" x2="${X(l.x)}" y2="${mt - 4}" class="${ld}"/><path d="M${X(l.x) - 5} ${mt - 12}l5 9 5-9z" class="ic-loada"/>`;
      g += `<text class="ic-lt" x="${X(l.x) + 7}" y="${mt - 34 + (i % 2) * 13}">q${d.loads.length > 1 ? '<tspan baseline-shift="sub" font-size="9">' + (i + 1) + '</tspan>' : ''} = ${U.showTrim('dist', l.q, 2)}</text>`;
    });
    if ((m.mode === 'rect' && d.B > 0) || (m.mode === 'circ' && d.D > 0)) {
      const half = m.mode === 'rect' ? d.B / 2 : d.D / 2, x1 = X(-half), x2 = X(half), n = Math.max(3, Math.min(11, Math.round((x2 - x1) / 14)));
      g += `<rect x="${x1}" y="${mt - 7}" width="${x2 - x1}" height="7" class="ic-area"/>`;
      if (r.q0 > 0) {
        g += `<line x1="${x1}" y1="${mt - 30}" x2="${x2}" y2="${mt - 30}" class="${ld}"/>`;
        for (let i = 0; i <= n; i++) { const x = x1 + (x2 - x1) * i / n; g += `<line x1="${x}" y1="${mt - 30}" x2="${x}" y2="${mt - 9}" class="${ld}"/><path d="M${x - 3.5} ${mt - 14}l3.5 6 3.5-6z" class="ic-loada"/>`; }
        g += `<text class="ic-lt" x="${(x1 + x2) / 2}" y="${mt - 36}" text-anchor="middle">q0 = ${U.showTrim('press', r.q0, 2)}${r.fromP ? ` (P = ${U.showTrim('force', d.P, 2)})` : ''}</text>`;
      }
      g += `<text class="ic-dim" x="${(x1 + x2) / 2}" y="${mt + 14}" text-anchor="middle">${m.mode === 'rect' ? `B = ${sh('length', d.B)}${d.L > 0 ? ' · L = ' + sh('length', d.L) : ''}` : `D = ${sh('length', d.D)}`}</text>`;
    }
    g += `<g clip-path="url(#${id})">`;
    if (!r.errors.length) {
      // isóbaras
      const levels = [];
      if (r.q0 > 0) [0.9, 0.7, 0.5, 0.3, 0.2, 0.1].forEach(t => levels.push({ L: t * r.q0, lab: Math.round(t * 100) + ' %', std: true }));
      if (r.iso > 0) levels.push({ L: r.iso, lab: U.showTrim('press', r.iso, 2), user: true });
      if (levels.length) {
        const coarse = m.mode === 'circ';
        const cs = contours((x, y, z) => r.f(x, y, z, false), xL, xR, zBot / 300, zBot, coarse ? 70 : 140, coarse ? 60 : 120, levels.map(l => l.L));
        cs.forEach((c, i) => {
          const lv = levels[i];
          g += `<path d="${c.segs.map(s => `M${X(s[0]).toFixed(1)} ${Y(s[1]).toFixed(1)}L${X(s[2]).toFixed(1)} ${Y(s[3]).toFixed(1)}`).join('')}" class="ic-iso${lv.user ? ' user' : ''}"/>`;
          const zl = depthOf((x, y, z) => r.f(x, y, z, false), m.mode === 'line' && r.loads.length > 1 ? r.loads.reduce((a, l) => (l.q > a.q ? l : a)).x : xc, lv.L, zBot);
          if (zl != null) g += `<text class="ic-isot${lv.user ? ' user' : ''}" x="${X(m.mode === 'line' && r.loads.length > 1 ? r.loads.reduce((a, l) => (l.q > a.q ? l : a)).x : xc) + 4}" y="${Y(zl) + 12}">${lv.lab}</text>`;
        });
      }
      // perfil vertical y promedio
      if (r.prof) g += `<line x1="${X(r.prof.x)}" y1="${mt}" x2="${X(r.prof.x)}" y2="${Y(r.prof.rows[r.prof.rows.length - 1].z)}" class="ic-prof"/>`;
      if (r.avg) g += `<rect x="${ml}" y="${Y(r.avg.z1)}" width="${secW}" height="${(r.avg.z2 - r.avg.z1) * k}" class="ic-avgband"/><line x1="${X(r.avg.x)}" y1="${Y(r.avg.z1)}" x2="${X(r.avg.x)}" y2="${Y(r.avg.z2)}" class="ic-avgline"/>`;
    }
    g += '</g>';
    if (!r.errors.length) {
      if (r.avg) g += `<text class="ic-avgt" x="${ml + secW - 6}" y="${Y(r.avg.z1) + 13}" text-anchor="end">estrato · Δσprom = ${U.showTrim('press', r.avg.exact, 2)}</text>`;
      r.pts.forEach(p => {
        g += `<circle cx="${X(p.x)}" cy="${Y(p.z)}" r="4.2" class="sp-pt"/><text class="ic-ptt" x="${X(p.x) + 7}" y="${Y(p.z) - 6}">P${p.i + 1}: ${U.showTrim('press', p.ds, 2)}</text>`;
      });
      // gráfica Δσ–z
      if (hasChart) {
        const rows = r.prof ? r.prof.rows : r.pts.map(p => ({ z: p.z, ds: p.ds }));
        const cx0 = ml + secW + gap, vmax = Math.max(...rows.map(o => o.ds)) || 1, kx = (chartW - 40) / vmax;
        const CX = v => cx0 + v * kx;
        g += `<text class="sp-dt" x="${cx0}" y="${mt - 30}">Δσ<tspan class="sp-du-u"> (${U.u('press')})${r.prof ? ` · x = ${sh('length', r.prof.x)}` : ' · puntos'}</tspan></text>`;
        g += `<line x1="${cx0}" y1="${mt}" x2="${cx0}" y2="${H - mb}" class="sp-ax"/><line x1="${cx0}" y1="${mt}" x2="${cx0 + chartW - 30}" y2="${mt}" class="sp-ax0"/>`;
        if (r.prof) {
          g += `<polygon points="${cx0},${Y(rows[0].z)} ${rows.map(o => `${CX(o.ds)},${Y(o.z)}`).join(' ')} ${cx0},${Y(rows[rows.length - 1].z)}" class="sp-ds sp-area"/>`;
          g += `<polyline points="${rows.map(o => `${CX(o.ds)},${Y(o.z)}`).join(' ')}" class="sp-ds sp-line"/>`;
        }
        let ly = -99;
        rows.forEach((o, i) => {
          const y = Y(o.z);
          g += `<circle cx="${CX(o.ds)}" cy="${y}" r="2.2" class="sp-dot"/>`;
          if (y - ly >= 13 || i === rows.length - 1) { g += `<text class="sp-dv" x="${CX(o.ds) + 5}" y="${y + 4}">${sh('press', o.ds)}</text>`; ly = y; }
        });
        if (r.avg) g += `<line x1="${CX(r.avg.exact)}" y1="${Y(r.avg.z1)}" x2="${CX(r.avg.exact)}" y2="${Y(r.avg.z2)}" class="ic-avgline"/>`;
      }
    }
    const svg = `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (r.errors.length) return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    if (!r.pts.length && !r.prof && !r.avg && !(r.iso > 0) && !(r.q0 > 0)) return { svg, hint: 'Agrega puntos (x, z), un perfil vertical o un bulbo para ver Δσ.' };
    return { svg };
  }

  /* ================= panel ================= */
  const Hh = () => ARM.soilUI.h;
  function ptRows(m, d) {
    const h = Hh(), ul = U.u('length');
    const isRect = m.mode === 'rect';
    let x = `<div class="card"><h3>Puntos <small>${m.mode === 'line' ? 'x desde el origen' : isRect ? 'x, y desde el centro del área' : 'x desde ' + (m.mode === 'point' ? 'la carga' : 'el centro')}; z = profundidad</small></h3>`;
    d.pts.forEach((p, i) => {
      x += `<div class="pt-row tri-row"><span class="pt-lab">P${i + 1}</span>${h.num('x', `data-pt="${i}" data-f="x"`, 'length', p.x, ul)}${isRect ? h.num('y', `data-pt="${i}" data-f="y"`, 'length', p.y, ul) : ''}${h.num('z', `data-pt="${i}" data-f="z"`, 'length', p.z, ul)}<button class="tbtn icon sm" data-act="delpt" data-i="${i}" title="Quitar punto">✕</button></div>`;
    });
    x += `<button class="btn block" data-act="addpt">+ Agregar punto</button></div>`;
    const pr = d.prof;
    x += `<div class="card"><h3>Perfil vertical <small>Δσ a varias profundidades</small></h3><div class="grid2">
      ${h.num('x de la vertical', 'data-pr="x"', 'length', pr.x, ul)}${isRect ? h.num('y de la vertical', 'data-pr="y"', 'length', pr.y, ul) : '<span></span>'}
      ${h.num('Desde z', 'data-pr="z1"', 'length', pr.z1, ul)}${h.num('Hasta z', 'data-pr="z2"', 'length', pr.z2, ul)}
      ${h.num('Cada Δz', 'data-pr="dz"', 'length', pr.dz, ul)}</div></div>`;
    return x;
  }
  function panel() {
    const m = model(), d = m[m.mode], h = Hh(), r = prepare(m), ul = U.u('length'), up = U.u('press');
    let x = h.seg('mode', m.mode, [['point', 'Puntual'], ['line', 'Lineal'], ['rect', 'Rectangular'], ['circ', 'Circular']]);
    if (m.mode === 'point') {
      x += `<div class="card"><h3>Carga puntual en la superficie</h3>${h.num('Carga Q', 'data-k="Q"', 'force', d.Q, U.u('force'))}</div>`;
    } else if (m.mode === 'line') {
      x += `<div class="card"><h3>Cargas lineales <small>de longitud infinita (muros)</small></h3>`;
      d.loads.forEach((l, i) => {
        x += `<div class="pt-row"><span class="pt-lab">q${i + 1}</span>${h.num('Carga q', `data-ld="${i}" data-f="q"`, 'dist', l.q, U.u('dist'))}${h.num('Posición x', `data-ld="${i}" data-f="x"`, 'length', l.x, ul)}<button class="tbtn icon sm" data-act="delld" data-i="${i}" title="Quitar carga"${d.loads.length === 1 ? ' disabled' : ''}>✕</button></div>`;
      });
      x += `<button class="btn block" data-act="addld">+ Agregar carga lineal</button></div>`;
    } else {
      x += `<div class="card"><h3>Área ${m.mode === 'rect' ? 'rectangular' : 'circular'} flexible con carga uniforme</h3><div class="grid2">
        ${m.mode === 'rect' ? h.num('Ancho B (en x)', 'data-k="B"', 'length', d.B, ul) + h.num('Largo L (en y)', 'data-k="L"', 'length', d.L, ul) : h.num('Diámetro D', 'data-k="D"', 'length', d.D, ul) + '<span></span>'}
        ${h.num('Presión q0', `data-k="q0"${d.P > 0 ? ' disabled' : ''}`, 'press', d.P > 0 && r.q0 ? r.q0 : d.q0, up)}${h.num('o carga total P', 'data-k="P" placeholder="opcional"', 'force', d.P, U.u('force'))}
      </div><p class="rnote">z se mide desde el nivel donde actúa la carga (la base de la zapata).</p></div>`;
    }
    x += ptRows(m, d);
    if (d.avg) {
      const a = d.avg;
      x += `<div class="card"><label class="check"><input type="checkbox" data-av="on"${a.on ? ' checked' : ''}> Incremento promedio en un estrato</label>
        ${a.on ? `<div class="grid2">${h.num('Techo del estrato z<sub>1</sub>', 'data-av="z1"', 'length', a.z1, ul)}${h.num('Fondo del estrato z<sub>2</sub>', 'data-av="z2"', 'length', a.z2, ul)}
        ${h.num('x de la vertical', 'data-av="x"', 'length', a.x, ul)}${m.mode === 'rect' ? h.num('y de la vertical', 'data-av="y"', 'length', a.y, ul) : ''}</div>` : ''}</div>`;
    }
    x += `<div class="card"><h3>Bulbo de presiones</h3>${h.num('Isóbara Δσ', 'data-k="iso" placeholder="opcional"', 'press', d.iso, up)}
      ${m.mode === 'rect' || m.mode === 'circ' ? '<p class="rnote">Además se dibujan las isóbaras de 10 % a 90 % de q0.</p>' : ''}</div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      const p = v => U.show('press', v, 2);
      let t = '';
      r.pts.forEach(o => { t += `<tr><td>P${o.i + 1} (${sh('length', o.x)}${m.mode === 'rect' ? ', ' + sh('length', o.y) : ''}, ${sh('length', o.z)})</td><td><b>${p(o.ds)}</b></td></tr>`; });
      if (r.avg) t += `<tr><td>Promedio ${sh('length', r.avg.z1)}–${sh('length', r.avg.z2)} ${ul} (Simpson)</td><td>${p(r.avg.simpson)}</td></tr><tr><td>Promedio exacto (integral)</td><td><b>${p(r.avg.exact)}</b></td></tr>`;
      if (r.bulb) t += `<tr><td>Profundidad máxima del bulbo de ${U.showTrim('press', r.iso, 2)}</td><td><b>${U.show('length', r.bulb.zmax, 3)}</b></td></tr>`;
      if (t || r.prof) x += `<div class="card"><h3>Resultados</h3>${t ? `<table class="rtbl soil-res">${t}</table>` : ''}${r.prof ? `<p class="rnote">Perfil vertical: ${r.prof.rows.length} profundidades (ver la gráfica y el paso a paso).</p>` : ''}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }

  function change(t) {
    const m = model(), d = m[m.mode], h = Hh();
    if (t.dataset.k) {
      const k = t.dataset.k, kind = { Q: 'force', B: 'length', L: 'length', D: 'length', q0: 'press', P: 'force', iso: 'press' }[k];
      const v = h.read(t, kind, { allowNull: true, min: 0 });
      if (v !== undefined) d[k] = v;
      return true;
    }
    if (t.dataset.ld != null) { const v = h.read(t, t.dataset.f === 'q' ? 'dist' : 'length', { allowNull: true }); if (v !== undefined) d.loads[+t.dataset.ld][t.dataset.f] = v; return true; }
    if (t.dataset.pt != null) { const v = h.read(t, 'length', { allowNull: true }); if (v !== undefined) d.pts[+t.dataset.pt][t.dataset.f] = v; return true; }
    if (t.dataset.pr) { const v = h.read(t, 'length', { allowNull: true }); if (v !== undefined) d.prof[t.dataset.pr] = v; return true; }
    if (t.dataset.av) {
      if (t.dataset.av === 'on') d.avg.on = t.checked;
      else { const v = h.read(t, 'length', { allowNull: true }); if (v !== undefined) d.avg[t.dataset.av] = v; }
      return true;
    }
    return false;
  }
  function click(act, b) {
    const m = model(), d = m[m.mode], i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'addpt': d.pts.push({ x: 0, y: 0, z: null }); return true;
      case 'delpt': d.pts.splice(i, 1); return true;
      case 'addld': d.loads.push({ x: null, q: null }); return true;
      case 'delld': d.loads.splice(i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ================= paso a paso ================= */
  const n = (k, v, dec = 4) => F.q(k, v, dec), nu = (k, v, dec = 4) => F.qu(k, v, dec);
  const eq = F.eqLine;
  const NAMES = { point: 'Carga puntual', line: 'Cargas lineales', rect: 'Área rectangular', circ: 'Área circular' };
  function build() {
    const m = model(), d = m[m.mode], r = prepare(m), up = U.u('press'), ul = U.u('length');
    const doc = { name: 'Incremento de esfuerzo vertical · ' + NAMES[m.mode], sub: `Teoría de Boussinesq (medio elástico, homogéneo, isótropo y semiinfinito) · unidades ${U.sys.name}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    const fig = figure(m, 900, 470, 'fig');
    doc.fig = fig.svg;
    doc.caption = 'Sección vertical con la carga, las isóbaras (bulbo de presiones), los puntos analizados y la variación de Δσ con la profundidad.';
    const P = doc.steps;
    const allPts = r.pts.map(o => ({ label: 'P' + (o.i + 1), x: o.x, y: o.y, z: o.z, ds: o.ds }));
    const one = (o, head) => {
      let h = head ? `<h4>${o.label} · ${m.mode === 'rect' ? `x = ${nu('length', o.x)}, y = ${nu('length', o.y)}` : `${m.mode === 'line' ? 'x' : 'r'} = ${nu('length', Math.abs(o.x))}`}, z = ${nu('length', o.z)}</h4>` : '';
      if (m.mode === 'point') {
        const rr = Math.hypot(o.x, o.y), I = 3 / (2 * PI) / Math.pow(1 + (rr / o.z) ** 2, 2.5);
        h += eq('', `Δσ = 3·Q·z³ / [2π(r² + z²)<sup>5/2</sup>] = 3 × ${n('force', d.Q)} × ${n('length', o.z)}³ / [2π(${n('length', rr)}² + ${n('length', o.z)}²)<sup>5/2</sup>] = <b>${n('press', o.ds)}</b>`, up);
        h += `<p class="rnote">Factor de influencia I = (3/2π)/[1 + (r/z)²]<sup>5/2</sup> = ${U.trim(I, 5)}; Δσ = I·Q/z².</p>`;
      } else if (m.mode === 'line') {
        let tot = 0;
        r.loads.forEach((l, j) => {
          const xr = o.x - l.x, v = lineD(l.q, xr, o.z); tot += v;
          h += eq(`Carga q${j + 1}`, `Δσ<sub>${j + 1}</sub> = 2·q·z³ / [π(x² + z²)²] = 2 × ${n('dist', l.q)} × ${n('length', o.z)}³ / [π(${n('length', xr)}² + ${n('length', o.z)}²)²] = ${n('press', v)}`, up);
        });
        if (r.loads.length > 1) {
          h += eq('Total', `Δσ = ${r.loads.map((l, j) => 'Δσ<sub>' + (j + 1) + '</sub>').join(' + ')} = <b>${n('press', tot)}</b>`, up);
          h += `<p class="rnote">Aporte de cada carga: ${r.loads.map((l, j) => `q${j + 1}: ${U.trim(100 * lineD(l.q, o.x - l.x, o.z) / tot, 2)} %`).join(' · ')}.</p>`;
        }
      } else if (m.mode === 'rect') {
        const parts = rectParts(d.B, d.L, o.x, o.y, o.z);
        h += `<p>El punto se toma como esquina común de cuatro rectángulos; los que quedan fuera del área se restan.</p><table class="rtbl"><tr><th>Rectángulo</th><th>a (${ul})</th><th>b (${ul})</th><th>m = a/z</th><th>n = b/z</th><th>I</th><th>signo</th></tr>`;
        parts.forEach((p, j) => { h += `<tr><td>${j + 1}</td><td>${n('length', p.a)}</td><td>${n('length', p.b)}</td><td>${U.trim(p.m, 4)}</td><td>${U.trim(p.n, 4)}</td><td>${U.trim(p.I, 5)}</td><td>${p.sg > 0 ? '+' : p.sg < 0 ? '−' : '0'}</td></tr>`; });
        h += '</table>';
        const sumI = parts.reduce((s, p) => s + p.sg * p.I, 0);
        h += eq('', `Δσ = q0 · Σ(±I) = ${n('press', r.q0)} × ${U.trim(sumI, 5)} = <b>${n('press', o.ds)}</b>`, up);
        if (Math.abs(o.x) < 1e-9 && Math.abs(o.y) < 1e-9) {
          const ic = Ic(d.B, d.L, o.z);
          h += `<p class="rnote">Comprobación bajo el centro: m1 = L/B = ${U.trim(d.L / d.B, 4)}, n1 = z/(B/2) = ${U.trim(o.z / (d.B / 2), 4)}, I<sub>c</sub> = ${U.trim(ic, 5)} → Δσ = q0·Ic = ${nu('press', r.q0 * ic)}.</p>`;
        }
        h += `<p class="rnote">Método 2:1: Δσ = q0·B·L/[(B + z)(L + z)] = ${n('press', r.q0)} × ${n('length', d.B)} × ${n('length', d.L)} / [(${n('length', d.B)} + ${n('length', o.z)})(${n('length', d.L)} + ${n('length', o.z)})] = ${nu('press', twoOne(r.q0, d.B, d.L, o.z))} (aproximado, valor promedio en la profundidad z).</p>`;
      } else {
        const rr = Math.hypot(o.x, o.y);
        if (rr < 1e-9) {
          h += eq('', `Δσ = q0·{1 − 1/[1 + (R/z)²]<sup>3/2</sup>} = ${n('press', r.q0)} × {1 − 1/[1 + (${n('length', d.D / 2)}/${n('length', o.z)})²]<sup>3/2</sup>} = <b>${n('press', o.ds)}</b>`, up);
        } else {
          h += `<p>Fuera del eje la expresión no es cerrada: se integra la ecuación de Boussinesq sobre el área circular (equivale a la tabla de Δσ/q0 en función de r/R y z/R).</p>`;
          h += eq('', `r/R = ${U.trim(rr / (d.D / 2), 4)}; z/R = ${U.trim(o.z / (d.D / 2), 4)} → Δσ/q0 = ${U.trim(o.ds / r.q0, 5)} → Δσ = <b>${n('press', o.ds)}</b>`, up);
        }
      }
      return h;
    };

    // 1. datos
    let h = '';
    if (m.mode === 'point') h = `<p>Carga puntual Q = ${nu('force', d.Q)} aplicada en la superficie. r = distancia horizontal desde la carga; z = profundidad.</p>` + eq('Boussinesq', 'Δσ = 3·Q·z³ / [2π(r² + z²)<sup>5/2</sup>] = (Q/z²)·(3/2π)/[1 + (r/z)²]<sup>5/2</sup>');
    else if (m.mode === 'line') h = `<p>Cargas lineales de longitud infinita: ${r.loads.map((l, j) => `q${j + 1} = ${nu('dist', l.q)} en x = ${nu('length', l.x)}`).join('; ')}.</p>` + eq('Boussinesq', 'Δσ = 2·q·z³ / [π(x² + z²)²]') + (r.loads.length > 1 ? '<p class="rnote">Con varias cargas se suman los efectos (superposición); x es la distancia horizontal del punto a cada carga.</p>' : '');
    else {
      h = `<p>Área ${m.mode === 'rect' ? `rectangular B × L = ${nu('length', d.B)} × ${nu('length', d.L)}` : `circular de diámetro D = ${nu('length', d.D)} (R = ${nu('length', d.D / 2)})`} con carga uniforme flexible.</p>`;
      if (r.fromP) h += eq('Presión', `q0 = P/A = ${n('force', d.P)} / ${n('length', r.area)}${U.u('length')}² = <b>${n('press', r.q0)}</b>`, up);
      else h += `<p>q0 = ${nu('press', r.q0)}.</p>`;
      if (m.mode === 'rect') h += eq('Esquina', 'Δσ = q0·I,  I = (1/4π)[2mn√(m²+n²+1)/(m²+n²+m²n²+1) · (m²+n²+2)/(m²+n²+1) + tan⁻¹(2mn√(m²+n²+1)/(m²+n²+1−m²n²))]') + '<p class="rnote">m = B/z, n = L/z de cada rectángulo; si m²+n²+1 < m²n² se suma π al arco tangente.</p>';
      else h += eq('Bajo el centro', 'Δσ = q0·{1 − 1/[1 + (R/z)²]<sup>3/2</sup>}');
    }
    P.push({ title: 'Datos y ecuación', html: h });
    // 2. puntos
    if (allPts.length) P.push({ title: 'Incremento de esfuerzo en los puntos', html: allPts.map(o => one(o, true)).join('') });
    // 3. perfil vertical
    if (r.prof) {
      h = `<p>Variación de Δσ con la profundidad en la vertical ${m.mode === 'rect' ? `x = ${nu('length', r.prof.x)}, y = ${nu('length', r.prof.y)}` : `x = ${nu('length', r.prof.x)}`}:</p>`;
      h += `<table class="rtbl"><tr><th>z (${ul})</th><th>Δσ (${up})</th>${r.q0 ? '<th>Δσ/q0</th>' : ''}</tr>`;
      r.prof.rows.forEach(o => { h += `<tr><td>${n('length', o.z)}</td><td>${n('press', o.ds, 3)}</td>${r.q0 ? `<td>${U.trim(o.ds / r.q0, 4)}</td>` : ''}</tr>`; });
      h += '</table>';
      const o = r.prof.rows[0];
      h += `<p>Por ejemplo, en z = ${nu('length', o.z)}:</p>` + one({ label: '', x: r.prof.x, y: r.prof.y, z: o.z, ds: o.ds }, false);
      P.push({ title: 'Perfil vertical de Δσ', html: h });
    }
    // 4. promedio
    if (r.avg) {
      const a = r.avg;
      h = `<p>Estrato entre z<sub>1</sub> = ${nu('length', a.z1)} y z<sub>2</sub> = ${nu('length', a.z2)}, bajo ${m.mode === 'rect' ? `x = ${nu('length', a.x)}, y = ${nu('length', a.y)}` : `x = ${nu('length', a.x)}`}. Δσ en el techo, el centro y el fondo:</p>`;
      [['Techo', a.zt, a.top], ['Centro', a.zm, a.mid], ['Fondo', a.z2, a.bot]].forEach(([lab, z, v]) => { h += `<h4>${lab} · z = ${nu('length', z)}</h4>` + one({ label: lab, x: a.x, y: a.y, z, ds: v }, false); });
      h += eq('Regla de Simpson', `Δσ<sub>prom</sub> = (Δσ<sub>t</sub> + 4Δσ<sub>m</sub> + Δσ<sub>b</sub>)/6 = (${n('press', a.top)} + 4 × ${n('press', a.mid)} + ${n('press', a.bot)})/6 = <b>${n('press', a.simpson)}</b>`, up);
      h += `<p class="rnote">Promedio exacto Δσ<sub>prom</sub> = (1/(z<sub>2</sub> − z<sub>1</sub>))∫Δσ dz (integración numérica con 60 franjas) = <b>${nu('press', a.exact)}</b>.</p>`;
      if (a.parts) {
        h += `<h4>Con el factor de Griffiths</h4><p>Δσ<sub>prom(H2/H1)</sub> = q0·[H<sub>2</sub>·I<sub>a(H2)</sub> − H<sub>1</sub>·I<sub>a(H1)</sub>]/(H<sub>2</sub> − H<sub>1</sub>), con I<sub>a</sub>(m = B/H, n = L/H) de cada rectángulo con esquina en la vertical (calculado exactamente, no leído de la gráfica):</p>`;
        h += `<table class="rtbl"><tr><th>Rectángulo</th><th>a × b (${ul})</th><th>signo</th><th>I<sub>a(H1)</sub>, H1 = ${n('length', a.z1)}</th><th>I<sub>a(H2)</sub>, H2 = ${n('length', a.z2)}</th></tr>`;
        a.parts.forEach((p, j) => { h += `<tr><td>${j + 1}</td><td>${n('length', p.a)} × ${n('length', p.b)}</td><td>${p.sg > 0 ? '+' : p.sg < 0 ? '−' : '0'}</td><td>${U.trim(p.I1, 4)}</td><td>${U.trim(p.I2, 4)}</td></tr>`; });
        h += '</table>';
        const s1 = a.parts.reduce((s, p) => s + p.sg * p.I1, 0), s2 = a.parts.reduce((s, p) => s + p.sg * p.I2, 0);
        h += eq('', `Δσ<sub>prom</sub> = ${n('press', r.q0)} × [${n('length', a.z2)} × ${U.trim(s2, 4)} − ${n('length', a.z1)} × ${U.trim(s1, 4)}]/(${n('length', a.z2)} − ${n('length', a.z1)}) = <b>${n('press', r.q0 * (a.z2 * s2 - a.z1 * s1) / (a.z2 - a.z1))}</b>`, up);
        h += `<p class="rnote">Como el resultado es la diferencia de dos productos, un error pequeño al leer I<sub>a</sub> en la gráfica cambia bastante el promedio; por eso aquí se calcula.</p>`;
      }
      P.push({ title: 'Incremento promedio en el estrato', html: h });
    }
    // 5. bulbo
    if (r.iso > 0) {
      h = `<p>El bulbo de presiones de ${nu('press', r.iso)} es la isóbara que une los puntos con Δσ = ${nu('press', r.iso)}.${r.q0 ? ` Equivale a ${U.trim(100 * r.iso / r.q0, 2)} % de q0.` : ''}</p>`;
      if (r.bulb && m.mode === 'point') {
        h += eq('Bajo la carga (r = 0)', `Δσ = 3Q/(2πz²)  ⇒  z<sub>máx</sub> = √(3Q/(2π·Δσ)) = √(3 × ${n('force', d.Q)}/(2π × ${n('press', r.iso)})) = <b>${n('length', r.bulb.zmax)}</b>`, ul);
        h += eq('Ancho a la profundidad z', `r = z·√{[3Q/(2π z² Δσ)]<sup>2/5</sup> − 1}`);
      } else if (r.bulb) {
        const q = r.loads[0].q;
        h += eq('Bajo la carga (x = 0)', `Δσ = 2q/(πz)  ⇒  z<sub>máx</sub> = 2q/(π·Δσ) = 2 × ${n('dist', q)}/(π × ${n('press', r.iso)}) = <b>${n('length', r.bulb.zmax)}</b>`, ul);
        h += eq('Ancho a la profundidad z', `x = √{√[2q·z³/(π·Δσ)] − z²}`);
      }
      if (r.bulb) {
        const stp = U.toSI('length', nice(U.fromSI('length', r.bulb.zmax) / 7));
        h += `<table class="rtbl"><tr><th>z (${ul})</th><th>${m.mode === 'point' ? 'r' : 'x'} (${ul})</th><th>Ancho total (${ul})</th></tr>`;
        for (let z = stp; z < r.bulb.zmax - 1e-9; z += stp) { const w = r.bulb.rz(z); h += `<tr><td>${n('length', z)}</td><td>${n('length', w, 3)}</td><td>${n('length', 2 * w, 3)}</td></tr>`; }
        h += `<tr><td>${n('length', r.bulb.zmax, 3)}</td><td>0</td><td>0</td></tr></table>`;
        h += `<p class="rnote">Los puntos con |${m.mode === 'point' ? 'r' : 'x'}| menor que el ancho a su profundidad están dentro del bulbo (Δσ mayor que ${nu('press', r.iso)}).</p>`;
      } else h += `<p class="rnote">La isóbara se obtuvo numéricamente sobre una malla de la sección vertical.</p>`;
      P.push({ title: 'Bulbo de presiones', html: h });
    }
    return doc;
  }

  ARM.soilIncrement = { pointD, lineD, Icorner, rectD, Ic, twoOne, circAxis, circD, prepare, defaults };
  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.incremento = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const m = model(); m[m.mode] = defaults()[m.mode]; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const m = model(); m.mode = ex.mode; m[ex.mode] = Object.assign(defaults()[ex.mode], JSON.parse(JSON.stringify(ex.data))); } })),
  };
})(window.ARM = window.ARM || {});
