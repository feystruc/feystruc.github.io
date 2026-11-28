/* FEYStruc — vista 3D de la estructura deformada (Three.js, se carga solo al abrir la vista).
   Las barras se dibujan como sólidos de sección rectangular que siguen la deformada exacta del cálculo,
   exagerada con la misma escala y el mismo avance de la animación que la vista plana. */
(function (ARM) {
  'use strict';
  const M = ARM.M, R = ARM.render, E = ARM.editor.E, U = ARM.units;
  E.diag3d = 'none'; // diagrama N, V o M dibujado en la vista 3D
  const $ = id => document.getElementById(id);
  const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  let T = null, loading = null;
  let renderer = null, scene = null, camera = null, root = null, isOpen = false;
  let parts = null; // geometría construida para el resultado actual
  const cam = { az: -0.6, el: 0.33, dist: 10, tx: 0, ty: 0, tz: 0 };
  // home / front: encuadres de la vista inicial y de frente. follow: la cámara sigue el encuadre
  // (al cambiar la escala o el tamaño) hasta que el usuario la gira, la mueve o acerca.
  let home = null, front = null, follow = 'home', rq = 0, mg = { top: 0, bot: 0 };

  /* ---------- carga de Three.js ---------- */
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
  function msg(t) { const m = $('v3Msg'); m.textContent = t || ''; m.hidden = !t; }
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const isDark = () => {
    const t = document.documentElement.getAttribute('data-theme');
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  };

  /* ---------- escena ---------- */
  function init3d() {
    const cv = $('c3d');
    renderer = new T.WebGLRenderer({ canvas: cv, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(38, 1, 0.01, 1e6);
    controls(cv);
    new ResizeObserver(() => { if (isOpen) { resize(); requestRender(); } }).observe($('view3d'));
  }
  function resize() {
    const box = $('view3d'), w = box.clientWidth || 800, h = box.clientHeight || 600;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    frameView();
  }
  /** Alto (px) que tapan las barras de arriba y de abajo; la figura se centra en la franja libre entre ellas. */
  function margins() {
    const r = $('view3d').getBoundingClientRect(), h = r.height || 600;
    const rect = el => (el && !el.hidden ? el.getBoundingClientRect() : null);
    let top = 0, bot = 0;
    const t = rect(document.querySelector('.v3-tools'));
    if (t && t.height) top = Math.max(0, t.bottom - r.top + 6);
    [document.querySelector('.viewbar'), $('animBar')].forEach(el => {
      const b = rect(el);
      if (b && b.height && b.top < r.bottom) bot = Math.max(bot, r.bottom - b.top + 6);
    });
    if (top + bot > 0.6 * h) { const f = 0.6 * h / (top + bot); top *= f; bot *= f; }
    return { top, bot };
  }
  /** Desplaza la imagen (no la cámara) para centrar la figura en la franja libre y recalcula los encuadres. */
  function frameView() {
    if (!camera) return;
    const box = $('view3d'), w = box.clientWidth || 800, h = box.clientHeight || 600;
    mg = margins();
    camera.setViewOffset(w, h, 0, (mg.bot - mg.top) / 2, w, h);
    if (!parts || !parts.box) { requestRender(); return; }
    home = fit(-0.6, 0.3, parts.box);
    front = fit(0, 0, parts.box);
    if (follow) Object.assign(cam, follow === 'front' ? front : home);
    requestRender();
  }
  /** Distancia y punto de mira para que la caja bb (x0..x1, y0..y1, ±z) quepa en la franja libre, vista desde (az, el). */
  function fit(az, el, bb) {
    const box = $('view3d'), w = box.clientWidth || 800, h = box.clientHeight || 600;
    const tv = Math.tan(19 * Math.PI / 180), th = tv * w / h, tf = tv * Math.max(0.25, (h - mg.top - mg.bot) / h);
    const tx = (bb.x0 + bb.x1) / 2, ty = (bb.y0 + bb.y1) / 2;
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    const F = [-ce * sa, -se, -ce * ca], Rt = [ca, 0, -sa], Up = [-sa * se, ce, -ca * se]; // adelante, derecha y arriba de la cámara
    let D = 0;
    for (const x of [bb.x0, bb.x1]) for (const y of [bb.y0, bb.y1]) for (const z of [-bb.z, bb.z]) {
      const dx = x - tx, dy = y - ty;
      const xr = dx * Rt[0] + z * Rt[2], yu = dx * Up[0] + dy * Up[1] + z * Up[2], zf = dx * F[0] + dy * F[1] + z * F[2];
      D = Math.max(D, 1.12 * Math.abs(xr) / th - zf, 1.12 * Math.abs(yu) / tf - zf);
    }
    return { az, el, tx, ty, tz: 0, dist: Math.max(D, 0.2 * parts.S) };
  }
  function placeCamera() {
    const c = Math.cos(cam.el);
    camera.position.set(cam.tx + cam.dist * c * Math.sin(cam.az), cam.ty + cam.dist * Math.sin(cam.el), cam.tz + cam.dist * c * Math.cos(cam.az));
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    // niebla: el piso lejano se funde con el fondo y no corta la vista en el horizonte
    if (scene.fog && parts && parts.box) {
      // R: distancia del punto de mira a lo más lejano de la figura (nada de la estructura queda en la niebla)
      const b = parts.box, R = Math.hypot(Math.max(Math.abs(b.x0 - cam.tx), Math.abs(b.x1 - cam.tx)), Math.max(Math.abs(b.y0 - cam.ty), Math.abs(b.y1 - cam.ty)), b.z + Math.abs(cam.tz)) + 0.3 * parts.S;
      scene.fog.near = cam.dist + R;
      scene.fog.far = cam.dist + 3 * R;
    }
  }
  function requestRender() {
    if (rq || !renderer) return;
    rq = requestAnimationFrame(() => { rq = 0; placeCamera(); renderer.render(scene, camera); });
  }
  function dispose(obj) {
    obj.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
  }

  /** Rótulo de texto que siempre mira a la cámara. */
  function label(text, color, S) {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 44;
    ctx.font = `600 ${fs}px ui-monospace, Consolas, monospace`;
    const w = Math.ceil(ctx.measureText(text).width) + 28, h = fs + 22;
    cv.width = w; cv.height = h;
    ctx.font = `600 ${fs}px ui-monospace, Consolas, monospace`;
    ctx.fillStyle = isDark() ? 'rgba(23,27,34,0.82)' : 'rgba(255,255,255,0.86)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, 0, w, h, 12); else ctx.rect(0, 0, w, h);
    ctx.fill();
    ctx.fillStyle = '#' + color.getHexString();
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 14, h / 2 + 2);
    const tex = new T.CanvasTexture(cv);
    tex.minFilter = T.LinearFilter;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    const hh = 0.03 * S;
    sp.scale.set(hh * w / h, hh, 1);
    sp.renderOrder = 10;
    return sp;
  }

  /* ---------- construcción ---------- */
  const hsl = (h, s, l) => new T.Color().setHSL(h / 360, s, l);
  const heatC = t => hsl(240 * (1 - Math.max(0, Math.min(1, t))), 0.85, 0.5);
  const divC = t => { const a = Math.min(1, Math.abs(t)); return hsl(t >= 0 ? 218 : 4, 0.2 + 0.65 * a, 0.62 - 0.12 * a); };

  function build() {
    if (root) { scene.remove(root); dispose(root); root = null; }
    parts = null;
    const res = ARM.app.result(), model = M.model;
    if (!res || !res.ok || !model.members.length) { msg('No hay resultados para mostrar en 3D.'); return; }
    msg('');
    root = new T.Group();
    scene.add(root);
    const dark = isDark();
    scene.background = new T.Color(css('--canvas') || (dark ? '#12161c' : '#fbfcfd'));
    scene.fog = new T.Fog(scene.background.clone(), 1e5, 2e5);

    // tamaño y centro
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    model.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const S = Math.max(R.structureSize(model), 1e-6);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const hF = 0.034 * S, hT = 0.02 * S, s0 = 0.045 * S;

    // luces
    const hemi = new T.HemisphereLight(0xffffff, dark ? 0x30363f : 0x9aa3ad, dark ? 0.55 : 0.7);
    const sun = new T.DirectionalLight(0xffffff, dark ? 0.85 : 0.75);
    sun.position.set(cx + 0.7 * S, y1 + 1.6 * S, 1.2 * S);
    sun.target.position.set(cx, cy, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -1.6 * S; sc.right = 1.6 * S; sc.top = 1.6 * S; sc.bottom = -1.6 * S; sc.near = 0.01 * S; sc.far = 6 * S;
    sun.shadow.bias = -0.0005;
    root.add(hemi, sun, sun.target);

    // piso con grilla (su altura se ajusta en layout(): baja si la deformada exagerada lo alcanzaría)
    const gy = y0 - 2.2 * s0;
    // amplio para que la niebla lo funda con el fondo antes de su borde; sin línea central resaltada
    const floor = new T.Mesh(new T.PlaneGeometry(10 * S, 10 * S), new T.MeshStandardMaterial({ color: dark ? 0x1a1f27 : 0xe9edf2, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, gy, 0);
    floor.receiveShadow = true;
    root.add(floor);
    const gridC = dark ? 0x2a313b : 0xd3d9e0;
    const grid = new T.GridHelper(10 * S, 100, gridC, gridC);
    grid.position.set(cx, gy + 0.0005 * S, 0);
    root.add(grid);
    const box0 = () => ({ x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });

    // colores de las barras
    const ck = R.colorKey(model, E);
    let maxC = 0;
    if (ck !== 'none') res.members.forEach(mr => mr.samples.forEach(p => { maxC = Math.max(maxC, Math.abs(p[ck])); }));
    const colored = ck !== 'none' && maxC > 1e-9;
    const plain = new T.Color(dark ? 0xc9d1dc : 0x9aa5b4);

    // tamaño de sección según I (pórticos) o A (armaduras), con variación moderada
    const Imax = Math.max(...res.members.filter(m => !m.truss).map(m => m.I || 0), 0) || 1;
    const Amax = Math.max(...res.members.filter(m => m.truss).map(m => m.A || 0), 0) || 1;
    const mats = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 });
    const items = [];
    for (const mr of res.members) {
      const b = M.member(mr.id);
      if (!b) continue;
      const g = R.memberGeom(b);
      const k = mr.truss ? Math.max(0.6, Math.min(1, Math.sqrt((mr.A || Amax) / Amax))) : Math.max(0.6, Math.min(1, Math.pow((mr.I || Imax) / Imax, 0.25)));
      const h = (mr.truss ? hT : hF) * k, w = mr.truss ? h : 0.6 * h;
      const n = mr.defl.length, nv = 8 * n + 8;
      const geo = new T.BufferGeometry();
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
      // color por estación
      const cols = mr.defl.map(p => {
        if (!colored) return plain;
        const v = R.valAt(mr, ck, p.x);
        return ck === 'N' ? divC(v / maxC) : heatC(Math.abs(v) / maxC);
      });
      for (let s = 0; s < 4; s++) for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const q = (s * 2 * n + 2 * i + j) * 3; col[q] = cols[i].r; col[q + 1] = cols[i].g; col[q + 2] = cols[i].b; }
      for (let j = 0; j < 8; j++) { const c = j < 4 ? cols[0] : cols[n - 1], q = (8 * n + j) * 3; col[q] = c.r; col[q + 1] = c.g; col[q + 2] = c.b; }
      const idx = [];
      for (let s = 0; s < 4; s++) for (let i = 0; i < n - 1; i++) {
        const a = s * 2 * n + 2 * i, bb = a + 1, c = a + 3, d = a + 2;
        idx.push(a, c, bb, a, d, c);
      }
      const e0 = 8 * n, e1 = 8 * n + 4;
      idx.push(e0, e0 + 1, e0 + 2, e0, e0 + 2, e0 + 3, e1, e1 + 2, e1 + 1, e1, e1 + 3, e1 + 2);
      geo.setIndex(idx);
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      const mesh = new T.Mesh(geo, mats);
      mesh.castShadow = true; mesh.receiveShadow = true;
      root.add(mesh);
      items.push({ mr, b, g, geo, h, w, n });
    }

    // estructura sin deformar (líneas tenues)
    const gl = [];
    model.members.forEach(b => { const a = M.node(b.n1), c = M.node(b.n2); gl.push(a.x, a.y, 0, c.x, c.y, 0); });
    const ghostGeo = new T.BufferGeometry();
    ghostGeo.setAttribute('position', new T.Float32BufferAttribute(gl, 3));
    root.add(new T.LineSegments(ghostGeo, new T.LineBasicMaterial({ color: dark ? 0x8a94a3 : 0x5d6878, transparent: true, opacity: 0.45 })));

    // diagramas N, V o M como cintas sobre la geometría sin deformar (misma convención que en el plano)
    const dk = E.diag3d || 'none';
    let rib = null; // caja que ocupan las cintas y sus rótulos
    if (dk !== 'none') {
      let maxAbs = 0;
      res.members.forEach(mr => mr.samples.forEach(p => { maxAbs = Math.max(maxAbs, Math.abs(p[dk])); }));
      if (maxAbs > 1e-9) {
        const kk = 0.13 * S * (E.diagScale || 1) / maxAbs, z = 0.62 * hF;
        const col = new T.Color(css(dk === 'N' ? '--c-n' : dk === 'V' ? '--c-v' : '--c-m') || '#9333ea');
        const fill = new T.MeshBasicMaterial({ color: col, transparent: true, opacity: dark ? 0.32 : 0.26, side: T.DoubleSide, depthWrite: false });
        const edge = new T.LineBasicMaterial({ color: col });
        const kind = dk === 'M' ? 'moment' : 'force';
        res.members.forEach(mr => {
          const b = M.member(mr.id);
          if (!b) return;
          const g = R.memberGeom(b), nx = -g.s, ny = g.c;
          const pos = [], line = [];
          let prev = null;
          mr.samples.forEach(p => {
            const bx = g.a.x + g.c * p.x, by = g.a.y + g.s * p.x, o = p[dk] * kk;
            const cur = [bx, by, bx + nx * o, by + ny * o];
            rib = grow(rib || box0(), cur[2], cur[3]);
            if (prev) pos.push(prev[0], prev[1], z, prev[2], prev[3], z, cur[2], cur[3], z, prev[0], prev[1], z, cur[2], cur[3], z, cur[0], cur[1], z);
            line.push(cur[2], cur[3], z);
            prev = cur;
          });
          const fg = new T.BufferGeometry();
          fg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
          const fm = new T.Mesh(fg, fill); fm.renderOrder = 2; root.add(fm);
          const first = mr.samples[0], last = mr.samples[mr.samples.length - 1];
          const lg = new T.BufferGeometry();
          lg.setAttribute('position', new T.Float32BufferAttribute([g.a.x, g.a.y, z].concat(line, [g.a.x + g.c * last.x, g.a.y + g.s * last.x, z]), 3));
          root.add(new T.Line(lg, edge));
          // valores: extremos de la barra y máximos interiores (como en el plano)
          const cand = [first, last];
          let iMax = null, iMin = null;
          mr.samples.forEach(p => { if (p.x < mr.L * 0.03 || p.x > mr.L * 0.97) return; if (!iMax || p[dk] > iMax[dk]) iMax = p; if (!iMin || p[dk] < iMin[dk]) iMin = p; });
          const eMax = Math.max(first[dk], last[dk]), eMin = Math.min(first[dk], last[dk]);
          if (iMax && iMax[dk] > eMax + 0.01 * maxAbs) cand.push(iMax);
          if (iMin && iMin[dk] < eMin - 0.01 * maxAbs) cand.push(iMin);
          cand.forEach(p => {
            if (Math.abs(p[dk]) < 0.005 * maxAbs) return;
            const o = p[dk] * kk + Math.sign(p[dk]) * 0.035 * S;
            const sp = label(U.show(kind, p[dk], 2, false), col, S);
            sp.position.set(g.a.x + g.c * p.x + nx * o, g.a.y + g.s * p.x + ny * o, z);
            rib = grow(rib, sp.position.x, sp.position.y, 0.05 * S);
            root.add(sp);
          });
        });
      }
    }

    // nudos y rótulas
    const nodeMat = new T.MeshStandardMaterial({ color: dark ? 0xe5e9f0 : 0x2b3542, roughness: 0.4 });
    const hingeMat = new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 });
    const nodes = [];
    model.nodes.forEach(nd => {
      const bs = M.membersAt(nd.id);
      if (!bs.length) return;
      const frames = bs.filter(b => b.type !== 'truss');
      const hinge = frames.length >= 2 && M.isHingeNode(nd.id) && !M.support(nd.id);
      const r = (frames.length ? hF * 0.62 : hT * 0.95) * (hinge ? 1.15 : 1);
      const sph = new T.Mesh(new T.SphereGeometry(r, 20, 14), hinge || !frames.length ? (hinge ? hingeMat : nodeMat) : nodeMat);
      sph.castShadow = true;
      root.add(sph);
      nodes.push({ nd, mesh: sph, r });
    });

    // apoyos
    const supMat = new T.MeshStandardMaterial({ color: dark ? 0x6b7584 : 0x8a939f, roughness: 0.8 });
    const box = (w, h, d, x, y) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), supMat); m.position.set(x, y, 0); m.castShadow = true; m.receiveShadow = true; return m; };
    const tri = (hh, half, depth) => {
      const sh = new T.Shape();
      sh.moveTo(0, 0); sh.lineTo(-half, -hh); sh.lineTo(half, -hh); sh.lineTo(0, 0);
      const geo = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
      geo.translate(0, 0, -depth / 2);
      const m = new T.Mesh(geo, supMat); m.castShadow = true; return m;
    };
    const roll = (x, y, r, depth) => { const geo = new T.CylinderGeometry(r, r, depth, 18); geo.rotateX(Math.PI / 2); const m = new T.Mesh(geo, supMat); m.position.set(x, y, 0); m.castShadow = true; return m; };
    // pedestal bajo los apoyos que miran hacia abajo: los une al piso cuando este baja
    const pierMat = new T.MeshStandardMaterial({ color: dark ? 0x4a525e : 0xb7bfc9, roughness: 0.95 });
    const piers = [];
    let sup = null;
    model.supports.forEach(sp => {
      const nd = M.node(sp.node);
      if (!nd) return;
      const grp = new T.Group(), D = 2.6 * s0;
      sup = grow(sup || box0(), nd.x, nd.y, 2.2 * s0);
      // placa de base del apoyo (en coordenadas locales): centro a c·s0 bajo el nudo, ancho wp·s0 y espesor tp·s0
      const [c, wp, tp] = sp.type === 'fixed' ? [0.35, 3.8, 0.7] : sp.type === 'pin' ? [1.65, 3, 0.3] : sp.type === 'roller' ? [1.84, 3, 0.3] : [1.17, 3.2, 0.3];
      const ang = (((sp.angle || 0) % 360) + 360) % 360;
      const addPier = (x, yb, w, d) => {
        const pm = new T.Mesh(new T.BoxGeometry(w, 1, d), pierMat);
        pm.castShadow = true; pm.receiveShadow = true;
        pm.position.set(x, yb - 0.5, 0);
        root.add(pm);
        piers.push({ mesh: pm, yb });
      };
      if (ang < 1 || ang > 359) addPier(nd.x, nd.y - (c + tp / 2) * s0, 0.72 * wp * s0, 0.8 * D);           // apoyo sobre el piso: pedestal
      else if (Math.abs(ang - 90) < 1 || Math.abs(ang - 270) < 1) {                                          // apoyo en una pared: la pared llega al piso
        const sn = Math.sin(ang * Math.PI / 180);
        addPier(nd.x + c * sn * s0, nd.y - (wp / 2) * s0, tp * s0, D);
      }
      if (sp.type === 'fixed') grp.add(box(3.8 * s0, 0.7 * s0, D, 0, -0.35 * s0));
      else if (sp.type === 'pin') { grp.add(tri(1.5 * s0, 0.9 * s0, D)); grp.add(box(3 * s0, 0.3 * s0, D, 0, -1.65 * s0)); }
      else if (sp.type === 'roller') { grp.add(tri(1.15 * s0, 0.85 * s0, D)); grp.add(roll(-0.45 * s0, -1.42 * s0, 0.27 * s0, D)); grp.add(roll(0.45 * s0, -1.42 * s0, 0.27 * s0, D)); grp.add(box(3 * s0, 0.3 * s0, D, 0, -1.84 * s0)); }
      else { grp.add(box(3.2 * s0, 0.45 * s0, D, 0, -0.22 * s0)); grp.add(roll(-0.7 * s0, -0.75 * s0, 0.27 * s0, D)); grp.add(roll(0.7 * s0, -0.75 * s0, 0.27 * s0, D)); grp.add(box(3.2 * s0, 0.3 * s0, D, 0, -1.17 * s0)); }
      grp.position.set(nd.x, nd.y, 0);
      grp.rotation.z = (sp.angle || 0) * Math.PI / 180;
      root.add(grp);
    });

    // cargas (flechas que siguen a la deformada)
    const loadCol = new T.Color(css('--load') || '#dc3a2f');
    const loads = [];
    const all = [];
    model.nodalLoads.forEach(l => all.push(Math.hypot(l.Fx || 0, l.Fy || 0)));
    model.memberLoads.forEach(l => { if (l.kind === 'point') all.push(Math.abs(l.P)); });
    const Pmax = Math.max(0, ...all) || 1;
    const wmax = Math.max(0, ...model.memberLoads.filter(l => l.kind === 'dist').map(l => Math.max(Math.abs(l.w1), Math.abs(l.w2)))) || 1;
    const lenP = P => Math.max(0.05 * S, 0.16 * S * Math.abs(P) / Pmax);
    const addArrow = (dx, dy, len, where) => {
      const dir = new T.Vector3(dx, dy, 0).normalize();
      const ar = new T.ArrowHelper(dir, new T.Vector3(), len, loadCol, Math.min(0.35 * len, 0.045 * S), Math.min(0.2 * len, 0.025 * S));
      root.add(ar);
      loads.push(Object.assign({ ar, dir, len }, where));
    };
    model.nodalLoads.forEach(l => {
      const F = Math.hypot(l.Fx || 0, l.Fy || 0);
      if (F > 1e-12) addArrow(l.Fx || 0, l.Fy || 0, lenP(F), { node: l.node });
    });
    const byId = new Map(items.map(it => [it.mr.id, it]));
    model.memberLoads.forEach(l => {
      const it = byId.get(l.member);
      if (!it) return;
      const vec = ARM.solver.dirVec(l.dir, it.g.c, it.g.s);
      if (l.kind === 'point') { const sg = Math.sign(l.P) || 1; addArrow(vec[0] * sg, vec[1] * sg, lenP(l.P), { it, x: Math.min(Math.max(l.a, 0), it.g.L) }); }
      else if (l.kind === 'dist') {
        const a = Math.min(Math.max(l.a, 0), it.g.L), bb = Math.min(Math.max(l.b == null ? it.g.L : l.b, 0), it.g.L);
        const cnt = Math.max(2, Math.min(24, Math.round((bb - a) / (S / 22))));
        for (let q = 0; q <= cnt; q++) {
          const x = a + (bb - a) * q / cnt, w = l.w1 + (l.w2 - l.w1) * q / cnt;
          if (Math.abs(w) < 1e-12) continue;
          const sg = Math.sign(w);
          addArrow(vec[0] * sg, vec[1] * sg, Math.max(0.025 * S, 0.09 * S * Math.abs(w) / wmax), { it, x });
        }
      }
    });

    parts = { res, items, nodes, loads, piers, sup, rib, floor, grid, sun, S, s0, hF, gy0: gy, zr: 1.3 * s0, factor: null, box: null };
  }
  function grow(bb, x, y, r) {
    r = r || 0;
    bb.x0 = Math.min(bb.x0, x - r); bb.x1 = Math.max(bb.x1, x + r);
    bb.y0 = Math.min(bb.y0, y - r); bb.y1 = Math.max(bb.y1, y + r);
    return bb;
  }
  /** Agrega a bb lo que se mueve con la deformada (barras, nudos y cargas) para la exageración k. */
  function motionBox(k, bb) {
    const P = parts, res = P.res;
    for (const it of P.items) {
      const g = it.g;
      for (const p of it.mr.defl) grow(bb, g.a.x + g.c * p.x + k * (p.u * g.c - p.v * g.s), g.a.y + g.s * p.x + k * (p.u * g.s + p.v * g.c), 0.6 * it.h);
    }
    for (const o of P.nodes) { const d = res.disp.get(o.nd.id) || { dx: 0, dy: 0 }; grow(bb, o.nd.x + k * d.dx, o.nd.y + k * d.dy, o.r); }
    const gap = 0.7 * P.hF;
    for (const L of P.loads) {
      const [x, y] = loadAt(L, k);
      grow(bb, x - L.dir.x * gap, y - L.dir.y * gap);
      grow(bb, x - L.dir.x * (L.len + gap), y - L.dir.y * (L.len + gap));
    }
    return bb;
  }
  /** Con la escala actual: baja el piso si la deformada lo alcanzaría, alarga los pedestales y reencuadra la cámara. */
  function layout(k) {
    const P = parts, S = P.S, s0 = P.s0;
    // la animación va de 0 a k: todo lo que se mueve cabe entre la forma sin deformar y la deformada completa
    const core = motionBox(k, motionBox(0, { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }));
    let gy = Math.min(P.gy0, core.y0 - 0.6 * s0);
    if (P.rib) gy = Math.min(gy, P.rib.y0 - 0.3 * s0);
    const bb = Object.assign({}, core);
    [P.sup, P.rib].forEach(o => { if (o) { grow(bb, o.x0, o.y0); grow(bb, o.x1, o.y1); } });
    grow(bb, (bb.x0 + bb.x1) / 2, gy);
    bb.z = P.zr;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    const fs = Math.max(1, (bb.x1 - bb.x0 + 4 * S) / (10 * S));
    P.floor.position.set(cx, gy, 0); P.floor.scale.set(fs, fs, 1);
    P.grid.position.set(cx, gy + 0.0005 * S, 0); P.grid.scale.set(fs, 1, fs);
    for (const pd of P.piers) {
      const hh = pd.yb - gy;
      pd.mesh.visible = hh > 0.02 * s0;
      if (pd.mesh.visible) { pd.mesh.scale.y = hh; pd.mesh.position.y = gy + hh / 2; }
    }
    // la sombra cubre toda la figura
    const ext = Math.max(1.6 * S, 0.75 * Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) + 0.3 * S), sc = P.sun.shadow.camera;
    P.sun.target.position.set(cx, cy, 0);
    P.sun.position.set(cx + 0.7 * ext, cy + 1.9 * ext, 1.2 * ext);
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 0.01 * S; sc.far = 6 * ext;
    sc.updateProjectionMatrix();
    P.box = bb;
    frameView();
  }

  /** Posición deformada (exagerada k veces) de la barra en la abscisa x. */
  function posAt(it, x, k) {
    const d = it.mr.defl;
    let i = 1;
    while (i < d.length - 1 && d[i].x < x) i++;
    const p0 = d[i - 1], p1 = d[i], t = p1.x > p0.x ? Math.max(0, Math.min(1, (x - p0.x) / (p1.x - p0.x))) : 0;
    const u = p0.u + (p1.u - p0.u) * t, v = p0.v + (p1.v - p0.v) * t, g = it.g;
    return [g.a.x + g.c * x + k * (u * g.c - v * g.s), g.a.y + g.s * x + k * (u * g.s + v * g.c)];
  }
  /** Punto de aplicación (deformado) de una carga. */
  function loadAt(L, k) {
    if (L.node == null) return posAt(L.it, L.x, k);
    const nd = M.node(L.node), d = parts.res.disp.get(L.node) || { dx: 0, dy: 0 };
    return [nd.x + k * d.dx, nd.y + k * d.dy];
  }

  /** Actualiza las posiciones con la escala y el avance actuales. */
  function update() {
    if (!isOpen || !parts) return;
    const res = parts.res;
    const factor = res.maxDisp > 1e-15 ? 0.08 * parts.S / res.maxDisp * E.defScale : 0;
    const k = factor * (E.animT == null ? 1 : E.animT);
    // el piso y el encuadre dependen de la escala, no del avance: no se mueven durante la animación
    if (factor !== parts.factor) { parts.factor = factor; layout(factor); }
    for (const it of parts.items) {
      const { mr, g, geo, h, w, n } = it;
      const P = mr.defl.map(p => [g.a.x + g.c * p.x + k * (p.u * g.c - p.v * g.s), g.a.y + g.s * p.x + k * (p.u * g.s + p.v * g.c)]);
      const pos = geo.attributes.position.array, nor = geo.attributes.normal.array;
      const set = (arr, vi, x, y, z) => { arr[3 * vi] = x; arr[3 * vi + 1] = y; arr[3 * vi + 2] = z; };
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], c = P[Math.min(n - 1, i + 1)];
        let tx = c[0] - a[0], ty = c[1] - a[1];
        const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
        const nx = -ty, ny = tx; // normal en el plano
        const [px, py] = P[i], hh = h / 2, ww = w / 2;
        const C = [[px + nx * hh, py + ny * hh, ww], [px + nx * hh, py + ny * hh, -ww], [px - nx * hh, py - ny * hh, -ww], [px - nx * hh, py - ny * hh, ww]];
        const NS = [[nx, ny, 0], [0, 0, -1], [-nx, -ny, 0], [0, 0, 1]];
        for (let s = 0; s < 4; s++) {
          const c0 = C[s], c1 = C[(s + 1) % 4], vi = s * 2 * n + 2 * i;
          set(pos, vi, c0[0], c0[1], c0[2]); set(pos, vi + 1, c1[0], c1[1], c1[2]);
          set(nor, vi, NS[s][0], NS[s][1], NS[s][2]); set(nor, vi + 1, NS[s][0], NS[s][1], NS[s][2]);
        }
        if (i === 0 || i === n - 1) {
          const base = i === 0 ? 8 * n : 8 * n + 4, sg = i === 0 ? -1 : 1;
          for (let j = 0; j < 4; j++) { set(pos, base + j, C[j][0], C[j][1], C[j][2]); set(nor, base + j, sg * tx, sg * ty, 0); }
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
      geo.computeBoundingSphere();
    }
    for (const o of parts.nodes) {
      const d = res.disp.get(o.nd.id) || { dx: 0, dy: 0 };
      o.mesh.position.set(o.nd.x + k * d.dx, o.nd.y + k * d.dy, 0);
    }
    for (const L of parts.loads) {
      const [x, y] = loadAt(L, k);
      const gap = parts.hF * 0.7;
      // un poco delante de las barras, para que no queden ocultas dentro de una barra que coincide con la carga
      L.ar.position.set(x - L.dir.x * (L.len + gap), y - L.dir.y * (L.len + gap), parts.hF * 0.75);
    }
    requestRender();
  }

  /* ---------- cámara: girar, mover y acercar ---------- */
  function controls(cv) {
    const ptrs = new Map();
    let mode = null, last = null, pinch = 0;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); mode = 'pinch'; return; }
      mode = e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'rot';
      last = [e.clientX, e.clientY];
    });
    cv.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (mode === 'pinch' && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch > 0) cam.dist = Math.max(0.05, cam.dist * pinch / d);
        pinch = d; follow = null; requestRender(); return;
      }
      if (!last) return;
      const dx = e.clientX - last[0], dy = e.clientY - last[1];
      last = [e.clientX, e.clientY];
      if (dx || dy) follow = null;
      if (mode === 'rot') { cam.az -= dx * 0.008; cam.el = Math.max(-1.45, Math.min(1.45, cam.el + dy * 0.008)); }
      else if (mode === 'pan') {
        const s = cam.dist * 0.0014;
        const rx = Math.cos(cam.az), rz = -Math.sin(cam.az); // derecha de la cámara (horizontal)
        cam.tx -= dx * s * rx; cam.tz -= dx * s * rz; cam.ty += dy * s;
      }
      requestRender();
    });
    const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2 && mode === 'pinch') mode = null; if (!ptrs.size) { mode = null; last = null; } };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); follow = null; cam.dist = Math.max(0.05, cam.dist * Math.exp(e.deltaY * 0.0012)); requestRender(); }, { passive: false });
    cv.addEventListener('dblclick', () => resetView());
  }
  /** Vista inicial (en perspectiva) o de frente; la cámara vuelve a seguir el encuadre. */
  function resetView(isFront) {
    follow = isFront ? 'front' : 'home';
    frameView();
  }

  /* ---------- abrir y cerrar ---------- */
  async function open() {
    if (isOpen) return;
    isOpen = true;
    $('view3d').hidden = false;
    $('btn3d').classList.add('on');
    $('btn3d').textContent = 'Vista plana';
    document.body.classList.add('v3-on');
    if (!window.THREE) msg('Cargando la vista 3D…');
    try { T = await loadThree(); }
    catch (e) { msg('No se pudo cargar la vista 3D. La primera vez necesita conexión a internet.'); return; }
    if (!isOpen) return;
    msg('');
    if (!renderer) init3d();
    resize();
    build();
    follow = 'home';
    update();
  }
  function close() {
    if (isFull()) exitFull();
    isOpen = false;
    $('view3d').hidden = true;
    $('btn3d').classList.remove('on');
    $('btn3d').textContent = 'Vista 3D';
    document.body.classList.remove('v3-on');
  }
  /* ---------- pantalla completa ---------- */
  const stage = () => $('view3d').parentElement;
  const isFull = () => document.fullscreenElement === stage() || document.body.classList.contains('stage-max');
  function setFullBtn() {
    const b = $('v3Full'), on = isFull();
    b.textContent = on ? '✕ Salir de pantalla completa' : '⛶ Pantalla completa';
    b.classList.toggle('on', on);
  }
  function enterFull() {
    const el = stage();
    // si el navegador (o el visor de claude.ai) no permite pantalla completa, se amplía dentro de la ventana
    const fallback = () => { document.body.classList.add('stage-max'); setFullBtn(); };
    if (el.requestFullscreen) el.requestFullscreen().then(setFullBtn, fallback);
    else fallback();
  }
  function exitFull() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    document.body.classList.remove('stage-max');
    setFullBtn();
  }
  function toggleFull() { if (isFull()) exitFull(); else enterFull(); }

  function rebuild() {
    if (!isOpen || !T || !renderer) return;
    const keep = Object.assign({}, cam);
    build();
    update(); // recalcula el encuadre; si el usuario había movido la cámara, se conserva donde la dejó
    if (!follow) { Object.assign(cam, keep); requestRender(); }
  }

  function init() {
    $('v3Reset').addEventListener('click', () => resetView());
    $('v3Front').addEventListener('click', () => resetView(true));
    $('v3Close').addEventListener('click', close);
    $('v3Diag').addEventListener('change', e => { E.diag3d = e.target.value; rebuild(); });
    $('v3Full').addEventListener('click', toggleFull);
    document.addEventListener('fullscreenchange', setFullBtn);
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('stage-max')) exitFull(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ARM.view3d = { open, close, update, rebuild, isOpen: () => isOpen };
})(window.ARM = window.ARM || {});
