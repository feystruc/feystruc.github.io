/* FEYStruc — modo Suelos: dibujo del perfil de estratos y de los diagramas σ, u, σ′. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil;
  let uid = 0;

  const num = (kind, v, dec = 2) => U.showTrim(kind, v, dec, false);

  /** Rellenos de cada tipo de suelo (patrones SVG). pre = prefijo único para los id. */
  function patterns(pre) {
    const st = 'stroke="#000" stroke-opacity="0.38" fill="none"';
    return `<defs>
      <pattern id="${pre}arena" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.9" fill="#000" fill-opacity="0.4"/><circle cx="6.5" cy="6" r="0.9" fill="#000" fill-opacity="0.4"/></pattern>
      <pattern id="${pre}grava" width="16" height="14" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2.6" ${st}/><circle cx="11.5" cy="10" r="2.2" ${st}/></pattern>
      <pattern id="${pre}limo" width="14" height="8" patternUnits="userSpaceOnUse"><path d="M1 3h5M8 7h5" ${st}/></pattern>
      <pattern id="${pre}arcilla" width="10" height="7" patternUnits="userSpaceOnUse"><path d="M0 3.5h10" ${st}/></pattern>
      <pattern id="${pre}relleno" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 9L9 0" ${st}/></pattern>
      <pattern id="${pre}roca" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 12L12 0M0 0l12 12" ${st}/></pattern>
    </defs>`;
  }

  /**
   * SVG del perfil con los diagramas σ, u y σ′.
   * opts: { w, h, cls (clase del svg), diagrams (true por defecto) }
   */
  function profileSVG(p, res, opts = {}) {
    const W = opts.w || 900, Hh = opts.h || 520, pre = 'sp' + (++uid) + '-';
    const top = 64, bot = 26;
    const showD = opts.diagrams !== false && res && res.ok;
    const x0 = 64, x1 = showD ? Math.round(W < 720 ? W * 0.42 : Math.max(260, W * 0.38)) : W - 40;
    const layers = p.layers.filter(l => l.h > 1e-9);
    const Htot = res && res.H ? res.H : layers.reduce((s, l) => s + l.h, 0) || 1;
    const ky = (Hh - top - bot) / Htot, Y = z => top + z * ky;
    let g = '';

    // estratos
    let z = 0;
    layers.forEach((l, i) => {
      const y1 = Y(z), y2 = Y(z + l.h), T = S.TYPES[l.type] || S.TYPES.arena;
      g += `<rect x="${x0}" y="${y1}" width="${x1 - x0}" height="${y2 - y1}" fill="${T.fill}" fill-opacity="0.5"/>`;
      g += `<rect x="${x0}" y="${y1}" width="${x1 - x0}" height="${y2 - y1}" fill="url(#${pre}${l.type})"/>`;
      const hpx = y2 - y1, cx = x0 + 10;
      const gtxt = [l.g > 0 ? `γ = ${num('gamma', l.g)}` : '', l.gsat > 0 ? `γsat = ${num('gamma', l.gsat)}` : ''].filter(Boolean).join(' · ') + (l.g > 0 || l.gsat > 0 ? ' ' + U.u('gamma') : '');
      // el texto no puede salir del estrato ni tapar el punto de consulta (columna derecha)
      const maxCh = Math.max(6, Math.floor((x1 - x0 - 50) / 7.2));
      const cut = s => (s.length > maxCh ? s.slice(0, maxCh - 1) + '…' : s);
      const name = cut(`${i + 1}. ${l.name || T.name}`);
      if (hpx >= 40) {
        g += `<text class="sp-lname" x="${cx}" y="${y1 + hpx / 2 - 4}">${esc(name)}</text>`;
        g += `<text class="sp-ltxt" x="${cx}" y="${y1 + hpx / 2 + 12}">${esc(gtxt)}</text>`;
      } else if (hpx >= 15) {
        g += `<text class="sp-lname" x="${cx}" y="${y1 + hpx / 2 + 4}">${esc(cut(name + '  ' + gtxt))}</text>`;
      }
      z += l.h;
    });
    g += `<rect x="${x0}" y="${Y(0)}" width="${x1 - x0}" height="${Y(Htot) - Y(0)}" class="sp-frame"/>`;
    g += `<line x1="${x0 - 14}" y1="${Y(0)}" x2="${x1 + 6}" y2="${Y(0)}" class="sp-ground"/>`;

    // cotas de profundidad
    const marks = res && res.ok ? res.pts.map(pt => pt.z) : [0].concat(layers.map((l, i) => layers.slice(0, i + 1).reduce((s, k) => s + k.h, 0)));
    g += `<text class="sp-axt" x="${x0 - 8}" y="${top - 12}" text-anchor="end">z (${U.u('length')})</text>`;
    let lastY = -99;
    marks.forEach(zm => {
      const y = Y(zm);
      g += `<line x1="${x0 - 5}" y1="${y}" x2="${x0}" y2="${y}" class="sp-tick"/>`;
      if (y - lastY >= 11) { g += `<text class="sp-tk" x="${x0 - 8}" y="${y + 3.5}" text-anchor="end">${num('length', zm)}</text>`; lastY = y; }
    });

    // nivel freático
    const useNf = p.hasNf != null ? p.hasNf : p.nf != null;
    if (useNf && p.nf != null && isFinite(p.nf) && p.nf <= Htot + 1e-9 && layers.length) {
      const y = Y(p.nf), xt = x1 - 34;
      g += `<line x1="${x0}" y1="${y}" x2="${showD ? W - 16 : x1}" y2="${y}" class="sp-nf"/>`;
      g += `<path d="M${xt - 7} ${y - 11}h14l-7 10z" class="sp-nftri"/><path d="M${xt - 6} ${y + 4}h12M${xt - 3.5} ${y + 7.5}h7" class="sp-nfl"/>`;
      g += `<text class="sp-nft" x="${xt + 11}" y="${y - 4}">NF</text>`;
    }

    // sobrecarga
    if (p.q > 0) {
      const y = Y(0), n = 7, dx = (x1 - x0 - 20) / (n - 1);
      g += `<line x1="${x0 + 10}" y1="${y - 26}" x2="${x1 - 10}" y2="${y - 26}" class="sp-q"/>`;
      for (let i = 0; i < n; i++) { const x = x0 + 10 + i * dx; g += `<line x1="${x}" y1="${y - 26}" x2="${x}" y2="${y - 5}" class="sp-q"/><path d="M${x - 3.5} ${y - 10}l3.5 6 3.5-6z" class="sp-qa"/>`; }
      g += `<text class="sp-qt" x="${(x0 + x1) / 2}" y="${y - 32}" text-anchor="middle">q = ${U.showTrim('press', p.q, 2)}</text>`;
    }

    // puntos de consulta
    if (res && res.ok) {
      (p.points || []).forEach((zp, i) => {
        if (!(zp > 0) || zp > Htot + 1e-9) return;
        const y = Y(Math.min(zp, Htot)), x = x1 - 30;
        g += `<circle cx="${x}" cy="${y}" r="4" class="sp-pt"/><text class="sp-ptt" x="${x + 7}" y="${y - 5}">P${i + 1}</text>`;
      });
    }

    // diagramas
    if (showD) {
      const P = res.pts, smax = Math.max(1e-9, ...P.map(pt => Math.max(pt.s, pt.u, pt.se)));
      const colX = x1 + 34, colW = (W - 14 - colX) / 3;
      const defs = [['s', 'σ', 'sp-ds'], ['u', 'u', 'sp-du'], ['se', 'σ′', 'sp-de']];
      defs.forEach(([key, lab, cls], k) => {
        const ox = colX + k * colW + 6, wv = colW - 66, kx = wv / smax, X = v => ox + v * kx;
        g += `<text class="sp-dt" x="${ox}" y="${top - 30}">${lab} <tspan class="sp-du-u">(${U.u('press')})</tspan></text>`;
        g += `<line x1="${ox}" y1="${Y(0)}" x2="${ox}" y2="${Y(Htot)}" class="sp-ax"/>`;
        g += `<line x1="${ox}" y1="${Y(0)}" x2="${ox + wv}" y2="${Y(0)}" class="sp-ax0"/>`;
        let poly = `${ox},${Y(0)} `;
        P.forEach(pt => { poly += `${X(pt[key])},${Y(pt.z)} `; });
        poly += `${ox},${Y(Htot)}`;
        g += `<polygon points="${poly}" class="${cls} sp-area"/>`;
        g += `<polyline points="${P.map(pt => `${X(pt[key])},${Y(pt.z)}`).join(' ')}" class="${cls} sp-line"/>`;
        let ly = -99;
        P.forEach(pt => {
          const y = Y(pt.z);
          if (y - ly < 12 && pt !== P[P.length - 1]) return;
          g += `<circle cx="${X(pt[key])}" cy="${y}" r="2.2" class="sp-dot"/>`;
          g += `<text class="sp-dv" x="${X(pt[key]) + 5}" y="${y + (pt.z < 1e-9 ? 11 : 4)}">${num('press', pt[key])}</text>`;
          ly = y;
        });
      });
    }
    return `<svg viewBox="0 0 ${W} ${Hh}" class="${opts.cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${patterns(pre)}${g}</svg>`;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  ARM.soilDraw = { profileSVG };
})(window.ARM = window.ARM || {});
