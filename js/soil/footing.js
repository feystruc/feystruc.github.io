/* FEYStruc — modo Suelos: zapatas (capacidad portante, nivel freático, excentricidad, FS y dimensionamiento).
   Solo la parte geotécnica; el diseño estructural en concreto no se incluye por ahora (pedido del usuario).
   Unidades internas: kN, m, kPa, kN/m³; ángulos en grados. En zapata corrida las cargas son por metro de longitud. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil, F = ARM.fmt;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const tand = a => Math.tan(a * D2R), sind = a => Math.sin(a * D2R), cosd = a => Math.cos(a * D2R);
  const ok = v => v != null && isFinite(v);

  /* ================= datos ================= */
  function defaults() {
    return {
      shape: 'cuadrada', B: null, L: null, Df: null,
      cond: 'drenado', c: null, phi: null, cu: null, g: null, gsat: null, gw: 9.81, nfOn: false, Dw: null, nfAlt: [], nfNone: false,
      method: 'meyerhof', failure: 'general', ngT: 'formula', ngG: 'vesic', fac: 'libro', twoWay: 'casos',
      Q: null, MB: null, ML: null, H: null, beta: null, FS: null,
      design: false, ratio: 1.5, from: null,
      part: 'cap',
      // asentamientos
      st: { q0: null, Es: null, mu: null, Hel: null, Sadm: null,
        clay: { on: false, top: null, H: null, g: null, e0: null, Cc: null, Cs: null, hist: 'NC', pc: null, Cv: null, drain: 'doble', t: null } },
    };
  }
  const EXAMPLES = [
    { name: 'Zapata 1.5 × 2 m con carga excéntrica (Q = 600 kN, M = 240 kN·m), NF en la base', data: {
      shape: 'rectangular', B: 1.5, L: 2, Df: 1, cond: 'drenado', c: 15, phi: 32, g: 20, gsat: 22, nfOn: true, Dw: 1,
      method: 'meyerhof', Q: 600, MB: 0, ML: 240, FS: 3 } },
    { name: 'Zapata cuadrada 5 × 5 ft, φ = 20°, c = 320 lb/ft² (Terzaghi, FS = 4)', units: 'US', data: {
      shape: 'cuadrada', B: 5 * 0.3048, Df: 3 * 0.3048, cond: 'drenado', c: 320 * 4.4482216152605e-3 / (0.3048 * 0.3048), phi: 20,
      g: 115 * 4.4482216152605e-3 / Math.pow(0.3048, 3), method: 'terzaghi', failure: 'general', ngT: 'kumbhojkar', FS: 4 } },
    { name: 'Zapata cuadrada 1.5 × 1.5 m en arena con excentricidad de 0.15 m', data: {
      shape: 'cuadrada', B: 1.5, Df: 0.7, cond: 'drenado', c: 0, phi: 30, g: 18, method: 'general', ngG: 'vesic', fac: 'libro', Q: 400, MB: 60, FS: 3 } },
    { name: 'Zapata corrida en arcilla saturada, condición no drenada (cu = 50 kPa)', data: {
      shape: 'corrida', B: 1.2, Df: 1, cond: 'nodrenado', cu: 50, g: 18, gsat: 19, nfOn: true, Dw: 0.5, method: 'terzaghi', failure: 'general', Q: 150, FS: 3 } },
    { name: 'Dimensionar una zapata cuadrada para 900 kN con FS = 3', data: {
      shape: 'cuadrada', Df: 1.2, cond: 'drenado', c: 0, phi: 32, g: 18, gsat: 20, nfOn: true, Dw: 2, method: 'meyerhof', Q: 900, FS: 3, design: true } },
    { name: 'Zapata cuadrada 2 × 2 m: comparación de cuatro posiciones del nivel freático', data: {
      shape: 'cuadrada', B: 2, Df: 1.5, cond: 'drenado', c: 10, phi: 30, g: 18, gsat: 20, nfOn: true, Dw: 0.5, nfAlt: [1.5, 2.5], nfNone: true,
      method: 'meyerhof', Q: 1200, FS: 3 } },
    { name: 'Zapata 1.5 × 1.5 m con excentricidad en dos direcciones (eB = 0.15 m, eL = 0.30 m)', data: {
      shape: 'cuadrada', B: 1.5, Df: 0.7, cond: 'drenado', c: 0, phi: 30, g: 18, method: 'general', ngG: 'vesic', fac: 'libro', Q: 600, MB: 90, ML: 180, FS: 3, twoWay: 'casos' } },
    { name: 'Asentamiento elástico de una zapata 1 × 2 m (Es = 10 000 kPa, μ = 0.3)', data: {
      shape: 'rectangular', B: 1, L: 2, Df: 0, cond: 'drenado', c: 0, phi: 30, g: 18, part: 'asent',
      st: { q0: 150, Es: 10000, mu: 0.3, Hel: null, Sadm: 0.025, clay: { on: false, hist: 'NC', drain: 'doble' } } } },
    { name: 'Asentamiento por consolidación bajo una zapata 1 × 2 m (arcilla normalmente consolidada)', data: {
      shape: 'rectangular', B: 1, L: 2, Df: 1, cond: 'drenado', c: 0, phi: 30, g: 16.5, gsat: 17.5, nfOn: true, Dw: 2.5, part: 'asent',
      st: { q0: 150, Es: null, mu: null, Hel: null, Sadm: 0.05,
        clay: { on: true, top: 3, H: 2.5, g: 16, e0: 0.8, Cc: 0.32, Cs: 0.09, hist: 'NC', pc: null, Cv: 2, drain: 'doble', t: 1 } } } },
  ];
  function model() {
    if (!S.model.zap) S.model.zap = defaults();
    const d = defaults(), m = S.model.zap;
    Object.keys(d).forEach(k => { if (!(k in m)) m[k] = d[k]; });
    Object.keys(d.st).forEach(k => { if (!(k in m.st)) m.st[k] = d.st[k]; });
    Object.keys(d.st.clay).forEach(k => { if (!(k in m.st.clay)) m.st.clay[k] = d.st.clay[k]; });
    return m;
  }

  /* ================= área efectiva con excentricidad en dos direcciones =================
     La resultante debe quedar en el centroide del área comprimida. Se busca la recta que corta la
     zapata de modo que el centroide del área del lado de la carga coincida con el punto de aplicación
     (es el criterio de las gráficas de los casos I a IV); así B1, L1, L2 y B2 salen calculados. */
  function clipHalf(poly, nx, ny, s) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = nx * a[0] + ny * a[1] - s, db = nx * b[0] + ny * b[1] - s;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  }
  function areaCentroid(p) {
    let A = 0, cx = 0, cy = 0;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], c = a[0] * b[1] - b[0] * a[1]; A += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c; }
    A /= 2;
    return { A, cx: cx / (6 * A), cy: cy / (6 * A) };
  }
  function effArea(B, L, eB, eL) {
    const P = [B / 2 + eB, L / 2 + eL], R = [[0, 0], [B, 0], [B, L], [0, L]];
    const forT = t => {
      const nx = Math.cos(t), ny = Math.sin(t), pr = R.map(c => nx * c[0] + ny * c[1]), Pn = nx * P[0] + ny * P[1];
      let lo = Math.min(...pr), hi = Math.max(...pr);
      for (let k = 0; k < 90; k++) { const s = (lo + hi) / 2, g = areaCentroid(clipHalf(R, nx, ny, s)); if (g.cx * nx + g.cy * ny < Pn) lo = s; else hi = s; }
      const s = (lo + hi) / 2, poly = clipHalf(R, nx, ny, s), g = areaCentroid(poly);
      return { s, t, poly, g, res: -(g.cx - P[0]) * ny + (g.cy - P[1]) * nx };
    };
    let a = 1e-6, b = Math.PI / 2 - 1e-6, fa = forT(a).res;
    if (fa * forT(b).res > 0) return null;
    for (let k = 0; k < 90; k++) { const m = (a + b) / 2, fm = forT(m).res; if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m; }
    const sol = forT((a + b) / 2), tol = 1e-7 * Math.max(B, L);
    // puntos de corte y bordes que corta la recta
    const cuts = sol.poly.filter(p => !R.some(c => Math.abs(c[0] - p[0]) < tol && Math.abs(c[1] - p[1]) < tol));
    const edge = p => (Math.abs(p[0]) < tol ? 'left' : Math.abs(p[0] - B) < tol ? 'right' : Math.abs(p[1]) < tol ? 'bottom' : 'top');
    const at = {};
    cuts.forEach(p => { at[edge(p)] = p; });
    const out = { A: sol.g.A, poly: sol.poly, P, C: [sol.g.cx, sol.g.cy], B, L, eB, eL };
    if (at.top && at.right) { out.case = 'I'; out.B1 = B - at.top[0]; out.L1 = L - at.right[1]; out.Lp = Math.max(out.B1, out.L1); }
    else if (at.left && at.right) { out.case = 'II'; out.L1 = L - at.right[1]; out.L2 = L - at.left[1]; out.Lp = Math.max(out.L1, out.L2); }
    else if (at.top && at.bottom) { out.case = 'III'; out.B1 = B - at.top[0]; out.B2 = B - at.bottom[0]; out.Lp = L; }
    else if (at.left && at.bottom) { out.case = 'IV'; out.L2 = L - at.left[1]; out.B2 = B - at.bottom[0]; out.Lp = L; }
    else return null;
    out.Bp = out.A / out.Lp;
    if (out.Bp > out.Lp) { const t = out.Bp; out.Bp = out.Lp; out.Lp = t; out.swapped = true; }
    return out;
  }

  /* ================= factores de capacidad ================= */
  // Nγ tabulado (Kumbhojkar), φ = 0…50°
  const NG_KUMB = [0, 0.01, 0.04, 0.06, 0.10, 0.14, 0.20, 0.27, 0.35, 0.44, 0.56, 0.69, 0.85, 1.04, 1.26, 1.52, 1.82, 2.18, 2.59, 3.07, 3.64, 4.31, 5.09, 6.00, 7.08, 8.34, 9.84, 11.60, 13.70, 16.18, 19.13, 22.65, 26.87, 31.94, 38.04, 45.41, 54.36, 65.27, 78.61, 95.03, 115.31, 140.51, 171.99, 211.56, 261.60, 325.34, 407.11, 512.84, 650.67, 831.99, 1072.80];
  // tabla de la clase (Terzaghi), cada 5°
  const T_CLASE = { 0: [5.7, 1.0, 0.0], 5: [7.3, 1.6, 0.5], 10: [9.6, 2.7, 1.2], 15: [12.9, 4.4, 2.5], 20: [17.7, 7.4, 5.0], 25: [25.1, 12.7, 9.7], 30: [37.2, 22.5, 19.7], 35: [57.8, 41.4, 42.4], 40: [95.7, 81.3, 100.4] };
  const interp = (arr, step, phi) => { const i = Math.floor(phi / step), t = phi / step - i; return i >= arr.length - 1 ? arr[arr.length - 1] : arr[i] + t * (arr[i + 1] - arr[i]); };

  function terzaghiN(phi, src) {
    const out = { phi };
    if (phi < 1e-9) { out.Nq = 1; out.Nc = 5.7; out.Ng = 0; out.src = src; return out; }
    out.Nq = Math.exp(2 * (3 * Math.PI / 4 - phi * D2R / 2) * tand(phi)) / (2 * Math.pow(cosd(45 + phi / 2), 2));
    out.Nc = (out.Nq - 1) / tand(phi);
    out.Kpg = 3 * Math.pow(tand(45 + (phi + 33) / 2), 2);
    out.NgF = 0.5 * (out.Kpg / Math.pow(cosd(phi), 2) - 1) * tand(phi);
    if (src === 'clase') {
      if (phi > 40) { out.Ng = out.NgF; out.src = 'formula'; out.note = 'La tabla de clase llega a 40°; se usó la fórmula.'; }
      else {
        const keys = [0, 5, 10, 15, 20, 25, 30, 35, 40], col = k => keys.map(x => T_CLASE[x][k]);
        out.Nc = interp(col(0), 5, phi); out.Nq = interp(col(1), 5, phi); out.Ng = interp(col(2), 5, phi); out.src = 'clase';
      }
    } else if (src === 'kumbhojkar') { out.Ng = phi > 50 ? out.NgF : interp(NG_KUMB, 1, phi); out.src = 'kumbhojkar'; }
    else { out.Ng = out.NgF; out.src = 'formula'; }
    return out;
  }
  function generalN(phi, ng) {
    const out = { phi };
    if (phi < 1e-9) { out.Nq = 1; out.Nc = 5.14; out.Ng = 0; out.ng = ng; return out; }
    out.Nq = Math.pow(tand(45 + phi / 2), 2) * Math.exp(Math.PI * tand(phi));
    out.Nc = (out.Nq - 1) / tand(phi);
    out.Ng = ng === 'vesic' ? 2 * (out.Nq + 1) * tand(phi) : (out.Nq - 1) * tand(1.4 * phi);
    out.ng = ng;
    return out;
  }
  /** factores de forma, profundidad e inclinación */
  function factors(set, phi, N, Bs, Ls, B, Df, beta) {
    const f = { set };
    const BL = Ls > 0 && isFinite(Ls) ? Bs / Ls : 0, DB = Df / B;
    if (set === 'clase') {
      const Kp = Math.pow(tand(45 + phi / 2), 2), sK = Math.sqrt(Kp);
      f.Kp = Kp; f.BL = BL; f.DB = DB;
      f.cs = 1 + 0.2 * Kp * BL; f.qs = f.gs = phi > 0 ? 1 + 0.1 * Kp * BL : 1;
      f.cd = 1 + 0.2 * sK * DB; f.qd = f.gd = phi > 0 ? 1 + 0.1 * sK * DB : 1;
    } else {
      f.BL = BL; f.DB = DB;
      f.cs = 1 + BL * N.Nq / N.Nc; f.qs = 1 + BL * tand(phi); f.gs = 1 - 0.4 * BL;
      const k = DB <= 1 ? DB : Math.atan(DB);
      f.deep = DB > 1; f.k = k;
      f.cd = 1 + 0.4 * k; f.qd = 1 + 2 * tand(phi) * Math.pow(1 - sind(phi), 2) * k; f.gd = 1;
    }
    f.beta = beta || 0;
    f.ci = f.qi = Math.pow(1 - f.beta / 90, 2);
    f.gi = phi > 0 ? (f.beta >= phi ? 0 : Math.pow(1 - f.beta / phi, 2)) : 1;
    return f;
  }

  /* ================= análisis ================= */
  const SHAPES = { corrida: 'Corrida', cuadrada: 'Cuadrada', rectangular: 'Rectangular', circular: 'Circular' };
  /** Capacidad para un ancho B dado (se usa también en el dimensionamiento). */
  function analyze(z, Bover) {
    const r = { errors: [], warnings: [], z };
    const miss = msg => { r.errors.push(msg); r.incomplete = true; };
    const shape = z.shape, strip = shape === 'corrida', circ = shape === 'circular';
    const B = Bover != null ? Bover : z.B;
    let L = shape === 'cuadrada' || circ ? B : strip ? Infinity : (z.design ? (z.ratio || 1) * B : z.L);
    r.B = B; r.L = L; r.strip = strip; r.circ = circ;
    if (!(B > 0)) miss(z.design ? 'Indica la carga Q para dimensionar.' : 'Indica el ancho B de la zapata.');
    if (shape === 'rectangular' && !z.design && !(z.L > 0)) miss('Indica el largo L de la zapata.');
    if (shape === 'rectangular' && L > 0 && B > L + 1e-9) r.errors.push('En zapata rectangular B es el lado menor: B ≤ L.');
    if (!ok(z.Df) || z.Df < 0) miss('Indica la profundidad de desplante Df.');
    const und = z.cond === 'nodrenado';
    if (und) { if (!(z.cu >= 0) || z.cu == null) miss('Indica la resistencia no drenada cu.'); }
    else { if (!ok(z.phi)) miss('Indica el ángulo de fricción φ′.'); if (!ok(z.c)) miss('Indica la cohesión c′ (0 si no tiene).'); }
    if (z.method === 'terzaghi' && shape === 'rectangular') r.errors.push('Terzaghi solo tiene ecuación para zapatas corrida, cuadrada y circular; para una rectangular usa Meyerhof o la ecuación general.');
    if (r.errors.length) return r;
    const phi = und ? 0 : z.phi, c = und ? z.cu : z.c;
    r.und = und; r.phi = phi; r.c = c;
    // nivel freático
    const Df = z.Df, nf = z.nfOn && ok(z.Dw) ? z.Dw : null;
    if (z.nfOn && nf == null) { miss('Indica la profundidad del nivel freático.'); return r; }
    const gw = z.gw || 9.81;
    const needG = nf == null || nf > 0, needSat = nf != null && nf < Df + B;
    if (needG && !(z.g > 0)) miss('Indica el peso unitario γ del suelo (sobre el nivel freático).');
    if (needSat && !(z.gsat > 0)) miss('Indica el peso unitario saturado γsat (bajo el nivel freático).');
    if (r.errors.length) return r;
    const g = z.g, gp = z.gsat > 0 ? z.gsat - gw : null;
    r.gw = gw; r.nf = nf; r.Df = Df;
    if (nf == null || nf >= Df + B) { r.case = nf == null ? 0 : 3; r.q = g * Df; r.gN = g; }
    else if (nf <= Df) {
      r.case = 1; r.D1 = nf; r.D2 = Df - nf; r.gp = gp;
      r.q = und ? g * nf + z.gsat * (Df - nf) : g * nf + gp * (Df - nf);
      r.gN = und ? z.gsat : gp;
    } else {
      r.case = 2; r.d = nf - Df; r.gp = gp;
      r.q = g * Df; r.gN = und ? g : gp + (r.d / B) * (g - gp);
    }
    // cargas y excentricidad
    const Q = z.Q > 0 ? z.Q : null;
    r.Q = Q;
    let eB = 0, eL = 0;
    if (Q) {
      eB = Math.abs(z.MB || 0) / Q; eL = strip || circ ? 0 : Math.abs(z.ML || 0) / Q;
      if (circ && (z.MB || z.ML)) r.warnings.push('En zapata circular no se considera excentricidad.');
      if (circ) eB = 0;
      if (strip && z.ML) r.warnings.push('En zapata corrida solo hay excentricidad en el ancho B.');
    }
    r.eB = eB; r.eL = eL;
    let beta = 0;
    if (Q && z.H > 0) { beta = Math.atan(z.H / Q) * R2D; r.betaFromH = true; }
    else if (z.beta > 0) beta = z.beta;
    r.beta = beta;
    if (beta > 0 && z.method === 'terzaghi') r.warnings.push('La ecuación de Terzaghi no considera carga inclinada; usa Meyerhof o la ecuación general para incluirla.');
    // dimensiones efectivas
    const B1 = B - 2 * eB, L1 = strip ? Infinity : L - 2 * eL;
    if (B1 <= 1e-9 || L1 <= 1e-9) { r.errors.push('La resultante cae fuera de la zapata (e ≥ dimensión/2).'); return r; }
    r.Bp = Math.min(B1, L1); r.Lp = Math.max(B1, L1); r.swapped = L1 < B1;
    r.eccentric = eB > 1e-12 || eL > 1e-12;
    r.A = strip ? B : circ ? Math.PI * B * B / 4 : B * L;
    r.Ap = strip ? r.Bp : circ ? r.A : r.Bp * r.Lp;
    if (eB > 1e-12 && eL > 1e-12 && !strip && !circ) {
      r.twoWay = z.twoWay === 'meyerhof' ? 'meyerhof' : 'casos';
      if (r.twoWay === 'casos') {
        const ea = effArea(B, L, eB, eL);
        if (ea) { r.ea = ea; r.Bp = ea.Bp; r.Lp = ea.Lp; r.Ap = ea.A; r.swapped = !!ea.swapped; }
        else { r.twoWay = 'meyerhof'; r.warnings.push('No se pudo determinar el área efectiva exacta; se usó B′ = B − 2eB, L′ = L − 2eL.'); }
      }
    }
    // presiones de contacto
    if (Q) r.press = contact(Q, B, L, eB, eL, strip, circ);
    // capacidad
    if (z.method === 'terzaghi') {
      const local = z.failure === 'local';
      r.local = local;
      const phiU = local ? Math.atan((2 / 3) * tand(phi)) * R2D : phi;
      r.phiU = phiU;
      r.N = terzaghiN(phiU, z.ngT);
      const co = strip ? [local ? 2 / 3 : 1, 0.5] : circ ? [local ? 0.867 : 1.3, 0.3] : [local ? 0.867 : 1.3, 0.4];
      r.co = co;
      const Bg = r.eccentric ? r.Bp : B;
      r.terms = [co[0] * c * r.N.Nc, r.q * r.N.Nq, co[1] * r.gN * Bg * r.N.Ng];
      r.Bg = Bg;
    } else {
      const mey = z.method === 'meyerhof';
      r.N = generalN(phi, mey ? 'clase' : z.ngG);
      const Ls = strip ? Infinity : r.Lp;
      r.fac = factors(mey ? 'clase' : z.fac, phi, r.N, r.Bp, circ ? r.Bp : Ls, B, Df, beta);
      const f = r.fac;
      r.terms = [c * r.N.Nc * f.cs * f.cd * f.ci, r.q * r.N.Nq * f.qs * f.qd * f.qi, 0.5 * r.gN * r.Bp * r.N.Ng * f.gs * f.gd * f.gi];
    }
    r.qu = r.terms.reduce((s, v) => s + v, 0);
    r.FSreq = z.FS > 0 ? z.FS : (z.method === 'terzaghi' && z.failure === 'local' ? 2 : 3);
    r.Qu = r.qu * r.Ap;
    r.qadm = r.qu / r.FSreq;
    r.qnet = r.qu - r.q;
    r.qadmNet = r.qnet / r.FSreq;
    r.Qadm = r.qadm * r.Ap;
    if (Q) {
      r.FSQ = r.Qu / Q;
      if (r.press && r.press.qmax > 0) r.FSq = r.qu / r.press.qmax;
    }
    return r;
  }

  function contact(Q, B, L, eB, eL, strip, circ) {
    const W = strip ? 1 : L, A = strip ? B : circ ? Math.PI * B * B / 4 : B * L, p = { qavg: Q / A };
    if (circ || (eB < 1e-12 && eL < 1e-12)) { p.kind = 'uniforme'; p.qmax = p.qmin = Q / A; return p; }
    if (eL < 1e-12 || eB < 1e-12) {
      const alongB = eB > 1e-12, D = alongB ? B : L, Wd = alongB ? W : B, e = alongB ? eB : eL;
      p.dir = alongB ? 'B' : 'L'; p.D = D; p.W = Wd; p.e = e; p.lim = D / 6;
      if (e <= D / 6 + 1e-12) { p.kind = 'trapecio'; p.qmax = Q / A * (1 + 6 * e / D); p.qmin = Q / A * (1 - 6 * e / D); }
      else { p.kind = 'triangulo'; p.qmax = 4 * Q / (3 * Wd * (D - 2 * e)); p.qmin = 0; p.contact = 3 * (D / 2 - e); }
      return p;
    }
    p.dir = 'BL'; p.k = 6 * eB / B + 6 * eL / L;
    if (p.k <= 1 + 1e-12) { p.kind = 'dos'; p.qmax = Q / A * (1 + 6 * eB / B + 6 * eL / L); p.qmin = Q / A * (1 - 6 * eB / B - 6 * eL / L); }
    else { p.kind = 'dosfuera'; p.qmax = null; }
    return p;
  }

  /** dimensionamiento: B tal que qadm·A′ = Q */
  function design(z) {
    const out = { errors: [], tries: [] };
    if (!(z.Q > 0)) { out.errors.push('Indica la carga Q para dimensionar.'); out.incomplete = true; return out; }
    const f = B => { const r = analyze(z, B); return r.errors.length ? null : r.qadm * r.Ap - z.Q; };
    let a = 0.05, b = 0.3;
    const fa = f(a);
    if (fa == null) { const r = analyze(z, 1); out.errors = r.errors; out.incomplete = r.incomplete; return out; }
    if (fa >= 0) { out.B = a; }
    else {
      let fb = f(b), it = 0;
      while (fb != null && fb < 0 && b < 60 && it++ < 40) { a = b; b *= 1.6; fb = f(b); }
      if (fb == null || fb < 0) { out.errors.push('No se encontró un ancho razonable (hasta 60 m).'); return out; }
      for (let k = 0; k < 80; k++) { const m = (a + b) / 2, fm = f(m); if (fm == null) break; if (fm < 0) a = m; else b = m; }
      out.B = b;
    }
    // tanteos alrededor de la solución, en valores redondos
    const step = U.toSI('length', U.fromSI('length', out.B) > 3 ? 0.25 : 0.1);
    const B0 = Math.max(step, Math.floor(out.B / step) * step - step);
    for (let i = 0; i < 4; i++) {
      const Bt = B0 + i * step, r = analyze(z, Bt);
      if (!r.errors.length) out.tries.push({ B: Bt, qu: r.qu, qadm: r.qadm, A: r.Ap, Qadm: r.qadm * r.Ap, ok: r.qadm * r.Ap >= z.Q - 1e-9 });
    }
    out.Bround = (out.tries.find(t => t.ok) || {}).B;
    return out;
  }

  function run(z) {
    if (z.design) {
      const d = design(z);
      if (d.errors.length) return Object.assign({ errors: d.errors, incomplete: d.incomplete, warnings: [] });
      const Bfinal = d.Bround || d.B;
      const r = analyze(z, Bfinal);
      r.design = d; r.Bfinal = Bfinal;
      return r;
    }
    return analyze(z);
  }

  /* ================= dibujo ================= */
  let uid = 0;
  const sh = (k, v, d = 2) => U.showTrim(k, v, d, false);
  function figure(z, W, Hh, cls) {
    const r = run(z), B = r.B > 0 ? r.B : (z.B > 0 ? z.B : null), Df = ok(z.Df) ? z.Df : null;
    const id = 'zp' + (++uid);
    const elW = Math.round(W * 0.64), mt = 64, mb = 22;
    let g = '';
    // ---- elevación ----
    const phi = r.phi != null ? r.phi : ok(z.phi) ? z.phi : null;
    const Bd = B || 1.5, Dfd = Df != null ? Df : 1;
    let xR = Bd * 1.6, zMax = Dfd + Bd * 1.4;
    let surf = null;
    if (B && Df != null && phi != null) {
      surf = failureSurface(B, Df, phi, z.method === 'terzaghi' ? (r.local ? r.phiU : phi) : phi, z.method);
      // la superficie puede ser muy extensa con φ alto: se limita la vista para que la zapata se vea bien (lo demás se recorta)
      xR = Math.min(Math.max(xR, surf.xmax * 1.08), 3.2 * Bd + 0.6 * Dfd); zMax = Math.min(Math.max(zMax, surf.zmax * 1.1), Dfd + 2.6 * Bd);
    }
    if (z.nfOn) [z.Dw].concat(z.nfAlt || []).forEach(d => { if (ok(d)) zMax = Math.max(zMax, d * 1.08); });
    const k = Math.min((elW - 70) / (2 * xR), (Hh - mt - mb) / zMax);
    const X = x => 40 + (elW - 70) / 2 + x * k, Y = d => mt + d * k;
    g += `<defs><clipPath id="${id}"><rect x="30" y="${mt}" width="${elW - 40}" height="${Hh - mt - mb}"/></clipPath></defs>`;
    g += `<rect x="30" y="${mt}" width="${elW - 40}" height="${Hh - mt - mb}" class="ic-soil"/>`;
    g += `<line x1="30" y1="${mt}" x2="${elW - 10}" y2="${mt}" class="ic-ground"/>`;
    g += `<g clip-path="url(#${id})">`;
    // nivel freático
    if (z.nfOn && ok(z.Dw)) {
      const y = Y(z.Dw), xt = X(xR * 0.78);
      g += `<rect x="30" y="${y}" width="${elW - 40}" height="${Hh - mb - y}" class="zp-wet"/>`;
      g += `<line x1="30" y1="${y}" x2="${elW - 10}" y2="${y}" class="sp-nf"/><path d="M${xt - 7} ${y - 11}h14l-7 10z" class="sp-nftri"/><text class="sp-nft" x="${xt + 10}" y="${y - 3}">NF${(z.nfAlt || []).some(ok) ? '1' : ''}</text>`;
      (z.nfAlt || []).forEach((d, i) => {
        if (!ok(d)) return;
        const ya = Y(d), xa = X(xR * 0.78 - 0.12 * (i + 1) * xR);
        g += `<line x1="30" y1="${ya}" x2="${elW - 10}" y2="${ya}" class="sp-nf alt"/><path d="M${xa - 6} ${ya - 10}h12l-6 9z" class="sp-nftri alt"/><text class="sp-nft alt" x="${xa + 9}" y="${ya - 3}">NF${i + 2}</text>`;
      });
    }
    if (surf) {
      const path = side => surf.pts.map((p, i) => `${i ? 'L' : 'M'}${X(side * p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
      g += `<path d="${path(1)}" class="zp-fail"/><path d="${path(-1)}" class="zp-fail"/>`;
      g += `<path d="M${X(-Bd / 2)} ${Y(Dfd)}L${X(0)} ${Y(surf.apex)}L${X(Bd / 2)} ${Y(Dfd)}" class="zp-wedge"/>`;
      g += `<line x1="30" y1="${Y(Dfd)}" x2="${elW - 10}" y2="${Y(Dfd)}" class="zp-base"/>`;
    }
    g += '</g>';
    // zapata y columna
    const t = Math.min(0.35 * Bd, Math.max(0.25, Dfd * 0.35)), cw = Math.max(0.25 * Bd, 0.3);
    const fy = Y(Dfd) - t * k;
    g += `<rect x="${X(-Bd / 2)}" y="${fy}" width="${Bd * k}" height="${t * k}" class="zp-foot"/>`;
    g += `<rect x="${X(-cw / 2)}" y="${mt - 26}" width="${cw * k}" height="${Math.max(0, fy - mt + 26)}" class="zp-col"/>`;
    // cargas
    if (r.Q || z.Q > 0) {
      const xq = X(0);
      g += `<line x1="${xq}" y1="${mt - 60}" x2="${xq}" y2="${mt - 29}" class="ic-load"/><path d="M${xq - 5} ${mt - 36}l5 8 5-8z" class="ic-loada"/>`;
      g += `<text class="ic-lt" x="${xq + 8}" y="${mt - 46}">Q = ${U.showTrim(z.shape === 'corrida' ? 'dist' : 'force', z.Q, 2)}</text>`;
      if (z.MB || z.ML) g += `<path d="M${xq - 22} ${mt - 12}A22 22 0 0 1 ${xq + 22} ${mt - 12}" class="zp-mom"/><path d="M${xq + 22} ${mt - 12}l-6 -6M${xq + 22} ${mt - 12}l3 -8" class="zp-mom"/><text class="ic-lt" x="${xq - 26}" y="${mt - 14}" text-anchor="end">M</text>`;
      if (z.H > 0) g += `<line x1="${xq - 56}" y1="${mt - 20}" x2="${xq - cw * k / 2 - 3}" y2="${mt - 20}" class="ic-load"/><path d="M${xq - cw * k / 2 - 10} ${mt - 25}l7 5-7 5z" class="ic-loada"/><text class="ic-lt" x="${xq - 58}" y="${mt - 24}" text-anchor="end">H</text>`;
    }
    // cotas
    if (Df != null) g += `<line x1="${X(-xR * 0.82)}" y1="${Y(0)}" x2="${X(-xR * 0.82)}" y2="${Y(Df)}" class="zp-dim"/><path d="M${X(-xR * 0.82) - 4} ${Y(0)}h8M${X(-xR * 0.82) - 4} ${Y(Df)}h8" class="zp-dim"/><text class="zp-dimt" x="${X(-xR * 0.82) + 6}" y="${(Y(0) + Y(Df)) / 2 + 4}">Df = ${sh('length', Df)}</text>`;
    if (B) g += `<line x1="${X(-Bd / 2)}" y1="${Y(Dfd) + 16}" x2="${X(Bd / 2)}" y2="${Y(Dfd) + 16}" class="zp-dim"/><path d="M${X(-Bd / 2)} ${Y(Dfd) + 11}v10M${X(Bd / 2)} ${Y(Dfd) + 11}v10" class="zp-dim"/><text class="zp-dimt" x="${X(0)}" y="${Y(Dfd) + 30}" text-anchor="middle">B = ${sh('length', B)}</text>`;
    if (surf) g += `<text class="zp-ft" x="${X(Math.min(surf.xmax * 0.55, xR * 0.6))}" y="${Math.min(Y(surf.zmax) + 16, Hh - mb - 6)}" text-anchor="middle">superficie de falla (corte general)</text>`;

    // ---- planta y presiones ----
    const px0 = elW + 26, pw = W - px0 - 16;
    if (B) {
      const Lp = z.shape === 'corrida' ? B * 1.8 : r.L > 0 && isFinite(r.L) ? r.L : z.shape === 'rectangular' && z.L > 0 ? z.L : B;
      const ph = (Hh - mt - mb) * 0.48, kp = Math.min((pw - 30) / B, (ph - 24) / Lp);
      const cx = px0 + pw / 2, cy = mt + 10 + ph / 2;
      g += `<text class="zp-tt" x="${px0}" y="${mt - 6}">Planta</text>`;
      if (z.shape === 'circular') g += `<circle cx="${cx}" cy="${cy}" r="${B / 2 * kp}" class="zp-plan"/>`;
      else {
        g += `<rect x="${cx - B / 2 * kp}" y="${cy - Lp / 2 * kp}" width="${B * kp}" height="${Lp * kp}" class="zp-plan${z.shape === 'corrida' ? ' strip' : ''}"/>`;
        if (!r.errors.length && r.ea) {
          const pp = r.ea.poly.map(p => `${(cx - B / 2 * kp + p[0] * kp).toFixed(1)},${(cy + Lp / 2 * kp - p[1] * kp).toFixed(1)}`).join(' ');
          g += `<polygon points="${pp}" class="zp-eff"/>`;
          g += `<circle cx="${cx + r.eB * kp}" cy="${cy - r.eL * kp}" r="3.5" class="sp-pt"/>`;
          g += `<text class="zp-dimt" x="${px0 + pw / 2}" y="${cy + Lp / 2 * kp + 15}" text-anchor="middle">caso ${r.ea.case} · A′ = ${U.trim(U.fromSI('length', U.fromSI('length', r.ea.A)), 3)} ${U.u('length')}²</text><text class="zp-dimt" x="${px0 + pw / 2}" y="${cy + Lp / 2 * kp + 29}" text-anchor="middle">B′ × L′ = ${sh('length', r.Bp)} × ${sh('length', r.Lp)}</text>`;
        } else if (!r.errors.length && r.eccentric) {
          const B1 = B - 2 * r.eB, L1 = z.shape === 'corrida' ? Lp : r.L - 2 * r.eL;
          const x1 = cx + (B / 2 - B1) * kp, y1 = cy - Lp / 2 * kp;
          g += `<rect x="${x1}" y="${z.shape === 'corrida' ? y1 : cy - (Lp / 2) * kp}" width="${B1 * kp}" height="${L1 * kp}" class="zp-eff"/>`;
          g += `<circle cx="${cx + r.eB * kp}" cy="${cy - r.eL * kp}" r="3.5" class="sp-pt"/>`;
          g += `<text class="zp-dimt" x="${px0 + pw / 2}" y="${cy + Lp / 2 * kp + 15}" text-anchor="middle">área efectiva B′ × L′ = ${sh('length', r.Bp)} × ${z.shape === 'corrida' ? '1' : sh('length', r.Lp)}</text>`;
        }
        g += `<text class="zp-dimt" x="${cx}" y="${cy - Lp / 2 * kp - 5}" text-anchor="middle">${z.shape === 'corrida' ? 'B (corrida)' : `B = ${sh('length', B)}`}</text>`;
        if (z.shape !== 'corrida') g += `<text class="zp-dimt" x="${cx + B / 2 * kp + 5}" y="${cy + 4}">L = ${sh('length', Lp)}</text>`;
      }
      // presiones de contacto
      if (!r.errors.length && r.press) {
        const p = r.press, py = mt + ph + 58, hmax = (Hh - mb - py) - 24, D = p.D || B, kx = (pw - 40) / D;
        const qm = p.qmax || p.qavg, kq = hmax / qm, x0 = px0 + 20, yb = py + 6;
        g += `<text class="zp-tt" x="${px0}" y="${py - 8}">Presión de contacto${p.dir === 'L' ? ' (a lo largo de L)' : ''}</text>`;
        g += `<line x1="${x0}" y1="${yb}" x2="${x0 + D * kx}" y2="${yb}" class="zp-foot2"/>`;
        let poly;
        if (p.kind === 'triangulo') poly = `${x0 + (D - p.contact) * kx},${yb} ${x0 + D * kx},${yb} ${x0 + D * kx},${yb + p.qmax * kq}`;
        else if (p.kind === 'uniforme') poly = `${x0},${yb} ${x0 + D * kx},${yb} ${x0 + D * kx},${yb + p.qmax * kq} ${x0},${yb + p.qmax * kq}`;
        else if (p.kind === 'dosfuera') poly = null;
        else poly = `${x0},${yb} ${x0 + D * kx},${yb} ${x0 + D * kx},${yb + p.qmax * kq} ${x0},${yb + p.qmin * kq}`;
        if (poly) {
          g += `<polygon points="${poly}" class="zp-press"/>`;
          g += `<text class="sp-dv" x="${x0 + D * kx + 4}" y="${yb + p.qmax * kq}">${sh('press', p.qmax)}</text>`;
          if (p.kind !== 'triangulo' && p.kind !== 'uniforme') g += `<text class="sp-dv" x="${x0 - 4}" y="${yb + p.qmin * kq + 10}" text-anchor="end">${sh('press', p.qmin)}</text>`;
          if (p.kind === 'triangulo') g += `<text class="zp-dimt" x="${x0 + (D - p.contact / 2) * kx}" y="${yb - 5}" text-anchor="middle">contacto ${sh('length', p.contact)}</text>`;
          g += `<text class="zp-dimt" x="${x0}" y="${yb + hmax + 18}">${{ uniforme: 'uniforme', trapecio: 'trapezoidal (e ≤ B/6)', triangulo: 'triangular (e > B/6)', dos: 'excentricidad en dos direcciones' }[p.kind]} · ${U.u('press')}</text>`;
        } else g += `<text class="zp-dimt" x="${x0}" y="${yb + 20}">Excentricidad en dos direcciones fuera del núcleo central:</text><text class="zp-dimt" x="${x0}" y="${yb + 36}">la distribución lineal no aplica; se usa el área efectiva.</text>`;
      }
    }
    const svg = `<svg viewBox="0 0 ${W} ${Hh}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (r.errors.length) return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    return { svg };
  }

  /** superficie de falla general: cuña, espiral logarítmica y cuña pasiva (lado derecho; x desde el eje) */
  function failureSurface(B, Df, phi, phiS, method) {
    const a = method === 'terzaghi' ? Math.max(phiS, 1) : 45 + phiS / 2;
    const apex = Df + (B / 2) * tand(a), r0 = (B / 2) / cosd(a);
    const th0 = (180 - a) * D2R, th1 = (45 - phiS / 2) * D2R, pts = [[0, apex]];
    const n = 40;
    let last;
    for (let i = 0; i <= n; i++) {
      const th = th0 + (th1 - th0) * i / n, dl = (th0 - th) , rr = r0 * Math.exp(dl * tand(phiS));
      last = [B / 2 + rr * Math.cos(th), Df + rr * Math.sin(th)];
      pts.push(last);
    }
    const ang = (45 - phiS / 2) * D2R, dz = last[1] - Df, xe = last[0] + dz / Math.tan(ang);
    pts.push([xe, Df]);
    return { pts, apex, xmax: xe, zmax: Math.max(...pts.map(p => p[1])) };
  }

  /* ================= panel ================= */
  const Hh = () => ARM.soilUI.h;
  function sel(label, k, cur, items) {
    return `<label class="field"><span>${label}</span><select data-k="${k}">${items.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }
  function panel() {
    const z = model(), h = Hh(), ul = U.u('length'), up = U.u('press'), ug = U.u('gamma');
    const strip = z.shape === 'corrida';
    const fU = strip ? U.u('dist') : U.u('force'), mU = strip ? U.u('moment') + '/' + ul : U.u('moment');
    const r = run(z);
    let x = h.seg('part', z.part, [['cap', 'Capacidad portante'], ['asent', 'Asentamientos']]);
    x += `<div class="card"><h3>Zapata</h3>
      ${h.seg('shape', z.shape, [['cuadrada', 'Cuadrada'], ['rectangular', 'Rectangular'], ['corrida', 'Corrida'], ['circular', 'Circular']])}
      <label class="check"><input type="checkbox" data-k="design"${z.design ? ' checked' : ''}> Calcular el ancho B necesario para la carga Q</label>
      <div class="grid2">
        ${z.design ? (z.shape === 'rectangular' ? h.num('Relación L/B', 'data-k="ratio"', null, z.ratio, '') : '') : h.num(z.shape === 'circular' ? 'Diámetro B' : 'Ancho B', 'data-k="B"', 'length', z.B, ul)}
        ${z.shape === 'rectangular' && !z.design ? h.num('Largo L', 'data-k="L"', 'length', z.L, ul) : ''}
        ${h.num('Profundidad de desplante Df', 'data-k="Df"', 'length', z.Df, ul)}
      </div></div>`;
    x += `<div class="card"><h3>Suelo de apoyo</h3>
      ${h.seg('cond', z.cond, [['drenado', 'Drenado (c′, φ′)'], ['nodrenado', 'No drenado (cu, φ = 0)']])}
      <div class="grid2">
        ${z.cond === 'drenado' ? h.num('Cohesión c′', 'data-k="c"', 'press', z.c, up) + h.num('Ángulo de fricción φ′', 'data-k="phi"', null, z.phi, '°') : h.num('Resistencia no drenada cu', 'data-k="cu"', 'press', z.cu, up) + '<span></span>'}
        ${h.num('γ (sobre el NF)', 'data-k="g"', 'gamma', z.g, ug)}${h.num('γ<sub>sat</sub> (bajo el NF)', 'data-k="gsat" placeholder="si hay NF"', 'gamma', z.gsat, ug)}
      </div>
      <label class="check"><input type="checkbox" data-k="nfOn"${z.nfOn ? ' checked' : ''}> Hay nivel freático</label>
      ${z.nfOn ? `<div class="grid2">${h.num('Profundidad del NF desde la superficie', 'data-k="Dw"', 'length', z.Dw, ul)}${h.num('γ<sub>w</sub>', 'data-k="gw"', 'gamma', z.gw, ug)}</div>` : ''}
      ${z.nfOn && z.part !== 'asent' ? `<div class="nf-alt"><span class="field-lab">Otras posiciones del NF para comparar <em>(${ul})</em></span>
        ${(z.nfAlt || []).map((d, i) => `<div class="pt-row"><span class="pt-lab">NF${i + 2}</span>${h.num('Profundidad', `data-nfa="${i}"`, 'length', d, ul)}<button class="tbtn icon sm" data-act="delnf" data-i="${i}" title="Quitar posición">✕</button></div>`).join('')}
        <button class="btn block" data-act="addnf">+ Agregar otra posición del NF</button>
        <label class="check"><input type="checkbox" data-k="nfNone"${z.nfNone ? ' checked' : ''}> Comparar también sin nivel freático</label></div>` : ''}
    </div>`;
    x += `<div class="card"><h3>Cargas <small>${strip ? 'por metro de longitud' : 'de servicio sobre la zapata'}</small></h3>
      <div class="grid2">
        ${h.num('Carga vertical Q', 'data-k="Q"', strip ? 'dist' : 'force', z.Q, fU)}
        ${h.num('Factor de seguridad', 'data-k="FS" placeholder="3"', null, z.FS, '')}
        ${z.shape !== 'circular' ? h.num('Momento en la dirección de B', 'data-k="MB"', 'moment', z.MB, mU) : ''}
        ${z.shape === 'rectangular' || z.shape === 'cuadrada' ? h.num('Momento en la dirección de L', 'data-k="ML"', 'moment', z.ML, U.u('moment')) : ''}
        ${z.method !== 'terzaghi' ? h.num('Fuerza horizontal H', 'data-k="H"', strip ? 'dist' : 'force', z.H, fU) : ''}
      </div>
      ${(z.shape === 'rectangular' || z.shape === 'cuadrada') && z.MB > 0 && z.ML > 0 ? sel('Excentricidad en dos direcciones', 'twoWay', z.twoWay, [['casos', 'Área efectiva exacta (casos I a IV)'], ['meyerhof', 'B′ = B − 2eB y L′ = L − 2eL']]) : ''}
      <button class="btn block" data-act="fromStruct">Tomar Q, M y H de un apoyo de la estructura</button>
      ${z.from ? `<p class="rnote">Cargas tomadas del apoyo ${h.esc(z.from)} de la estructura.</p>` : ''}
    </div>`;
    if (z.part === 'asent') return x + ARM.soilFootingSettle.panel(z);
    x += `<div class="card"><h3>Método</h3>
      ${h.seg('method', z.method, [['terzaghi', 'Terzaghi'], ['meyerhof', 'Meyerhof'], ['general', 'Ecuación general']])}
      ${z.method === 'meyerhof' ? `<p class="rnote">Ecuación general con los factores de Meyerhof: N<sub>γ</sub> = (N<sub>q</sub> − 1)·tan(1.4φ); forma F<sub>cs</sub> = 1 + 0.2K<sub>p</sub>(B/L), F<sub>qs</sub> = F<sub>γs</sub> = 1 + 0.1K<sub>p</sub>(B/L); profundidad con √K<sub>p</sub>(Df/B), K<sub>p</sub> = tan²(45° + φ/2); inclinación (1 − β/90°)² y (1 − β/φ)².</p>`
      : z.method === 'terzaghi' ? sel('Tipo de falla', 'failure', z.failure, [['general', 'Falla general por corte'], ['local', 'Falla local por corte']]) +
        sel('Factor Nγ', 'ngT', z.ngT, [['formula', 'Fórmula con Kpγ aproximado'], ['clase', 'Tabla de clase (cada 5°, interpolada)'], ['kumbhojkar', 'Tabla de valores cada 1°']])
      : sel('Factor Nγ', 'ngG', z.ngG, [['clase', 'Nγ = (Nq − 1)·tan(1.4φ)  (clase)'], ['vesic', 'Nγ = 2(Nq + 1)·tan φ']]) +
        sel('Factores de forma y profundidad', 'fac', z.fac, [['clase', 'Con Kp = tan²(45 + φ/2)  (clase)'], ['libro', 'Forma: 1 + (B/L)(Nq/Nc)…; profundidad: 1 + 0.4 Df/B…']])}
    </div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      const p = v => U.show('press', v, 2), fq = v => U.show(strip ? 'dist' : 'force', v, 2);
      x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
        ${r.design ? `<tr><td>Ancho necesario (exacto)</td><td>${U.show('length', r.design.B, 3)}</td></tr><tr><td><b>Ancho adoptado B</b></td><td><b>${U.show('length', r.Bfinal, 2)}</b></td></tr>` : ''}
        ${r.eccentric ? `<tr><td>Excentricidad e<sub>B</sub> / e<sub>L</sub></td><td>${U.show('length', r.eB, 3)} / ${U.show('length', r.eL, 3)}</td></tr><tr><td>Área efectiva B′ × L′</td><td>${U.show('length', r.Bp, 3)} × ${strip ? '1' : U.show('length', r.Lp, 3)}</td></tr>` : ''}
        ${r.press && r.press.qmax != null ? `<tr><td>q<sub>máx</sub> / q<sub>mín</sub></td><td>${p(r.press.qmax)} / ${p(r.press.qmin)}</td></tr>` : ''}
        <tr><td>Capacidad última q<sub>u</sub></td><td><b>${p(r.qu)}</b></td></tr>
        <tr><td>Carga última Q<sub>u</sub> = q<sub>u</sub>·A′</td><td>${fq(r.Qu)}</td></tr>
        <tr><td>q<sub>adm</sub> = q<sub>u</sub>/FS (FS = ${U.trim(r.FSreq, 2)})</td><td><b>${p(r.qadm)}</b></td></tr>
        <tr><td>q<sub>adm</sub> neta = (q<sub>u</sub> − q)/FS</td><td>${p(r.qadmNet)}</td></tr>
        <tr><td>Carga admisible Q<sub>adm</sub></td><td>${fq(r.Qadm)}</td></tr>
        ${r.Q ? `<tr><td>FS = Q<sub>u</sub>/Q</td><td><b class="${r.FSQ >= r.FSreq ? 'okv' : 'badv'}">${U.trim(r.FSQ, 2)}</b></td></tr>` : ''}
        ${r.FSq ? `<tr><td>FS = q<sub>u</sub>/q<sub>máx</sub></td><td><b class="${r.FSq >= r.FSreq ? 'okv' : 'badv'}">${U.trim(r.FSq, 2)}</b></td></tr>` : ''}
        </table>${nfTable(z, r)}${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}
        <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }

  /** tabla breve de comparación de posiciones del NF (panel) */
  function nfTable(z, r) {
    const cs = nfCases(z, r);
    if (cs.length < 2) return '';
    let t = `<h4 class="nf-h">Comparación de posiciones del NF</h4><table class="rtbl soil-res"><tr><th>NF</th><th>q<sub>u</sub></th><th>q<sub>adm</sub></th>${r.Q ? '<th>FS</th>' : ''}</tr>`;
    cs.forEach(c => { t += `<tr><td>${c.short}</td><td>${U.show('press', c.r.qu, 1, false)}</td><td>${U.show('press', c.r.qadm, 1, false)}</td>${r.Q ? `<td class="${c.r.FSQ >= c.r.FSreq ? 'okv' : 'badv'}">${U.trim(c.r.FSQ, 2)}</td>` : ''}</tr>`; });
    return t + `</table><p class="rnote">Esfuerzos en ${U.u('press')}.</p>`;
  }

  function change(t) {
    const z = model(), h = Hh(), k = t.dataset.k;
    if (t.dataset.st || t.dataset.cl) return ARM.soilFootingSettle.change(z, t);
    if (t.dataset.nfa != null) { const v = h.read(t, 'length', { allowNull: true, min: 0 }); if (v !== undefined) z.nfAlt[+t.dataset.nfa] = v; return true; }
    if (!k) return false;
    if (k === 'nfOn' || k === 'design' || k === 'nfNone') { z[k] = t.checked; return true; }
    if (['failure', 'ngT', 'ngG', 'fac', 'twoWay'].indexOf(k) >= 0) { z[k] = t.value; return true; }
    const strip = z.shape === 'corrida';
    const kind = { B: 'length', L: 'length', Df: 'length', Dw: 'length', c: 'press', cu: 'press', g: 'gamma', gsat: 'gamma', gw: 'gamma',
      Q: strip ? 'dist' : 'force', H: strip ? 'dist' : 'force', MB: 'moment', ML: 'moment', phi: null, FS: null, ratio: null }[k];
    const v = h.read(t, kind, { allowNull: true, min: 0 });
    if (v === undefined) return true;
    z[k] = v;
    if (['Q', 'MB', 'ML', 'H'].indexOf(k) >= 0) z.from = null;
    return true;
  }
  function click(act, b) {
    const z = model();
    if (act.indexOf('seg:') === 0) {
      const k = act.slice(4), v = b.dataset.segv;
      // la ecuación general arranca con sus propios factores (los de Meyerhof ya tienen su botón)
      if (k === 'method' && v === 'general' && z.method !== 'general' && z.ngG === 'clase' && z.fac === 'clase') { z.ngG = 'vesic'; z.fac = 'libro'; }
      z[k] = v; return true;
    }
    if (act === 'report') { ARM.report.openDoc(z.part === 'asent' ? ARM.soilFootingSettle.build : build); return false; }
    if (act === 'fromStruct') { pickSupport(); return false; }
    if (act === 'addnf') { z.nfAlt = z.nfAlt || []; z.nfAlt.push(null); return true; }
    if (act === 'delnf') { z.nfAlt.splice(+b.dataset.i, 1); return true; }
    return false;
  }
  /** lista de apoyos de la estructura con sus reacciones */
  function pickSupport() {
    const res = ARM.app.result(), esc = Hh().esc;
    const modal = document.getElementById('modal'), card = document.getElementById('modalCard');
    let h = `<h3>Cargas desde la estructura</h3>`;
    if (!res || !res.ok || !res.reactions || !res.reactions.length) h += `<p>La estructura del modo Estructuras no tiene resultados. Dibuja y resuelve la estructura primero.</p>`;
    else {
      h += `<p class="rnote">La reacción vertical del apoyo es la carga Q sobre la zapata; el momento del empotramiento da la excentricidad en la dirección de B (el plano de la estructura) y la reacción horizontal es H.</p><div class="zp-sups">`;
      res.reactions.forEach((rr, i) => {
        h += `<button class="btn block" data-zsup="${i}">Apoyo ${esc(ARM.M.nodeLabel(rr.node))}: Q = ${U.show('force', rr.Ry, 2)}${rr.hasM ? `, M = ${U.show('moment', Math.abs(rr.M), 2)}` : ''}${Math.abs(rr.Rx) > 1e-9 ? `, H = ${U.show('force', Math.abs(rr.Rx), 2)}` : ''}</button>`;
      });
      h += '</div>';
    }
    h += `<button class="btn" data-zclose>Cancelar</button>`;
    card.innerHTML = h;
    modal.hidden = false;
    card.onclick = e => {
      const s = e.target.closest('[data-zsup]');
      if (s) {
        const rr = res.reactions[+s.dataset.zsup], z = model();
        ARM.soilUI.pushUndo();
        z.Q = Math.max(0, rr.Ry); z.MB = Math.abs(rr.M || 0); z.H = Math.abs(rr.Rx || 0); z.ML = 0;
        if (z.shape === 'corrida' || z.shape === 'circular') z.shape = 'cuadrada';
        z.from = ARM.M.nodeLabel(rr.node);
        modal.hidden = true; card.onclick = null;
        ARM.soilUI.changed();
      } else if (e.target.closest('[data-zclose]')) { modal.hidden = true; card.onclick = null; }
    };
  }

  /* ================= paso a paso ================= */
  const n = (k, v, dec = 4) => F.q(k, v, dec), nu = (k, v, dec = 4) => F.qu(k, v, dec);
  const t4 = v => U.trim(v, 4), dg = v => U.trim(v, 3) + '°';
  const eq = F.eqLine;
  function build() {
    const z = model(), r = run(z), up = U.u('press'), ul = U.u('length');
    const strip = z.shape === 'corrida', fk = strip ? 'dist' : 'force';
    const doc = { name: 'Zapata ' + SHAPES[z.shape].toLowerCase() + ' · capacidad de carga', sub: `${z.method === 'terzaghi' ? 'Teoría de Terzaghi' : z.method === 'meyerhof' ? 'Método de Meyerhof' : 'Ecuación general de capacidad de carga'} · unidades ${U.sys.name}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    const fig = figure(z, 900, 460, 'fig');
    doc.fig = fig.svg;
    doc.caption = 'Zapata, nivel freático y mecanismo de falla general por corte (cuña, zona radial y zona pasiva); a la derecha, la planta con el área efectiva y la presión de contacto.';
    const P = doc.steps, B = r.B;

    // 1. datos
    let h = `<ul class="rlist"><li>Zapata ${SHAPES[z.shape].toLowerCase()}: ${strip ? `ancho B = ${nu('length', B)} (por metro de longitud)` : z.shape === 'circular' ? `diámetro B = ${nu('length', B)}` : `B × L = ${nu('length', B)} × ${nu('length', r.L)}`}; Df = ${nu('length', r.Df)}.</li>
      <li>Suelo: ${r.und ? `condición no drenada, c<sub>u</sub> = ${nu('press', r.c)}, φ = 0` : `c′ = ${nu('press', r.c)}, φ′ = ${dg(r.phi)}`}; γ = ${z.g > 0 ? nu('gamma', z.g) : '—'}${z.gsat > 0 ? `, γ<sub>sat</sub> = ${nu('gamma', z.gsat)}` : ''}.</li>
      <li>Nivel freático: ${r.nf == null ? 'no hay (o está muy profundo)' : `a ${nu('length', r.nf)} de la superficie`}.</li>
      ${r.Q ? `<li>Carga vertical Q = ${nu(fk, r.Q)}${z.MB ? `; momento en B: ${nu('moment', z.MB)}` : ''}${z.ML ? `; momento en L: ${nu('moment', z.ML)}` : ''}${z.H > 0 ? `; fuerza horizontal H = ${nu(fk, z.H)}` : ''}.</li>` : ''}
      <li>Factor de seguridad requerido: FS = ${U.trim(r.FSreq, 2)}.</li></ul>`;
    if (z.method === 'terzaghi' && r.Df > B) h += `<p class="rwarn">Df > B: la teoría de Terzaghi supone cimentación superficial (Df ≤ B).</p>`;
    if (r.design) {
      h += `<p>Se busca el ancho B con el que la carga admisible iguala a Q = ${nu(fk, z.Q)}: q<sub>adm</sub>(B)·A′(B) = Q. Tanteos:</p><table class="rtbl"><tr><th>B (${ul})</th><th>q<sub>u</sub> (${up})</th><th>q<sub>adm</sub> (${up})</th><th>A (${ul}²)</th><th>Q<sub>adm</sub></th><th></th></tr>`;
      r.design.tries.forEach(tr => { h += `<tr><td>${n('length', tr.B, 3)}</td><td>${n('press', tr.qu, 2)}</td><td>${n('press', tr.qadm, 2)}</td><td>${strip ? n('length', tr.A, 3) : t4(U.fromSI('length', U.fromSI('length', tr.A)))}</td><td>${n(fk, tr.Qadm, 2)}</td><td>${tr.ok ? '✓ ≥ Q' : '< Q'}</td></tr>`; });
      h += `</table><p>El ancho exacto es B = ${nu('length', r.design.B, 3)}; se adopta <b>B = ${nu('length', r.Bfinal, 3)}</b> y con él se desarrolla el cálculo.</p>`;
    }
    P.push({ title: 'Datos', html: h });

    // posiciones del nivel freático a comparar
    const cases = nfCases(z, r);
    const multi = cases.length > 1;

    // 2. sobrecarga y peso unitario
    const waterHtml = r => {
    let h = r.und ? `<p>Análisis <b>no drenado</b> (φ = 0, c = c<sub>u</sub>): se trabaja en esfuerzos totales; la sobrecarga es total y el término de Nγ desaparece (Nγ = 0).</p>`
      : `<p>Análisis <b>drenado</b> (c′, φ′): se trabaja en esfuerzos efectivos; el nivel freático modifica la sobrecarga q y el peso unitario del término de Nγ.</p>`;
    if (r.case === 0) h += eq('Sin nivel freático', `q = γ·Df = ${n('gamma', z.g)} × ${n('length', r.Df)} = <b>${n('press', r.q)}</b>`, up) + `<p>En el término de Nγ se usa γ = ${nu('gamma', r.gN)}.</p>`;
    else if (r.case === 1) {
      h += `<p>Caso I: el nivel freático está entre la superficie y la base (0 ≤ D<sub>1</sub> = ${nu('length', r.D1)} ≤ Df), D<sub>2</sub> = Df − D<sub>1</sub> = ${nu('length', r.D2)}.</p>`;
      if (r.und) h += eq('', `q = γ·D<sub>1</sub> + γ<sub>sat</sub>·D<sub>2</sub> = ${n('gamma', z.g)} × ${n('length', r.D1)} + ${n('gamma', z.gsat)} × ${n('length', r.D2)} = <b>${n('press', r.q)}</b>`, up);
      else {
        h += eq('', `γ′ = γ<sub>sat</sub> − γ<sub>w</sub> = ${n('gamma', z.gsat)} − ${n('gamma', r.gw)} = ${n('gamma', r.gp)}`, U.u('gamma'));
        h += eq('', `q = γ·D<sub>1</sub> + γ′·D<sub>2</sub> = ${n('gamma', z.g)} × ${n('length', r.D1)} + ${n('gamma', r.gp)} × ${n('length', r.D2)} = <b>${n('press', r.q)}</b>`, up);
        h += `<p>En el término de Nγ se usa γ′ = ${nu('gamma', r.gN)}.</p>`;
      }
    } else if (r.case === 2) {
      h += `<p>Caso II: el nivel freático está bajo la base a d = ${nu('length', r.d)} ≤ B = ${nu('length', B)}.</p>`;
      h += eq('', `q = γ·Df = ${n('gamma', z.g)} × ${n('length', r.Df)} = <b>${n('press', r.q)}</b>`, up);
      if (!r.und) {
        h += eq('', `γ′ = γ<sub>sat</sub> − γ<sub>w</sub> = ${n('gamma', z.gsat)} − ${n('gamma', r.gw)} = ${n('gamma', r.gp)}`, U.u('gamma'));
        h += eq('', `γ̄ = γ′ + (d/B)(γ − γ′) = ${n('gamma', r.gp)} + (${n('length', r.d)}/${n('length', B)})(${n('gamma', z.g)} − ${n('gamma', r.gp)}) = <b>${n('gamma', r.gN)}</b>`, U.u('gamma'));
      }
    } else h += `<p>Caso III: el nivel freático está a más de B bajo la base (d = ${nu('length', r.nf - r.Df)} > B); no afecta la capacidad.</p>` + eq('', `q = γ·Df = ${n('gamma', z.g)} × ${n('length', r.Df)} = <b>${n('press', r.q)}</b>`, up) + `<p>En el término de Nγ se usa γ = ${nu('gamma', r.gN)}.</p>`;
    return h;
    };
    if (!multi) P.push({ title: 'Sobrecarga al nivel de desplante y peso unitario', html: waterHtml(r) });
    else {
      let hh = `<p>Se compara la capacidad portante para ${cases.length} posiciones del nivel freático. Los factores de capacidad y de forma, profundidad e inclinación no dependen del agua y se calculan una sola vez; para cada posición se recalculan la sobrecarga q, el peso unitario del término de Nγ, q<sub>u</sub> y el factor de seguridad.</p><ul class="rlist">`;
      cases.forEach((c, i) => { hh += `<li>Posición ${i + 1}: ${c.label}</li>`; });
      P.push({ title: 'Posiciones del nivel freático', html: hh + '</ul>' });
    }

    // 3. excentricidad
    if (r.Q && (r.eccentric || r.beta > 0)) {
      h = '';
      if (r.eccentric) {
        if (r.eB) h += eq('', `e<sub>B</sub> = M<sub>B</sub>/Q = ${n('moment', z.MB)} / ${n(fk, r.Q)} = <b>${n('length', r.eB)}</b>`, ul);
        if (r.eL) h += eq('', `e<sub>L</sub> = M<sub>L</sub>/Q = ${n('moment', z.ML)} / ${n(fk, r.Q)} = <b>${n('length', r.eL)}</b>`, ul);
        const p = r.press;
        if (p && (p.kind === 'trapecio' || p.kind === 'triangulo')) {
          const D = p.dir === 'B' ? 'B' : 'L', A = strip ? B : B * r.L;
          h += `<p>Límite del núcleo central: ${D}/6 = ${n('length', p.D)}/6 = ${nu('length', p.lim)}. ${p.kind === 'trapecio' ? `e ≤ ${D}/6: toda la base queda comprimida y la presión es <b>trapezoidal</b>.` : `e > ${D}/6: parte de la base se despega y la presión es <b>triangular</b> (carga concentrada).`}</p>`;
          if (p.kind === 'trapecio') {
            h += eq('', `q<sub>máx</sub> = (Q/A)(1 + 6e/${D}) = (${n(fk, r.Q)}/${n('length', A, 4)})(1 + 6 × ${n('length', p.e)}/${n('length', p.D)}) = <b>${n('press', p.qmax)}</b>`, up);
            h += eq('', `q<sub>mín</sub> = (Q/A)(1 − 6e/${D}) = <b>${n('press', p.qmin)}</b>`, up);
          } else {
            h += eq('', `q<sub>máx</sub> = 4Q / [3·${D === 'B' ? (strip ? '1' : 'L') : 'B'}·(${D} − 2e)] = 4 × ${n(fk, r.Q)} / [3 × ${strip ? '1' : n('length', p.W)} × (${n('length', p.D)} − 2 × ${n('length', p.e)})] = <b>${n('press', p.qmax)}</b>`, up);
            h += `<p>q<sub>mín</sub> = 0; longitud en contacto = 3(${D}/2 − e) = ${nu('length', p.contact)}.</p>`;
          }
        } else if (p && p.kind === 'dos') {
          h += eq('', `q = (Q/BL)(1 ± 6e<sub>B</sub>/B ± 6e<sub>L</sub>/L): q<sub>máx</sub> = <b>${n('press', p.qmax)}</b>, q<sub>mín</sub> = <b>${n('press', p.qmin)}</b>`, up);
        } else if (p && p.kind === 'dosfuera') h += `<p class="rwarn">6e<sub>B</sub>/B + 6e<sub>L</sub>/L = ${t4(p.k)} > 1: parte de la base se despega en dos direcciones; la distribución lineal no aplica y la verificación se hace con el área efectiva.</p>`;
        if (r.ea) {
          const ea = r.ea, A2 = v => t4(U.fromSI('length', U.fromSI('length', v)));
          h += `<p>Excentricidad en dos direcciones: e<sub>B</sub>/B = ${t4(r.eB / B)}, e<sub>L</sub>/L = ${t4(r.eL / r.L)} → <b>caso ${ea.case}</b>. El área efectiva es la parte de la zapata, limitada por una recta, cuyo centroide coincide con el punto de aplicación de la carga (los valores de las gráficas de los casos I a IV salen de esta condición; aquí se calculan).</p>`;
          if (ea.case === 'I') {
            h += eq('', `B<sub>1</sub> = B(1.5 − 3e<sub>B</sub>/B) = ${n('length', B)} × (1.5 − 3 × ${t4(r.eB / B)}) = ${n('length', ea.B1)}`, ul);
            h += eq('', `L<sub>1</sub> = L(1.5 − 3e<sub>L</sub>/L) = ${n('length', r.L)} × (1.5 − 3 × ${t4(r.eL / r.L)}) = ${n('length', ea.L1)}`, ul);
            h += eq('', `A′ = ½·B<sub>1</sub>·L<sub>1</sub> = ½ × ${n('length', ea.B1)} × ${n('length', ea.L1)} = <b>${A2(ea.A)}</b>`, ul + '²');
            h += eq('', `L′ = mayor(B<sub>1</sub>, L<sub>1</sub>) = ${n('length', ea.Lp)};  B′ = A′/L′ = ${n('length', ea.Bp)}`, ul);
          } else if (ea.case === 'II') {
            h += eq('', `L<sub>1</sub> = ${n('length', ea.L1)};  L<sub>2</sub> = ${n('length', ea.L2)}`, ul);
            h += eq('', `A′ = ½(L<sub>1</sub> + L<sub>2</sub>)·B = ½(${n('length', ea.L1)} + ${n('length', ea.L2)}) × ${n('length', B)} = <b>${A2(ea.A)}</b>`, ul + '²');
            h += eq('', `L′ = mayor(L<sub>1</sub>, L<sub>2</sub>) = ${n('length', Math.max(ea.L1, ea.L2))};  B′ = A′/L′ = ${n('length', ea.A / Math.max(ea.L1, ea.L2))}`, ul);
          } else if (ea.case === 'III') {
            h += eq('', `B<sub>1</sub> = ${n('length', ea.B1)};  B<sub>2</sub> = ${n('length', ea.B2)}`, ul);
            h += eq('', `A′ = ½(B<sub>1</sub> + B<sub>2</sub>)·L = ½(${n('length', ea.B1)} + ${n('length', ea.B2)}) × ${n('length', r.L)} = <b>${A2(ea.A)}</b>`, ul + '²');
            h += eq('', `L′ = L = ${n('length', r.L)};  B′ = A′/L = ${n('length', ea.A / r.L)}`, ul);
          } else {
            h += eq('', `L<sub>2</sub> = ${n('length', ea.L2)};  B<sub>2</sub> = ${n('length', ea.B2)}`, ul);
            h += eq('', `A′ = L<sub>2</sub>·B + ½(B + B<sub>2</sub>)(L − L<sub>2</sub>) = ${n('length', ea.L2)} × ${n('length', B)} + ½(${n('length', B)} + ${n('length', ea.B2)})(${n('length', r.L)} − ${n('length', ea.L2)}) = <b>${A2(ea.A)}</b>`, ul + '²');
            h += eq('', `L′ = L = ${n('length', r.L)};  B′ = A′/L = ${n('length', ea.A / r.L)}`, ul);
          }
          h += `<p class="rnote">Comprobación: el centroide del área efectiva está a (${n('length', ea.C[0] - B / 2)}, ${n('length', ea.C[1] - r.L / 2)}) ${ul} del centro de la zapata = (e<sub>B</sub>, e<sub>L</sub>).</p>`;
        } else {
          h += `<p>Método del área efectiva: la carga se considera centrada sobre un área reducida.</p>`;
          if (r.eB) h += eq('', `B − 2e<sub>B</sub> = ${n('length', B)} − 2 × ${n('length', r.eB)} = ${n('length', B - 2 * r.eB)}`, ul);
          if (r.eL) h += eq('', `L − 2e<sub>L</sub> = ${n('length', r.L)} − 2 × ${n('length', r.eL)} = ${n('length', r.L - 2 * r.eL)}`, ul);
        }
        h += eq('Área efectiva', `B′ = ${n('length', r.Bp)} (la menor), L′ = ${strip ? '1 (por metro)' : n('length', r.Lp)};  A′ = ${strip ? `${n('length', r.Bp)} × 1` : r.ea ? 'B′ × L′' : `${n('length', r.Bp)} × ${n('length', r.Lp)}`} = <b>${t4(U.fromSI('length', U.fromSI('length', r.Ap)))}</b>`, ul + '²');
        if (r.swapped) h += `<p class="rnote">Las dimensiones efectivas se renombran para que B′ sea la menor (B′/L′ ≤ 1).</p>`;
        if (z.method !== 'terzaghi') h += `<p class="rnote">En los factores de forma y en el término de Nγ se usan B′ y L′; en los factores de profundidad se conserva el ancho B original.</p>`;
      }
      if (r.beta > 0) h += r.betaFromH ? eq('Inclinación', `β = tan⁻¹(H/Q) = tan⁻¹(${n(fk, z.H)}/${n(fk, r.Q)}) = <b>${dg(r.beta)}</b>`) : `<p>Inclinación de la carga respecto a la vertical: β = ${dg(r.beta)}.</p>`;
      P.push({ title: 'Excentricidad, presión de contacto y área efectiva', html: h });
    }

    // 4. factores de capacidad
    const N = r.N;
    h = '';
    if (z.method === 'terzaghi') {
      if (r.local) {
        h += `<p>Falla local por corte: se reemplaza φ por φ̄ = tan⁻¹(⅔ tan φ) y se usan los coeficientes ${strip ? '⅔c' : '0.867c'}.</p>`;
        h += eq('', `φ̄ = tan⁻¹(⅔ × tan ${dg(r.phi)}) = <b>${dg(r.phiU)}</b>`);
      }
      const ph = r.phiU;
      if (ph < 1e-9) h += `<p>Con φ = 0: N<sub>c</sub> = 5.7, N<sub>q</sub> = 1, N<sub>γ</sub> = 0.</p>`;
      else {
        h += eq('', `N<sub>q</sub> = e<sup>2(3π/4 − φ/2)tan φ</sup> / [2 cos²(45° + φ/2)] = <b>${t4(N.src === 'clase' ? terzaghiN(ph, 'formula').Nq : N.Nq)}</b>`);
        h += eq('', `N<sub>c</sub> = (N<sub>q</sub> − 1)·cot φ = <b>${t4(N.src === 'clase' ? terzaghiN(ph, 'formula').Nc : N.Nc)}</b>`);
        if (N.src === 'formula') {
          h += eq('', `K<sub>pγ</sub> ≈ 3 tan²[45° + (φ + 33°)/2] = 3 × tan²(${dg(45 + (ph + 33) / 2)}) = ${t4(N.Kpg)}`);
          h += eq('', `N<sub>γ</sub> = ½(K<sub>pγ</sub>/cos²φ − 1)·tan φ = ½(${t4(N.Kpg)}/${t4(Math.pow(cosd(ph), 2))} − 1) × ${t4(tand(ph))} = <b>${t4(N.Ng)}</b>`);
        } else if (N.src === 'clase') h += `<p>De la tabla de clase (interpolando entre valores cada 5°): N<sub>c</sub> = <b>${t4(N.Nc)}</b>, N<sub>q</sub> = <b>${t4(N.Nq)}</b>, N<sub>γ</sub> = <b>${t4(N.Ng)}</b>.</p>`;
        else h += `<p>N<sub>γ</sub> de la tabla de valores cada 1° (interpolada): <b>${t4(N.Ng)}</b>.</p>`;
        if (N.note) h += `<p class="rnote">${N.note}</p>`;
      }
    } else {
      if (r.phi < 1e-9) h += `<p>Con φ = 0 no se reemplaza directamente en N<sub>c</sub> (indeterminación); su límite es N<sub>c</sub> = 5.14, N<sub>q</sub> = 1, N<sub>γ</sub> = 0.</p>`;
      else {
        h += eq('', `N<sub>q</sub> = tan²(45° + φ/2)·e<sup>π tan φ</sup> = tan²(${dg(45 + r.phi / 2)}) × e<sup>π × ${t4(tand(r.phi))}</sup> = <b>${t4(N.Nq)}</b>`);
        h += eq('', `N<sub>c</sub> = (N<sub>q</sub> − 1)·cot φ = (${t4(N.Nq)} − 1)/${t4(tand(r.phi))} = <b>${t4(N.Nc)}</b>`);
        h += N.ng === 'vesic' ? eq('', `N<sub>γ</sub> = 2(N<sub>q</sub> + 1)·tan φ = 2(${t4(N.Nq)} + 1) × ${t4(tand(r.phi))} = <b>${t4(N.Ng)}</b>`)
          : eq('', `N<sub>γ</sub> = (N<sub>q</sub> − 1)·tan(1.4φ) = (${t4(N.Nq)} − 1) × tan(${dg(1.4 * r.phi)}) = <b>${t4(N.Ng)}</b>`);
      }
    }
    P.push({ title: 'Factores de capacidad de carga', html: h });

    // 5. factores de forma, profundidad e inclinación
    if (z.method !== 'terzaghi') {
      const f = r.fac, Bs = r.Bp, Ls = strip ? null : r.Lp;
      h = '';
      const BLtxt = strip ? '0 (corrida)' : `${n('length', Bs)}/${n('length', z.shape === 'circular' ? Bs : Ls)} = ${t4(f.BL)}`;
      if (f.set === 'clase') {
        h += eq('', `K<sub>p</sub> = tan²(45° + φ/2) = <b>${t4(f.Kp)}</b>;  √K<sub>p</sub> = ${t4(Math.sqrt(f.Kp))};  B′/L′ = ${BLtxt};  Df/B = ${n('length', r.Df)}/${n('length', B)} = ${t4(f.DB)}`);
        h += `<h4>Forma</h4>` + eq('', `F<sub>cs</sub> = 1 + 0.2·K<sub>p</sub>·(B/L) = 1 + 0.2 × ${t4(f.Kp)} × ${t4(f.BL)} = <b>${t4(f.cs)}</b>`);
        h += r.phi > 0 ? eq('', `F<sub>qs</sub> = F<sub>γs</sub> = 1 + 0.1·K<sub>p</sub>·(B/L) = <b>${t4(f.qs)}</b>`) : '<p>φ = 0: F<sub>qs</sub> = F<sub>γs</sub> = 1.</p>';
        h += `<h4>Profundidad</h4>` + eq('', `F<sub>cd</sub> = 1 + 0.2·√K<sub>p</sub>·(Df/B) = 1 + 0.2 × ${t4(Math.sqrt(f.Kp))} × ${t4(f.DB)} = <b>${t4(f.cd)}</b>`);
        h += r.phi > 0 ? eq('', `F<sub>qd</sub> = F<sub>γd</sub> = 1 + 0.1·√K<sub>p</sub>·(Df/B) = <b>${t4(f.qd)}</b>`) : '<p>φ = 0: F<sub>qd</sub> = F<sub>γd</sub> = 1.</p>';
      } else {
        h += `<h4>Forma</h4>` + eq('', `B′/L′ = ${BLtxt}`);
        h += eq('', `F<sub>cs</sub> = 1 + (B/L)(N<sub>q</sub>/N<sub>c</sub>) = 1 + ${t4(f.BL)} × ${t4(N.Nq)}/${t4(N.Nc)} = <b>${t4(f.cs)}</b>`);
        h += eq('', `F<sub>qs</sub> = 1 + (B/L)·tan φ = <b>${t4(f.qs)}</b>;  F<sub>γs</sub> = 1 − 0.4(B/L) = <b>${t4(f.gs)}</b>`);
        h += `<h4>Profundidad</h4><p>Df/B = ${t4(f.DB)} ${f.deep ? '> 1: se usa tan⁻¹(Df/B) = ' + t4(f.k) + ' rad' : '≤ 1'}.</p>`;
        h += eq('', `F<sub>cd</sub> = 1 + 0.4·${f.deep ? 'tan⁻¹(Df/B)' : '(Df/B)'} = <b>${t4(f.cd)}</b>`);
        h += eq('', `F<sub>qd</sub> = 1 + 2 tan φ (1 − sen φ)²·${f.deep ? 'tan⁻¹(Df/B)' : '(Df/B)'} = <b>${t4(f.qd)}</b>;  F<sub>γd</sub> = 1`);
      }
      h += `<h4>Inclinación</h4>`;
      h += f.beta > 0 ? eq('', `F<sub>ci</sub> = F<sub>qi</sub> = (1 − β/90°)² = (1 − ${dg(f.beta)}/90°)² = <b>${t4(f.ci)}</b>;  F<sub>γi</sub> = (1 − β/φ)² = <b>${t4(f.gi)}</b>`) : '<p>Carga vertical (β = 0): F<sub>ci</sub> = F<sub>qi</sub> = F<sub>γi</sub> = 1.</p>';
      P.push({ title: 'Factores de forma, profundidad e inclinación', html: h });
    }

    // 6. capacidad última
    const capHtml = r => {
    let h = '';
    if (z.method === 'terzaghi') {
      const co = r.co, cS = co[0] === 1 ? '' : co[0] === 1.3 ? '1.3' : co[0] === 0.867 ? '0.867' : '⅔', gS = co[1] === 0.5 ? '½' : String(co[1]);
      h += eq('Terzaghi', `q<sub>u</sub> = ${cS}c·N<sub>c</sub> + q·N<sub>q</sub> + ${gS}γ·B·N<sub>γ</sub>`);
      h += eq('', `q<sub>u</sub> = ${cS ? cS + ' × ' : ''}${n('press', r.c)} × ${t4(N.Nc)} + ${n('press', r.q)} × ${t4(N.Nq)} + ${gS} × ${n('gamma', r.gN)} × ${n('length', r.Bg)} × ${t4(N.Ng)}`);
    } else {
      const f = r.fac;
      h += eq(z.method === 'meyerhof' ? 'Meyerhof' : 'General', 'q<sub>u</sub> = c·N<sub>c</sub>·F<sub>cs</sub>F<sub>cd</sub>F<sub>ci</sub> + q·N<sub>q</sub>·F<sub>qs</sub>F<sub>qd</sub>F<sub>qi</sub> + ½γ·B′·N<sub>γ</sub>·F<sub>γs</sub>F<sub>γd</sub>F<sub>γi</sub>');
      h += eq('', `q<sub>u</sub> = ${n('press', r.c)} × ${t4(N.Nc)} × ${t4(f.cs)} × ${t4(f.cd)} × ${t4(f.ci)} + ${n('press', r.q)} × ${t4(N.Nq)} × ${t4(f.qs)} × ${t4(f.qd)} × ${t4(f.qi)} + ½ × ${n('gamma', r.gN)} × ${n('length', r.Bp)} × ${t4(N.Ng)} × ${t4(f.gs)} × ${t4(f.gd)} × ${t4(f.gi)}`);
    }
    h += eq('', `q<sub>u</sub> = ${n('press', r.terms[0], 2)} + ${n('press', r.terms[1], 2)} + ${n('press', r.terms[2], 2)} = <b>${n('press', r.qu, 2)}</b>`, up);
    h += `<p class="rnote">Aporte de cada término: cohesión ${U.trim(100 * r.terms[0] / r.qu, 1)} %, sobrecarga ${U.trim(100 * r.terms[1] / r.qu, 1)} %, peso del suelo ${U.trim(100 * r.terms[2] / r.qu, 1)} %.</p>`;
    return h;
    };

    // 7. FS y capacidad admisible
    const fsHtml = r => {
    let h = eq('Carga última', `Q<sub>u</sub> = q<sub>u</sub>·A′ = ${n('press', r.qu, 2)} × ${t4(U.fromSI('length', U.fromSI('length', r.Ap)))} = <b>${n(fk, r.Qu, 2)}</b>`, U.u(fk));
    h += eq('Admisible bruta', `q<sub>adm</sub> = q<sub>u</sub>/FS = ${n('press', r.qu, 2)}/${U.trim(r.FSreq, 2)} = <b>${n('press', r.qadm, 2)}</b>`, up);
    h += eq('Última neta', `q<sub>neta(u)</sub> = q<sub>u</sub> − q = ${n('press', r.qu, 2)} − ${n('press', r.q, 2)} = ${n('press', r.qnet, 2)}`, up);
    h += eq('Admisible neta', `q<sub>adm(neta)</sub> = (q<sub>u</sub> − q)/FS = <b>${n('press', r.qadmNet, 2)}</b>`, up);
    h += eq('Carga admisible', `Q<sub>adm</sub> = q<sub>adm</sub>·A′ = <b>${n(fk, r.Qadm, 2)}</b>`, U.u(fk));
    if (r.Q) {
      h += eq('FS respecto a la carga', `FS = Q<sub>u</sub>/Q = ${n(fk, r.Qu, 2)}/${n(fk, r.Q, 2)} = <b>${U.trim(r.FSQ, 2)}</b>`, r.FSQ >= r.FSreq ? `≥ ${U.trim(r.FSreq, 2)} ✓` : `< ${U.trim(r.FSreq, 2)} ✗`);
      if (r.FSq && r.eccentric) h += eq('FS respecto a q<sub>máx</sub>', `FS = q<sub>u</sub>/q<sub>máx</sub> = ${n('press', r.qu, 2)}/${n('press', r.press.qmax, 2)} = <b>${U.trim(r.FSq, 2)}</b>`, r.FSq >= r.FSreq ? `≥ ${U.trim(r.FSreq, 2)} ✓` : `< ${U.trim(r.FSreq, 2)} ✗`);
      h += `<p>${r.FSQ >= r.FSreq && (!r.FSq || r.FSq >= r.FSreq) ? '<b>La zapata cumple</b> la verificación de capacidad portante.' : '<b>La zapata no cumple</b>: hay que aumentar sus dimensiones o su profundidad.'}</p>`;
    }
    return h;
    };
    const note = `<p class="rnote">Además de la capacidad portante hay que verificar los asentamientos: cumplir capacidad no garantiza cumplir servicio.</p>`;
    if (!multi) {
      P.push({ title: 'Capacidad de carga última', html: capHtml(r) });
      P.push({ title: 'Factor de seguridad y capacidad admisible', html: fsHtml(r) + note });
    } else {
      cases.forEach((c, i) => {
        P.push({ title: `Posición ${i + 1}: ${c.label}`, html: `<h3>Sobrecarga y peso unitario</h3>${waterHtml(c.r)}<h3>Capacidad de carga última</h3>${capHtml(c.r)}<h3>Factor de seguridad y capacidad admisible</h3>${fsHtml(c.r)}` });
      });
      const fq = v => n(fk, v, 2);
      let hh = `<table class="rtbl"><tr><th>Posición del NF</th><th>Caso</th><th>q (${up})</th><th>γ en Nγ (${U.u('gamma')})</th><th>q<sub>u</sub> (${up})</th><th>Q<sub>u</sub> (${U.u(fk)})</th><th>q<sub>adm</sub> (${up})</th><th>Q<sub>adm</sub> (${U.u(fk)})</th>${r.Q ? '<th>FS = Q<sub>u</sub>/Q</th>' : ''}</tr>`;
      cases.forEach(c => {
        const x = c.r;
        hh += `<tr><td>${c.short}</td><td>${['—', 'I', 'II', 'III'][x.case]}</td><td>${n('press', x.q, 2)}</td><td>${n('gamma', x.gN, 3)}</td><td><b>${n('press', x.qu, 2)}</b></td><td>${fq(x.Qu)}</td><td>${n('press', x.qadm, 2)}</td><td>${fq(x.Qadm)}</td>${r.Q ? `<td class="${x.FSQ >= x.FSreq ? 'okv' : 'badv'}"><b>${U.trim(x.FSQ, 2)}</b></td>` : ''}</tr>`;
      });
      hh += '</table>';
      const worst = cases.reduce((a, c) => (c.r.qu < a.r.qu ? c : a));
      hh += `<p>La condición más desfavorable es <b>${worst.label}</b> (q<sub>u</sub> = ${nu('press', worst.r.qu, 2)}).${r.Q ? (cases.every(c => c.r.FSQ >= c.r.FSreq) ? ' La zapata cumple en todas las posiciones.' : ' La zapata <b>no cumple</b> en alguna posición.') : ''}</p>` + note;
      P.push({ title: 'Resumen: comparación de las posiciones del nivel freático', html: hh });
    }
    return doc;
  }

  /** Posiciones del nivel freático a comparar: la principal, las adicionales y, si se pidió, sin nivel freático. */
  function nfCases(z, r0) {
    if (!z.nfOn || (!(z.nfAlt || []).some(ok) && !z.nfNone)) return [{ r: r0 }];
    const B = r0.Bfinal || r0.B, ul = U.u('length');
    const lab = d => (d == null ? 'sin nivel freático' : `nivel freático a ${U.showTrim('length', d, 3)} de la superficie`);
    const short = d => (d == null ? 'Sin NF' : `${U.showTrim('length', d, 3, false)} ${ul}`);
    const list = [{ d: z.Dw, r: r0 }];
    (z.nfAlt || []).filter(ok).forEach(d => list.push({ d }));
    if (z.nfNone) list.push({ d: null });
    return list.map(c => {
      if (!c.r) {
        const zc = Object.assign({}, z, { design: false, B, L: z.shape === 'rectangular' ? r0.L : z.L, nfOn: c.d != null, Dw: c.d });
        c.r = analyze(zc);
      }
      c.label = lab(c.d); c.short = short(c.d);
      return c;
    }).filter(c => !c.r.errors.length);
  }

  ARM.soilFooting = { analyze, run, design, terzaghiN, generalN, factors, contact, defaults, effArea, model, SHAPES };
  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.zapatas = {
    panel, change, click,
    svg(w, h) { const z = model(); return z.part === 'asent' ? ARM.soilFootingSettle.figure(z, w, h, 'soil-canvas') : figure(z, w, h, 'soil-canvas'); },
    reset() { S.model.zap = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { S.model.zap = Object.assign(defaults(), JSON.parse(JSON.stringify(ex.data))); } })),
  };
})(window.ARM = window.ARM || {});
