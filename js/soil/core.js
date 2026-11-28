/* FEYStruc — modo Suelos: modelo de datos y cálculos del perfil (esfuerzos geostáticos).
   Unidades internas SI: kN, m, kPa, kN/m³. */
(function (ARM) {
  'use strict';
  const STORE = 'armazon.soil.v2';

  const TYPES = {
    arena: { name: 'Arena', fill: '#e9c46a' },
    grava: { name: 'Grava', fill: '#c9a227' },
    limo: { name: 'Limo', fill: '#b5a48a' },
    arcilla: { name: 'Arcilla', fill: '#a3785a' },
    relleno: { name: 'Relleno', fill: '#9aa5b1' },
    roca: { name: 'Roca', fill: '#7d8590' },
  };

  /** Perfil vacío: el usuario lo arma estrato por estrato. */
  function emptyProfile() {
    return {
      q: 0,            // sobrecarga uniforme en la superficie (kPa)
      nf: null,        // profundidad del nivel freático (m); null = no hay
      gw: 9.81,        // peso unitario del agua (kN/m³)
      layers: [],      // [{ name, type, h, g, gsat }]
      points: [],      // profundidades de consulta (m)
    };
  }
  /** Perfiles de ejemplo (menú Ejemplos). */
  const PROFILE_EXAMPLES = [
    { name: 'Arena sobre arcilla con nivel freático', make: () => ({
      q: 0, nf: 2.5, gw: 9.81, points: [4.25],
      layers: [
        { name: 'Arena', type: 'arena', h: 2.5, g: 16.5, gsat: null },
        { name: 'Arena', type: 'arena', h: 0.5, g: null, gsat: 17.5 },
        { name: 'Arcilla normalmente consolidada', type: 'arcilla', h: 2.5, g: null, gsat: 16 },
      ] }) },
    { name: 'Dos arenas con nivel freático y sobrecarga', make: () => ({
      q: 15, nf: 3, gw: 9.81, points: [6],
      layers: [
        { name: 'Arena suelta', type: 'arena', h: 3, g: 16, gsat: null },
        { name: 'Arena densa', type: 'arena', h: 3, g: null, gsat: 19 },
      ] }) },
  ];
  function defaultModel() { return { version: 2, profile: emptyProfile() }; }

  let model = load() || defaultModel();
  function load() {
    try {
      const m = JSON.parse(localStorage.getItem(STORE) || 'null');
      return m && m.profile && Array.isArray(m.profile.layers) ? m : null;
    } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(model)); } catch (e) { /* almacenamiento no disponible */ }
  }

  /* ---------- esfuerzos en el perfil ---------- */
  const EPS = 1e-9;
  /**
   * Calcula σ, u y σ′ en los bordes de estrato, en el nivel freático y en los puntos de consulta.
   * Devuelve { ok, errors, H, pts:[{z, s, u, se, tags, lay}], segs:[{z1, z2, gam, sat, lay}] }.
   */
  function stresses(p) {
    const errors = [];
    const layers = p.layers.filter(l => l.h > EPS);
    if (!layers.length) return { ok: false, incomplete: true, errors: [p.layers.length ? 'Indica el espesor del estrato.' : 'Agrega el primer estrato para empezar.'] };
    const H = layers.reduce((s, l) => s + l.h, 0);
    const useNf = p.hasNf != null ? p.hasNf : p.nf != null;
    if (useNf && (p.nf == null || !isFinite(p.nf))) return { ok: false, incomplete: true, errors: ['Indica la profundidad del nivel freático.'], H };
    const nf = useNf ? Math.max(0, p.nf) : null;
    // cortes: bordes, NF y puntos de consulta
    const zs = [0];
    let acc = 0;
    layers.forEach(l => { acc += l.h; zs.push(acc); });
    if (nf != null && nf < H - EPS) zs.push(nf);
    (p.points || []).forEach(z => { if (isFinite(z) && z > EPS && z < H + EPS) zs.push(Math.min(z, H)); });
    zs.sort((a, b) => a - b);
    const cuts = zs.filter((z, i) => i === 0 || z - zs[i - 1] > 1e-7);
    // estrato de cada tramo
    const tops = [];
    acc = 0;
    layers.forEach(l => { tops.push(acc); acc += l.h; });
    const layerAt = zm => { for (let i = layers.length - 1; i >= 0; i--) if (zm >= tops[i] - EPS) return i; return 0; };
    const segs = [];
    for (let i = 1; i < cuts.length; i++) {
      const z1 = cuts[i - 1], z2 = cuts[i], li = layerAt((z1 + z2) / 2), L = layers[li];
      const sat = nf != null && (z1 + z2) / 2 > nf;
      const gam = sat ? L.gsat : L.g;
      if (!(gam > 0)) {
        const msg = `Falta ${sat ? 'γsat' : 'γ'} del estrato ${li + 1} (${L.name || TYPES[L.type].name})${sat ? ', que está bajo el nivel freático' : nf != null ? ', que está sobre el nivel freático' : ''}.`;
        if (errors.indexOf(msg) < 0) errors.push(msg);
      }
      segs.push({ z1, z2, gam, sat, lay: li });
    }
    if (errors.length) return { ok: false, incomplete: true, errors, H };
    const q = p.q || 0, gw = p.gw;
    const pts = [];
    let s = q;
    cuts.forEach((z, i) => {
      if (i > 0) s += segs[i - 1].gam * (z - cuts[i - 1]);
      const u = nf != null && z > nf ? gw * (z - nf) : 0;
      const tags = [];
      if (z < EPS) tags.push('Superficie');
      tops.forEach((t, k) => { if (k > 0 && Math.abs(z - t) < 1e-7) tags.push(`Contacto estratos ${k}–${k + 1}`); });
      if (Math.abs(z - H) < 1e-7) tags.push('Fondo del perfil');
      if (nf != null && Math.abs(z - nf) < 1e-7) tags.push('Nivel freático');
      if ((p.points || []).some(zp => zp > 0 && Math.abs(Math.min(zp, H) - z) < 1e-7)) tags.push('Punto de consulta');
      pts.push({ z, s, u, se: s - u, tags });
    });
    return { ok: true, errors: [], H, nf, q, gw, layers, tops, cuts, segs, pts };
  }

  /** σ, u, σ′ a una profundidad cualquiera (interpolación lineal dentro del tramo). */
  function at(res, z) {
    const P = res.pts;
    if (z <= 0) return P[0];
    for (let i = 1; i < P.length; i++) {
      if (z <= P[i].z + 1e-9) {
        const a = P[i - 1], b = P[i], t = (z - a.z) / (b.z - a.z || 1);
        return { z, s: a.s + t * (b.s - a.s), u: a.u + t * (b.u - a.u), se: a.se + t * (b.se - a.se) };
      }
    }
    return P[P.length - 1];
  }

  ARM.soil = {
    TYPES, STORE,
    get model() { return model; },
    set model(m) { model = m; },
    defaultModel, emptyProfile, PROFILE_EXAMPLES, save,
    stresses, at,
  };
})(window.ARM = window.ARM || {});
