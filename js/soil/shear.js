/* FEYStruc — modo Suelos: resistencia al corte (Mohr-Coulomb, corte directo, triaxial, presión de poros en la falla).
   Esfuerzos internos en kPa; ángulos en grados. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil, F = ARM.fmt;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const tand = a => Math.tan(a * D2R), sind = a => Math.sin(a * D2R), cosd = a => Math.cos(a * D2R);

  /** Datos vacíos: el usuario los llena y la figura se arma con lo que haya. */
  function defaults() {
    return {
      mode: 'mohr',
      mohr: { s3: null, s1: null, env: true, c: null, phi: null, theta: null },
      direct: { c0: false, tests: [{ s: null, t: null }] },
      tri: { type: 'CD', c0: false, tests: [{ s3: null, ds: null, u: null }] },
      pore: { s1: null, s3: null, c: null, phi: null },
    };
  }
  const EXAMPLES = [
    { name: 'Compresión con σ3 = 0 y envolvente conocida (σ1 en la falla)', mode: 'mohr', data: { s3: 0, s1: null, env: true, c: 25, phi: 20, theta: null } },
    { name: 'Corte directo: tres ensayos con regresión', mode: 'direct', data: { c0: false, tests: [{ s: 52.63, t: 39.77 }, { s: 106.19, t: 71.98 }, { s: 214.29, t: 136.9 }] } },
    { name: 'Triaxial CD: tres ensayos', mode: 'tri', data: { type: 'CD', c0: false, tests: [{ s3: 50, ds: 120, u: 0 }, { s3: 100, ds: 220, u: 0 }, { s3: 200, ds: 420, u: 0 }] } },
    { name: 'Triaxial UU en arcilla saturada (σ1 = 300, σ3 = 200)', mode: 'tri', data: { type: 'UU', c0: false, tests: [{ s3: 200, ds: 100, u: 0 }] } },
    { name: 'Triaxial CU: desviador en la falla con σ′3 = 180 y φ′ = 32°', mode: 'mohr', data: { s3: 180, s1: null, env: true, c: 0, phi: 32, theta: null } },
    { name: 'Presión de poros en una compresión inconfinada (cu = 45, φ′ = 32°)', mode: 'pore', data: { s1: 90, s3: 0, c: 0, phi: 32 } },
  ];
  function model() {
    if (!S.model.shear) S.model.shear = defaults();
    const d = defaults(), m = S.model.shear;
    Object.keys(d).forEach(k => { if (m[k] == null) m[k] = d[k]; });
    return m;
  }

  /* ================= cálculos ================= */
  const Kp = phi => Math.pow(tand(45 + phi / 2), 2);

  /** Estado de esfuerzos con σ1, σ3 (σ1 nulo + envolvente → σ1 en la falla) y plano θ opcional. */
  function mohr(d) {
    const out = { errors: [] };
    const env = d.env && d.phi != null && d.phi >= 0 && d.c != null && d.c >= 0;
    out.envOnly = env;
    if (env && d.phi >= 90) { out.errors.push('El ángulo de fricción debe ser menor que 90°.'); return out; }
    if (d.s3 == null || !isFinite(d.s3)) out.errors.push('Indica el esfuerzo principal menor σ3.');
    if (d.s1 == null && !env) out.errors.push(d.env ? 'Indica σ1, o la cohesión c y el ángulo φ de la envolvente para calcular σ1 en la falla.' : 'Indica el esfuerzo principal mayor σ1.');
    if (out.errors.length) { out.incomplete = true; return out; }
    out.env = env;
    out.s3 = d.s3;
    if (env) { out.Kp = Kp(d.phi); out.s1f = d.s3 * out.Kp + 2 * d.c * Math.sqrt(out.Kp); out.thf = 45 + d.phi / 2; }
    out.atFail = d.s1 == null;
    out.s1 = out.atFail ? out.s1f : d.s1;
    if (out.s1 < out.s3) out.errors.push('σ1 debe ser mayor o igual que σ3 (σ1 es el esfuerzo principal mayor).');
    if (out.errors.length) return out;
    out.C = (out.s1 + out.s3) / 2; out.R = (out.s1 - out.s3) / 2; out.ds = out.s1 - out.s3;
    if (env) {
      out.c = d.c; out.phi = d.phi;
      out.Rmax = out.C * sind(d.phi) + d.c * cosd(d.phi);
      out.FS = out.R > 1e-12 ? out.Rmax / out.R : Infinity;
      // punto de tangencia (plano de falla) del círculo dado
      out.sf = out.C - out.R * sind(d.phi); out.tf = out.R * cosd(d.phi);
      out.tfEnv = d.c + out.sf * tand(d.phi);
    }
    const th = d.theta != null ? d.theta : env ? out.thf : null;
    if (th != null) {
      out.theta = th; out.thetaGiven = d.theta != null;
      out.sth = out.C + out.R * Math.cos(2 * th * D2R);
      out.tth = out.R * Math.sin(2 * th * D2R);
      if (env) { out.tthEnv = d.c + out.sth * tand(d.phi); out.FSth = Math.abs(out.tth) > 1e-12 ? out.tthEnv / Math.abs(out.tth) : Infinity; }
    }
    return out;
  }

  /** Regresión lineal y = a + b·x (o y = b·x si c0). */
  function regress(xs, ys, c0) {
    const n = xs.length;
    let a, b;
    if (c0) { let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += xs[i] * ys[i]; sxx += xs[i] * xs[i]; } b = sxy / sxx; a = 0; }
    else {
      const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
      b = sxy / sxx; a = my - b * mx;
    }
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let ssr = 0, sst = 0;
    for (let i = 0; i < n; i++) { ssr += (ys[i] - a - b * xs[i]) ** 2; sst += (ys[i] - my) ** 2; }
    const sums = { n, sx: xs.reduce((s, v) => s + v, 0), sy: ys.reduce((s, v) => s + v, 0), sxy: xs.reduce((s, v, i) => s + v * ys[i], 0), sxx: xs.reduce((s, v) => s + v * v, 0) };
    return { a, b, r2: sst > 1e-12 ? 1 - ssr / sst : 1, sums };
  }

  function direct(d) {
    const tests = d.tests.filter(t => t.s != null && t.t != null && isFinite(t.s) && isFinite(t.t));
    const out = { errors: [], tests };
    if (!tests.length) { out.errors.push('Completa σ′n y τf de al menos un ensayo.'); out.incomplete = true; return out; }
    if (tests.length === 1 || d.c0) {
      out.c0 = true;
      if (tests.length === 1) { out.single = true; out.tanphi = tests[0].t / tests[0].s; out.c = 0; out.r2 = 1; }
      else { const r = regress(tests.map(t => t.s), tests.map(t => t.t), true); out.tanphi = r.b; out.c = 0; out.r2 = r.r2; out.reg = r; }
    } else {
      if (new Set(tests.map(t => t.s)).size < 2) { out.errors.push('Para ajustar c y φ los ensayos deben tener esfuerzos normales distintos.'); return out; }
      const r = regress(tests.map(t => t.s), tests.map(t => t.t), false);
      out.tanphi = r.b; out.c = r.a; out.r2 = r.r2; out.reg = r;
    }
    out.phi = Math.atan(out.tanphi) * R2D;
    if (out.phi <= 0) { out.errors.push('El ajuste da un ángulo de fricción nulo o negativo; revisa los datos.'); return out; }
    out.thf = 45 + out.phi / 2;
    out.rows = tests.map(t => {
      const tc = out.c + t.s * out.tanphi, C = t.s + t.t * out.tanphi, R = t.t / cosd(out.phi);
      return { s: t.s, t: t.t, tc, err: t.t - tc, C, R, s3: C - R, s1: C + R };
    });
    return out;
  }

  function triaxial(d) {
    const type = d.type;
    const tests = d.tests.filter(t => (type === 'UC' || (t.s3 != null && isFinite(t.s3))) && t.ds != null && isFinite(t.ds));
    const out = { errors: [], type, warnings: [] };
    if (!tests.length) { out.errors.push(type === 'UC' ? 'Indica la resistencia a la compresión inconfinada qu.' : 'Completa σ3 y Δσf de al menos un ensayo.'); out.incomplete = true; return out; }
    out.rows = tests.map(t => {
      const s3 = type === 'UC' ? 0 : t.s3, s1 = s3 + t.ds, u = type === 'CU' ? (t.u || 0) : 0;
      return { s3, ds: t.ds, s1, u, s3e: s3 - u, s1e: s1 - u, C: (s1 + s3) / 2, R: t.ds / 2, Ce: (s1 + s3) / 2 - u };
    });
    if (out.rows.some(r => r.ds <= 0)) { out.errors.push('El esfuerzo desviador en la falla Δσf debe ser positivo.'); return out; }
    if (type === 'UU' || type === 'UC') {
      out.cu = out.rows.reduce((s, r) => s + r.R, 0) / out.rows.length;
      out.phi = 0;
      return out;
    }
    const fit = (pts, c0) => {
      // p–q: q = a + p·tanψ;  senφ = tanψ;  c = a / cosφ
      if (pts.length === 1 || c0) {
        const r = pts.length === 1 ? null : regress(pts.map(p => p.p), pts.map(p => p.q), true);
        const tpsi = pts.length === 1 ? pts[0].q / pts[0].p : r.b;
        if (!(tpsi > 0 && tpsi < 1)) return { err: true };
        const phi = Math.asin(tpsi) * R2D;
        return { a: 0, tpsi, phi, c: 0, r2: r ? r.r2 : 1, c0: true, single: pts.length === 1 };
      }
      if (new Set(pts.map(p => p.p.toFixed(9))).size < 2) return { err: true, same: true };
      const r = regress(pts.map(p => p.p), pts.map(p => p.q), false);
      if (!(r.b > 0 && r.b < 1)) return { err: true };
      const phi = Math.asin(r.b) * R2D;
      return { a: r.a, tpsi: r.b, phi, c: r.a / cosd(phi), r2: r.r2, reg: r };
    };
    out.pqTot = out.rows.map(r => ({ p: r.C, q: r.R }));
    out.pqEff = out.rows.map(r => ({ p: r.Ce, q: r.R }));
    if (type === 'CU') {
      out.tot = fit(out.pqTot, d.c0);
      out.eff = fit(out.pqEff, d.c0);
      if (out.tot.err || out.eff.err) out.errors.push('No se pudo ajustar la envolvente; revisa que los ensayos tengan distinta presión de confinamiento.');
    } else {
      out.eff = fit(out.pqEff, d.c0);
      if (out.eff.err) out.errors.push('No se pudo ajustar la envolvente; revisa que los ensayos tengan distinta presión de confinamiento.');
    }
    if (out.rows.length === 1 && !d.c0) out.warnings.push('Con un solo ensayo se supone c = 0 (suelo normalmente consolidado o arena).');
    return out;
  }

  function pore(d) {
    const out = { errors: [] };
    if ([d.s1, d.s3, d.c, d.phi].some(v => v == null || !isFinite(v))) { out.errors.push('Completa σ1, σ3, c′ y φ′.'); out.incomplete = true; return out; }
    if (d.s1 < d.s3) { out.errors.push('σ1 debe ser mayor o igual que σ3.'); return out; }
    if (!(d.phi > 0)) { out.errors.push('Con φ′ = 0 la presión de poros no queda determinada por la envolvente efectiva.'); return out; }
    out.C = (d.s1 + d.s3) / 2; out.R = (d.s1 - d.s3) / 2;
    out.Ce = (out.R - d.c * cosd(d.phi)) / sind(d.phi);
    out.u = out.C - out.Ce;
    out.s1e = d.s1 - out.u; out.s3e = d.s3 - out.u;
    out.A = d.s1 > d.s3 ? (out.u - d.s3) / (d.s1 - d.s3) : null; // B = 1
    return out;
  }

  /* ================= dibujo: plano de Mohr ================= */
  function nice(x) {
    const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * e;
  }
  let uid = 0;
  /**
   * opts: { w, h, circles:[{C,R,cls,label}], envs:[{c,phi,cls,label}], pts:[{s,t,label}], plane:{C,R,theta}, cls }
   */
  function mohrSVG(o) {
    const W = o.w || 900, H = o.h || 460, ml = 54, mr = 24, mt = 26, mb = 44;
    const circles = o.circles || [], envs = o.envs || [];
    let smin = 0, smax = 1, tmax = 1;
    circles.forEach(c => { smin = Math.min(smin, c.C - c.R); smax = Math.max(smax, c.C + c.R); tmax = Math.max(tmax, c.R); });
    envs.forEach(e => { if (e.phi > 0.01) smin = Math.min(smin, Math.max(-e.c / tand(e.phi), -0.35 * smax)); });
    (o.pts || []).forEach(p => { smax = Math.max(smax, p.s); tmax = Math.max(tmax, p.t); });
    if (!circles.length && !(o.pts || []).length) { smax = 100; tmax = 50; envs.forEach(e => { smax = Math.max(smax, 3 * e.c); }); }
    smax *= 1.08; tmax *= 1.25;
    envs.forEach(e => { tmax = Math.max(tmax, Math.min(e.c * 1.3, tmax * 1.6)); });
    const span = smax - smin;
    const k = Math.min((W - ml - mr) / span, (H - mt - mb) / tmax);
    const X = s => ml + (s - smin) * k, Y = t => H - mb - t * k;
    const id = 'mh' + (++uid);
    const ksh = v => U.showTrim('press', v, 2, false);
    let g = `<defs><clipPath id="${id}"><rect x="${ml}" y="${mt - 6}" width="${W - ml - mr}" height="${H - mt - mb + 6}"/></clipPath></defs>`;
    // rejilla y ejes
    const st = nice(U.fromSI('press', span) / 8), stSI = U.toSI('press', st);
    for (let s = Math.ceil(smin / stSI) * stSI; s <= smax + 1e-9; s += stSI) {
      g += `<line x1="${X(s)}" y1="${Y(0)}" x2="${X(s)}" y2="${mt}" class="mh-grid"/><text class="mh-tk" x="${X(s)}" y="${Y(0) + 15}" text-anchor="middle">${ksh(s)}</text>`;
    }
    for (let t = stSI; Y(t) > mt; t += stSI) g += `<line x1="${ml}" y1="${Y(t)}" x2="${W - mr}" y2="${Y(t)}" class="mh-grid"/><text class="mh-tk" x="${ml - 6}" y="${Y(t) + 4}" text-anchor="end">${ksh(t)}</text>`;
    g += `<line x1="${ml}" y1="${Y(0)}" x2="${W - mr}" y2="${Y(0)}" class="mh-axis"/>`;
    if (smin < 0) g += `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(0)}" y2="${mt}" class="mh-axis"/>`;
    g += `<text class="mh-axt" x="${W - mr}" y="${Y(0) + 32}" text-anchor="end">σ (${U.u('press')})</text>`;
    g += `<text class="mh-axt" x="${ml - 6}" y="${mt - 10}" text-anchor="end">τ</text>`;
    g += `<g clip-path="url(#${id})">`;
    // envolventes
    envs.forEach(e => {
      const s0 = e.phi > 0.01 ? Math.max(smin, -e.c / tand(e.phi)) : smin;
      const t0 = e.c + s0 * tand(e.phi), t1 = e.c + smax * tand(e.phi);
      g += `<line x1="${X(s0)}" y1="${Y(t0)}" x2="${X(smax)}" y2="${Y(t1)}" class="mh-env ${e.cls || ''}"/>`;
    });
    // círculos (semicírculo superior)
    circles.forEach(c => {
      g += `<path d="M${X(c.C - c.R)} ${Y(0)} A${c.R * k} ${c.R * k} 0 0 1 ${X(c.C + c.R)} ${Y(0)}" class="mh-circ ${c.cls || ''}"/>`;
    });
    // plano θ
    if (o.plane) {
      const p = o.plane, s = p.C + p.R * Math.cos(2 * p.theta * D2R), t = p.R * Math.sin(2 * p.theta * D2R);
      g += `<line x1="${X(p.C)}" y1="${Y(0)}" x2="${X(s)}" y2="${Y(t)}" class="mh-rad"/>`;
      g += `<line x1="${X(p.C - p.R)}" y1="${Y(0)}" x2="${X(s)}" y2="${Y(t)}" class="mh-pl"/>`;
      g += `<line x1="${X(s)}" y1="${Y(t)}" x2="${X(s)}" y2="${Y(0)}" class="mh-dash"/>`;
      const r1 = 26, a2 = 2 * p.theta * D2R;
      g += `<path d="M${X(p.C) + r1} ${Y(0)} A${r1} ${r1} 0 0 0 ${X(p.C) + r1 * Math.cos(a2)} ${Y(0) - r1 * Math.sin(a2)}" class="mh-arc"/>`;
      g += `<text class="mh-ang" x="${X(p.C) + (r1 + 6) * Math.cos(a2 / 2) + 2}" y="${Y(0) - (r1 + 6) * Math.sin(a2 / 2)}">2θ</text>`;
      const a1 = p.theta * D2R, r2 = 30;
      g += `<path d="M${X(p.C - p.R) + r2} ${Y(0)} A${r2} ${r2} 0 0 0 ${X(p.C - p.R) + r2 * Math.cos(a1)} ${Y(0) - r2 * Math.sin(a1)}" class="mh-arc"/>`;
      g += `<text class="mh-ang" x="${X(p.C - p.R) + (r2 + 5) * Math.cos(a1 / 2)}" y="${Y(0) - (r2 + 5) * Math.sin(a1 / 2) + 3}">θ</text>`;
    }
    g += '</g>';
    // etiquetas de círculos
    circles.forEach(c => {
      if (c.l3) g += `<text class="mh-lab" x="${X(c.C - c.R)}" y="${Y(0) - 6}" text-anchor="middle">${c.l3}</text>`;
      if (c.l1) g += `<text class="mh-lab" x="${X(c.C + c.R)}" y="${Y(0) - 6}" text-anchor="middle">${c.l1}</text>`;
      if (c.label) g += `<text class="mh-lab ${c.cls || ''}" x="${X(c.C)}" y="${Y(c.R) - 6}" text-anchor="middle">${c.label}</text>`;
    });
    envs.forEach(e => { if (e.label) { const sx = smin + span * 0.06, t = e.c + sx * tand(e.phi); if (Y(t) > mt + 10) g += `<text class="mh-envt ${e.cls || ''}" x="${X(sx)}" y="${Y(t) - 8}">${e.label}</text>`; } });
    (o.pts || []).forEach(p => {
      g += `<circle cx="${X(p.s)}" cy="${Y(p.t)}" r="4" class="mh-pt"/>`;
      if (p.label) g += `<text class="mh-ptt" x="${X(p.s) + 7}" y="${Y(p.t) - 7}">${p.label}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="${o.cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
  }

  /** Faltan datos: ejes vacíos (con la envolvente si ya se conoce) y un aviso neutro; datos inválidos: mensaje de error. */
  function blank(m, r, w, h, cls) {
    if (!r.incomplete) return { msg: r.errors.join('<br>') };
    const envs = [];
    if (m.mode === 'mohr' && r.envOnly) envs.push({ c: m.mohr.c, phi: m.mohr.phi, label: 'τf = c + σ tan φ' });
    return { svg: mohrSVG({ w, h, cls, envs }), hint: r.errors.join('<br>') };
  }

  /* figura del modo activo */
  function figure(m, w, h, cls) {
    const ph = U.u('press');
    if (m.mode === 'mohr') {
      const r = mohr(m.mohr);
      if (r.errors.length) return blank(m, r, w, h, cls);
      const o = { w, h, cls, circles: [{ C: r.C, R: r.R, l3: 'σ3', l1: 'σ1' }], envs: [], pts: [] };
      if (r.env) { o.envs.push({ c: r.c, phi: r.phi, label: 'τf = c + σ tan φ' }); if (Math.abs(r.FS - 1) < 1e-6 || r.atFail) o.pts.push({ s: r.sf, t: r.tf, label: 'falla' }); }
      if (r.theta != null) o.plane = { C: r.C, R: r.R, theta: r.theta };
      return { svg: mohrSVG(o) };
    }
    if (m.mode === 'direct') {
      const r = direct(m.direct);
      if (r.errors.length) return blank(m, r, w, h, cls);
      return { svg: mohrSVG({ w, h, cls, envs: [{ c: r.c, phi: r.phi, label: `c′ = ${U.showTrim('press', r.c, 2)}, φ′ = ${U.trim(r.phi, 2)}°` }],
        circles: r.rows.map((x, i) => ({ C: x.C, R: x.R, cls: 'c' + (i % 5) })), pts: r.rows.map((x, i) => ({ s: x.s, t: x.t, label: 'E' + (i + 1) })) }) };
    }
    if (m.mode === 'tri') {
      const r = triaxial(m.tri);
      if (r.errors.length) return blank(m, r, w, h, cls);
      const o = { w, h, cls, circles: [], envs: [] };
      if (r.type === 'UU' || r.type === 'UC') {
        r.rows.forEach((x, i) => o.circles.push({ C: x.C, R: x.R, cls: 'c' + (i % 5) }));
        o.envs.push({ c: r.cu, phi: 0, label: `c_u = ${U.showTrim('press', r.cu, 2)} (φ = 0)` });
      } else {
        if (r.type === 'CU') {
          r.rows.forEach(x => o.circles.push({ C: x.C, R: x.R, cls: 'tot' }));
          o.envs.push({ c: r.tot.c, phi: r.tot.phi, cls: 'tot', label: `total: φ = ${U.trim(r.tot.phi, 2)}°` });
        }
        r.rows.forEach((x, i) => o.circles.push({ C: x.Ce, R: x.R, cls: 'c' + (i % 5) }));
        o.envs.push({ c: r.eff.c, phi: r.eff.phi, label: `efectiva: c′ = ${U.showTrim('press', r.eff.c, 2)}, φ′ = ${U.trim(r.eff.phi, 2)}°` });
      }
      return { svg: mohrSVG(o) };
    }
    const r = pore(m.pore);
    if (r.errors.length) return blank(m, r, w, h, cls);
    return { svg: mohrSVG({ w, h, cls, circles: [{ C: r.C, R: r.R, cls: 'tot', label: 'total', l3: 'σ3', l1: 'σ1' }, { C: r.Ce, R: r.R, label: 'efectivo' }],
      envs: [{ c: m.pore.c, phi: m.pore.phi, label: `τf = c′ + σ′ tan φ′` }] }) };
  }

  /* ================= panel ================= */
  const H = () => ARM.soilUI.h;
  function panel() {
    const m = model(), h = H(), up = U.u('press');
    let x = h.seg('mode', m.mode, [['mohr', 'Mohr'], ['direct', 'Corte directo'], ['tri', 'Triaxial'], ['pore', 'u en falla']]);
    if (m.mode === 'mohr') {
      const d = m.mohr, r = mohr(d);
      x += `<div class="card"><h3>Estado de esfuerzos</h3><div class="grid2">
        ${h.num('Esfuerzo principal menor σ3', 'data-k="s3"', 'press', d.s3, up)}
        ${h.num('Esfuerzo principal mayor σ1', 'data-k="s1" placeholder="en la falla"', 'press', d.s1, up)}
      </div><p class="rnote">Deja σ1 vacío para calcularlo en la falla con la envolvente.</p>
      <label class="check"><input type="checkbox" data-k="env"${d.env ? ' checked' : ''}> Envolvente de falla de Mohr-Coulomb</label>
      ${d.env ? `<div class="grid2">${h.num('Cohesión c', 'data-k="c"', 'press', d.c, up)}${h.num('Ángulo de fricción φ', 'data-k="phi"', null, d.phi, '°')}</div>` : ''}
      ${h.num('Plano θ (ángulo de su normal con σ1)', 'data-k="theta" placeholder="plano de falla"', null, d.theta, '°')}
      </div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
        const p = v => U.show('press', v, 2), dg = v => U.trim(v, 2) + '°';
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
          ${r.atFail ? row('σ1 en la falla', '<b>' + p(r.s1) + '</b>') : ''}
          ${row('Esfuerzo desviador Δσ = σ1 − σ3', p(r.ds))}
          ${row('Centro C = (σ1 + σ3)/2', p(r.C))}${row('Radio R = τmáx', p(r.R))}
          ${r.env ? row('Plano de falla θf = 45° + φ/2', dg(r.thf)) + row('σf en el plano de falla', p(r.sf)) + row('τf en el plano de falla', p(r.tf)) +
            row('σ1 de falla para este σ3', p(r.s1f)) + row('Factor de seguridad (círculo)', r.FS === Infinity ? '∞' : U.trim(r.FS, 3)) : ''}
          ${r.theta != null && r.thetaGiven ? row(`σ en el plano θ = ${dg(r.theta)}`, p(r.sth)) + row(`τ en el plano θ = ${dg(r.theta)}`, p(r.tth)) +
            (r.env ? row('Resistencia en ese plano', p(r.tthEnv)) : '') : ''}
          </table><button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    } else if (m.mode === 'direct') {
      const d = m.direct, r = direct(d);
      x += `<div class="card"><h3>Ensayos de corte directo <small>en la falla</small></h3>`;
      d.tests.forEach((t, i) => {
        x += `<div class="pt-row"><span class="pt-lab">E${i + 1}</span>${h.num('σ′n', `data-dt="${i}" data-f="s"`, 'press', t.s, up)}${h.num('τf', `data-dt="${i}" data-f="t"`, 'press', t.t, up)}<button class="tbtn icon sm" data-act="deltest" data-i="${i}" title="Quitar ensayo"${d.tests.length === 1 ? ' disabled' : ''}>✕</button></div>`;
      });
      x += `<button class="btn block" data-act="addtest">+ Agregar ensayo</button>
        <label class="check"><input type="checkbox" data-k="c0"${d.c0 ? ' checked' : ''}> Forzar c′ = 0 (arena o arcilla normalmente consolidada)</label></div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
          <tr><td>Cohesión c′</td><td><b>${U.show('press', r.c, 3)}</b></td></tr>
          <tr><td>Ángulo de fricción φ′</td><td><b>${U.trim(r.phi, 3)}°</b></td></tr>
          <tr><td>tan φ′</td><td>${U.trim(r.tanphi, 5)}</td></tr>
          <tr><td>Coeficiente R²</td><td>${U.trim(r.r2, 6)}</td></tr>
          <tr><td>Plano de falla θ = 45° + φ′/2</td><td>${U.trim(r.thf, 2)}°</td></tr></table>
          <table class="rtbl soil-res"><tr><th>Ensayo</th><th>C</th><th>R</th><th>σ′3</th><th>σ′1</th></tr>
          ${r.rows.map((o, i) => `<tr><td>E${i + 1}</td><td>${U.show('press', o.C, 2, false)}</td><td>${U.show('press', o.R, 2, false)}</td><td>${U.show('press', o.s3, 2, false)}</td><td>${U.show('press', o.s1, 2, false)}</td></tr>`).join('')}</table>
          <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    } else if (m.mode === 'tri') {
      const d = m.tri, r = triaxial(d);
      x += `<div class="card"><h3>Ensayo triaxial</h3>
        <label class="field"><span>Tipo de ensayo</span><select data-k="type">
          ${[['CD', 'Consolidado drenado (CD)'], ['CU', 'Consolidado no drenado (CU)'], ['UU', 'No consolidado no drenado (UU)'], ['UC', 'Compresión inconfinada']].map(([k, t]) => `<option value="${k}"${k === d.type ? ' selected' : ''}>${t}</option>`).join('')}
        </select></label>`;
      d.tests.forEach((t, i) => {
        x += `<div class="pt-row tri-row"><span class="pt-lab">E${i + 1}</span>
          ${d.type === 'UC' ? '' : h.num('σ3', `data-tt="${i}" data-f="s3"`, 'press', t.s3, up)}
          ${h.num(d.type === 'UC' ? 'q<sub>u</sub> = Δσf' : 'Δσf', `data-tt="${i}" data-f="ds"`, 'press', t.ds, up)}
          ${d.type === 'CU' ? h.num('u<sub>f</sub>', `data-tt="${i}" data-f="u"`, 'press', t.u, up) : ''}
          <button class="tbtn icon sm" data-act="deltri" data-i="${i}" title="Quitar ensayo"${d.tests.length === 1 ? ' disabled' : ''}>✕</button></div>`;
      });
      x += `<button class="btn block" data-act="addtri">+ Agregar ensayo</button>
        ${d.type === 'CD' || d.type === 'CU' ? `<label class="check"><input type="checkbox" data-k="c0"${d.c0 ? ' checked' : ''}> Forzar c = 0 (normalmente consolidada)</label>` : ''}</div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        const p = v => U.show('press', v, 2);
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">`;
        if (r.type === 'UU' || r.type === 'UC') x += `<tr><td>Resistencia no drenada c<sub>u</sub></td><td><b>${p(r.cu)}</b></td></tr><tr><td>φ</td><td>0°</td></tr>`;
        else {
          if (r.type === 'CU') x += `<tr><td>Total: c<sub>cu</sub></td><td>${p(r.tot.c)}</td></tr><tr><td>Total: φ<sub>cu</sub></td><td>${U.trim(r.tot.phi, 3)}°</td></tr>`;
          x += `<tr><td>Efectiva: c′</td><td><b>${p(r.eff.c)}</b></td></tr><tr><td>Efectiva: φ′</td><td><b>${U.trim(r.eff.phi, 3)}°</b></td></tr>
            <tr><td>Plano de falla θ = 45° + φ′/2</td><td>${U.trim(45 + r.eff.phi / 2, 2)}°</td></tr>`;
        }
        x += `</table>${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    } else {
      const d = m.pore, r = pore(d);
      x += `<div class="card"><h3>Presión de poros en la falla</h3>
        <p class="rnote">Esfuerzos totales en la falla de un ensayo no drenado y la envolvente efectiva del suelo (por ejemplo, de un ensayo CD o de corte directo).</p>
        <div class="grid2">${h.num('σ1 total en la falla', 'data-k="s1"', 'press', d.s1, up)}${h.num('σ3 total en la falla', 'data-k="s3"', 'press', d.s3, up)}
        ${h.num('Cohesión efectiva c′', 'data-k="c"', 'press', d.c, up)}${h.num('Ángulo φ′', 'data-k="phi"', null, d.phi, '°')}</div></div>`;
      if (r.errors.length) x += h.msgCard(r);
      else {
        const p = v => U.show('press', v, 2);
        x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
          <tr><td>Presión de poros u<sub>f</sub></td><td><b>${p(r.u)}</b></td></tr>
          <tr><td>σ′1 = σ1 − u</td><td>${p(r.s1e)}</td></tr><tr><td>σ′3 = σ3 − u</td><td>${p(r.s3e)}</td></tr>
          ${r.A != null ? `<tr><td>Parámetro A<sub>f</sub> (B = 1)</td><td>${U.trim(r.A, 3)}</td></tr>` : ''}</table>
          <button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
      }
    }
    return x;
  }

  function change(t) {
    const m = model(), h = H(), k = t.dataset.k;
    const sub = { mohr: m.mohr, direct: m.direct, tri: m.tri, pore: m.pore }[m.mode];
    if (k) {
      if (k === 'env' || k === 'c0') sub[k] = t.checked;
      else if (k === 'type') sub.type = t.value;
      else {
        const kind = ['phi', 'theta'].indexOf(k) >= 0 ? null : 'press';
        const v = h.read(t, kind, { allowNull: k === 's1' || k === 'theta' });
        if (v === undefined) return true;
        if ((k === 'phi' || k === 'c') && v != null && v < 0) return true;
        sub[k] = v;
      }
      return true;
    }
    if (t.dataset.dt != null) { const v = h.read(t, 'press'); if (v !== undefined) m.direct.tests[+t.dataset.dt][t.dataset.f] = v; return true; }
    if (t.dataset.tt != null) { const v = h.read(t, 'press'); if (v !== undefined) m.tri.tests[+t.dataset.tt][t.dataset.f] = v; return true; }
    return false;
  }
  function click(act, b) {
    const m = model(), i = +b.dataset.i;
    if (act === 'seg:mode') { m.mode = b.dataset.segv; return true; }
    switch (act) {
      case 'addtest': { const l = m.direct.tests[m.direct.tests.length - 1] || { s: 50, t: 30 }; m.direct.tests.push({ s: l.s * 2, t: l.t * 2 }); return true; }
      case 'deltest': m.direct.tests.splice(i, 1); return true;
      case 'addtri': { const l = m.tri.tests[m.tri.tests.length - 1] || { s3: 50, ds: 100, u: 0 }; m.tri.tests.push({ s3: l.s3 * 2, ds: l.ds * 2, u: l.u }); return true; }
      case 'deltri': m.tri.tests.splice(i, 1); return true;
      case 'report': ARM.report.openDoc(build); return false;
    }
    return false;
  }

  /* ================= paso a paso ================= */
  const n = (v, dec = 3) => F.q('press', v, dec), nu = (v, dec = 3) => F.qu('press', v, dec);
  const dg = (v, dec = 3) => U.trim(v, dec) + '°';
  const eq = F.eqLine;
  const MODE_NAME = { mohr: 'Círculo de Mohr y criterio de Mohr-Coulomb', direct: 'Ensayo de corte directo', tri: 'Ensayo triaxial', pore: 'Presión de poros en la falla' };

  function build() {
    const m = model(), up = U.u('press');
    const doc = { name: 'Resistencia al corte · ' + MODE_NAME[m.mode], sub: `Unidades ${U.sys.name}`, steps: [] };
    const fig = figure(m, 900, 440, 'fig');
    if (fig.msg) { doc.msg = fig.msg; return doc; }
    doc.fig = fig.svg;
    doc.caption = 'Plano de Mohr (σ, τ) con los círculos de esfuerzos y la envolvente de falla.';
    const P = doc.steps;

    if (m.mode === 'mohr') {
      const d = m.mohr, r = mohr(d);
      P.push({ title: 'Datos', html: `<ul class="rlist"><li>σ3 = ${nu(r.s3)}</li><li>σ1 = ${r.atFail ? 'desconocido (se calcula en la falla)' : nu(r.s1)}</li>
        ${r.env ? `<li>Envolvente: c = ${nu(r.c)}, φ = ${dg(r.phi)}</li>` : '<li>Sin envolvente de falla</li>'}
        ${r.thetaGiven ? `<li>Plano de interés: su normal forma θ = ${dg(r.theta)} con la dirección de σ1</li>` : ''}</ul>` });
      if (r.env) {
        let h = `<p>Criterio de Mohr-Coulomb: τf = c + σ tan φ. En la falla el círculo es tangente a la envolvente, lo que da la relación entre los esfuerzos principales:</p>`;
        h += eq('', `<i>K</i><sub>p</sub> = tan²(45° + φ/2) = tan²(45° + ${dg(r.phi / 2)}) = ${U.trim(r.Kp, 4)}`);
        h += eq('', `σ<sub>1f</sub> = σ<sub>3</sub>·tan²(45° + φ/2) + 2c·tan(45° + φ/2)`);
        h += eq('', `σ<sub>1f</sub> = ${n(r.s3)} × ${U.trim(r.Kp, 4)} + 2 × ${n(r.c)} × ${U.trim(Math.sqrt(r.Kp), 4)} = <b>${n(r.s1f)}</b>`, up);
        if (r.atFail) h += `<p>Como σ1 no se dio, el estado analizado es el de falla: σ1 = ${nu(r.s1)}.${r.s3 === 0 ? ' Con σ3 = 0 es una compresión inconfinada; la carga axial máxima por unidad de área es σ1.' : ''}</p>`;
        else h += `<p>${r.s1 >= r.s1f - 1e-9 ? `σ1 = ${nu(r.s1)} ≥ σ1f: el suelo <b>falla</b>.` : `σ1 = ${nu(r.s1)} < σ1f: el suelo <b>no falla</b>.`}</p>`;
        P.push({ title: 'Esfuerzo principal mayor en la falla', html: h });
      }
      let h = eq('Centro', `C = (σ<sub>1</sub> + σ<sub>3</sub>)/2 = (${n(r.s1)} + ${n(r.s3)})/2 = <b>${n(r.C)}</b>`, up);
      h += eq('Radio', `R = (σ<sub>1</sub> − σ<sub>3</sub>)/2 = (${n(r.s1)} − ${n(r.s3)})/2 = <b>${n(r.R)}</b>`, up);
      h += eq('Desviador', `Δσ = σ<sub>1</sub> − σ<sub>3</sub> = <b>${n(r.ds)}</b>`, up);
      h += `<p class="rnote">El cortante máximo vale τmáx = R = ${nu(r.R)} y actúa en planos a 45° de los principales.</p>`;
      P.push({ title: 'Círculo de Mohr', html: h });
      if (r.env) {
        h = `<p>El plano de falla forma θf = 45° + φ/2 con el plano principal mayor (su normal forma θf con σ1):</p>`;
        h += eq('', `θ<sub>f</sub> = 45° + ${dg(r.phi)}/2 = <b>${dg(r.thf)}</b>`, `2θf = ${dg(2 * r.thf)}`);
        h += eq('', `σ<sub>f</sub> = C − R·sen φ = ${n(r.C)} − ${n(r.R)} × ${U.trim(sind(r.phi), 4)} = <b>${n(r.sf)}</b>`, up);
        h += eq('', `τ<sub>f</sub> = R·cos φ = ${n(r.R)} × ${U.trim(cosd(r.phi), 4)} = <b>${n(r.tf)}</b>`, up);
        h += `<p class="rnote">Equivalente: σf = C + R·cos 2θf y τf = R·sen 2θf.${r.atFail ? ` Comprobación con la envolvente: c + σf tan φ = ${n(r.c)} + ${n(r.sf)} × ${U.trim(tand(r.phi), 4)} = ${nu(r.tfEnv)}.` : ''}</p>`;
        if (!r.atFail) {
          h += `<p>Radio que haría tangente al círculo (mismo centro): R<sub>máx</sub> = C·sen φ + c·cos φ = ${n(r.C)} × ${U.trim(sind(r.phi), 4)} + ${n(r.c)} × ${U.trim(cosd(r.phi), 4)} = ${nu(r.Rmax)}.</p>`;
          h += eq('Factor de seguridad', `FS = R<sub>máx</sub>/R = ${n(r.Rmax)}/${n(r.R)} = <b>${r.FS === Infinity ? '∞' : U.trim(r.FS, 3)}</b>`);
        }
        P.push({ title: 'Plano de falla', html: h });
      }
      if (r.thetaGiven) {
        h = eq('', `σ<sub>θ</sub> = C + R·cos 2θ = ${n(r.C)} + ${n(r.R)} × cos ${dg(2 * r.theta)} = <b>${n(r.sth)}</b>`, up);
        h += eq('', `τ<sub>θ</sub> = R·sen 2θ = ${n(r.R)} × sen ${dg(2 * r.theta)} = <b>${n(r.tth)}</b>`, up);
        if (r.env) {
          h += eq('Resistencia', `τ<sub>res</sub> = c + σ<sub>θ</sub> tan φ = ${n(r.c)} + ${n(r.sth)} × ${U.trim(tand(r.phi), 4)} = ${n(r.tthEnv)}`, up);
          h += eq('FS en el plano', `τ<sub>res</sub>/|τ<sub>θ</sub>| = <b>${r.FSth === Infinity ? '∞' : U.trim(r.FSth, 3)}</b>`);
        }
        P.push({ title: `Esfuerzos en el plano θ = ${dg(r.theta)}`, html: h });
      }
    } else if (m.mode === 'direct') {
      const r = direct(m.direct);
      let h = `<p>En cada ensayo se aplica un esfuerzo normal y se mide el cortante máximo: σ′n = N/A, τf = T/A.</p><table class="rtbl"><tr><th>Ensayo</th><th>σ′n (${up})</th><th>τf (${up})</th></tr>`;
      r.tests.forEach((t, i) => { h += `<tr><td>E${i + 1}</td><td>${n(t.s)}</td><td>${n(t.t)}</td></tr>`; });
      P.push({ title: 'Datos de los ensayos', html: h + '</table>' });
      if (r.single) {
        h = `<p>Con un solo ensayo se supone c′ = 0:</p>` + eq('', `tan φ′ = τf/σ′n = ${n(r.tests[0].t)}/${n(r.tests[0].s)} = ${U.trim(r.tanphi, 5)}`) + eq('', `φ′ = tan⁻¹(${U.trim(r.tanphi, 5)}) = <b>${dg(r.phi)}</b>`);
      } else {
        const g = r.reg.sums, ns = v => U.trim(U.fromSI('press', v), 4), ns2 = v => U.trim(U.fromSI('press', U.fromSI('press', v)), 3);
        h = `<p>La envolvente τf = c′ + σ′n·tan φ′ se obtiene por regresión lineal (mínimos cuadrados) con n = ${g.n} ensayos:</p>`;
        h += eq('Sumas', `Σσ = ${ns(g.sx)}; Στ = ${ns(g.sy)}; Σσ·τ = ${ns2(g.sxy)}; Σσ² = ${ns2(g.sxx)}`);
        if (r.c0) h += eq('Pendiente (c′ = 0)', `tan φ′ = Σσ·τ / Σσ² = ${ns2(g.sxy)} / ${ns2(g.sxx)} = <b>${U.trim(r.tanphi, 5)}</b>`);
        else {
          h += eq('Pendiente', `tan φ′ = (nΣστ − ΣσΣτ)/(nΣσ² − (Σσ)²) = <b>${U.trim(r.tanphi, 5)}</b>`);
          h += eq('Intercepto', `c′ = (Στ − tan φ′·Σσ)/n = (${ns(g.sy)} − ${U.trim(r.tanphi, 5)} × ${ns(g.sx)})/${g.n} = <b>${n(r.c)}</b>`, up);
        }
        h += eq('', `φ′ = tan⁻¹(${U.trim(r.tanphi, 5)}) = <b>${dg(r.phi)}</b>`);
        h += eq('Ajuste', `R² = ${U.trim(r.r2, 6)}`);
      }
      P.push({ title: 'Envolvente de falla', html: h });
      h = `<table class="rtbl"><tr><th>Ensayo</th><th>τf exp. (${up})</th><th>τf calc. = c′ + σ′n tan φ′</th><th>Error</th></tr>`;
      r.rows.forEach((o, i) => { h += `<tr><td>E${i + 1}</td><td>${n(o.t)}</td><td>${n(o.tc)}</td><td>${n(o.err)}</td></tr>`; });
      P.push({ title: 'Comprobación del ajuste', html: h + '</table>' });
      h = `<p>El punto (σ′n, τf) de cada ensayo está en el plano de falla, tangente a su círculo. Con φ′ se reconstruye el círculo:</p>`;
      h += eq('', `C = σ′n + τf·tan φ′;  R = τf / cos φ′;  σ′3 = C − R;  σ′1 = C + R`);
      r.rows.forEach((o, i) => {
        h += `<h4>Ensayo E${i + 1}</h4>`;
        h += eq('', `C = ${n(o.s)} + ${n(o.t)} × ${U.trim(r.tanphi, 5)} = ${n(o.C)};  R = ${n(o.t)} / ${U.trim(cosd(r.phi), 5)} = ${n(o.R)}`, up);
        h += eq('', `σ′3 = ${n(o.C)} − ${n(o.R)} = <b>${n(o.s3)}</b>;  σ′1 = ${n(o.C)} + ${n(o.R)} = <b>${n(o.s1)}</b>`, up);
      });
      h += eq('Plano de falla', `θ = 45° + φ′/2 = <b>${dg(r.thf, 2)}</b>`);
      P.push({ title: 'Círculos de Mohr de cada ensayo', html: h });
    } else if (m.mode === 'tri') {
      const r = triaxial(m.tri), T = { CD: 'consolidado drenado (CD)', CU: 'consolidado no drenado (CU)', UU: 'no consolidado no drenado (UU)', UC: 'de compresión inconfinada' }[r.type];
      let h = `<p>Ensayo ${T}. En la falla: σ1 = σ3 + Δσf${r.type === 'CU' ? '; efectivos σ′1 = σ1 − uf y σ′3 = σ3 − uf' : r.type === 'CD' ? '; como el drenaje es libre, u = 0 y los esfuerzos totales son efectivos' : ''}.</p>`;
      h += `<table class="rtbl"><tr><th>Ensayo</th><th>σ3</th><th>Δσf</th><th>σ1</th>${r.type === 'CU' ? '<th>uf</th><th>σ′3</th><th>σ′1</th>' : ''}</tr>`;
      r.rows.forEach((o, i) => { h += `<tr><td>E${i + 1}</td><td>${n(o.s3)}</td><td>${n(o.ds)}</td><td>${n(o.s1)}</td>${r.type === 'CU' ? `<td>${n(o.u)}</td><td>${n(o.s3e)}</td><td>${n(o.s1e)}</td>` : ''}</tr>`; });
      h += `</table><p class="rnote">Esfuerzos en ${up}.</p>`;
      P.push({ title: 'Esfuerzos en la falla', html: h });
      if (r.type === 'UU' || r.type === 'UC') {
        h = `<p>En condición no drenada de una arcilla saturada todos los círculos totales tienen el mismo diámetro: la envolvente es horizontal (φ = 0) y</p>`;
        h += eq('', `c<sub>u</sub> = Δσf/2${r.type === 'UC' ? ' = q<sub>u</sub>/2' : ''}`);
        r.rows.forEach((o, i) => { h += eq(`E${i + 1}`, `c<sub>u</sub> = ${n(o.ds)}/2 = ${n(o.R)}`, up); });
        if (r.rows.length > 1) h += eq('Promedio', `c<sub>u</sub> = <b>${n(r.cu)}</b>`, up);
        P.push({ title: 'Resistencia no drenada', html: h });
      } else {
        const fitHtml = (f, pts, lab, cSym, phiSym) => {
          let x = `<table class="rtbl"><tr><th>Ensayo</th><th>p = (σ1 + σ3)/2</th><th>q = (σ1 − σ3)/2</th></tr>`;
          pts.forEach((o, i) => { x += `<tr><td>E${i + 1}</td><td>${n(o.p)}</td><td>${n(o.q)}</td></tr>`; });
          x += '</table>';
          x += `<p>La línea de falla en el diagrama p–q es q = a + p·tan ψ, con sen φ = tan ψ y c = a / cos φ.</p>`;
          if (f.single) x += eq('Un ensayo (c = 0)', `sen ${phiSym} = q/p = ${n(pts[0].q)}/${n(pts[0].p)} = ${U.trim(f.tpsi, 5)}`);
          else if (f.c0) x += eq('Regresión con a = 0', `tan ψ = Σp·q / Σp² = ${U.trim(f.tpsi, 5)}`);
          else {
            x += eq('Regresión', `tan ψ = ${U.trim(f.tpsi, 5)};  a = ${n(f.a)}`, up);
            x += eq('Ajuste', `R² = ${U.trim(f.r2, 6)}`);
          }
          x += eq('', `${phiSym} = sen⁻¹(${U.trim(f.tpsi, 5)}) = <b>${dg(f.phi)}</b>`);
          x += eq('', `${cSym} = a / cos ${phiSym} = ${n(f.a)} / ${U.trim(cosd(f.phi), 5)} = <b>${n(f.c)}</b>`, up);
          if (pts.length === 2 && !f.c0) x += `<p class="rnote">Con dos ensayos la recta pasa exactamente por ambos puntos. Equivale a resolver σ1 = σ3 tan²(45 + φ/2) + 2c tan(45 + φ/2) para los dos ensayos.</p>`;
          return x;
        };
        if (r.type === 'CU') P.push({ title: 'Envolvente en esfuerzos totales', html: fitHtml(r.tot, r.pqTot, 'total', 'c<sub>cu</sub>', 'φ<sub>cu</sub>') });
        P.push({ title: 'Envolvente en esfuerzos efectivos', html: fitHtml(r.eff, r.pqEff, 'efectiva', 'c′', 'φ′') +
          eq('Plano de falla', `θ = 45° + φ′/2 = <b>${dg(45 + r.eff.phi / 2, 2)}</b>`) });
      }
    } else {
      const d = m.pore, r = pore(d);
      let h = `<ul class="rlist"><li>Falla en esfuerzos totales: σ1 = ${nu(d.s1)}, σ3 = ${nu(d.s3)}</li><li>Envolvente efectiva: c′ = ${nu(d.c)}, φ′ = ${dg(d.phi)}</li></ul>`;
      P.push({ title: 'Datos', html: h });
      h = `<p>La presión de poros desplaza el círculo sin cambiar su tamaño: el círculo efectivo tiene el mismo radio y su centro está u más a la izquierda. En la falla debe ser tangente a la envolvente efectiva:</p>`;
      h += eq('Radio', `R = (σ1 − σ3)/2 = (${n(d.s1)} − ${n(d.s3)})/2 = ${n(r.R)}`, up);
      h += eq('Centro total', `C = (σ1 + σ3)/2 = ${n(r.C)}`, up);
      h += eq('Tangencia', `R = C′·sen φ′ + c′·cos φ′  ⇒  C′ = (R − c′ cos φ′)/sen φ′`);
      h += eq('', `C′ = (${n(r.R)} − ${n(d.c)} × ${U.trim(cosd(d.phi), 4)}) / ${U.trim(sind(d.phi), 4)} = ${n(r.Ce)}`, up);
      h += eq('Presión de poros', `u<sub>f</sub> = C − C′ = ${n(r.C)} − ${n(r.Ce)} = <b>${n(r.u)}</b>`, up);
      h += eq('', `σ′1 = ${n(d.s1)} − (${n(r.u)}) = ${n(r.s1e)};  σ′3 = ${n(d.s3)} − (${n(r.u)}) = ${n(r.s3e)}`, up);
      if (r.u < 0) h += `<p class="rnote">La presión de poros es negativa (succión): típico de arcillas sobreconsolidadas o remoldeadas que tienden a dilatarse al cortarse.</p>`;
      if (r.A != null) h += eq('Skempton (B = 1)', `u = σ3 + A(σ1 − σ3)  ⇒  A<sub>f</sub> = (${n(r.u)} − ${n(d.s3)})/(${n(d.s1 - d.s3)}) = <b>${U.trim(r.A, 3)}</b>`);
      P.push({ title: 'Presión de poros en la falla', html: h });
    }
    return doc;
  }

  ARM.soilShear = { mohr, direct, triaxial, pore, mohrSVG, defaults };
  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.corte = {
    panel, change, click,
    svg(w, h) { return figure(model(), w, h, 'soil-canvas'); },
    /** Nuevo: borra solo el cálculo de la pestaña activa */
    reset() { const m = model(); m[m.mode] = defaults()[m.mode]; },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: () => { const m = model(); m.mode = ex.mode; m[ex.mode] = JSON.parse(JSON.stringify(ex.data)); } })),
  };
})(window.ARM = window.ARM || {});
