/* FEYStruc — modo Suelos: tema «Asentamientos».
   Tres partes: asentamiento elástico de un área flexible, asentamiento por consolidación de un estrato de arcilla
   (primaria, por subestratos, y secundaria) y tiempo de consolidación (Tv, U, isócronas).
   Unidades internas: kN, m, kPa; Cv en m²/año y t en años (se muestran en la unidad de tiempo elegida). */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil, F = ARM.fmt;
  const PI = Math.PI, log10 = Math.log10;
  const ok = v => v != null && isFinite(v);
  const Hh = () => ARM.soilUI.h;
  const FSt = () => ARM.soilFootingSettle, INC = () => ARM.soilIncrement;

  /* ================= datos ================= */
  const TU = { año: [1, 'años', 'año'], dia: [1 / 365, 'días', 'día'], h: [1 / 8760, 'h', 'h'], min: [1 / 525600, 'min', 'min'], s: [1 / 31536000, 's', 's'] };
  function defaults() {
    return {
      mode: 'el',
      el: { shape: 'rectangular', B: null, L: null, q0: null, Es: null, mu: null, H: null, Sadm: null },
      co: {
        layers: [], hasNf: false, nf: null, gw: 9.81,
        clay: { H: null, g: null, gsat: null, e0: null, Cc: null, Cs: null, hist: 'NC', pcMode: 'pc', pc: null, OCR: null, n: 1 },
        load: { type: 'uniforme', q0: null, B: null, L: null, Df: null },
        sec: { on: false, Ca: null, t1: null, t2: null },
      },
      ti: { H: null, drain: 'doble', Cv: null, Sc: null, tu: 'año', ts: [], Us: [] },
    };
  }
  function model() {
    if (!S.model.sett) S.model.sett = defaults();
    const d = defaults(), m = S.model.sett;
    Object.keys(d).forEach(k => { if (m[k] == null) m[k] = d[k]; });
    ['el', 'co', 'ti'].forEach(p => Object.keys(d[p]).forEach(k => { if (m[p][k] == null && d[p][k] != null) m[p][k] = d[p][k]; }));
    ['clay', 'load', 'sec'].forEach(p => Object.keys(d.co[p]).forEach(k => { if (!(k in m.co[p])) m.co[p][k] = d.co[p][k]; }));
    return m;
  }
  const EXAMPLES = [
    { name: 'Área flexible 1 × 2 m con 150 kPa sobre suelo muy profundo (Es = 10 000 kPa, μ = 0.3)', mode: 'el',
      data: { el: { shape: 'rectangular', B: 1, L: 2, q0: 150, Es: 10000, mu: 0.3, H: null, Sadm: 0.025 } } },
    { name: 'Área flexible 1 × 2 m con 150 kPa sobre un estrato de 5 m apoyado en roca', mode: 'el',
      data: { el: { shape: 'rectangular', B: 1, L: 2, q0: 150, Es: 10000, mu: 0.3, H: 5, Sadm: null } } },
    { name: 'Zapata 1 × 2 m (q0 = 150 kPa, Df = 1 m) sobre arcilla normalmente consolidada de 2.5 m', mode: 'co',
      data: { co: { layers: [{ name: 'Arena', type: 'arena', h: 3, g: 16.5, gsat: 17.5 }], hasNf: true, nf: 2.5, gw: 9.81,
        clay: { H: 2.5, g: null, gsat: 16, e0: 0.8, Cc: 0.32, Cs: 0.09, hist: 'NC', pcMode: 'pc', pc: null, OCR: null, n: 1 },
        load: { type: 'rect', q0: 150, B: 1, L: 2, Df: 1 }, sec: { on: false, Ca: null, t1: null, t2: null } } } },
    { name: 'Relleno extenso de 60 kPa sobre arcilla sobreconsolidada de 6 m (3 subestratos y consolidación secundaria)', mode: 'co',
      data: { co: { layers: [{ name: 'Arena', type: 'arena', h: 3, g: 17, gsat: 19 }], hasNf: true, nf: 1.5, gw: 9.81,
        clay: { H: 6, g: null, gsat: 18.5, e0: 0.9, Cc: 0.35, Cs: 0.06, hist: 'SC', pcMode: 'pc', pc: 90, OCR: null, n: 3 },
        load: { type: 'uniforme', q0: 60, B: null, L: null, Df: null }, sec: { on: true, Ca: 0.012, t1: 2, t2: 20 } } } },
    { name: 'Tiempo de consolidación: arcilla de 4 m con doble drenaje, Cv = 2 m²/año, Sc = 120 mm', mode: 'ti',
      data: { ti: { H: 4, drain: 'doble', Cv: 2, Sc: 0.12, tu: 'año', ts: [0.5, 1, 2, 5], Us: [50, 90] } } },
  ];

  /* ================= utilidades ================= */
  const lf = () => U.toSI('length', 1);
  const tuOf = m => TU[m.ti.tu] || TU.año;
  const cvToUser = (v, m) => v / (lf() * lf()) * tuOf(m)[0];
  const cvFromUser = (v, m) => v * lf() * lf() / tuOf(m)[0];
  const tToUser = (t, m) => t / tuOf(m)[0];
  const tFromUser = (v, m) => v * tuOf(m)[0];
  const cvUnit = m => U.u('length') + '²/' + tuOf(m)[2];
  const UofTv = Tv => FSt().UofTv(Tv);
  const TvOfU = Uu => FSt().TvOfU(Uu);
  /** exceso de presión de poros relativo Δu/Δu0 a la profundidad relativa Z = z/Hdr (exceso inicial uniforme) */
  function uRel(Z, Tv) {
    if (Tv <= 0) return Z > 0 && Z < 2 ? 1 : 0;
    let s = 0;
    for (let m = 0; m < 200; m++) { const M = (2 * m + 1) * PI / 2; s += (2 / M) * Math.sin(M * Z) * Math.exp(-M * M * Tv); }
    return Math.max(0, Math.min(1, s));
  }

  /* ================= cálculo: asentamiento elástico ================= */
  function elastic(e) {
    const r = { errors: [], warnings: [] }, miss = t => { r.errors.push(t); r.incomplete = true; };
    const shape = e.shape, strip = shape === 'corrida', circ = shape === 'circular';
    if (!(e.B > 0)) miss(circ ? 'Indica el diámetro B del área cargada.' : 'Indica el ancho B del área cargada.');
    if (shape === 'rectangular' && !(e.L > 0)) miss('Indica el largo L del área cargada.');
    if (!(e.q0 > 0)) miss('Indica la presión q0 sobre el área.');
    if (!(e.Es > 0)) miss('Indica el módulo de elasticidad Es del suelo.');
    if (!ok(e.mu)) miss('Indica la relación de Poisson μ.');
    if (r.errors.length) return r;
    if (!(e.mu >= 0 && e.mu < 0.5)) { r.errors.push('La relación de Poisson debe estar entre 0 y 0.5.'); return r; }
    const fin = e.H > 0;
    if (strip && !fin) { r.errors.push('En un área corrida sobre un suelo muy profundo el asentamiento elástico no es finito: indica el espesor H del estrato compresible.'); return r; }
    if (circ && fin) { r.errors.push('Para un área circular sobre un estrato de espesor finito no hay fórmula aquí; deja H vacío (suelo muy profundo).'); return r; }
    let B = e.B, L = shape === 'rectangular' ? e.L : B;
    if (shape === 'rectangular' && L < B) { const t = B; B = L; L = t; r.swapped = true; }
    const q = e.q0, E = e.Es, mu = e.mu, k = q / E, Lc = strip ? 1000 * B : L;
    Object.assign(r, { shape, strip, circ, fin, B, L: strip ? Infinity : L, H: e.H, q, E, mu });
    const brk = f => (1 - mu * mu) * f.F1 + (1 - mu - 2 * mu * mu) * f.F2;
    /** asentamiento bajo la esquina de un rectángulo a × b cargado */
    const corner = (a, b) => {
      if (a <= 1e-12 || b <= 1e-12) return 0;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (!fin) return k * (1 - mu * mu) * lo * FSt().alphaHarr(hi / lo) / 2;
      return k * lo * brk(FSt().steinF(hi / lo, e.H / lo));
    };
    if (circ) {
      r.center = k * B * (1 - mu * mu); r.avg = 0.85 * r.center; r.rigid = 0.88 * r.center;
    } else {
      r.center = 4 * corner(B / 2, Lc / 2);
      r.corner = corner(B, Lc);
      if (!fin) { r.m1 = L / B; r.alpha = FSt().alphaHarr(r.m1); }
      else { r.mp = strip ? 1000 : L / B; r.fc = FSt().steinF(r.mp, e.H / (B / 2)); r.fe = FSt().steinF(r.mp, e.H / B); r.brk = brk; }
      if (!strip) {
        const N = 30;
        let s = 0;
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
          const x = (i + 0.5) * B / N, y = (j + 0.5) * L / N;
          s += corner(x, y) + corner(B - x, y) + corner(x, L - y) + corner(B - x, L - y);
        }
        r.avg = s / (N * N);
        if (!fin) { r.alphaAvg = r.avg / (k * (1 - mu * mu) * B); r.rigid = 0.93 * r.avg; }
      }
      // perfil de asentamientos a lo largo del eje que pasa por el centro (dirección de B)
      r.prof = x => {
        const a = Math.abs(x), hb = B / 2, hl = Lc / 2;
        return a <= hb ? 2 * (corner(hb - a, hl) + corner(hb + a, hl)) : 2 * (corner(a + hb, hl) - corner(a - hb, hl));
      };
    }
    r.Sadm = e.Sadm > 0 ? e.Sadm : null;
    return r;
  }

  /* ================= cálculo: consolidación ================= */
  /** esfuerzos a la profundidad d en la columna de estratos (σ, u, σ′ y los términos γ·h de σ) */
  function walk(stack, nf, gw, d) {
    let s = 0, top = 0;
    const terms = [];
    for (const l of stack) {
      if (d <= top + 1e-12) break;
      const bot = top + l.h, b = Math.min(bot, d);
      if (nf == null || nf >= b) { s += l.g * (b - top); terms.push([l.g, b - top]); }
      else if (nf <= top) { s += l.gsat * (b - top); terms.push([l.gsat, b - top]); }
      else { s += l.g * (nf - top) + l.gsat * (b - nf); terms.push([l.g, nf - top], [l.gsat, b - nf]); }
      top = bot;
    }
    const u = nf != null && d > nf ? gw * (d - nf) : 0;
    return { s, u, se: s - u, terms };
  }
  function loadD(ld, zz) {
    const q = ld.q0, z = Math.max(zz, 1e-6);
    if (ld.type === 'uniforme') return q;
    if (zz <= 1e-9) return q;
    if (ld.type === 'circ') return INC().circAxis(q, ld.B, z);
    if (ld.type === 'corrida') { const b = Math.atan(ld.B / (2 * z)); return (q / PI) * (2 * b + Math.sin(2 * b)); }
    return INC().rectD(q, ld.B, ld.type === 'cuadrada' ? ld.B : ld.L, 0, 0, z);
  }
  function consol(c) {
    const r = { errors: [], warnings: [] }, miss = t => { r.errors.push(t); r.incomplete = true; };
    const cl = c.clay, ld = c.load, sec = c.sec, gw = c.gw > 0 ? c.gw : 9.81;
    const nf = c.hasNf && ok(c.nf) ? c.nf : null;
    if (c.hasNf && !ok(c.nf)) miss('Indica la profundidad del nivel freático.');
    c.layers.forEach((l, i) => { if (!(l.h > 0)) miss(`Indica el espesor del estrato ${i + 1}.`); });
    if (!(cl.H > 0)) miss('Indica el espesor Hc de la arcilla.');
    if (!(cl.e0 > 0)) miss('Indica la relación de vacíos inicial e0 de la arcilla.');
    if (!(cl.Cc > 0)) miss('Indica el índice de compresión Cc.');
    if (cl.hist === 'SC') {
      if (!(cl.Cs > 0)) miss('Indica el índice de expansibilidad Cs.');
      if (cl.pcMode === 'OCR' ? !(cl.OCR >= 1) : !(cl.pc > 0)) miss(cl.pcMode === 'OCR' ? 'Indica la razón de sobreconsolidación OCR (≥ 1).' : 'Indica el esfuerzo de preconsolidación σ′c.');
    }
    if (!(ld.q0 > 0)) miss(ld.type === 'uniforme' ? 'Indica el incremento de esfuerzo Δσ de la carga extensa.' : 'Indica la presión neta q0 del área cargada.');
    if (ld.type !== 'uniforme') {
      if (!(ld.B > 0)) miss(ld.type === 'circ' ? 'Indica el diámetro B del área cargada.' : 'Indica el ancho B del área cargada.');
      if (ld.type === 'rect' && !(ld.L > 0)) miss('Indica el largo L del área cargada.');
    }
    if (r.errors.length) return r;
    const stack = c.layers.map((l, i) => ({ name: l.name || S.TYPES[l.type || 'arena'].name, type: l.type || 'arena', h: l.h, g: l.g, gsat: l.gsat, i }));
    stack.push({ name: 'Arcilla', type: 'arcilla', h: cl.H, g: cl.g, gsat: cl.gsat, clay: true });
    let top = 0;
    stack.forEach(l => {
      const bot = top + l.h, who = l.clay ? 'de la arcilla' : `del estrato ${l.i + 1}`;
      if ((nf == null || nf > top + 1e-9) && !(l.g > 0)) miss(`Indica γ ${who} (parte sobre el nivel freático).`);
      if (nf != null && nf < bot - 1e-9 && !(l.gsat > 0)) miss(`Indica γsat ${who} (parte bajo el nivel freático).`);
      l.top = top; l.bot = bot; top = bot;
    });
    if (r.errors.length) return r;
    const zt = stack[stack.length - 1].top, zb = zt + cl.H, Df = ld.type === 'uniforme' ? 0 : (ld.Df > 0 ? ld.Df : 0);
    if (ld.type !== 'uniforme' && Df > zt + 1e-9) { r.errors.push('El área cargada debe quedar por encima de la arcilla (Df ≤ profundidad del techo de la arcilla).'); return r; }
    Object.assign(r, { stack, nf, gw, zt, zb, Df, ld });
    r.st = d => walk(stack, nf, gw, d);
    r.ds = d => loadD(ld, d - Df);
    const n = Math.max(1, Math.min(20, Math.round(cl.n) || 1)), hs = cl.H / n;
    r.n = n; r.hs = hs;
    r.subs = [];
    let Sc = 0;
    for (let i = 0; i < n; i++) {
      const s = { i, t: zt + i * hs, b: zt + (i + 1) * hs };
      s.m = (s.t + s.b) / 2;
      s.w = r.st(s.m); s.p0 = s.w.se;
      if (!(s.p0 > 0)) { r.errors.push('El esfuerzo efectivo inicial en la arcilla resulta nulo o negativo; revisa los pesos unitarios.'); return r; }
      if (ld.type === 'uniforme') { s.dp = ld.q0; }
      else { s.dt = r.ds(s.t); s.dm = r.ds(s.m); s.db = r.ds(s.b); s.dp = (s.dt + 4 * s.dm + s.db) / 6; }
      s.pf = s.p0 + s.dp;
      const kk = hs / (1 + cl.e0);
      if (cl.hist === 'SC') s.pc = cl.pcMode === 'OCR' ? cl.OCR * s.p0 : cl.pc;
      if (cl.hist !== 'SC' || s.pc <= s.p0 + 1e-9) {
        s.kind = 'NC'; s.S = cl.Cc * kk * log10(s.pf / s.p0);
        if (cl.hist === 'SC') r.warnings.push(`Subestrato ${i + 1}: σ′c ≤ p0, se comporta como normalmente consolidado.`);
      } else if (s.pf <= s.pc) { s.kind = 'SC1'; s.S = cl.Cs * kk * log10(s.pf / s.p0); }
      else { s.kind = 'SC2'; s.S1 = cl.Cs * kk * log10(s.pc / s.p0); s.S2 = cl.Cc * kk * log10(s.pf / s.pc); s.S = s.S1 + s.S2; }
      Sc += s.S;
      r.subs.push(s);
    }
    r.Sc = Sc;
    if (sec.on) {
      if (!(sec.Ca > 0)) miss('Indica el índice de compresión secundaria Cα.');
      if (!(sec.t1 > 0)) miss('Indica el tiempo t1 al final de la consolidación primaria.');
      if (!(sec.t2 > 0)) miss('Indica el tiempo t2 hasta el que se calcula la consolidación secundaria.');
      if (r.errors.length) return r;
      if (sec.t2 <= sec.t1) { r.errors.push('El tiempo t2 debe ser mayor que t1.'); return r; }
      const de = Sc * (1 + cl.e0) / cl.H, ep = cl.e0 - de, Cap = sec.Ca / (1 + ep);
      r.sec = { de, ep, Cap, Ss: Cap * cl.H * log10(sec.t2 / sec.t1) };
    }
    r.S = Sc + (r.sec ? r.sec.Ss : 0);
    return r;
  }

  /* ================= cálculo: tiempo ================= */
  function timeCalc(m) {
    const ti = m.ti, r = { errors: [], warnings: [] }, miss = t => { r.errors.push(t); r.incomplete = true; };
    if (!(ti.H > 0)) miss('Indica el espesor Hc del estrato de arcilla.');
    if (!(ti.Cv > 0)) miss('Indica el coeficiente de consolidación Cv.');
    if (r.errors.length) return r;
    r.Hdr = ti.drain === 'simple' ? ti.H : ti.H / 2;
    r.Sc = ti.Sc > 0 ? ti.Sc : null;
    const tOf = Uu => TvOfU(Uu) * r.Hdr * r.Hdr / ti.Cv;
    r.t50 = tOf(50); r.t90 = tOf(90);
    r.ts = (ti.ts || []).filter(t => t > 0).map(t => { const Tv = ti.Cv * t / (r.Hdr * r.Hdr), Uu = UofTv(Tv); return { t, Tv, U: Uu, S: r.Sc != null ? Uu / 100 * r.Sc : null }; });
    r.Us = (ti.Us || []).filter(u => u > 0 && u < 100).map(u => { const Tv = TvOfU(u); return { U: u, Tv, t: tOf(u), S: r.Sc != null ? u / 100 * r.Sc : null }; });
    return r;
  }

  function run(m) { return m.mode === 'el' ? elastic(m.el) : m.mode === 'co' ? consol(m.co) : timeCalc(m); }

  /* ================= panel ================= */
  function sel(label, attr, cur, items) {
    return `<label class="field"><span>${label}</span><select ${attr}>${items.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }
  const SHAPES = [['rectangular', 'Rectangular'], ['cuadrada', 'Cuadrada'], ['circular', 'Circular'], ['corrida', 'Corrida']];
  function panel() {
    const m = model(), h = Hh(), r = run(m);
    const ul = U.u('length'), up = U.u('press'), ug = U.u('gamma'), ud = U.u('disp');
    const s = v => U.show('disp', v, 2);
    let x = h.seg('mode', m.mode, [['el', 'Elástico'], ['co', 'Consolidación'], ['ti', 'Tiempo']]);
    if (m.mode === 'el') {
      const e = m.el;
      x += `<div class="card"><h3>Área cargada (flexible)</h3><div class="grid2">${sel('Forma', 'data-e="shape"', e.shape, SHAPES)}<span></span>
        ${h.num(e.shape === 'circular' ? 'Diámetro B' : 'Ancho B', 'data-e="B"', 'length', e.B, ul)}${e.shape === 'rectangular' ? h.num('Largo L', 'data-e="L"', 'length', e.L, ul) : '<span></span>'}
        ${h.num('Presión neta q0', 'data-e="q0"', 'press', e.q0, up)}<span></span></div></div>`;
      x += `<div class="card"><h3>Suelo</h3><div class="grid2">
        ${h.num('Módulo de elasticidad Es', 'data-e="Es"', 'press', e.Es, up)}${h.num('Relación de Poisson μ', 'data-e="mu"', null, e.mu, '')}
        ${h.num('Espesor H del estrato compresible', 'data-e="H" placeholder="muy profundo"', 'length', e.H, ul)}${h.num('Asentamiento admisible', 'data-e="Sadm" placeholder="opcional"', 'disp', e.Sadm, ud)}</div>
        <p class="rnote">H vacío = suelo muy profundo (H = ∞). Con un estrato rígido a la profundidad H se usan los factores de Steinbrenner.</p></div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
          <tr><td>Centro (flexible)</td><td><b>${s(r.center)}</b></td></tr>
          ${r.corner != null ? `<tr><td>Esquina (flexible)</td><td>${s(r.corner)}</td></tr>` : ''}
          ${r.avg != null ? `<tr><td>Promedio (flexible)</td><td>${s(r.avg)}</td></tr>` : ''}
          ${r.rigid != null ? `<tr><td>Cimentación rígida (aprox.)</td><td>${s(r.rigid)}</td></tr>` : ''}
          ${r.Sadm ? `<tr><td>Admisible</td><td>${s(r.Sadm)} ${r.center <= r.Sadm ? '✓' : '✗'}</td></tr>` : ''}
          </table>${r.swapped ? '<p class="rnote">Se tomó B como el lado menor del rectángulo.</p>' : ''}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
      return x;
    }
    if (m.mode === 'co') {
      const c = m.co, cl = c.clay, ld = c.load;
      x += `<div class="card"><h3>Condiciones</h3><div class="grid2">${h.num('Peso unitario del agua γ<sub>w</sub>', 'data-c="gw"', 'gamma', c.gw, ug)}<span></span></div>
        <label class="check"><input type="checkbox" data-c="hasNf"${c.hasNf ? ' checked' : ''}> Hay nivel freático</label>
        ${c.hasNf ? h.num('Profundidad del nivel freático', 'data-c="nf"', 'length', c.nf, ul) : ''}</div>`;
      x += `<div class="card"><h3>Estratos sobre la arcilla <small>de arriba hacia abajo</small></h3>`;
      if (!c.layers.length) x += `<p class="empty-note">Si la arcilla está en la superficie, no agregues estratos.</p>`;
      c.layers.forEach((l, i) => {
        x += `<div class="sec-item soil-layer"><div class="sl-head"><span class="sl-sw" style="background:${S.TYPES[l.type || 'arena'].fill}"></span><b>Estrato ${i + 1}</b><span class="sp"></span>
          <button class="tbtn icon sm" data-act="dellay" data-i="${i}" title="Eliminar estrato">✕</button></div><div class="grid2">
          <label class="field"><span>Tipo</span><select data-ly="${i}" data-f="type">${Object.keys(S.TYPES).filter(k => k !== 'roca').map(k => `<option value="${k}"${k === (l.type || 'arena') ? ' selected' : ''}>${S.TYPES[k].name}</option>`).join('')}</select></label>
          ${h.num('Espesor h', `data-ly="${i}" data-f="h"`, 'length', l.h, ul)}
          ${h.num('γ (sobre el NF)', `data-ly="${i}" data-f="g" placeholder="—"`, 'gamma', l.g, ug)}${h.num('γ<sub>sat</sub> (bajo el NF)', `data-ly="${i}" data-f="gsat" placeholder="—"`, 'gamma', l.gsat, ug)}</div></div>`;
      });
      x += `<button class="btn block" data-act="addlay">+ Agregar estrato</button></div>`;
      x += `<div class="card"><h3>Estrato de arcilla</h3><div class="grid2">
        ${h.num('Espesor Hc', 'data-cl="H"', 'length', cl.H, ul)}${h.num('Número de subestratos', 'data-cl="n"', null, cl.n, '')}
        ${h.num('γ (sobre el NF)', 'data-cl="g" placeholder="—"', 'gamma', cl.g, ug)}${h.num('γ<sub>sat</sub> (bajo el NF)', 'data-cl="gsat" placeholder="—"', 'gamma', cl.gsat, ug)}
        ${h.num('Relación de vacíos e0', 'data-cl="e0"', null, cl.e0, '')}${h.num('Índice de compresión Cc', 'data-cl="Cc"', null, cl.Cc, '')}
        ${sel('Historia de esfuerzos', 'data-cl="hist"', cl.hist, [['NC', 'Normalmente consolidada'], ['SC', 'Sobreconsolidada']])}
        ${cl.hist === 'SC' ? h.num('Índice de expansibilidad Cs', 'data-cl="Cs"', null, cl.Cs, '') : '<span></span>'}
        ${cl.hist === 'SC' ? sel('Preconsolidación dada como', 'data-cl="pcMode"', cl.pcMode, [['pc', 'Esfuerzo σ′c'], ['OCR', 'Razón OCR']]) + (cl.pcMode === 'OCR' ? h.num('OCR = σ′c/p0', 'data-cl="OCR"', null, cl.OCR, '') : h.num('Preconsolidación σ′c', 'data-cl="pc"', 'press', cl.pc, up)) : ''}
        </div><p class="rnote">Con varios subestratos se calcula p0 y Δp en el centro de cada uno y se suman los asentamientos.</p></div>`;
      x += `<div class="card"><h3>Carga</h3><div class="grid2">${sel('Tipo de carga', 'data-ld="type"', ld.type, [['uniforme', 'Extensa (relleno)'], ['rect', 'Área rectangular'], ['cuadrada', 'Área cuadrada'], ['circ', 'Área circular'], ['corrida', 'Franja (corrida)']])}<span></span>
        ${h.num(ld.type === 'uniforme' ? 'Incremento Δσ (relleno o carga extensa)' : 'Presión neta q0', 'data-ld="q0"', 'press', ld.q0, up)}
        ${ld.type === 'uniforme' ? '<span></span>' : h.num('Profundidad de apoyo Df', 'data-ld="Df" placeholder="0"', 'length', ld.Df, ul)}
        ${ld.type === 'uniforme' ? '' : h.num(ld.type === 'circ' ? 'Diámetro B' : 'Ancho B', 'data-ld="B"', 'length', ld.B, ul) + (ld.type === 'rect' ? h.num('Largo L', 'data-ld="L"', 'length', ld.L, ul) : '<span></span>')}
        </div>${ld.type === 'uniforme' ? '<p class="rnote">Carga extensa: el incremento es el mismo a cualquier profundidad.</p>' : '<p class="rnote">Δp bajo el centro del área (Boussinesq), promediado en cada subestrato con Simpson.</p>'}</div>`;
      x += `<div class="card"><label class="check"><input type="checkbox" data-sc="on"${c.sec.on ? ' checked' : ''}> Consolidación secundaria</label>`;
      if (c.sec.on) x += `<div class="grid2">${h.num('Índice Cα', 'data-sc="Ca"', null, c.sec.Ca, '')}<span></span>${h.num('t1 (fin de la primaria)', 'data-sc="t1"', null, c.sec.t1, 'tiempo')}${h.num('t2', 'data-sc="t2"', null, c.sec.t2, 'misma unidad')}</div>`;
      x += '</div>';
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res"><tr><th>Sub.</th><th>z (${ul})</th><th>p0</th><th>Δp</th><th>S (${ud})</th></tr>`;
        r.subs.forEach(o => { x += `<tr><td>${o.i + 1}</td><td>${U.showTrim('length', o.m, 3, false)}</td><td>${U.show('press', o.p0, 2, false)}</td><td>${U.show('press', o.dp, 2, false)}</td><td>${U.show('disp', o.S, 2, false)}</td></tr>`; });
        x += `</table></div><table class="rtbl soil-res"><tr><td>Consolidación primaria Sc</td><td><b>${s(r.Sc)}</b></td></tr>
          ${r.sec ? `<tr><td>Consolidación secundaria Ss</td><td>${s(r.sec.Ss)}</td></tr><tr><td>Total</td><td><b>${s(r.S)}</b></td></tr>` : ''}</table>
          <p class="rnote">Esfuerzos en ${up}.</p>${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}
          <button class="btn block" data-act="toTime">Llevar Sc y Hc a «Tiempo»</button><button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
      return x;
    }
    // tiempo
    const ti = m.ti, tu = tuOf(m);
    x += `<div class="card"><h3>Estrato de arcilla</h3><div class="grid2">
      ${h.num('Espesor Hc', 'data-t="H"', 'length', ti.H, ul)}${sel('Drenaje', 'data-t="drain"', ti.drain, [['doble', 'Doble (arriba y abajo)'], ['simple', 'Simple (una cara)']])}
      ${sel('Unidad de tiempo', 'data-t="tu"', ti.tu, Object.keys(TU).map(k => [k, TU[k][1]]))}${h.num('Coeficiente de consolidación Cv', 'data-t="Cv"', null, ti.Cv != null ? cvToUser(ti.Cv, m) : null, cvUnit(m))}
      ${h.num('Asentamiento final Sc', 'data-t="Sc" placeholder="opcional"', 'disp', ti.Sc, ud)}<span></span></div></div>`;
    x += `<div class="card"><h3>Tiempos <small>¿qué grado de consolidación hay a un tiempo t?</small></h3>`;
    (ti.ts || []).forEach((t, i) => { x += `<div class="pt-row"><span class="pt-lab">t${i + 1}</span>${h.num('t', `data-tt="${i}"`, null, t != null ? tToUser(t, m) : null, tu[1])}<button class="tbtn icon sm" data-act="delt" data-i="${i}" title="Quitar">✕</button></div>`; });
    x += `<button class="btn block" data-act="addt">+ Agregar tiempo</button></div>`;
    x += `<div class="card"><h3>Grados de consolidación <small>¿cuánto tiempo para llegar a U?</small></h3>`;
    (ti.Us || []).forEach((u, i) => { x += `<div class="pt-row"><span class="pt-lab">U${i + 1}</span>${h.num('U', `data-uu="${i}"`, null, u, '%')}<button class="tbtn icon sm" data-act="delu" data-i="${i}" title="Quitar">✕</button></div>`; });
    x += `<button class="btn block" data-act="addu">+ Agregar U</button></div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      const tt = v => U.trim(tToUser(v, m), 4) + ' ' + tu[1];
      x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
        <tr><td>Trayectoria de drenaje H<sub>dr</sub></td><td>${U.show('length', r.Hdr, 3)}</td></tr>
        <tr><td>t para U = 50 %</td><td>${tt(r.t50)}</td></tr><tr><td>t para U = 90 %</td><td>${tt(r.t90)}</td></tr></table>`;
      if (r.ts.length) { x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>t (${tu[1]})</th><th>Tv</th><th>U (%)</th>${r.Sc != null ? `<th>S (${ud})</th>` : ''}</tr>`; r.ts.forEach(o => { x += `<tr><td>${U.trim(tToUser(o.t, m), 4)}</td><td>${U.trim(o.Tv, 4)}</td><td><b>${U.trim(o.U, 2)}</b></td>${o.S != null ? `<td>${U.show('disp', o.S, 2, false)}</td>` : ''}</tr>`; }); x += '</table></div>'; }
      if (r.Us.length) { x += `<div class="tblwrap"><table class="rtbl soil-res"><tr><th>U (%)</th><th>Tv</th><th>t (${tu[1]})</th>${r.Sc != null ? `<th>S (${ud})</th>` : ''}</tr>`; r.Us.forEach(o => { x += `<tr><td>${U.trim(o.U, 2)}</td><td>${U.trim(o.Tv, 4)}</td><td><b>${U.trim(tToUser(o.t, m), 4)}</b></td>${o.S != null ? `<td>${U.show('disp', o.S, 2, false)}</td>` : ''}</tr>`; }); x += '</table></div>'; }
      x += `<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }

  function change(t) {
    const m = model(), h = Hh();
    const rd = (kind, o = {}) => h.read(t, kind, Object.assign({ allowNull: true, min: 0 }, o));
    if (t.dataset.e === 'shape') { m.el.shape = t.value; return true; }
    if (t.dataset.ld === 'type') { m.co.load.type = t.value; return true; }
    if (t.dataset.e) {
      const k = t.dataset.e, kind = { B: 'length', L: 'length', q0: 'press', Es: 'press', mu: null, H: 'length', Sadm: 'disp' }[k];
      const v = rd(kind); if (v !== undefined) m.el[k] = v; return true;
    }
    const c = m.co;
    if (t.dataset.c) {
      const k = t.dataset.c;
      if (k === 'hasNf') { c.hasNf = t.checked; return true; }
      const v = rd(k === 'gw' ? 'gamma' : 'length'); if (v !== undefined) c[k] = k === 'gw' && v == null ? 9.81 : v; return true;
    }
    if (t.dataset.ly != null) {
      const l = c.layers[+t.dataset.ly], f = t.dataset.f;
      if (f === 'type') { l.type = t.value; l.name = S.TYPES[t.value].name; return true; }
      const v = rd(f === 'h' ? 'length' : 'gamma'); if (v !== undefined) l[f] = v; return true;
    }
    if (t.dataset.cl) {
      const k = t.dataset.cl;
      if (k === 'hist' || k === 'pcMode') { c.clay[k] = t.value; return true; }
      const kind = { H: 'length', g: 'gamma', gsat: 'gamma', pc: 'press' }[k] || null;
      let v = rd(kind); if (v === undefined) return true;
      if (k === 'n') v = v == null ? 1 : Math.max(1, Math.min(20, Math.round(v)));
      c.clay[k] = v; return true;
    }
    if (t.dataset.ld) { const k = t.dataset.ld, v = rd(k === 'q0' ? 'press' : 'length'); if (v !== undefined) c.load[k] = v; return true; }
    if (t.dataset.sc) {
      const k = t.dataset.sc;
      if (k === 'on') { c.sec.on = t.checked; return true; }
      const v = rd(null); if (v !== undefined) c.sec[k] = v; return true;
    }
    const ti = m.ti;
    if (t.dataset.t) {
      const k = t.dataset.t;
      if (k === 'drain' || k === 'tu') { ti[k] = t.value; return true; }
      let v = rd(k === 'H' ? 'length' : k === 'Sc' ? 'disp' : null); if (v === undefined) return true;
      if (k === 'Cv' && v != null) v = cvFromUser(v, m);
      ti[k] = v; return true;
    }
    if (t.dataset.tt != null) { const v = rd(null); if (v !== undefined) ti.ts[+t.dataset.tt] = v == null ? null : tFromUser(v, m); return true; }
    if (t.dataset.uu != null) { const v = rd(null, { min: 0 }); if (v !== undefined) ti.Us[+t.dataset.uu] = v == null ? null : Math.min(v, 99.99); return true; }
    return false;
  }
  function click(act, b) {
    const m = model(), i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    if (act === 'seg:shape') { m.el.shape = b.dataset.segv; return true; }
    if (act === 'seg:ltype') { m.co.load.type = b.dataset.segv; return true; }
    switch (act) {
      case 'addlay': m.co.layers.push({ name: 'Arena', type: 'arena', h: null, g: null, gsat: null }); return true;
      case 'dellay': m.co.layers.splice(i, 1); return true;
      case 'addt': m.ti.ts.push(null); return true;
      case 'delt': m.ti.ts.splice(i, 1); return true;
      case 'addu': m.ti.Us.push(null); return true;
      case 'delu': m.ti.Us.splice(i, 1); return true;
      case 'toTime': {
        const r = consol(m.co);
        if (r.errors.length) return false;
        m.ti.H = m.co.clay.H; m.ti.Sc = r.Sc; m.mode = 'ti';
        ARM.app && ARM.app.toast('Hc y Sc copiados a «Tiempo». Indica Cv y el drenaje.');
        return true;
      }
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ================= dibujo ================= */
  const sh = (k, v, d = 2) => U.showTrim(k, v, d, false);
  function axisTicks(max, n = 5) {
    const raw = max / n, p = Math.pow(10, Math.floor(log10(raw))), f = raw / p;
    const st = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    const out = [];
    for (let v = 0; v <= max * 1.0001; v += st) out.push(v);
    return out;
  }
  function figure(m, W, H, cls) {
    const r = run(m);
    let g = '';
    if (m.mode === 'el') g = figElastic(m.el, r, W, H);
    else if (m.mode === 'co') g = figConsol(m.co, r, W, H);
    else g = figTime(m, r, W, H);
    const svg = `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (r.errors.length) return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    return { svg };
  }

  function figElastic(e, r, W, H) {
    const B = r.B || (e.B > 0 ? e.B : 2), fin = e.H > 0, Hs = fin ? e.H : 2.2 * B;
    const mt = 64, xR = 1.6 * B, topH = Math.round(H * 0.5);
    const k = Math.min((W - 80) / (2 * xR), (topH - mt - 16) / Hs);
    const cx = W / 2, X = x => cx + x * k, Y = d => mt + d * k;
    let g = `<rect x="${X(-xR)}" y="${mt}" width="${2 * xR * k}" height="${Hs * k}" class="ic-soil"/><line x1="${X(-xR)}" y1="${mt}" x2="${X(xR)}" y2="${mt}" class="ic-ground"/>`;
    if (fin) g += `<line x1="${X(-xR)}" y1="${Y(Hs)}" x2="${X(xR)}" y2="${Y(Hs)}" class="st-rigid"/><text class="zp-dimt" x="${X(-xR) + 6}" y="${Y(Hs) - 6}">estrato rígido · H = ${sh('length', Hs)}</text>`;
    else g += `<text class="zp-dimt" x="${X(-xR) + 6}" y="${Y(Hs) - 6}">suelo muy profundo (H = ∞)</text>`;
    // carga
    const n = 9;
    for (let i = 0; i < n; i++) { const x = X(-B / 2 + B * i / (n - 1)); g += `<line x1="${x}" y1="${mt - 34}" x2="${x}" y2="${mt - 6}" class="ic-load"/><path d="M${x - 4} ${mt - 10}l4 8 4-8z" class="ic-loada"/>`; }
    g += `<line x1="${X(-B / 2)}" y1="${mt - 34}" x2="${X(B / 2)}" y2="${mt - 34}" class="ic-load"/>`;
    g += `<text class="ic-lt" x="${X(B / 2) + 8}" y="${mt - 24}">q0${r.q ? ' = ' + U.showTrim('press', r.q, 2) : ''}</text>`;
    g += `<text class="zp-dimt" x="${cx}" y="${mt + 15}" text-anchor="middle">${e.shape === 'circular' ? 'D' : 'B'} = ${sh('length', B)}${e.shape === 'rectangular' && r.L ? ` · L = ${sh('length', r.L)}` : ''}</text>`;
    if (r.errors.length) return g;
    // perfil de asentamientos
    const cy0 = topH + 40, ch = H - cy0 - 30, cw = 2 * xR * k;
    g += `<text class="zp-tt" x="${X(-xR)}" y="${cy0 - 14}">Asentamiento a lo largo de B por el centro (${U.u('disp')})</text>`;
    g += `<line x1="${X(-xR)}" y1="${cy0}" x2="${X(xR)}" y2="${cy0}" class="sp-ax"/>`;
    const smax = r.center * 1.15, ky = ch / smax;
    g += `<rect x="${X(-B / 2)}" y="${cy0 - 5}" width="${B * k}" height="5" class="ic-area"/>`;
    if (r.prof) {
      const pts = [];
      for (let i = 0; i <= 120; i++) { const x = -xR + 2 * xR * i / 120; pts.push(`${X(x)},${cy0 + r.prof(x) * ky}`); }
      g += `<polyline points="${pts.join(' ')}" class="sp-de sp-line"/>`;
      g += `<circle cx="${X(B / 2)}" cy="${cy0 + r.prof(B / 2) * ky}" r="3" class="sp-dot"/><text class="sp-dv" x="${X(B / 2) + 6}" y="${cy0 + r.prof(B / 2) * ky + 14}">borde ${sh('disp', r.prof(B / 2), 2)}</text>`;
    } else {
      g += `<line x1="${X(0)}" y1="${cy0}" x2="${X(0)}" y2="${cy0 + r.center * ky}" class="sp-de"/>`;
    }
    g += `<circle cx="${X(0)}" cy="${cy0 + r.center * ky}" r="3.5" class="sp-pt"/><text class="sp-dv" x="${X(0) + 7}" y="${cy0 + r.center * ky + 4}">centro ${sh('disp', r.center, 2)}</text>`;
    if (r.Sadm) { const y = cy0 + r.Sadm * ky; if (y < H - 10) g += `<line x1="${X(-xR)}" y1="${y}" x2="${X(xR)}" y2="${y}" class="st-adm"/><text class="zp-dimt" x="${X(xR)}" y="${y - 4}" text-anchor="end">admisible ${sh('disp', r.Sadm, 1)}</text>`; }
    return g;
  }

  function figConsol(c, r, W, H) {
    const cl = c.clay, ld = c.load;
    const layers = c.layers.map(l => ({ h: l.h > 0 ? l.h : 0, type: l.type || 'arena', name: l.name || S.TYPES[l.type || 'arena'].name }));
    const zt = layers.reduce((s, l) => s + l.h, 0), Hc = cl.H > 0 ? cl.H : 0, zb = zt + Hc;
    const zMax = Math.max(zb * 1.08, 1), mt = 62, mb = 24, colW = Math.round(W * 0.46);
    const ky = (H - mt - mb) / zMax, Y = d => mt + d * ky;
    let g = '';
    let top = 0;
    layers.forEach((l, i) => { g += `<rect x="20" y="${Y(top)}" width="${colW - 20}" height="${l.h * ky}" fill="${S.TYPES[l.type].fill}" fill-opacity="0.35"/><text class="sp-lname" x="26" y="${Y(top) + 15}">${Hh().esc(l.name)}</text>`; top += l.h; });
    if (Hc > 0) {
      g += `<defs><pattern id="stcl2" width="10" height="7" patternUnits="userSpaceOnUse"><path d="M0 3.5h10" stroke="#000" stroke-opacity="0.35"/></pattern></defs>`;
      g += `<rect x="20" y="${Y(zt)}" width="${colW - 20}" height="${Hc * ky}" fill="#a3785a" fill-opacity="0.45"/><rect x="20" y="${Y(zt)}" width="${colW - 20}" height="${Hc * ky}" fill="url(#stcl2)"/>`;
      g += `<text class="sp-lname" x="26" y="${Y(zt) + 15}">Arcilla · Hc = ${sh('length', Hc)}</text>`;
      const n = Math.max(1, Math.min(20, Math.round(cl.n) || 1));
      for (let i = 1; i < n; i++) g += `<line x1="20" y1="${Y(zt + i * Hc / n)}" x2="${colW}" y2="${Y(zt + i * Hc / n)}" class="zp-base"/>`;
      g += `<line x1="20" y1="${Y(zb)}" x2="${colW}" y2="${Y(zb)}" class="sp-frame"/>`;
    }
    g += `<line x1="20" y1="${mt}" x2="${colW}" y2="${mt}" class="ic-ground"/>`;
    if (c.hasNf && ok(c.nf)) { const y = Y(c.nf), xt = colW - 40; g += `<line x1="20" y1="${y}" x2="${colW}" y2="${y}" class="sp-nf"/><path d="M${xt - 7} ${y - 11}h14l-7 10z" class="sp-nftri"/><text class="sp-nft" x="${xt + 10}" y="${y - 3}">NF</text>`; }
    // carga
    const cx = 20 + (colW - 20) / 2;
    if (ld.type === 'uniforme') {
      for (let i = 0; i < 8; i++) { const x = 30 + (colW - 40) * i / 7; g += `<line x1="${x}" y1="${mt - 30}" x2="${x}" y2="${mt - 5}" class="ic-load"/><path d="M${x - 4} ${mt - 9}l4 8 4-8z" class="ic-loada"/>`; }
      g += `<line x1="30" y1="${mt - 30}" x2="${colW - 10}" y2="${mt - 30}" class="ic-load"/><text class="ic-lt" x="30" y="${mt - 38}">Δσ${ld.q0 > 0 ? ' = ' + U.showTrim('press', ld.q0, 2) : ''} (carga extensa)</text>`;
    } else {
      const Bf = ld.B > 0 ? ld.B : 1, Df = ld.Df > 0 ? ld.Df : 0, bw = Math.min(Bf * ky, colW * 0.5), fy = Y(Df);
      g += `<rect x="${cx - bw / 2}" y="${fy - 8}" width="${bw}" height="8" class="zp-foot"/>`;
      if (Df > 0) g += `<rect x="${cx - Math.max(6, bw * 0.15)}" y="${mt - 4}" width="${Math.max(12, bw * 0.3)}" height="${fy - 8 - mt + 4}" class="zp-col"/>`;
      g += `<text class="ic-lt" x="${cx + bw / 2 + 6}" y="${fy - 12}">q0${ld.q0 > 0 ? ' = ' + U.showTrim('press', ld.q0, 2) : ''}</text>`;
    }
    if (r.errors.length) return g;
    // gráfico de esfuerzos efectivos
    const x0 = colW + 60, cw = W - x0 - 30;
    const vals = [];
    for (let i = 0; i <= 80; i++) { const d = zb * i / 80; vals.push([d, r.st(d).se, d >= r.Df ? r.ds(d) : 0]); }
    let vmax = Math.max(...vals.map(v => v[1] + v[2]));
    r.subs.forEach(s => { if (s.pc) vmax = Math.max(vmax, s.pc); });
    vmax *= 1.1;
    const kx = cw / vmax, X = v => x0 + v * kx;
    g += `<text class="sp-dt" x="${x0}" y="${mt - 30}">σ′<tspan class="sp-du-u"> (${U.u('press')})</tspan></text>`;
    g += `<line x1="${x0}" y1="${mt}" x2="${x0}" y2="${Y(zMax)}" class="sp-ax"/><line x1="${x0}" y1="${mt}" x2="${x0 + cw}" y2="${mt}" class="sp-ax0"/>`;
    axisTicks(vmax / 1.1).forEach(v => { g += `<line x1="${X(v)}" y1="${mt - 3}" x2="${X(v)}" y2="${mt}" class="sp-tick"/><text class="sp-tk" x="${X(v)}" y="${mt - 6}" text-anchor="middle">${sh('press', v, 1)}</text>`; });
    axisTicks(zMax / 1.08, 6).forEach(d => { g += `<line x1="${x0 - 4}" y1="${Y(d)}" x2="${x0}" y2="${Y(d)}" class="sp-tick"/><text class="sp-tk" x="${x0 - 7}" y="${Y(d) + 3.5}" text-anchor="end">${sh('length', d)}</text>`; });
    g += `<text class="sp-axt" x="${x0 - 8}" y="${mt - 8}" text-anchor="end">z (${U.u('length')})</text>`;
    g += `<polyline points="${vals.map(v => `${X(v[1])},${Y(v[0])}`).join(' ')}" class="sp-du sp-line"/>`;
    const clayV = vals.filter(v => v[0] >= zt - 1e-9);
    g += `<polyline points="${clayV.map(v => `${X(v[1] + v[2])},${Y(v[0])}`).join(' ')}" class="sp-ds sp-line"/>`;
    if (c.clay.hist === 'SC') {
      if (c.clay.pcMode === 'OCR') g += `<polyline points="${clayV.map(v => `${X(c.clay.OCR * v[1])},${Y(v[0])}`).join(' ')}" class="st-adm" fill="none"/>`;
      else g += `<line x1="${X(c.clay.pc)}" y1="${Y(zt)}" x2="${X(c.clay.pc)}" y2="${Y(zb)}" class="st-adm"/>`;
      g += `<text class="zp-dimt" x="${X(r.subs[0].pc) + 4}" y="${Y(zt) - 4}">σ′c</text>`;
    }
    r.subs.forEach(s => { g += `<circle cx="${X(s.p0)}" cy="${Y(s.m)}" r="3" class="sp-dot"/><circle cx="${X(s.pf)}" cy="${Y(s.m)}" r="3" class="sp-pt"/>`; });
    const s0 = r.subs[Math.floor(r.subs.length / 2)];
    g += `<text class="sp-dv" x="${X(s0.p0) - 4}" y="${Y(s0.m) - 6}" text-anchor="end">p0</text><text class="sp-dv" x="${X(s0.pf) + 6}" y="${Y(s0.m) + 4}">p0 + Δp</text>`;
    g += `<text class="zp-tt" x="${x0}" y="${H - 6}">Sc = ${U.showTrim('disp', r.Sc, 2)}${r.sec ? ` · Ss = ${U.showTrim('disp', r.sec.Ss, 2)}` : ''}</text>`;
    return g;
  }

  function figTime(m, r, W, H) {
    let g = '';
    // dos gráficos: lado a lado si hay espacio; uno sobre otro si el lienzo es angosto
    const wide = W >= 760, mt = 50;
    const A = wide ? { x: 56, y: mt, w: Math.round(W * 0.56) - 76, h: H - mt - 44 } : { x: 56, y: mt, w: W - 86, h: Math.round((H - mt) * 0.55) - 40 };
    const Bx = wide ? { x: Math.round(W * 0.56) + 40, y: mt, w: W - Math.round(W * 0.56) - 70, h: A.h } : { x: 56, y: A.y + A.h + 76, w: W - 86, h: 0 };
    if (!wide) Bx.h = H - Bx.y - 30;
    // curva U–Tv
    const tvs = [];
    if (!r.errors.length) { r.ts.forEach(o => tvs.push(o.Tv)); r.Us.forEach(o => tvs.push(o.Tv)); }
    const TvMax = Math.max(1, Math.min(2, Math.max(0, ...tvs) * 1.1));
    const X = v => A.x + v / TvMax * A.w, Y = u => A.y + u / 100 * A.h;
    g += `<text class="zp-tt" x="${A.x}" y="${A.y - 26}">Grado de consolidación U vs. Tv</text>`;
    g += `<line x1="${A.x}" y1="${A.y}" x2="${A.x + A.w}" y2="${A.y}" class="sp-ax"/><line x1="${A.x}" y1="${A.y}" x2="${A.x}" y2="${A.y + A.h}" class="sp-ax"/>`;
    [0, 20, 40, 60, 80, 100].forEach(u => { g += `<line x1="${A.x - 4}" y1="${Y(u)}" x2="${A.x}" y2="${Y(u)}" class="sp-tick"/><text class="sp-tk" x="${A.x - 7}" y="${Y(u) + 3.5}" text-anchor="end">${u}</text>`; });
    axisTicks(TvMax).forEach(v => { g += `<line x1="${X(v)}" y1="${A.y - 3}" x2="${X(v)}" y2="${A.y}" class="sp-tick"/><text class="sp-tk" x="${X(v)}" y="${A.y - 6}" text-anchor="middle">${U.trim(v, 2)}</text>`; });
    g += `<text class="sp-axt" x="${A.x - 8}" y="${A.y + A.h + 16}" text-anchor="end">U (%)</text><text class="sp-axt" x="${A.x + A.w}" y="${A.y + A.h + 16}" text-anchor="end">Tv →</text>`;
    const pts = [];
    for (let i = 0; i <= 200; i++) { const Tv = TvMax * i / 200; pts.push(`${X(Tv)},${Y(UofTv(Tv))}`); }
    g += `<polyline points="${pts.join(' ')}" class="sp-ds sp-line"/>`;
    if (!r.errors.length) {
      r.ts.forEach((o, i) => { if (o.Tv <= TvMax) g += `<circle cx="${X(o.Tv)}" cy="${Y(o.U)}" r="3.5" class="sp-pt"/><text class="sp-dv" x="${X(o.Tv) + 7}" y="${Y(o.U) - 4}">t${i + 1}: ${U.trim(o.U, 1)} %</text>`; });
      r.Us.forEach((o, i) => { if (o.Tv <= TvMax) g += `<circle cx="${X(o.Tv)}" cy="${Y(o.U)}" r="3.5" class="sp-dot"/><text class="sp-dv" x="${X(o.Tv) - 7}" y="${Y(o.U) + 13}" text-anchor="end">U${i + 1}: Tv = ${U.trim(o.Tv, 3)}</text>`; });
    }
    // isócronas
    const dbl = m.ti.drain !== 'simple', Zmax = dbl ? 2 : 1;
    const IX = v => Bx.x + v * Bx.w, IY = Z => Bx.y + Z / Zmax * Bx.h;
    g += `<text class="zp-tt" x="${Bx.x}" y="${Bx.y - 26}">Isócronas Δu/Δu0 en el estrato</text>`;
    g += `<rect x="${Bx.x}" y="${Bx.y}" width="${Bx.w}" height="${Bx.h}" fill="#a3785a" fill-opacity="0.12"/>`;
    g += `<line x1="${Bx.x}" y1="${Bx.y}" x2="${Bx.x + Bx.w}" y2="${Bx.y}" class="sp-ax"/><line x1="${Bx.x}" y1="${Bx.y}" x2="${Bx.x}" y2="${Bx.y + Bx.h}" class="sp-ax"/>`;
    [0, 0.5, 1].forEach(v => { g += `<text class="sp-tk" x="${IX(v)}" y="${Bx.y - 6}" text-anchor="middle">${v}</text>`; });
    g += `<text class="zp-dimt" x="${Bx.x + 4}" y="${Bx.y + 13}">drena ↑</text><text class="zp-dimt" x="${Bx.x + 4}" y="${Bx.y + Bx.h - 5}">${dbl ? 'drena ↓' : 'impermeable'}</text>`;
    g += `<text class="sp-axt" x="${Bx.x + Bx.w}" y="${Bx.y + Bx.h + 16}" text-anchor="end">profundidad z/Hdr de 0 a ${dbl ? 2 : 1}</text>`;
    const list = !r.errors.length && r.ts.length ? r.ts.map((o, i) => ({ Tv: o.Tv, lab: 't' + (i + 1) })) : [0.05, 0.1, 0.2, 0.4, 0.8].map(Tv => ({ Tv, lab: 'Tv = ' + Tv }));
    list.forEach((o, i) => {
      const p = [];
      for (let j = 0; j <= 80; j++) { const Z = Zmax * j / 80; p.push(`${IX(uRel(Z, o.Tv))},${IY(Z)}`); }
      g += `<polyline points="${p.join(' ')}" class="ic-iso" fill="none"/>`;
      const Zl = Zmax * (0.5 - 0.3 * i / Math.max(1, list.length)), ul = uRel(Zl, o.Tv);
      g += `<text class="ic-isot" x="${IX(ul) + 4}" y="${IY(Zl) + 4}">${o.lab}</text>`;
    });
    return g;
  }
  /* ================= paso a paso ================= */
  const n = (k, v, dec = 4) => F.q(k, v, dec), nu = (k, v, dec = 4) => F.qu(k, v, dec), t4 = v => U.trim(v, 4);
  const eq = F.eqLine;
  function build() {
    const m = model(), r = run(m), ud = U.u('disp'), up = U.u('press');
    const NAMES = { el: 'asentamiento elástico', co: 'asentamiento por consolidación', ti: 'tiempo de consolidación' };
    const doc = { name: 'Asentamientos · ' + NAMES[m.mode], sub: `unidades ${U.sys.name}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(m, 900, 460, 'fig').svg;
    const P = doc.steps;
    if (m.mode === 'el') {
      doc.caption = 'Área cargada y perfil de asentamientos a lo largo del eje que pasa por el centro.';
      const mu2 = t4(r.mu * r.mu);
      let h = `<p>Área ${r.shape === 'circular' ? `circular de diámetro B = ${nu('length', r.B)}` : r.strip ? `corrida de ancho B = ${nu('length', r.B)}` : `de ${nu('length', r.B)} × ${nu('length', r.L)}`}, flexible, con q0 = ${nu('press', r.q)}; Es = ${nu('press', r.E)}, μ = ${U.trim(r.mu, 3)}; ${r.fin ? `estrato compresible de espesor H = ${nu('length', r.H)} sobre una base rígida` : 'suelo muy profundo (H = ∞)'}.</p>`;
      P.push({ title: 'Datos', html: h });
      h = '';
      if (r.circ) {
        h += eq('Centro', `S<sub>e</sub> = (q0·B/Es)(1 − μ²) = ${n('press', r.q)} × ${n('length', r.B)}/${n('press', r.E)} × (1 − ${mu2}) = <b>${n('disp', r.center, 3)}</b>`, ud);
        h += `<p>Promedio (α = 0.85): ${nu('disp', r.avg, 3)}; cimentación rígida (α = 0.88): ${nu('disp', r.rigid, 3)}.</p>`;
      } else if (!r.fin) {
        h += eq('', `α = (1/π)[ln((√(1 + m₁²) + m₁)/(√(1 + m₁²) − m₁)) + m₁·ln((√(1 + m₁²) + 1)/(√(1 + m₁²) − 1))],  m₁ = L/B = ${t4(r.m1)}  →  α = <b>${t4(r.alpha)}</b>`);
        h += eq('Centro', `S<sub>e</sub> = (B·q0/Es)(1 − μ²)·α = ${n('length', r.B)} × ${n('press', r.q)}/${n('press', r.E)} × (1 − ${mu2}) × ${t4(r.alpha)} = <b>${n('disp', r.center, 3)}</b>`, ud);
        h += eq('Esquina', `S<sub>e</sub> = (B·q0/Es)(1 − μ²)·α/2 = <b>${n('disp', r.corner, 3)}</b>`, ud);
        h += eq('Promedio', `α<sub>prom</sub> = ${t4(r.alphaAvg)} (promedio de los asentamientos de toda el área)  →  S<sub>e</sub> = <b>${n('disp', r.avg, 3)}</b>`, ud);
        h += `<p class="rnote">Cimentación rígida: S<sub>e</sub> ≈ 0.93 × promedio flexible = ${nu('disp', r.rigid, 3)}.</p>`;
      } else {
        h += `<p>Steinbrenner: en la esquina de un rectángulo de lados B′ ≤ L′ sobre un estrato de espesor H,</p>`;
        h += eq('', `S<sub>e</sub> = (q0·B′/Es)·[(1 − μ²)F<sub>1</sub> + (1 − μ − 2μ²)F<sub>2</sub>],  m′ = L′/B′, n′ = H/B′`);
        h += `<p class="rnote">F<sub>1</sub> = (A<sub>0</sub> + A<sub>1</sub>)/π y F<sub>2</sub> = (n′/2π)·tan⁻¹A<sub>2</sub>, que son las expresiones de las gráficas de F<sub>1</sub> y F<sub>2</sub>.</p>`;
        h += `<h4>Centro: cuatro rectángulos de ${n('length', r.B / 2)} × ${r.strip ? '∞' : n('length', r.L / 2)}</h4>`;
        h += eq('', `m′ = ${r.strip ? '∞' : t4(r.mp)}, n′ = H/(B/2) = ${t4(r.H / (r.B / 2))} → F<sub>1</sub> = ${t4(r.fc.F1)}, F<sub>2</sub> = ${t4(r.fc.F2)}`);
        h += eq('', `S<sub>e,centro</sub> = 4 × (${n('press', r.q)} × ${n('length', r.B / 2)}/${n('press', r.E)}) × [(1 − ${mu2}) × ${t4(r.fc.F1)} + (1 − ${t4(r.mu)} − ${t4(2 * r.mu * r.mu)}) × ${t4(r.fc.F2)}] = <b>${n('disp', r.center, 3)}</b>`, ud);
        h += `<h4>Esquina</h4>` + eq('', `n′ = H/B = ${t4(r.H / r.B)} → F<sub>1</sub> = ${t4(r.fe.F1)}, F<sub>2</sub> = ${t4(r.fe.F2)};  S<sub>e,esquina</sub> = <b>${n('disp', r.corner, 3)}</b>`, ud);
        if (r.avg != null) h += eq('Promedio', `S<sub>e,prom</sub> = <b>${n('disp', r.avg, 3)}</b> (promedio de los asentamientos de toda el área, por superposición de esquinas)`, ud);
      }
      if (r.Sadm) h += `<p>${r.center <= r.Sadm ? `<b>Cumple</b>: S<sub>e</sub> = ${nu('disp', r.center, 2)} ≤ ${nu('disp', r.Sadm, 2)}.` : `<b>No cumple</b>: S<sub>e</sub> = ${nu('disp', r.center, 2)} > ${nu('disp', r.Sadm, 2)}.`}</p>`;
      P.push({ title: 'Asentamiento elástico', html: h });
      return doc;
    }
    if (m.mode === 'co') {
      const c = m.co, cl = c.clay, ld = c.load;
      doc.caption = 'Perfil de suelo con la carga; a la derecha, el esfuerzo efectivo inicial p0 y el final p0 + Δp en la arcilla.';
      let h = '<table class="rtbl"><tr><th>Estrato</th><th>De</th><th>A</th><th>γ</th><th>γsat</th></tr>';
      r.stack.forEach(l => { h += `<tr><td>${Hh().esc(l.name)}</td><td>${n('length', l.top)}</td><td>${n('length', l.bot)}</td><td>${l.g > 0 ? n('gamma', l.g) : '—'}</td><td>${l.gsat > 0 ? n('gamma', l.gsat) : '—'}</td></tr>`; });
      h += `</table><p>Profundidades en ${U.u('length')} y pesos unitarios en ${U.u('gamma')}. ${r.nf != null ? `Nivel freático a ${nu('length', r.nf)}; γw = ${nu('gamma', r.gw)}.` : 'Sin nivel freático.'}</p>`;
      h += `<p>Arcilla: Hc = ${nu('length', cl.H)}, e0 = ${t4(cl.e0)}, Cc = ${t4(cl.Cc)}${cl.hist === 'SC' ? `, Cs = ${t4(cl.Cs)}, ${cl.pcMode === 'OCR' ? `OCR = ${t4(cl.OCR)}` : `σ′c = ${nu('press', cl.pc)}`}` : ' (normalmente consolidada)'}. ${r.n > 1 ? `Se divide en ${r.n} subestratos de ${nu('length', r.hs)}.` : ''}</p>`;
      P.push({ title: 'Datos del perfil', html: h });
      // p0
      h = '';
      r.subs.forEach(s => {
        const w = s.w;
        h += `<h4>${r.n > 1 ? `Subestrato ${s.i + 1}: ` : ''}centro a z = ${nu('length', s.m)}</h4>`;
        h += eq('σ', `${w.terms.map(([gg, hh]) => `${n('gamma', gg)} × ${n('length', hh)}`).join(' + ')} = ${n('press', w.s)}`, up);
        h += eq('u', r.nf != null && s.m > r.nf ? `γw·(z − z<sub>w</sub>) = ${n('gamma', r.gw)} × ${n('length', s.m - r.nf)} = ${n('press', w.u)}` : '0 (sobre el nivel freático)', up);
        h += eq('p0', `σ − u = ${n('press', w.s)} − ${n('press', w.u)} = <b>${n('press', s.p0)}</b>`, up);
      });
      P.push({ title: 'Esfuerzo efectivo inicial p0', html: h });
      // Δp
      h = '';
      if (ld.type === 'uniforme') h += `<p>Carga extensa (relleno): el incremento es el mismo en toda la arcilla, Δp = <b>${nu('press', ld.q0)}</b>.</p>`;
      else {
        const nm = { rect: `rectangular de ${nu('length', ld.B)} × ${nu('length', ld.L)}`, cuadrada: `cuadrada de ${nu('length', ld.B)}`, circ: `circular de diámetro ${nu('length', ld.B)}`, corrida: `corrida de ancho ${nu('length', ld.B)}` }[ld.type];
        h += `<p>Área ${nm} con q0 = ${nu('press', ld.q0)} apoyada a Df = ${nu('length', r.Df)}. Δp bajo el centro, con z medida desde el nivel de apoyo; promedio en cada subestrato con Simpson: Δp<sub>prom</sub> = (Δp<sub>t</sub> + 4Δp<sub>m</sub> + Δp<sub>b</sub>)/6.</p>`;
        const how = zz => {
          if (ld.type === 'circ') return `q0{1 − 1/[1 + (R/z)²]<sup>3/2</sup>}`;
          if (ld.type === 'corrida') return `(q0/π)(2β + sen 2β), β = tan⁻¹(B/2z) = ${t4(Math.atan(ld.B / (2 * zz)))} rad`;
          const L = ld.type === 'cuadrada' ? ld.B : ld.L, mm = (ld.B / 2) / zz, nn = (L / 2) / zz;
          return `4·q0·I(m = ${t4(mm)}, n = ${t4(nn)}) = 4 × ${n('press', ld.q0)} × ${t4(INC().Icorner(mm, nn))}`;
        };
        r.subs.forEach(s => {
          if (r.n > 1) h += `<h4>Subestrato ${s.i + 1}</h4>`;
          [['Techo', s.t, s.dt], ['Centro', s.m, s.dm], ['Fondo', s.b, s.db]].forEach(([lab, d, v]) => { h += eq(lab, `z = ${n('length', d - r.Df)}: Δp = ${how(Math.max(d - r.Df, 1e-6))} = <b>${n('press', v)}</b>`, up); });
          h += eq('Simpson', `Δp<sub>prom</sub> = (${n('press', s.dt)} + 4 × ${n('press', s.dm)} + ${n('press', s.db)})/6 = <b>${n('press', s.dp)}</b>`, up);
        });
      }
      P.push({ title: 'Incremento de esfuerzo Δp', html: h });
      // Sc
      h = '';
      r.subs.forEach(s => {
        if (r.n > 1) h += `<h4>Subestrato ${s.i + 1} (H = ${nu('length', r.hs)})</h4>`;
        const fH = `${n('length', r.hs)}/(1 + ${t4(cl.e0)})`;
        if (s.kind === 'NC') h += eq(cl.hist === 'SC' ? 'σ′c ≤ p0' : 'NC', `S = [Cc·H/(1 + e0)]·log[(p0 + Δp)/p0] = ${t4(cl.Cc)} × ${fH} × log(${n('press', s.pf)}/${n('press', s.p0)}) = <b>${n('disp', s.S, 3)}</b>`, ud);
        else if (s.kind === 'SC1') h += `<p>p0 + Δp = ${nu('press', s.pf)} ≤ σ′c = ${nu('press', s.pc)}: solo se recomprime.</p>` + eq('', `S = [Cs·H/(1 + e0)]·log[(p0 + Δp)/p0] = ${t4(cl.Cs)} × ${fH} × log(${n('press', s.pf)}/${n('press', s.p0)}) = <b>${n('disp', s.S, 3)}</b>`, ud);
        else {
          h += `<p>p0 = ${nu('press', s.p0)} < σ′c = ${nu('press', s.pc)} < p0 + Δp = ${nu('press', s.pf)}.</p>`;
          h += eq('', `S = [Cs·H/(1 + e0)]·log(σ′c/p0) + [Cc·H/(1 + e0)]·log[(p0 + Δp)/σ′c] = ${t4(cl.Cs)} × ${fH} × log(${n('press', s.pc)}/${n('press', s.p0)}) + ${t4(cl.Cc)} × ${fH} × log(${n('press', s.pf)}/${n('press', s.pc)})`);
          h += eq('', `S = ${n('disp', s.S1, 3)} + ${n('disp', s.S2, 3)} = <b>${n('disp', s.S, 3)}</b>`, ud);
        }
      });
      if (r.n > 1) h += eq('Total', `S<sub>c</sub> = ${r.subs.map(s => n('disp', s.S, 3)).join(' + ')} = <b>${n('disp', r.Sc, 3)}</b>`, ud);
      r.warnings.forEach(w => { h += `<p class="rnote">${w}</p>`; });
      P.push({ title: 'Asentamiento por consolidación primaria', html: h });
      if (r.sec) {
        const sc = c.sec, o = r.sec;
        h = eq('Δe', `Δe = S<sub>c</sub>(1 + e0)/Hc = ${n('disp', r.Sc, 4)} × (1 + ${t4(cl.e0)})/${n('length', cl.H)} = ${t4(o.de)}`);
        h += eq('e<sub>p</sub>', `e<sub>p</sub> = e0 − Δe = ${t4(cl.e0)} − ${t4(o.de)} = ${t4(o.ep)}`);
        h += eq('C′α', `C′α = Cα/(1 + e<sub>p</sub>) = ${t4(sc.Ca)}/(1 + ${t4(o.ep)}) = ${t4(o.Cap)}`);
        h += eq('Ss', `S<sub>s</sub> = C′α·Hc·log(t2/t1) = ${t4(o.Cap)} × ${n('length', cl.H)} × log(${U.trim(sc.t2, 4)}/${U.trim(sc.t1, 4)}) = <b>${n('disp', o.Ss, 3)}</b>`, ud);
        h += eq('Total', `S = S<sub>c</sub> + S<sub>s</sub> = ${n('disp', r.Sc, 3)} + ${n('disp', o.Ss, 3)} = <b>${n('disp', r.S, 3)}</b>`, ud);
        P.push({ title: 'Consolidación secundaria', html: h });
      }
      return doc;
    }
    // tiempo
    const ti = m.ti, tu = tuOf(m), cvs = U.trim(cvToUser(ti.Cv, m), 5);
    const H2 = U.trim(U.fromSI('length', r.Hdr) ** 2, 5);
    const tt = v => U.trim(tToUser(v, m), 4);
    doc.caption = 'Izquierda: grado de consolidación promedio U en función de Tv. Derecha: isócronas del exceso de presión de poros en el estrato.';
    let h = `<p>Hc = ${nu('length', ti.H)}, drenaje ${ti.drain === 'simple' ? 'simple: H<sub>dr</sub> = Hc' : 'doble: H<sub>dr</sub> = Hc/2'} = <b>${nu('length', r.Hdr)}</b>; Cv = ${cvs} ${cvUnit(m)}.</p>`;
    h += eq('', `T<sub>v</sub> = Cv·t/H<sub>dr</sub>²  ⇔  t = T<sub>v</sub>·H<sub>dr</sub>²/Cv`);
    h += eq('', `U = 1 − Σ (2/M²)·e<sup>−M²T<sub>v</sub></sup>,  M = (2m + 1)π/2`);
    h += eq('', `T<sub>v</sub> = (π/4)(U/100)² si U ≤ 60 %;  T<sub>v</sub> = 1.781 − 0.933·log(100 − U) si U > 60 %`);
    P.push({ title: 'Datos y relaciones', html: h });
    h = eq('U = 50 %', `T<sub>v</sub> = (π/4)(0.5)² = ${t4(TvOfU(50))} → t<sub>50</sub> = ${t4(TvOfU(50))} × ${H2}/${cvs} = <b>${tt(r.t50)} ${tu[1]}</b>`);
    h += eq('U = 90 %', `T<sub>v</sub> = 1.781 − 0.933·log(10) = ${t4(TvOfU(90))} → t<sub>90</sub> = ${t4(TvOfU(90))} × ${H2}/${cvs} = <b>${tt(r.t90)} ${tu[1]}</b>`);
    P.push({ title: 'Tiempos para 50 % y 90 %', html: h });
    if (r.ts.length) {
      h = '';
      r.ts.forEach((o, i) => {
        h += `<h4>t${i + 1} = ${tt(o.t)} ${tu[1]}</h4>`;
        h += eq('', `T<sub>v</sub> = ${cvs} × ${tt(o.t)}/${H2} = ${t4(o.Tv)}  →  U = <b>${U.trim(o.U, 2)} %</b>`);
        if (o.S != null) h += eq('', `S<sub>t</sub> = U·S<sub>c</sub> = ${U.trim(o.U / 100, 4)} × ${n('disp', r.Sc, 3)} = <b>${n('disp', o.S, 3)}</b>`, ud);
      });
      P.push({ title: 'Grado de consolidación a los tiempos indicados', html: h });
    }
    if (r.Us.length) {
      h = '';
      r.Us.forEach(o => {
        h += eq(`U = ${U.trim(o.U, 2)} %`, `${o.U <= 60 ? `T<sub>v</sub> = (π/4)(${U.trim(o.U / 100, 4)})²` : `T<sub>v</sub> = 1.781 − 0.933·log(${U.trim(100 - o.U, 4)})`} = ${t4(o.Tv)} → t = ${t4(o.Tv)} × ${H2}/${cvs} = <b>${tt(o.t)} ${tu[1]}</b>${o.S != null ? `;  S = ${n('disp', o.S, 3)} ${ud}` : ''}`);
      });
      P.push({ title: 'Tiempo para los grados de consolidación indicados', html: h });
    }
    return doc;
  }

  ARM.soilSettle = { elastic, consol, timeCalc, run, model, defaults, uRel };
  ARM.soilTopics.asentamiento = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    reset() { const md = model().mode; S.model.sett = defaults(); S.model.sett.mode = md; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const d = defaults(); Object.assign(d, JSON.parse(JSON.stringify(ex.data))); d.mode = ex.mode; S.model.sett = d; } })),
  };
})(window.ARM = window.ARM || {});
