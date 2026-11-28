/* FEYStruc — modo Vías: utilidades comunes (ángulos en grados-minutos-segundos, abscisas K, formatos y entradas).
   Los temas del modo Vías usan la interfaz compartida de Suelos (ARM.soilTopics) con area 'vias'. Unidades: m, km/h, %. */
(function (ARM) {
  'use strict';
  const D2R = Math.PI / 180;
  const ok = v => v != null && isFinite(v);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MINUS = '−';

  /** ángulo escrito como 60, 60.5, 106°30', 106 30 00, 34°22'49.5" o 34-22-49 → grados decimales (null si vacío, NaN si inválido) */
  function parseAng(txt) {
    const s = String(txt == null ? '' : txt).trim().replace(/,/g, '.');
    if (!s) return null;
    const parts = s.replace(/[°º'’"”dDmMsS]/g, ' ').replace(/-/g, ' ').trim().split(/\s+/).map(Number);
    if (!parts.length || parts.some(v => !isFinite(v)) || parts.length > 3) return NaN;
    const [d, m = 0, sec = 0] = parts;
    return d + m / 60 + sec / 3600;
  }
  /** grados decimales → 29°59′59.47″ */
  function dms(deg, dec = 2) {
    if (!ok(deg)) return '—';
    const neg = deg < 0;
    let a = Math.abs(deg), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
    s = Math.round(s * 10 ** dec) / 10 ** dec;
    if (s >= 60) { s -= 60; m += 1; }
    if (m >= 60) { m -= 60; d += 1; }
    const ss = s.toFixed(dec).padStart(dec ? dec + 3 : 2, '0');
    return `${neg ? MINUS : ''}${d}°${String(m).padStart(2, '0')}′${ss}″`;
  }
  /** abscisa escrita como K2+423.74, 2+423.74 o 2423.74 → metros */
  function parseAbs(txt) {
    const s = String(txt == null ? '' : txt).trim().replace(/,/g, '.').replace(/\s/g, '');
    if (!s) return null;
    const m = s.match(/^[kK]?(\d+)\+(\d+(?:\.\d*)?)$/);
    if (m) return Number(m[1]) * 1000 + Number(m[2]);
    const v = Number(s.replace(/^[kK]/, ''));
    return isFinite(v) ? v : NaN;
  }
  /** metros → K2+423.740 */
  function absK(x, dec = 3) {
    if (!ok(x)) return '—';
    const neg = x < 0, a = Math.abs(Math.round(x * 10 ** dec) / 10 ** dec), km = Math.floor(a / 1000 + 1e-9), r = a - km * 1000;
    return `${neg ? MINUS : ''}K${km}+${r.toFixed(dec).padStart(dec ? dec + 4 : 3, '0')}`;
  }
  const num = (v, d = 3) => (ok(v) ? (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('-', MINUS) : '—');
  const trim = (v, d = 4) => (ok(v) ? String(Math.round(v * 10 ** d) / 10 ** d).replace('-', MINUS) : '—');
  const par = (v, d = 3) => (v < 0 ? `(${num(v, d)})` : num(v, d));

  /** campo de texto (ángulos, abscisas) */
  function txtField(label, k, val, ph, unit) {
    return `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" data-k="${k}" value="${esc(val == null ? '' : val)}"${ph ? ` placeholder="${esc(ph)}"` : ''} autocomplete="off"></label>`;
  }
  /** campo numérico simple (sin conversión de unidades) */
  function numField(label, k, val, unit, ph) {
    return `<label class="field"><span>${label}${unit ? ` <em>(${unit})</em>` : ''}</span><input type="text" inputmode="decimal" data-k="${k}" value="${ok(val) ? String(val) : ''}"${ph ? ` placeholder="${esc(ph)}"` : ''} autocomplete="off"></label>`;
  }
  /** lee un número de un campo; null si está vacío, undefined si no es válido */
  function readNum(t, min) {
    const s = String(t.value).trim().replace(/,/g, '.');
    if (s === '') return null;
    const v = Number(s);
    if (!isFinite(v) || (min != null && v < min)) return undefined;
    return v;
  }
  /** cuadro de mensajes del panel */
  function msgCard(errs, incomplete) {
    return `<div class="card ${incomplete ? 'info' : 'errors'}"><ul>${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
  }
  /** grado de curvatura con la cuerda c: Gc = 2·arcsen(c/2R) (grados) */
  const gradeOf = (R, c) => 2 * Math.asin(Math.min(1, c / (2 * R))) / D2R;

  /** cartera de deflexiones de un arco: abscisas redondas cada c desde x0 hasta x1, deflexión = d0 + (x − x0)·Δ/(2L) */
  function cartera(x0, L, c, delta, d0 = 0, names = ['PC', 'PT']) {
    const rows = [{ st: names[0], x: x0, def: d0 }];
    let x = Math.ceil((x0 + 1e-6) / c) * c;
    while (x < x0 + L - 1e-6) { rows.push({ st: '', x, def: d0 + (x - x0) * delta / (2 * L) }); x += c; }
    rows.push({ st: names[1], x: x0 + L, def: d0 + delta / 2 });
    return rows;
  }
  function carteraHtml(rows, extraHead) {
    return `<div class="tblwrap"><table class="rtbl vi-cart"><thead><tr><th>Estación</th><th>Abscisa</th><th>Deflexión</th>${extraHead || ''}</tr></thead><tbody>${rows.map(r => `<tr${r.st ? ' class="sum"' : ''}><td>${esc(r.st)}</td><td>${absK(r.x)}</td><td>${dms(r.def)}</td>${r.extra || ''}</tr>`).join('')}</tbody></table></div>`;
  }
  /** modelo del tema (dentro de S.model.vias) */
  function model(key, defaults) {
    const S = ARM.soil;
    if (!S.model.vias) S.model.vias = {};
    if (!S.model.vias[key]) S.model.vias[key] = defaults();
    const d = defaults(), m = S.model.vias[key];
    Object.keys(d).forEach(k => { if (!(k in m)) m[k] = d[k]; });
    return m;
  }
  /** caja de dibujo: escala uniforme para que los puntos quepan en W × H con márgenes */
  function fitBox(pts, W, H, m = 40, top = m, bottom = m) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const k = Math.min((W - 2 * m) / Math.max(x1 - x0, 1e-9), (H - top - bottom) / Math.max(y1 - y0, 1e-9));
    const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = top + (H - top - bottom - (y1 - y0) * k) / 2 + y1 * k;
    return { k, X: x => ox + x * k, Y: y => oy - y * k };
  }
  /** escala de dibujo: la menor escala normalizada con la que un dibujo de wM × hM metros cabe en la zona útil de la hoja
      (frac = parte del ancho que ocupa el dibujo; el resto es para cuadros y rótulo) */
  const SCALES = [50, 100, 200, 250, 400, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000];
  const SHEETS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
  function drawScale(wM, hM, sheet = 'A3', frac = 0.72) {
    const [W, H] = SHEETS[sheet] || SHEETS.A3, aw = (W - 20) * frac, ah = H - 45;
    const need = Math.max(wM * 1000 / aw, hM * 1000 / ah, 1);
    return { need, E: SCALES.find(s => s >= need - 1e-9) || Math.ceil(need / 100000) * 100000, aw, ah, sheet };
  }
  const f1 = v => v.toFixed(1);
  /** arco de circunferencia (centro, radio, ángulos en rad) como trazo SVG */
  function arcPath(B, cx, cy, r, a0, a1, n = 48) {
    let d = '';
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; d += `${i ? 'L' : 'M'}${f1(B.X(cx + r * Math.cos(a)))} ${f1(B.Y(cy + r * Math.sin(a)))}`; }
    return d;
  }
  const svgWrap = (W, H, g, cls) => `<svg viewBox="0 0 ${W} ${H}" class="${cls || 'fig'} soilfig vifig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
  const tx = (x, y, t, cls = 'vi-t', anchor = 'middle') => `<text class="${cls}" x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}">${t}</text>`;

  ARM.vias = { D2R, ok, esc, parseAng, dms, parseAbs, absK, num, trim, par, txtField, numField, readNum, msgCard, gradeOf, cartera, carteraHtml, model, fitBox, drawScale, SHEETS, arcPath, svgWrap, tx, f1, MINUS };
})(window.ARM = window.ARM || {});
