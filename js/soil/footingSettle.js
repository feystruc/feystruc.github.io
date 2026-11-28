/* FEYStruc — modo Suelos: asentamientos bajo la zapata (elástico y por consolidación, con su tiempo).
   Usa la geometría, el suelo y la carga de la zapata (footing.js) y el incremento de esfuerzo de Boussinesq (increment.js).
   Unidades internas: kN, m, kPa; Cv en m²/año y t en años. */
(function (ARM) {
  'use strict';
  const U = ARM.units, F = ARM.fmt;
  const ok = v => v != null && isFinite(v);
  const log10 = Math.log10, PI = Math.PI;

  /* ================= utilidades ================= */
  /** esfuerzo vertical efectivo a la profundidad d en el suelo de la zapata */
  function overb(z, d) {
    const nf = z.nfOn && ok(z.Dw) ? z.Dw : null, gw = z.gw || 9.81;
    if (nf == null || d <= nf) return z.g * d;
    return z.g * nf + (z.gsat - gw) * (d - nf);
  }
  /** α de Harr bajo el centro de un área flexible rectangular (m1 = L/B) */
  function alphaHarr(m) {
    const s = Math.sqrt(1 + m * m);
    return (1 / PI) * (Math.log((s + m) / (s - m)) + m * Math.log((s + 1) / (s - 1)));
  }
  /** factores de Steinbrenner F1 y F2 (esquina de un rectángulo; m′ = L/B, n′ = H/B) */
  function steinF(mp, np) {
    const r1 = Math.sqrt(mp * mp + 1), r2 = Math.sqrt(mp * mp + np * np), r3 = Math.sqrt(mp * mp + np * np + 1);
    const A0 = mp * Math.log((1 + r1) * r2 / (mp * (1 + r3)));
    const A1 = Math.log((mp + r1) * Math.sqrt(1 + np * np) / (mp + r3));
    const A2 = mp / (np * r3);
    return { F1: (A0 + A1) / PI, F2: (np / (2 * PI)) * Math.atan(A2) };
  }
  /** Δσ bajo el centro de la zapata a la profundidad zz bajo la base */
  function dsCenter(geo, q, zz) {
    if (geo.shape === 'circular') return ARM.soilIncrement.circAxis(q, geo.B, zz);
    if (geo.shape === 'corrida') { const b = Math.atan(geo.B / (2 * zz)); return (q / PI) * (2 * b + Math.sin(2 * b)); }
    return ARM.soilIncrement.rectD(q, geo.B, geo.L, 0, 0, zz);
  }
  /** U (%) a partir de Tv (solución de Terzaghi, exceso de presión de poros uniforme) */
  function UofTv(Tv) {
    let s = 0;
    for (let m = 0; m < 200; m++) { const M = (2 * m + 1) * PI / 2; s += (2 / (M * M)) * Math.exp(-M * M * Tv); }
    return Math.max(0, Math.min(100, 100 * (1 - s)));
  }
  const TvOfU = U => (U <= 60 ? (PI / 4) * Math.pow(U / 100, 2) : 1.781 - 0.933 * log10(100 - U));

  /* ================= cálculo ================= */
  function settle(z) {
    const st = z.st, cl = st.clay, r = { errors: [], warnings: [] };
    const miss = m => { r.errors.push(m); r.incomplete = true; };
    // geometría (si se dimensionó, el B adoptado)
    let B = z.B;
    if (z.design) { const rr = ARM.soilFooting.run(z); B = rr.Bfinal || null; if (!B) miss('Completa los datos de capacidad portante para dimensionar B.'); }
    else if (!(B > 0)) miss('Indica el ancho B de la zapata.');
    const shape = z.shape, strip = shape === 'corrida', circ = shape === 'circular';
    const L = shape === 'rectangular' ? (z.design ? (z.ratio || 1) * B : z.L) : shape === 'cuadrada' || circ ? B : Infinity;
    if (shape === 'rectangular' && !z.design && !(z.L > 0)) miss('Indica el largo L de la zapata.');
    if (!ok(z.Df)) miss('Indica la profundidad de desplante Df.');
    if (r.errors.length) return r;
    const geo = { shape, B, L, Df: z.Df, A: strip ? B : circ ? PI * B * B / 4 : B * L };
    r.geo = geo;
    // presión neta
    if (st.q0 > 0) { r.q0 = st.q0; r.qGiven = true; }
    else {
      if (!(z.Q > 0)) { miss('Indica la carga Q (en la pestaña de cargas) o la presión neta q0.'); return r; }
      const needSat = z.nfOn && ok(z.Dw) && z.Dw < z.Df;
      if (z.Df > 0 && !(z.g > 0)) { miss('Indica el peso unitario γ del suelo.'); return r; }
      if (needSat && !(z.gsat > 0)) { miss('Indica γsat del suelo (el nivel freático está sobre la base).'); return r; }
      r.qa = z.Q / geo.A; r.qover = z.Df > 0 ? overb(z, z.Df) : 0; r.q0 = r.qa - r.qover;
      if (r.q0 <= 0) { r.errors.push('La presión neta es nula o negativa: la carga no supera el peso del suelo excavado.'); return r; }
    }
    // elástico
    if (st.Es > 0 && ok(st.mu)) {
      const E = st.Es, mu = st.mu, q = r.q0, el = { E, mu };
      if (!(mu >= 0 && mu < 0.5)) r.errors.push('La relación de Poisson debe estar entre 0 y 0.5.');
      else if (st.Hel > 0) {
        if (circ) r.warnings.push('Para estrato de espesor finito con zapata circular no hay fórmula aquí; se omite el asentamiento elástico.');
        else {
          const mp = strip ? 1000 : L / B, Hh = st.Hel;
          const fc = steinF(mp, Hh / (B / 2)), fe = steinF(mp, Hh / B);
          const brk = f => (1 - mu * mu) * f.F1 + (1 - mu - 2 * mu * mu) * f.F2;
          el.finite = true; el.H = Hh; el.mp = mp; el.fc = fc; el.fe = fe;
          el.center = 4 * (B / 2) * q / E * brk(fc);
          el.corner = B * q / E * brk(fe);
        }
      } else {
        if (strip) r.warnings.push('En zapata corrida sobre un estrato muy profundo el asentamiento elástico teórico no es finito: indica el espesor H del estrato compresible.');
        else if (circ) {
          el.alpha = 1; el.center = q * B / E * (1 - mu * mu); el.avg = 0.85 * el.center; el.rigid = 0.88 * el.center; el.corner = null;
        } else {
          const m1 = L / B;
          el.m1 = m1; el.alpha = alphaHarr(m1);
          el.center = B * q / E * (1 - mu * mu) * el.alpha;
          el.corner = el.center / 2;
          // promedio de un área flexible: promedio de los asentamientos de todos los puntos (superposición de esquinas)
          const corner = (a, b) => { if (a <= 0 || b <= 0) return 0; const lo = Math.min(a, b), hi = Math.max(a, b); return lo * alphaHarr(hi / lo) / 2; };
          const N = 30;
          let s = 0;
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
            const x = (i + 0.5) * B / N, y = (j + 0.5) * L / N;
            s += corner(x, y) + corner(B - x, y) + corner(x, L - y) + corner(B - x, L - y);
          }
          el.alphaAvg = s / (N * N) / B;
          el.avg = B * q / E * (1 - mu * mu) * el.alphaAvg;
          el.rigid = 0.93 * el.avg;
        }
      }
      if (el.center != null) r.el = el;
    }
    // consolidación
    if (cl.on) {
      const need = [['top', 'la profundidad del techo de la arcilla'], ['H', 'el espesor de la arcilla'], ['g', 'el peso unitario de la arcilla'], ['e0', 'la relación de vacíos e0'], ['Cc', 'el índice de compresión Cc']];
      need.forEach(([k, t]) => { if (!(cl[k] > 0) && !(k === 'top' && cl[k] === 0)) miss('Indica ' + t + '.'); });
      if (cl.hist === 'SC') { if (!(cl.pc > 0)) miss('Indica el esfuerzo de preconsolidación σ′c.'); if (!(cl.Cs > 0)) miss('Indica el índice de expansibilidad Cs.'); }
      if (r.errors.length) return r;
      if (cl.top < z.Df) { r.errors.push('El techo de la arcilla debe estar por debajo de la base de la zapata.'); return r; }
      if (!(z.g > 0) && cl.top > 0) { miss('Indica el peso unitario γ del suelo sobre la arcilla.'); return r; }
      const nf = z.nfOn && ok(z.Dw) ? z.Dw : null, gw = z.gw || 9.81;
      if (nf != null && nf < cl.top && !(z.gsat > 0)) { miss('Indica γsat del suelo sobre la arcilla (bajo el nivel freático).'); return r; }
      const c = { top: cl.top, H: cl.H, mid: cl.top + cl.H / 2, bot: cl.top + cl.H };
      c.pTop = overb(z, cl.top);
      // dentro de la arcilla: γ′ bajo el NF, γ sobre el NF
      const gIn = d => { // esfuerzo añadido desde el techo hasta la profundidad d dentro de la arcilla
        if (nf == null || d <= nf) return cl.g * (d - cl.top);
        if (nf <= cl.top) return (cl.g - gw) * (d - cl.top);
        return cl.g * (nf - cl.top) + (cl.g - gw) * (d - nf);
      };
      c.gClay = nf != null && nf <= cl.top ? cl.g - gw : cl.g;
      c.p0 = c.pTop + gIn(c.mid);
      c.zt = c.top - z.Df; c.zm = c.mid - z.Df; c.zb = c.bot - z.Df;
      c.dt = dsCenter(geo, r.q0, Math.max(c.zt, 1e-6)); c.dm = dsCenter(geo, r.q0, c.zm); c.db = dsCenter(geo, r.q0, c.zb);
      c.dp = (c.dt + 4 * c.dm + c.db) / 6;
      c.pf = c.p0 + c.dp;
      const k = cl.H / (1 + cl.e0);
      if (cl.hist === 'NC' || cl.pc <= c.p0 + 1e-9) {
        c.kind = 'NC'; if (cl.hist === 'SC') r.warnings.push('σ′c ≤ p0: la arcilla se comporta como normalmente consolidada.');
        c.Sc = cl.Cc * k * log10(c.pf / c.p0);
      } else if (c.pf <= cl.pc) { c.kind = 'SC1'; c.Sc = cl.Cs * k * log10(c.pf / c.p0); }
      else { c.kind = 'SC2'; c.Sc1 = cl.Cs * k * log10(cl.pc / c.p0); c.Sc2 = cl.Cc * k * log10(c.pf / cl.pc); c.Sc = c.Sc1 + c.Sc2; }
      c.OCR = cl.hist === 'SC' ? cl.pc / c.p0 : 1;
      // tiempo
      if (cl.Cv > 0) {
        c.Hdr = cl.drain === 'simple' ? cl.H : cl.H / 2;
        c.t50 = TvOfU(50) * c.Hdr * c.Hdr / cl.Cv;
        c.t90 = TvOfU(90) * c.Hdr * c.Hdr / cl.Cv;
        if (cl.t > 0) { c.Tv = cl.Cv * cl.t / (c.Hdr * c.Hdr); c.U = UofTv(c.Tv); c.St = c.U / 100 * c.Sc; }
      }
      r.cl = c;
    }
    if (!r.el && !r.cl && !r.errors.length) { miss('Indica Es y μ para el asentamiento elástico, o activa un estrato de arcilla para la consolidación.'); return r; }
    r.Se = r.el ? r.el.center : 0;
    r.Sc = r.cl ? r.cl.Sc : 0;
    r.S = r.Se + r.Sc;
    r.Sadm = st.Sadm > 0 ? st.Sadm : null;
    return r;
  }

  /* ================= panel ================= */
  const Hh = () => ARM.soilUI.h;
  function sel(label, attr, cur, items) {
    return `<label class="field"><span>${label}</span><select ${attr}>${items.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }
  const cvUnit = () => U.u('length') + '²/año';
  const cvShow = v => (v == null ? null : U.fromSI('length', U.fromSI('length', v)));
  function panel(z) {
    const h = Hh(), st = z.st, cl = st.clay, ul = U.u('length'), up = U.u('press'), ug = U.u('gamma'), ud = U.u('disp');
    const r = settle(z);
    let x = `<div class="card"><h3>Presión neta sobre el suelo</h3>
      ${h.num('Presión neta q0', 'data-st="q0" placeholder="de la carga Q"', 'press', st.q0, up)}
      <p class="rnote">Si se deja vacío: q0 = Q/A − σ′ a la profundidad Df.${r.q0 && !r.qGiven ? ` Ahora: q0 = ${U.show('press', r.q0, 2)}.` : ''}</p></div>`;
    x += `<div class="card"><h3>Asentamiento elástico</h3><div class="grid2">
      ${h.num('Módulo de elasticidad Es', 'data-st="Es"', 'press', st.Es, up)}${h.num('Relación de Poisson μ', 'data-st="mu"', null, st.mu, '')}
      ${h.num('Espesor del estrato compresible bajo la base', 'data-st="Hel" placeholder="muy profundo"', 'length', st.Hel, ul)}</div>
      <p class="rnote">Vacío = estrato muy profundo (H = ∞). Con un estrato rígido a profundidad H se usan los factores de Steinbrenner.</p></div>`;
    x += `<div class="card"><label class="check"><input type="checkbox" data-cl="on"${cl.on ? ' checked' : ''}> Estrato de arcilla (asentamiento por consolidación)</label>`;
    if (cl.on) {
      x += `<div class="grid2">
        ${h.num('Profundidad del techo (desde la superficie)', 'data-cl="top"', 'length', cl.top, ul)}${h.num('Espesor Hc', 'data-cl="H"', 'length', cl.H, ul)}
        ${h.num('γ de la arcilla (γsat si está bajo el NF)', 'data-cl="g"', 'gamma', cl.g, ug)}${h.num('Relación de vacíos e0', 'data-cl="e0"', null, cl.e0, '')}
        ${h.num('Índice de compresión Cc', 'data-cl="Cc"', null, cl.Cc, '')}${h.num('Índice de expansibilidad Cs', 'data-cl="Cs"', null, cl.Cs, '')}
        ${sel('Historia de esfuerzos', 'data-cl="hist"', cl.hist, [['NC', 'Normalmente consolidada'], ['SC', 'Sobreconsolidada']])}
        ${cl.hist === 'SC' ? h.num('Preconsolidación σ′c', 'data-cl="pc"', 'press', cl.pc, up) : '<span></span>'}
        ${h.num('Coeficiente de consolidación Cv', 'data-cl="Cv" placeholder="opcional"', null, cvShow(cl.Cv), cvUnit())}
        ${sel('Drenaje', 'data-cl="drain"', cl.drain, [['doble', 'Doble (arriba y abajo)'], ['simple', 'Simple (una cara)']])}
        ${h.num('Tiempo t', 'data-cl="t" placeholder="opcional"', null, cl.t, 'años')}
      </div>`;
    }
    x += `</div><div class="card">${h.num('Asentamiento admisible', 'data-st="Sadm" placeholder="opcional"', 'disp', st.Sadm, ud)}</div>`;
    if (r.errors.length) x += h.msgCard(r);
    else {
      const s = v => U.show('disp', v, 2);
      x += `<div class="card"><h3>Resultados</h3><table class="rtbl soil-res">
        <tr><td>Presión neta q0</td><td>${U.show('press', r.q0, 2)}</td></tr>
        ${r.el ? `<tr><td>Elástico, centro (flexible)</td><td><b>${s(r.el.center)}</b></td></tr>${r.el.corner != null ? `<tr><td>Elástico, esquina</td><td>${s(r.el.corner)}</td></tr>` : ''}${r.el.avg != null ? `<tr><td>Elástico, promedio (flexible)</td><td>${s(r.el.avg)}</td></tr><tr><td>Elástico, cimentación rígida (aprox.)</td><td>${s(r.el.rigid)}</td></tr>` : ''}` : ''}
        ${r.cl ? `<tr><td>p0 en el centro de la arcilla</td><td>${U.show('press', r.cl.p0, 2)}</td></tr><tr><td>Δp promedio (Simpson)</td><td>${U.show('press', r.cl.dp, 2)}</td></tr><tr><td>Consolidación primaria Sc</td><td><b>${s(r.cl.Sc)}</b></td></tr>
          ${r.cl.t50 != null ? `<tr><td>t para U = 50 % / 90 %</td><td>${U.trim(r.cl.t50, 3)} / ${U.trim(r.cl.t90, 3)} años</td></tr>` : ''}${r.cl.U != null ? `<tr><td>U y asentamiento a t = ${U.trim(z.st.clay.t, 3)} años</td><td>${U.trim(r.cl.U, 1)} % · ${s(r.cl.St)}</td></tr>` : ''}` : ''}
        <tr><td>Asentamiento total</td><td><b class="${r.Sadm && r.S > r.Sadm ? 'badv' : r.Sadm ? 'okv' : ''}">${s(r.S)}</b></td></tr>
        ${r.Sadm ? `<tr><td>Admisible</td><td>${s(r.Sadm)} ${r.S <= r.Sadm ? '✓' : '✗'}</td></tr>` : ''}
        </table>${r.warnings.map(w => `<p class="rnote">${w}</p>`).join('')}<button class="btn primary block" data-act="report">Ver paso a paso</button></div>`;
    }
    return x;
  }
  function change(z, t) {
    const h = Hh(), st = z.st, cl = st.clay;
    if (t.dataset.st) {
      const k = t.dataset.st, kind = { q0: 'press', Es: 'press', mu: null, Hel: 'length', Sadm: 'disp' }[k];
      const v = h.read(t, kind, { allowNull: true, min: 0 });
      if (v !== undefined) st[k] = v;
      return true;
    }
    const k = t.dataset.cl;
    if (k === 'on') { cl.on = t.checked; return true; }
    if (k === 'hist' || k === 'drain') { cl[k] = t.value; return true; }
    const kind = { top: 'length', H: 'length', g: 'gamma', pc: 'press' }[k] || null;
    let v = h.read(t, kind, { allowNull: true, min: 0 });
    if (v === undefined) return true;
    if (k === 'Cv' && v != null) v = U.toSI('length', U.toSI('length', v));
    cl[k] = v;
    return true;
  }

  /* ================= dibujo ================= */
  const sh = (k, v, d = 2) => U.showTrim(k, v, d, false);
  function figure(z, W, Hh0, cls) {
    const r = settle(z), geo = r.geo, cl = z.st.clay;
    const elW = Math.round(W * 0.66), mt = 60, mb = 22;
    const B = geo ? geo.B : (z.B > 0 ? z.B : 1.5), Df = ok(z.Df) ? z.Df : 1;
    let zMax = Df + 3 * B;
    if (cl.on && cl.top > 0 && cl.H > 0) zMax = Math.max(zMax, (cl.top + cl.H) * 1.12);
    if (z.st.Hel > 0) zMax = Math.max(zMax, (Df + z.st.Hel) * 1.08);
    const xR = Math.max(1.6 * B, zMax * 0.55);
    const k = Math.min((elW - 60) / (2 * xR), (Hh0 - mt - mb) / zMax);
    const X = x => 30 + (elW - 40) / 2 + x * k, Y = d => mt + d * k;
    let g = `<rect x="20" y="${mt}" width="${elW - 20}" height="${Hh0 - mt - mb}" class="ic-soil"/>`;
    g += `<line x1="20" y1="${mt}" x2="${elW}" y2="${mt}" class="ic-ground"/>`;
    if (z.nfOn && ok(z.Dw)) {
      const y = Y(z.Dw), xt = X(-xR * 0.8);
      g += `<rect x="20" y="${y}" width="${elW - 20}" height="${Math.max(0, Hh0 - mb - y)}" class="zp-wet"/><line x1="20" y1="${y}" x2="${elW}" y2="${y}" class="sp-nf"/><path d="M${xt - 7} ${y - 11}h14l-7 10z" class="sp-nftri"/><text class="sp-nft" x="${xt + 10}" y="${y - 3}">NF</text>`;
    }
    if (cl.on && cl.top >= 0 && cl.H > 0) {
      g += `<defs><pattern id="stcl" width="10" height="7" patternUnits="userSpaceOnUse"><path d="M0 3.5h10" stroke="#000" stroke-opacity="0.35"/></pattern></defs>`;
      g += `<rect x="20" y="${Y(cl.top)}" width="${elW - 20}" height="${cl.H * k}" fill="#a3785a" fill-opacity="0.45"/><rect x="20" y="${Y(cl.top)}" width="${elW - 20}" height="${cl.H * k}" fill="url(#stcl)"/>`;
      g += `<text class="sp-lname" x="26" y="${Y(cl.top) + 15}">Arcilla · Hc = ${sh('length', cl.H)}</text>`;
    }
    if (z.st.Hel > 0) { const y = Y(Df + z.st.Hel); g += `<line x1="20" y1="${y}" x2="${elW}" y2="${y}" class="st-rigid"/><text class="zp-dimt" x="26" y="${y - 5}">estrato rígido (H = ${sh('length', z.st.Hel)} bajo la base)</text>`; }
    // zapata
    const t = Math.min(0.35 * B, Math.max(0.25, Df * 0.35)), cw = Math.max(0.25 * B, 0.3);
    const fy = Y(Df) - t * k;
    g += `<rect x="${X(-B / 2)}" y="${fy}" width="${B * k}" height="${t * k}" class="zp-foot"/><rect x="${X(-cw / 2)}" y="${mt - 26}" width="${cw * k}" height="${Math.max(0, fy - mt + 26)}" class="zp-col"/>`;
    if (r.q0 > 0) g += `<text class="ic-lt" x="${X(0) + cw * k / 2 + 6}" y="${mt - 10}">q0 = ${U.showTrim('press', r.q0, 2)}</text>`;
    g += `<text class="zp-dimt" x="${X(0)}" y="${Y(Df) + 14}" text-anchor="middle">B = ${sh('length', B)}</text>`;
    // Δσ bajo el centro
    if (!r.errors.length && geo) {
      const zs = [], N = 60, z1 = zMax - Df;
      for (let i = 1; i <= N; i++) zs.push(z1 * i / N);
      const vals = zs.map(zz => dsCenter(geo, r.q0, zz)), kx = (xR * 0.85 * k) / r.q0;
      g += `<line x1="${X(0)}" y1="${Y(Df)}" x2="${X(0)}" y2="${Y(zMax)}" class="ic-prof"/>`;
      g += `<polyline points="${X(0) + r.q0 * kx},${Y(Df)} ${zs.map((zz, i) => `${X(0) + vals[i] * kx},${Y(Df + zz)}`).join(' ')}" class="sp-ds sp-line"/>`;
      g += `<text class="sp-dv" x="${X(0) + r.q0 * kx + 4}" y="${Y(Df) + 12}">Δσ bajo el centro</text>`;
      if (r.cl) [['top', r.cl.dt], ['mid', r.cl.dm], ['bot', r.cl.db]].forEach(([w, v]) => {
        const d = r.cl[w];
        g += `<circle cx="${X(0) + v * kx}" cy="${Y(d)}" r="3" class="sp-pt"/><text class="sp-dv" x="${X(0) + v * kx + 6}" y="${Y(d) + 4}">${sh('press', v)}</text>`;
      });
    }
    // barras de asentamiento
    const bx0 = elW + 30, bw = W - bx0 - 20;
    if (!r.errors.length) {
      const items = [];
      if (r.el) items.push(['Elástico', r.Se, 'st-be']);
      if (r.cl) items.push(['Consolidación', r.Sc, 'st-bc']);
      items.push(['Total', r.S, 'st-bt']);
      const vmax = Math.max(r.S, r.Sadm || 0) * 1.15 || 1, hb = Hh0 - mt - mb - 40, ky = hb / vmax, wcol = bw / (items.length + 0.5);
      g += `<text class="zp-tt" x="${bx0}" y="${mt - 30}">Asentamientos (${U.u('disp')})</text>`;
      g += `<line x1="${bx0}" y1="${mt + hb}" x2="${bx0 + bw}" y2="${mt + hb}" class="sp-ax"/>`;
      items.forEach(([lab, v, c], i) => {
        const x = bx0 + 10 + i * wcol, hh = v * ky;
        g += `<rect x="${x}" y="${mt + hb - hh}" width="${wcol * 0.7}" height="${hh}" class="${c}"/><text class="sp-dv" x="${x + wcol * 0.35}" y="${mt + hb - hh - 5}" text-anchor="middle">${sh('disp', v, 1)}</text><text class="zp-dimt" x="${x + wcol * 0.35}" y="${mt + hb + 15}" text-anchor="middle">${lab}</text>`;
      });
      if (r.Sadm) { const y = mt + hb - r.Sadm * ky; g += `<line x1="${bx0}" y1="${y}" x2="${bx0 + bw}" y2="${y}" class="st-adm"/><text class="zp-dimt" x="${bx0 + bw}" y="${y - 4}" text-anchor="end">admisible ${sh('disp', r.Sadm, 1)}</text>`; }
    }
    const svg = `<svg viewBox="0 0 ${W} ${Hh0}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (r.errors.length) return r.incomplete ? { svg, hint: r.errors.join('<br>') } : { svg, msg: r.errors.join('<br>') };
    return { svg };
  }

  /* ================= paso a paso ================= */
  const n = (k, v, dec = 4) => F.q(k, v, dec), nu = (k, v, dec = 4) => F.qu(k, v, dec), t4 = v => U.trim(v, 4);
  const eq = F.eqLine;
  function build() {
    const z = ARM.soilFooting.model(), r = settle(z), up = U.u('press'), ul = U.u('length'), ud = U.u('disp');
    const doc = { name: 'Zapata ' + ARM.soilFooting.SHAPES[z.shape].toLowerCase() + ' · asentamientos', sub: `Asentamiento elástico y por consolidación · unidades ${U.sys.name}`, steps: [] };
    if (r.errors.length) { doc.msg = r.errors.join('<br>'); return doc; }
    doc.fig = figure(z, 900, 440, 'fig').svg;
    doc.caption = 'Zapata, estratos y variación del incremento de esfuerzo bajo el centro; a la derecha, los asentamientos calculados.';
    const P = doc.steps, geo = r.geo, B = geo.B, strip = geo.shape === 'corrida', circ = geo.shape === 'circular';
    const A2 = v => t4(U.fromSI('length', U.fromSI('length', v)));

    // 1. presión neta
    let h = `<p>Zapata ${ARM.soilFooting.SHAPES[geo.shape].toLowerCase()}: ${strip ? `B = ${nu('length', B)} (por metro)` : circ ? `diámetro B = ${nu('length', B)}` : `B × L = ${nu('length', B)} × ${nu('length', geo.L)}`}, Df = ${nu('length', geo.Df)}.</p>`;
    if (r.qGiven) h += `<p>Presión neta indicada: q0 = <b>${nu('press', r.q0)}</b>.</p>`;
    else {
      h += eq('Presión bruta', `Q/A = ${n(strip ? 'dist' : 'force', z.Q)} / ${A2(geo.A)} = ${n('press', r.qa)}`, up);
      h += eq('Suelo excavado', `σ′(Df) = ${n('press', r.qover)}`, up);
      h += eq('Presión neta', `q0 = Q/A − σ′(Df) = ${n('press', r.qa)} − ${n('press', r.qover)} = <b>${n('press', r.q0)}</b>`, up);
    }
    P.push({ title: 'Presión neta sobre el suelo', html: h });

    // 2. elástico
    if (r.el) {
      const el = r.el;
      h = `<p>Es = ${nu('press', el.E)}, μ = ${U.trim(el.mu, 3)}.</p>`;
      if (el.finite) {
        h += `<p>Estrato compresible de espesor H = ${nu('length', el.H)} sobre una base rígida (Steinbrenner). Para un rectángulo de lados B′ ≤ L′, en su esquina:</p>`;
        h += eq('', `S<sub>e</sub> = (q0·B′/Es)·[(1 − μ²)F<sub>1</sub> + (1 − μ − 2μ²)F<sub>2</sub>],  m′ = L′/B′, n′ = H/B′`);
        h += `<p class="rnote">F<sub>1</sub> = (A<sub>0</sub> + A<sub>1</sub>)/π y F<sub>2</sub> = (n′/2π)·tan⁻¹A<sub>2</sub> (las expresiones de las gráficas de F<sub>1</sub> y F<sub>2</sub>). Algunas ediciones escriben un factor (1 − μ²) adicional delante del corchete; no corresponde a la solución de Steinbrenner y aquí no se incluye.</p>`;
        h += `<h4>Centro: cuatro rectángulos de ${n('length', B / 2)} × ${strip ? '∞' : n('length', geo.L / 2)}</h4>`;
        h += eq('', `m′ = ${strip ? '∞' : t4(el.mp)}, n′ = H/(B/2) = ${t4(el.H / (B / 2))} → F<sub>1</sub> = ${t4(el.fc.F1)}, F<sub>2</sub> = ${t4(el.fc.F2)}`);
        h += eq('', `S<sub>e,centro</sub> = 4 × (${n('press', r.q0)} × ${n('length', B / 2)}/${n('press', el.E)}) × [(1 − ${t4(el.mu * el.mu)}) × ${t4(el.fc.F1)} + (1 − ${t4(el.mu)} − ${t4(2 * el.mu * el.mu)}) × ${t4(el.fc.F2)}] = <b>${n('disp', el.center, 3)}</b>`, ud);
        h += `<h4>Esquina</h4>` + eq('', `n′ = H/B = ${t4(el.H / B)} → F<sub>1</sub> = ${t4(el.fe.F1)}, F<sub>2</sub> = ${t4(el.fe.F2)};  S<sub>e,esquina</sub> = <b>${n('disp', el.corner, 3)}</b>`, ud);
      } else if (circ) {
        h += eq('Centro', `S<sub>e</sub> = (q0·B/Es)(1 − μ²)·α, con α = 1 = ${n('press', r.q0)} × ${n('length', B)}/${n('press', el.E)} × (1 − ${t4(el.mu * el.mu)}) = <b>${n('disp', el.center, 3)}</b>`, ud);
        h += `<p>Promedio (α = 0.85): ${nu('disp', el.avg, 3)}; cimentación rígida (α = 0.88): ${nu('disp', el.rigid, 3)}.</p>`;
      } else {
        h += `<p>Estrato muy profundo (H = ∞) y Df = 0 (cimentación flexible):</p>`;
        h += eq('', `α = (1/π)[ln((√(1 + m₁²) + m₁)/(√(1 + m₁²) − m₁)) + m₁·ln((√(1 + m₁²) + 1)/(√(1 + m₁²) − 1))],  m₁ = L/B = ${t4(el.m1)}  →  α = <b>${t4(el.alpha)}</b>`);
        h += eq('Centro', `S<sub>e</sub> = (B·q0/Es)(1 − μ²)·α = ${n('length', B)} × ${n('press', r.q0)}/${n('press', el.E)} × (1 − ${t4(el.mu * el.mu)}) × ${t4(el.alpha)} = <b>${n('disp', el.center, 3)}</b>`, ud);
        h += eq('Esquina', `S<sub>e</sub> = (B·q0/Es)(1 − μ²)·α/2 = <b>${n('disp', el.corner, 3)}</b>`, ud);
        h += eq('Promedio', `α<sub>prom</sub> = ${t4(el.alphaAvg)} (promedio de los asentamientos de toda el área)  →  S<sub>e</sub> = <b>${n('disp', el.avg, 3)}</b>`, ud);
        h += `<p class="rnote">Cimentación rígida: S<sub>e</sub> ≈ 0.93 × promedio flexible = ${nu('disp', el.rigid, 3)} (aproximación de la gráfica de α<sub>r</sub>). Si Df > 0 el asentamiento real es algo menor.</p>`;
      }
      P.push({ title: 'Asentamiento elástico', html: h });
    }

    // 3. consolidación
    if (r.cl) {
      const c = r.cl, cl = z.st.clay;
      h = `<p>Arcilla de ${nu('length', c.top)} a ${nu('length', c.bot)} de profundidad (Hc = ${nu('length', cl.H)}), e0 = ${t4(cl.e0)}, Cc = ${t4(cl.Cc)}${cl.Cs > 0 ? `, Cs = ${t4(cl.Cs)}` : ''}${cl.hist === 'SC' ? `, σ′c = ${nu('press', cl.pc)}` : ' (normalmente consolidada)'}.</p>`;
      h += `<h4>Esfuerzo efectivo inicial en el centro del estrato (z = ${nu('length', c.mid)})</h4>`;
      h += eq('', `σ′ en el techo de la arcilla = ${n('press', c.pTop)}`, up);
      h += eq('', `p0 = ${n('press', c.pTop)} + ${n('gamma', c.gClay)} × ${n('length', cl.H / 2)} = <b>${n('press', c.p0)}</b>`, up);
      h += `<h4>Incremento de esfuerzo bajo el centro de la zapata</h4><p>Profundidades medidas desde la base: techo z = ${nu('length', c.zt)}, centro z = ${nu('length', c.zm)}, fondo z = ${nu('length', c.zb)}.</p>`;
      const how = zz => {
        if (circ) return `q0{1 − 1/[1 + (R/z)²]<sup>3/2</sup>}`;
        if (strip) return `(q0/π)(2β + sen 2β), β = tan⁻¹(B/2z) = ${t4(Math.atan(B / (2 * zz)))} rad`;
        const m = (B / 2) / zz, nn = (geo.L / 2) / zz;
        return `4·q0·I(m = ${t4(m)}, n = ${t4(nn)}) = 4 × ${n('press', r.q0)} × ${t4(ARM.soilIncrement.Icorner(m, nn))}`;
      };
      [['Techo', c.zt, c.dt], ['Centro', c.zm, c.dm], ['Fondo', c.zb, c.db]].forEach(([lab, zz, v]) => { h += eq(lab, `Δp = ${how(Math.max(zz, 1e-6))} = <b>${n('press', v)}</b>`, up); });
      h += eq('Simpson', `Δp<sub>prom</sub> = (Δp<sub>t</sub> + 4Δp<sub>m</sub> + Δp<sub>b</sub>)/6 = (${n('press', c.dt)} + 4 × ${n('press', c.dm)} + ${n('press', c.db)})/6 = <b>${n('press', c.dp)}</b>`, up);
      h += `<h4>Asentamiento por consolidación primaria</h4>`;
      const fH = `${n('length', cl.H)}/(1 + ${t4(cl.e0)})`;
      if (c.kind === 'NC') h += eq('Normalmente consolidada', `S<sub>c</sub> = [Cc·Hc/(1 + e0)]·log[(p0 + Δp)/p0] = ${t4(cl.Cc)} × ${fH} × log(${n('press', c.pf)}/${n('press', c.p0)}) = <b>${n('disp', c.Sc, 3)}</b>`, ud);
      else if (c.kind === 'SC1') h += `<p>p0 + Δp = ${nu('press', c.pf)} ≤ σ′c: se recomprime.</p>` + eq('', `S<sub>c</sub> = [Cs·Hc/(1 + e0)]·log[(p0 + Δp)/p0] = ${t4(cl.Cs)} × ${fH} × log(${n('press', c.pf)}/${n('press', c.p0)}) = <b>${n('disp', c.Sc, 3)}</b>`, ud);
      else {
        h += `<p>p0 = ${nu('press', c.p0)} < σ′c = ${nu('press', cl.pc)} < p0 + Δp = ${nu('press', c.pf)} (OCR = ${t4(c.OCR)}).</p>`;
        h += eq('', `S<sub>c</sub> = [Cs·Hc/(1 + e0)]·log(σ′c/p0) + [Cc·Hc/(1 + e0)]·log[(p0 + Δp)/σ′c] = ${n('disp', c.Sc1, 3)} + ${n('disp', c.Sc2, 3)} = <b>${n('disp', c.Sc, 3)}</b>`, ud);
      }
      P.push({ title: 'Asentamiento por consolidación', html: h });
      if (c.t50 != null) {
        h = `<p>Drenaje ${cl.drain === 'simple' ? 'simple: H<sub>dr</sub> = Hc' : 'doble: H<sub>dr</sub> = Hc/2'} = ${nu('length', c.Hdr)}; Cv = ${U.trim(cvShow(cl.Cv), 4)} ${cvUnit()}.</p>`;
        h += eq('', `t = T<sub>v</sub>·H<sub>dr</sub>²/Cv;  T<sub>v</sub> = (π/4)(U/100)² si U ≤ 60 %;  T<sub>v</sub> = 1.781 − 0.933·log(100 − U) si U > 60 %`);
        h += eq('U = 50 %', `T<sub>v</sub> = ${t4(TvOfU(50))} → t<sub>50</sub> = ${t4(TvOfU(50))} × ${t4(cvShow(c.Hdr * c.Hdr))}/${t4(cvShow(cl.Cv))} = <b>${U.trim(c.t50, 3)} años</b>`);
        h += eq('U = 90 %', `T<sub>v</sub> = ${t4(TvOfU(90))} → t<sub>90</sub> = <b>${U.trim(c.t90, 3)} años</b>`);
        if (c.U != null) {
          h += eq(`t = ${U.trim(cl.t, 3)} años`, `T<sub>v</sub> = Cv·t/H<sub>dr</sub>² = ${t4(cvShow(cl.Cv))} × ${U.trim(cl.t, 3)}/${t4(cvShow(c.Hdr * c.Hdr))} = ${t4(c.Tv)}  →  U = 1 − Σ(2/M²)e<sup>−M²T<sub>v</sub></sup> = ${U.trim(c.U, 2)} %`);
          h += eq('', `S<sub>t</sub> = U·S<sub>c</sub> = ${U.trim(c.U / 100, 4)} × ${n('disp', c.Sc, 3)} = <b>${n('disp', c.St, 3)}</b>`, ud);
        }
        P.push({ title: 'Tiempo de consolidación', html: h });
      }
    }

    // 4. total
    h = eq('Total', `S = S<sub>e</sub> + S<sub>c</sub> = ${n('disp', r.Se, 3)} + ${n('disp', r.Sc, 3)} = <b>${n('disp', r.S, 3)}</b>`, ud);
    if (r.el) h += `<p class="rnote">Se toma el asentamiento elástico en el centro (el mayor en una cimentación flexible).</p>`;
    if (r.Sadm) h += `<p>${r.S <= r.Sadm ? `<b>Cumple</b>: S = ${nu('disp', r.S, 2)} ≤ ${nu('disp', r.Sadm, 2)}.` : `<b>No cumple</b>: S = ${nu('disp', r.S, 2)} > ${nu('disp', r.Sadm, 2)}; hay que agrandar la zapata, profundizarla o mejorar el suelo.`}</p>`;
    r.warnings.forEach(w => { h += `<p class="rnote">${w}</p>`; });
    P.push({ title: 'Asentamiento total', html: h });
    return doc;
  }

  ARM.soilFootingSettle = { settle, panel, change, figure, build, alphaHarr, steinF, UofTv, TvOfU };
})(window.ARM = window.ARM || {});
