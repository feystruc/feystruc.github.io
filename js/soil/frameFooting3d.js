/* FEYStruc — Pórtico + zapatas en 3D (Three.js, se carga solo al abrir la vista).
   Escena: bloque de suelo en corte (translúcido), nivel freático, pórtico, columnas y zapatas a su profundidad real.
   Bajo cada zapata, el prisma de presiones de contacto coloreado según q/q_adm (verde → amarillo → rojo) y, si e > B/6,
   la parte de la base que se despega. Animación: la carga crece, las zapatas bajan su asentamiento (exagerado), el terreno
   se hunde en forma de cubeta y, al final, se rotulan los asentamientos diferenciales y la distorsión δ/L. */
(function (ARM) {
  'use strict';
  const U = ARM.units;
  const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  const st = { on: false, t: 1, playing: false, showP: true, showSoil: true, showL: true, max: false };
  let T = null, loading = null, renderer = null, scene = null, camera = null, canvas = null, root = null;
  let parts = null, sig = '', rq = 0, praf = 0, home = null, host = null;
  const cam = { az: -0.55, el: 0.32, dist: 20, tx: 0, ty: 0, tz: 0 };

  function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = THREE_URL;
      s.onload = () => (window.THREE ? res(window.THREE) : rej(new Error('three')));
      s.onerror = () => { loading = null; s.remove(); rej(new Error('red')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const isDark = () => { const t = document.documentElement.getAttribute('data-theme'); return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches; };

  /* ---------- etiqueta que mira a la cámara ---------- */
  function label(text, color, size) {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 44;
    ctx.font = `600 ${fs}px ui-sans-serif, Segoe UI, sans-serif`;
    const lines = String(text).split('\n'), w = Math.ceil(Math.max(...lines.map(l => ctx.measureText(l).width))) + 30, h = lines.length * (fs + 8) + 18;
    cv.width = w; cv.height = h;
    ctx.font = `600 ${fs}px ui-sans-serif, Segoe UI, sans-serif`;
    ctx.fillStyle = isDark() ? 'rgba(23,27,34,0.86)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(0, 0, w, h, 12); else ctx.rect(0, 0, w, h); ctx.fill();
    ctx.fillStyle = color; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, 15, 10 + i * (fs + 8)));
    const tex = new T.CanvasTexture(cv); tex.minFilter = T.LinearFilter;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(size * lines.length * w / h, size * lines.length, 1);
    sp.renderOrder = 20;
    return sp;
  }
  /** color de la presión: verde (lejos de q_adm) → amarillo → rojo (q ≥ q_adm) */
  const qColor = r => new T.Color().setHSL(Math.max(0, 0.33 * (1 - Math.min(1, r))), 0.8, 0.5);

  /* ---------- escena ---------- */
  function init3d() {
    canvas = document.createElement('canvas');
    canvas.className = 'pz3d-cv';
    renderer = new T.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(38, 1, 0.01, 1e5);
    controls(canvas);
  }
  function dispose(o) { o.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) (Array.isArray(x.material) ? x.material : [x.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }); }

  function build(R) {
    if (root) { scene.remove(root); dispose(root); root = null; }
    parts = null;
    const z = R.z, mdl = ARM.M.model, rows = R.rows.filter(o => !o.errors.length);
    if (!rows.length) return;
    const dark = isDark();
    scene.background = new T.Color(css('--canvas') || (dark ? '#12161c' : '#fbfcfd'));
    root = new T.Group(); scene.add(root);
    let x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    mdl.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
    rows.forEach(o => { x0 = Math.min(x0, o.f.x - o.B / 2); x1 = Math.max(x1, o.f.x + o.B / 2); });
    const yg = Math.min(...rows.map(o => o.f.y)), Df = z.Df, maxB = Math.max(...rows.map(o => o.B)), maxL = Math.max(...rows.map(o => o.L));
    const span = Math.max(x1 - x0, y1 - yg, 1), mX = 0.25 * span + maxB;
    const zW = Math.max(maxL * 1.6, 0.35 * span), hp = Math.max(0.9 * Df, 0.1 * span);
    const Ds = Df + hp + 0.6 * maxB + 0.1 * span;
    const sx0 = x0 - mX, sx1 = x1 + mX;
    // luces
    root.add(new T.HemisphereLight(0xffffff, dark ? 0x30363f : 0x9aa3ad, dark ? 0.6 : 0.75));
    const sun = new T.DirectionalLight(0xffffff, dark ? 0.8 : 0.7); sun.position.set(x0 + 0.3 * span, y1 + span, span); root.add(sun);
    // suelo en corte
    const soil = new T.Group(); root.add(soil);
    const soilMat = new T.MeshStandardMaterial({ color: 0xa47d4f, transparent: true, opacity: dark ? 0.2 : 0.24, depthWrite: false, roughness: 1 });
    const blk = new T.Mesh(new T.BoxGeometry(sx1 - sx0, Ds, 2 * zW), soilMat);
    blk.position.set((sx0 + sx1) / 2, yg - Ds / 2, 0); blk.renderOrder = 1; soil.add(blk);
    soil.add(at(new T.LineSegments(new T.EdgesGeometry(blk.geometry), new T.LineBasicMaterial({ color: 0x8a6a42, transparent: true, opacity: 0.7 })), blk.position));
    // superficie del terreno (se hunde con los asentamientos)
    const nx = 90, nz = 30, gpos = new Float32Array((nx + 1) * (nz + 1) * 3), gidx = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const q = (j * (nx + 1) + i) * 3; gpos[q] = sx0 + (sx1 - sx0) * i / nx; gpos[q + 1] = yg; gpos[q + 2] = -zW + 2 * zW * j / nz; }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; gidx.push(a, c, b, b, c, d); }
    const gGeo = new T.BufferGeometry(); gGeo.setAttribute('position', new T.BufferAttribute(gpos, 3)); gGeo.setIndex(gidx); gGeo.computeVertexNormals();
    const ground = new T.Mesh(gGeo, new T.MeshStandardMaterial({ color: dark ? 0x5a6b45 : 0x8fa66b, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false, roughness: 1 }));
    ground.renderOrder = 2; soil.add(ground);
    // nivel freático
    if (z.nfOn && z.Dw != null && z.Dw < Ds) {
      const w = new T.Mesh(new T.PlaneGeometry(sx1 - sx0, 2 * zW), new T.MeshStandardMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.22, side: T.DoubleSide, depthWrite: false }));
      w.rotation.x = -Math.PI / 2; w.position.set((sx0 + sx1) / 2, yg - z.Dw, 0); w.renderOrder = 3; soil.add(w);
      const nfl = label('NF', '#3b82f6', 0.05 * span); nfl.position.set(sx0 + 0.04 * span, yg - z.Dw + 0.03 * span, zW); soil.add(nfl);
    }
    // pórtico
    const memMat = new T.MeshStandardMaterial({ color: dark ? 0xd5dbe3 : 0x8d98a7, roughness: 0.5 });
    const sec = Math.max(0.2, z.bc > 0 ? z.bc : 0.025 * span);
    const members = mdl.members.map(b => {
      const m = new T.Mesh(new T.BoxGeometry(1, sec, sec), memMat); root.add(m);
      return { b, m };
    });
    // zapatas
    const footMat = new T.MeshStandardMaterial({ color: 0x9aa5b1, roughness: 0.75 });
    const colMat = new T.MeshStandardMaterial({ color: 0xb9c1ca, roughness: 0.7 });
    const hf = z.selfW && z.hf > 0 ? z.hf : Math.min(0.5, 0.35 * Df), bc = z.bc > 0 ? z.bc : sec;
    const Pmax = Math.max(...rows.map(o => Math.abs(o.f.P)), 1e-9), qmaxAll = Math.max(...rows.map(o => o.r.press && o.r.press.qmax || 0), 1e-9);
    const loadCol = css('--load') || '#dc3a2f';
    const feet = rows.map(o => {
      const g = new T.Group(); root.add(g);
      const B = o.B, L = o.L, xc = o.f.x;
      const col = new T.Mesh(new T.BoxGeometry(bc, Math.max(1e-3, o.f.y - (yg - Df + hf)), bc), colMat);
      col.position.set(xc, (o.f.y + yg - Df + hf) / 2, 0); g.add(col);
      const ft = new T.Mesh(new T.BoxGeometry(B, hf, L), footMat); ft.position.set(xc, yg - Df + hf / 2, 0); g.add(ft);
      g.add(at(new T.LineSegments(new T.EdgesGeometry(ft.geometry), new T.LineBasicMaterial({ color: 0x4b5563 })), ft.position));
      // prisma de presiones (cuelga bajo la base; se escala con la animación)
      const pg = new T.Group(); pg.position.set(0, yg - Df, 0); g.add(pg);
      const p = o.r.press, kq = hp * 0.9 / qmaxAll, right = o.eS >= 0, qadm = o.r.qadm;
      if (p && p.qmax != null) {
        let xs, qs;
        if (p.kind === 'triangulo') { const c = p.contact; xs = right ? [xc + B / 2 - c, xc + B / 2] : [xc - B / 2, xc - B / 2 + c]; qs = right ? [0, p.qmax] : [p.qmax, 0]; }
        else { xs = [xc - B / 2, xc + B / 2]; qs = right ? [p.qmin, p.qmax] : [p.qmax, p.qmin]; }
        const N = 16, pos = [], colr = [], idx = [];
        for (let i = 0; i <= N; i++) {
          const x = xs[0] + (xs[1] - xs[0]) * i / N, q = qs[0] + (qs[1] - qs[0]) * i / N, c = qColor(q / qadm);
          [[x, 0, -L / 2], [x, -q * kq, -L / 2], [x, -q * kq, L / 2], [x, 0, L / 2]].forEach(v => { pos.push(...v); colr.push(c.r, c.g, c.b); });
        }
        for (let i = 0; i < N; i++) {
          const a = 4 * i, b = a + 4;
          idx.push(a, b, a + 1, a + 1, b, b + 1);         // cara trasera
          idx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); // fondo
          idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3); // cara delantera
        }
        [0, 4 * N].forEach((a, k) => { if (k === 0) idx.push(a, a + 1, a + 2, a, a + 2, a + 3); else idx.push(a, a + 2, a + 1, a, a + 3, a + 2); });
        const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); geo.setIndex(idx); geo.computeVertexNormals();
        const pm = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.82, side: T.DoubleSide, roughness: 0.6 }));
        pm.renderOrder = 4; pg.add(pm);
        // parte que se despega
        if (p.kind === 'triangulo') {
          const gap = B - p.contact, gx = right ? xc - B / 2 + gap / 2 : xc + B / 2 - gap / 2;
          const gm = new T.Mesh(new T.PlaneGeometry(gap, L), new T.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false }));
          gm.rotation.x = -Math.PI / 2; gm.position.set(gx, -0.002 * span, 0); pg.add(gm);
          const gl = label('se despega', '#ef4444', 0.042 * span); gl.position.set(gx, -0.06 * span, L / 2); pg.add(gl);
        }
        const ql = label(`${U.showTrim('press', p.qmax, 1)}`, '#' + qColor(p.qmax / qadm).getHexString(), 0.042 * span);
        ql.position.set(right ? xc + B / 2 : xc - B / 2, -p.qmax * kq - 0.035 * span, L / 2); pg.add(ql);
      }
      // flecha de la carga de la columna
      const len = 0.08 * span + 0.14 * span * Math.abs(o.f.P) / Pmax;
      const ar = new T.ArrowHelper(new T.Vector3(0, -1, 0), new T.Vector3(xc, o.f.y + len, 0.6 * bc + 0.01 * span), len, new T.Color(loadCol), Math.min(0.3 * len, 0.04 * span), Math.min(0.18 * len, 0.025 * span));
      root.add(ar);
      // rótulo de la zapata
      const lab = label(`Zapata ${o.f.name}\nFS ${U.trim(o.r.FSQ, 2)}${o.s ? ' · S ' + U.show('disp', o.s.S, 1) : ''}`, o.ok ? (css('--ok') || '#15803d') : (css('--bad') || '#c2261c'), 0.046 * span);
      lab.position.set(xc, yg - Df - hp * 0.9 * (p && p.qmax ? p.qmax / qmaxAll : 0) - 0.12 * span, L / 2 + 0.02 * span); g.add(lab);
      return { o, g, pg, ar, len, S: o.s ? o.s.S : 0 };
    });
    // cargas aplicadas sobre el pórtico (las mismas de Estructuras): flechas que siguen al pórtico al asentarse
    const frameLoads = new T.Group(); root.add(frameLoads);
    const fl = [], lc = new T.Color(loadCol), zOff = 0.6 * sec + 0.01 * span;
    const wmax = Math.max(0, ...mdl.memberLoads.filter(l => l.kind === 'dist').map(l => Math.max(Math.abs(l.w1), Math.abs(l.w2)))) || 1;
    const pAll = [];
    mdl.nodalLoads.forEach(l => pAll.push(Math.hypot(l.Fx || 0, l.Fy || 0)));
    mdl.memberLoads.forEach(l => { if (l.kind === 'point') pAll.push(Math.abs(l.P)); });
    const pmax = Math.max(0, ...pAll) || 1;
    const addArrow = (x, y, dx, dy, len) => {
      const d = new T.Vector3(dx, dy, 0).normalize();
      const ar = new T.ArrowHelper(d, new T.Vector3(), len, lc, Math.min(0.35 * len, 0.035 * span), Math.min(0.2 * len, 0.02 * span));
      frameLoads.add(ar);
      const it = { ar, x, y, d, len }; fl.push(it); return it;
    };
    const addLabel = (txt, x, y, dx, dy, len) => {
      const lb = label(txt, loadCol, 0.038 * span); frameLoads.add(lb);
      fl.push({ lb, x, y, d: new T.Vector3(dx, dy, 0).normalize(), len: len + 0.04 * span });
    };
    mdl.memberLoads.forEach(l => {
      const b = ARM.M.member(l.member); if (!b) return;
      const a = ARM.M.node(b.n1), c = ARM.M.node(b.n2), L = Math.hypot(c.x - a.x, c.y - a.y), cs = (c.x - a.x) / L, sn = (c.y - a.y) / L;
      const v = ARM.solver.dirVec(l.dir, cs, sn), pt = s => [a.x + cs * s, a.y + sn * s];
      if (l.kind === 'point') {
        const s = Math.min(Math.max(l.a, 0), L), [x, y] = pt(s), sg = Math.sign(l.P) || 1, len = 0.06 * span + 0.12 * span * Math.abs(l.P) / pmax;
        addArrow(x, y, v[0] * sg, v[1] * sg, len);
        addLabel(U.showTrim('force', Math.abs(l.P), 2), x, y, v[0] * sg, v[1] * sg, len);
      } else if (l.kind === 'dist') {
        const s0 = Math.min(Math.max(l.a, 0), L), s1 = Math.min(Math.max(l.b == null ? L : l.b, 0), L), n = Math.max(2, Math.min(18, Math.round((s1 - s0) / (span / 24))));
        let mid = null;
        for (let k = 0; k <= n; k++) {
          const s = s0 + (s1 - s0) * k / n, w = l.w1 + (l.w2 - l.w1) * k / n;
          if (Math.abs(w) < 1e-12) continue;
          const sg = Math.sign(w), [x, y] = pt(s), len = Math.max(0.025 * span, 0.08 * span * Math.abs(w) / wmax);
          addArrow(x, y, v[0] * sg, v[1] * sg, len);
          if (k === Math.round(n / 2)) mid = [x, y, v[0] * sg, v[1] * sg, len];
        }
        const wTxt = Math.abs(l.w1 - l.w2) < 1e-9 ? U.showTrim('dist', Math.abs(l.w1), 2) : `${U.showTrim('dist', Math.abs(l.w1), 2, false)} → ${U.showTrim('dist', Math.abs(l.w2), 2)}`;
        if (mid) addLabel(wTxt, ...mid);
      }
    });
    mdl.nodalLoads.forEach(l => {
      const nd = ARM.M.node(l.node), F = Math.hypot(l.Fx || 0, l.Fy || 0);
      if (!nd || F < 1e-12) return;
      const len = 0.06 * span + 0.12 * span * F / pmax;
      addArrow(nd.x, nd.y, l.Fx || 0, l.Fy || 0, len);
      addLabel(U.showTrim('force', F, 2), nd.x, nd.y, l.Fx || 0, l.Fy || 0, len);
    });
    fl.forEach(it => { it.z = zOff; });
    // asentamientos diferenciales (aparecen al final de la animación)
    const diffs = new T.Group(); root.add(diffs);
    R.diffs.forEach(d => {
      const fa = feet.find(f => f.o === d.a), fb = feet.find(f => f.o === d.b);
      if (!fa || !fb) return;
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
      const ln = new T.Line(geo, new T.LineDashedMaterial({ color: d.ok ? 0x22c55e : 0xef4444, dashSize: 0.02 * span, gapSize: 0.012 * span }));
      ln.renderOrder = 6; diffs.add(ln);
      const lb = label(`δ = ${U.show('disp', d.d, 1)} · δ/L = 1/${d.beta > 0 ? Math.round(1 / d.beta) : '∞'}`, d.ok ? (css('--ok') || '#15803d') : (css('--bad') || '#c2261c'), 0.042 * span);
      diffs.add(lb);
      d3push(fa, fb, ln, lb);
    });
    function d3push(fa, fb, ln, lb) { (parts ? parts.dl : pend).push({ fa, fb, ln, lb }); }
    const maxS = Math.max(...feet.map(f => f.S), 0);
    const kS = maxS > 0 ? 0.3 * Df / maxS : 0;
    parts = { R, feet, members, ground, gpos, nx, nz, sx0, sx1, zW, yg, Df, span, kS, diffs, dl: pend.splice(0), hf, bc, soil, fl, frameLoads };
    const bw = sx1 - sx0, bh = (y1 + 0.25 * span) - (yg - Ds);
    // un poco más abajo que el centro: la barra de controles tapa la parte inferior del lienzo
    const ty = (y1 + 0.2 * span + yg - Ds) / 2 - 0.12 * bh;
    const asp = (host && host.clientWidth || 800) / (host && host.clientHeight || 500);
    const dist = Math.max(bh, bw / asp) * 1.0 / (2 * Math.tan(19 * Math.PI / 180));
    home = { az: -0.55, el: 0.3, tx: (sx0 + sx1) / 2, ty, tz: 0, dist };
  }
  const pend = [];
  /** copia la posición (en Three.js position es de solo lectura: no se puede reemplazar con Object.assign) */
  function at(obj, p) { obj.position.copy(p); return obj; }

  /** coloca todo según el avance t (0 = sin carga, 1 = carga completa) */
  function update() {
    if (!parts) return;
    const t = st.t, P = parts;
    const dyF = P.feet.map(f => -f.S * P.kS * t);
    P.feet.forEach((f, i) => {
      f.g.position.y = dyF[i];
      f.pg.scale.y = Math.max(1e-3, t);
      f.pg.visible = st.showP;
      const len = Math.max(1e-3, f.len * t);
      f.ar.visible = t > 0.02;
      f.ar.setLength(len, Math.min(0.3 * len, 0.04 * P.span), Math.min(0.18 * len, 0.025 * P.span));
      f.ar.position.set(f.o.f.x, f.o.f.y + dyF[i] + len, f.ar.position.z);
    });
    // nudos del pórtico: el asentamiento interpolado entre las zapatas según x
    const xs = P.feet.map(f => f.o.f.x);
    const dyAt = x => {
      if (x <= xs[0]) return dyF[0];
      if (x >= xs[xs.length - 1]) return dyF[dyF.length - 1];
      for (let i = 0; i + 1 < xs.length; i++) if (x <= xs[i + 1]) { const s = (x - xs[i]) / Math.max(xs[i + 1] - xs[i], 1e-9); return dyF[i] + (dyF[i + 1] - dyF[i]) * s; }
      return 0;
    };
    P.members.forEach(({ b, m }) => {
      const a = ARM.M.node(b.n1), c = ARM.M.node(b.n2);
      if (!a || !c) return;
      const ax = a.x, ay = a.y + dyAt(a.x), cx = c.x, cy = c.y + dyAt(c.x), L = Math.hypot(cx - ax, cy - ay);
      m.position.set((ax + cx) / 2, (ay + cy) / 2, 0); m.rotation.set(0, 0, Math.atan2(cy - ay, cx - ax)); m.scale.set(Math.max(L, 1e-3), 1, 1);
    });
    // cargas del pórtico: crecen con t y bajan con el pórtico (la punta de la flecha queda sobre la barra)
    P.frameLoads.visible = st.showL && t > 0.02;
    P.fl.forEach(it => {
      const len = Math.max(1e-3, it.len * t), y = it.y + dyAt(it.x);
      if (it.ar) {
        it.ar.setLength(len, Math.min(0.35 * len, 0.035 * P.span), Math.min(0.2 * len, 0.02 * P.span));
        it.ar.position.set(it.x - it.d.x * len, y - it.d.y * len, it.z);
      } else it.lb.position.set(it.x - it.d.x * len, y - it.d.y * len + (it.d.y < -0.5 ? 0.03 * P.span : 0), it.z);
    });
    // cubeta del terreno
    const pos = P.gpos;
    for (let k = 0; k < pos.length; k += 3) {
      const x = pos[k], zz = pos[k + 2];
      let dy = 0;
      P.feet.forEach((f, i) => { const sx = 0.9 * f.o.B + 0.25 * P.Df, sz = 0.9 * f.o.L + 0.25 * P.Df; dy += dyF[i] * Math.exp(-((x - f.o.f.x) ** 2) / (sx * sx) - (zz * zz) / (sz * sz)); });
      pos[k + 1] = P.yg + dy;
    }
    P.ground.geometry.attributes.position.needsUpdate = true;
    P.ground.geometry.computeVertexNormals();
    P.soil.visible = st.showSoil;
    // diferenciales
    P.diffs.visible = t > 0.97;
    P.dl.forEach(({ fa, fb, ln, lb }) => {
      const ia = P.feet.indexOf(fa), ib = P.feet.indexOf(fb), yb = P.yg - P.Df;
      const A = [fa.o.f.x, yb + dyF[ia] - 0.02 * P.span, 0], Bp = [fb.o.f.x, yb + dyF[ib] - 0.02 * P.span, 0];
      const arr = ln.geometry.attributes.position.array; arr.set([...A, ...Bp]); ln.geometry.attributes.position.needsUpdate = true; ln.computeLineDistances();
      lb.position.set((A[0] + Bp[0]) / 2, (A[1] + Bp[1]) / 2 - 0.05 * P.span, 0);
    });
    const ex = host && host.querySelector('[data-p3info]');
    if (ex) ex.textContent = P.kS > 0 ? `Asentamientos exagerados ×${U.trim(Math.round(P.kS), 0)}` : 'Indica Es y μ para ver los asentamientos';
    requestRender();
  }

  function placeCamera() {
    const c = Math.cos(cam.el);
    camera.position.set(cam.tx + cam.dist * c * Math.sin(cam.az), cam.ty + cam.dist * Math.sin(cam.el), cam.tz + cam.dist * c * Math.cos(cam.az));
    camera.lookAt(cam.tx, cam.ty, cam.tz);
  }
  function requestRender() {
    if (rq || !renderer) return;
    rq = requestAnimationFrame(() => { rq = 0; if (!st.on || !canvas.isConnected) return; placeCamera(); renderer.render(scene, camera); });
  }
  function resize() {
    if (!renderer || !host) return;
    const w = host.clientWidth || 800, h = host.clientHeight || 500;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function controls(cv) {
    let mode = null, last = null;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); mode = e.button === 2 || e.shiftKey ? 'pan' : 'rot'; last = [e.clientX, e.clientY]; });
    cv.addEventListener('pointermove', e => {
      if (!last) return;
      const dx = e.clientX - last[0], dy = e.clientY - last[1]; last = [e.clientX, e.clientY];
      if (mode === 'rot') { cam.az -= dx * 0.008; cam.el = Math.max(-1.4, Math.min(1.45, cam.el + dy * 0.008)); }
      else { const s = cam.dist * 0.0014, rx = Math.cos(cam.az), rz = -Math.sin(cam.az); cam.tx -= dx * s * rx; cam.tz -= dx * s * rz; cam.ty += dy * s; }
      requestRender();
    });
    const up = () => { mode = null; last = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.max(0.1, cam.dist * Math.exp(e.deltaY * 0.0012)); requestRender(); }, { passive: false });
    cv.addEventListener('dblclick', () => view());
  }
  function view(front) { if (!home) return; Object.assign(cam, home); if (front) { cam.az = 0; cam.el = 0.02; } requestRender(); }

  /* ---------- animación ---------- */
  function play() {
    if (st.playing) { st.playing = false; syncBtns(); return; }
    st.playing = true; if (st.t >= 1) st.t = 0;
    let t0 = performance.now() - st.t * 3200;
    const step = now => {
      if (!st.playing || !st.on) { praf = 0; return; }
      st.t = Math.min(1, (now - t0) / 3200);
      update(); syncBtns();
      if (st.t >= 1) { st.playing = false; syncBtns(); praf = 0; return; }
      praf = requestAnimationFrame(step);
    };
    syncBtns();
    praf = requestAnimationFrame(step);
  }
  function syncBtns() {
    if (!host) return;
    const b = host.querySelector('[data-p3="play"]'), r = host.querySelector('[data-p3="t"]'), pc = host.querySelector('[data-p3pct]');
    if (b) b.textContent = st.playing ? '❚❚' : '▶';
    if (r) r.value = Math.round(st.t * 100);
    if (pc) pc.textContent = Math.round(st.t * 100) + ' %';
  }

  /* ---------- montaje en el lienzo de Suelos ---------- */
  function markup(w, h) {
    return `<div class="pz3d${st.max ? ' max' : ''}" id="pz3dHost" style="width:${w}px;height:${h}px">
      <div class="pz3d-bar">
        <button class="tbtn icon" data-p3="play" title="Aplicar la carga y ver el asentamiento">${st.playing ? '❚❚' : '▶'}</button>
        <label class="range sm">Carga <input type="range" data-p3="t" min="0" max="100" value="${Math.round(st.t * 100)}"><span class="anim-pct" data-p3pct>${Math.round(st.t * 100)} %</span></label>
        <label class="check sm"><input type="checkbox" data-p3="P"${st.showP ? ' checked' : ''}> Presiones</label>
        <label class="check sm"><input type="checkbox" data-p3="L"${st.showL ? ' checked' : ''}> Cargas</label>
        <label class="check sm"><input type="checkbox" data-p3="soil"${st.showSoil ? ' checked' : ''}> Terreno</label>
        <button class="tbtn" data-p3="home" title="Vista inicial (doble clic)">Vista inicial</button>
        <button class="tbtn" data-p3="front" title="Mirar de frente, como en el plano">De frente</button>
        <button class="tbtn${st.max ? ' on' : ''}" data-p3="full" title="Ver la escena en toda la pantalla (Esc para salir)">${st.max ? '✕ Salir' : '⛶ Pantalla completa'}</button>
      </div>
      <div class="pz3d-info"><span data-p3info></span><span class="pz3d-key"><i style="background:hsl(119,80%,45%)"></i>q ≪ q<sub>adm</sub> <i style="background:hsl(60,80%,50%)"></i> <i style="background:hsl(0,80%,50%)"></i>q ≥ q<sub>adm</sub></span></div>
      <div class="pz3d-help">Arrastra para girar · Mayús + arrastrar para mover · rueda para acercar</div>
      <div class="pz3d-msg" data-p3msg hidden></div>
    </div>`;
  }
  async function mount(R) {
    host = document.getElementById('pz3dHost');
    if (!host) return;
    const msg = host.querySelector('[data-p3msg]');
    if (!window.THREE) { msg.hidden = false; msg.textContent = 'Cargando la vista 3D…'; }
    try { T = await loadThree(); } catch (e) { msg.hidden = false; msg.textContent = 'No se pudo cargar la vista 3D. La primera vez necesita conexión a internet.'; return; }
    host = document.getElementById('pz3dHost');
    if (!host || !st.on) return;
    msg.hidden = true;
    if (!renderer) init3d();
    host.prepend(canvas);
    resize();
    const s = JSON.stringify([R.rows.map(o => [o.f.id, o.f.x, o.f.y, o.f.P, o.B, o.L, o.Q, o.e, o.s && o.s.S, o.ok, o.r && o.r.qadm, o.errors.length]), R.z, ARM.M.model.members.map(b => [b.n1, b.n2]), ARM.M.model.memberLoads, ARM.M.model.nodalLoads,ARM.M.model.nodes.map(n => [n.x, n.y]), isDark()]);
    const fresh = s !== sig;
    if (fresh) {
      sig = s;
      try { build(R); } catch (e) { console.error(e); parts = null; msg.hidden = false; msg.textContent = 'No se pudo armar la escena 3D: ' + e.message; return; }
      // otra estructura (nudos distintos): se vuelve a encuadrar; si solo cambiaron los datos, la cámara queda donde estaba
      const gs = JSON.stringify(ARM.M.model.nodes.map(n => [n.x, n.y]));
      if (gs !== cam.geo) { view(); cam.geo = gs; }
    }
    if (!parts) { msg.hidden = false; msg.textContent = 'Completa los datos de las zapatas para ver la escena 3D.'; return; }
    wire();
    update(); syncBtns();
  }
  function wire() {
    host.querySelectorAll('[data-p3]').forEach(el => {
      const k = el.dataset.p3;
      if (k === 't') el.addEventListener('input', () => { st.playing = false; st.t = +el.value / 100; update(); syncBtns(); });
      else if (k === 'P') el.addEventListener('change', () => { st.showP = el.checked; update(); });
      else if (k === 'soil') el.addEventListener('change', () => { st.showSoil = el.checked; update(); });
      else if (k === 'L') el.addEventListener('change', () => { st.showL = el.checked; update(); });
      else el.addEventListener('click', () => {
        if (k === 'play') play();
        else if (k === 'home') view();
        else if (k === 'front') view(true);
        else if (k === 'full') toggleFull();
      });
    });
    if (!host._ro) { host._ro = new ResizeObserver(() => { resize(); requestRender(); }); host._ro.observe(host); }
  }
  /* ---------- pantalla completa: la del navegador o, si no se permite (p. ej. dentro de claude.ai), ocupar toda la ventana ---------- */
  function setMax(on) {
    st.max = on;
    const h = document.getElementById('pz3dHost');
    if (h) {
      h.classList.toggle('max', on);
      const b = h.querySelector('[data-p3="full"]');
      if (b) { b.textContent = on ? '✕ Salir' : '⛶ Pantalla completa'; b.classList.toggle('on', on); }
    }
    setTimeout(() => { resize(); requestRender(); }, 30);
  }
  function toggleFull() {
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); setMax(false); return; }
    if (st.max) { setMax(false); return; }
    // se pide sobre el lienzo de Suelos (#soilStage), que no se reemplaza: el contenedor 3D se vuelve a crear en cada
    // redibujo (y al entrar a pantalla completa cambia el tamaño y se redibuja), lo que la cancelaría de inmediato
    // primero se ocupa toda la ventana (funciona siempre); la pantalla completa del navegador es un extra: en algunos
    // entornos la petición queda pendiente sin responder, y no se puede esperar a ella
    setMax(true);
    const el = document.getElementById('soilStage');
    try { if (el && el.requestFullscreen) { const p = el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* no permitido */ }
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && st.max) setMax(false); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && st.max) setMax(false); });

  /** lo llama el tema: devuelve el contenido del lienzo cuando la vista 3D está activa */
  function stage(w, h) {
    const R = ARM.soilFrameFooting.run();
    Promise.resolve().then(() => mount(R));
    const out = { svg: markup(w, h) };
    if (R.errors.length) out[R.incomplete ? 'hint' : 'msg'] = R.errors.join('<br>');
    return out;
  }
  function setOn(on) { st.on = !!on; if (!on) { st.playing = false; if (praf) cancelAnimationFrame(praf); praf = 0; } }

  ARM.soilFrameFooting3d = { stage, setOn, isOn: () => st.on };
})(window.ARM = window.ARM || {});
