/* Armazón — modelo de datos, historial (deshacer/rehacer) y operaciones de edición.
   Unidades internas: kN, m. */
(function (ARM) {
  'use strict';

  const DEFAULT_MATERIAL = { E: 2e8, A: 0.01, I: 4e-4 }; // 200 GPa, 100 cm², 40 000 cm⁴

  function emptyModel() {
    return {
      app: 'armazon', version: 1,
      units: 'SI', labels: 'letters', grid: 0.5,
      material: Object.assign({}, DEFAULT_MATERIAL),
      nextId: 1,
      nodes: [], members: [], supports: [], nodalLoads: [], memberLoads: [], sections: [],
      view: { showLengths: true, showMemberLabels: false },
    };
  }

  const M = {
    model: emptyModel(),
    undoStack: [], redoStack: [],
    emptyModel,
    DEFAULT_MATERIAL,
  };

  /* ---------- historial ---------- */
  M.snapshot = () => JSON.stringify(M.model);
  M.commit = () => {
    M.undoStack.push(M.snapshot());
    if (M.undoStack.length > 200) M.undoStack.shift();
    M.redoStack.length = 0;
  };
  M.undo = () => {
    if (!M.undoStack.length) return false;
    M.redoStack.push(M.snapshot());
    M.model = JSON.parse(M.undoStack.pop());
    return true;
  };
  M.redo = () => {
    if (!M.redoStack.length) return false;
    M.undoStack.push(M.snapshot());
    M.model = JSON.parse(M.redoStack.pop());
    return true;
  };

  /** Carga un modelo (de archivo, ejemplo o almacenamiento) completando valores por defecto. */
  M.normalize = (obj) => {
    const base = emptyModel();
    const m = Object.assign(base, obj || {});
    m.material = Object.assign({}, DEFAULT_MATERIAL, (obj && obj.material) || {});
    m.view = Object.assign({}, emptyModel().view, (obj && obj.view) || {});
    ['nodes', 'members', 'supports', 'nodalLoads', 'memberLoads', 'sections'].forEach(k => { if (!Array.isArray(m[k])) m[k] = []; });
    const seenNames = new Set();
    m.nodes.forEach(n => {   // nombres editados: válidos y sin repetir
      if (n.name == null) return;
      const t = M.cleanNodeName(n.name);
      if (!t || seenNames.has(t)) delete n.name; else { n.name = t; seenNames.add(t); }
    });
    m.members.forEach(b => {
      if (!Array.isArray(b.rel)) b.rel = [false, false];
      if (!b.type) b.type = 'frame';
      if (b.sec != null && !m.sections.some(s => s.id === b.sec)) delete b.sec;
    });
    let maxId = 0;
    ['nodes', 'members', 'supports', 'nodalLoads', 'memberLoads', 'sections'].forEach(k => m[k].forEach(o => { if (o.id > maxId) maxId = o.id; }));
    m.nextId = Math.max(m.nextId || 1, maxId + 1);
    return m;
  };
  M.setModel = (obj, keepHistory) => {
    if (keepHistory) M.commit();
    M.model = M.normalize(obj);
    if (!keepHistory) { M.undoStack.length = 0; M.redoStack.length = 0; }
  };

  /* ---------- consultas ---------- */
  M.newId = () => M.model.nextId++;
  M.node = id => M.model.nodes.find(n => n.id === id);
  M.member = id => M.model.members.find(b => b.id === id);
  M.support = nodeId => M.model.supports.find(s => s.node === nodeId);
  M.membersAt = nodeId => M.model.members.filter(b => b.n1 === nodeId || b.n2 === nodeId);
  M.length = b => { const a = M.node(b.n1), c = M.node(b.n2); return Math.hypot(c.x - a.x, c.y - a.y); };

  function letters(i) {
    let s = '';
    i += 1;
    while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  const defLabel = i => (M.model.labels === 'numbers' ? String(i + 1) : letters(i));
  /** Nombres de todos los nodos: el editado (n.name) o el predeterminado según su orden
      (A, B, C… o 1, 2, 3…), saltando los que ya usa otro nodo. */
  function labelMap() {
    const nodes = M.model.nodes, used = new Set(nodes.filter(n => n.name).map(n => n.name)), map = new Map();
    nodes.forEach((n, i) => {
      if (n.name) { map.set(n.id, n.name); return; }
      let k = i, t = defLabel(k);
      while (used.has(t)) t = defLabel(++k);
      used.add(t); map.set(n.id, t);
    });
    return map;
  }
  M.nodeLabel = id => {
    const nodes = M.model.nodes, i = nodes.findIndex(n => n.id === id);
    if (i < 0) return '?';
    if (!nodes.some(n => n.name)) return defLabel(i);
    return labelMap().get(id);
  };
  M.hasNodeNames = () => M.model.nodes.some(n => n.name);
  /** Nombre válido: hasta 6 letras o números (se admite la prima ′, p. ej. B′). */
  M.cleanNodeName = s => {
    const t = String(s == null ? '' : s).trim().replace(/['’`´]/g, '′');
    return /^[A-Za-z0-9ÑñÁÉÍÓÚÜáéíóúü′]{1,6}$/.test(t) ? t : null;
  };
  /** Orden natural de nombres: A … Z, AA …; 1, 2, … 10; B1, B2, … B10. */
  const byName = (a, b) => (/^[A-Za-z]+$/.test(a) && /^[A-Za-z]+$/.test(b) && a.length !== b.length
    ? a.length - b.length : a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0));
  /** Cambia el nombre de un nodo. Si otro nodo ya lo tiene, intercambian los nombres.
      Los demás nombres quedan fijos y los nodos se ordenan por nombre, así el orden de
      las incógnitas, las matrices y las tablas de la solución sigue los nombres nuevos. */
  M.renameNode = (id, name) => {
    const n = M.node(id);
    if (!n) return null;
    const map = labelMap(), old = map.get(id);
    if (name === old) return { old, swapped: null };
    M.model.nodes.forEach(o => { o.name = map.get(o.id); });
    const other = M.model.nodes.find(o => o.id !== id && o.name === name);
    if (other) other.name = old;
    n.name = name;
    M.model.nodes.sort((a, b) => byName(a.name, b.name));
    return { old, swapped: other ? other.id : null };
  };
  /** Vuelve a los nombres predeterminados (según el orden actual de los nodos). */
  M.resetNodeNames = () => { M.model.nodes.forEach(n => { delete n.name; }); };
  M.memberLabel = id => {
    const i = M.model.members.findIndex(b => b.id === id);
    if (i < 0) return '?';
    const b = M.model.members[i];
    return M.model.labels === 'numbers' ? String(i + 1) : M.nodeLabel(b.n1) + M.nodeLabel(b.n2);
  };

  /** Nodo en coordenadas (x, y) con tolerancia en metros. */
  M.nodeAt = (x, y, tol = 1e-6) => M.model.nodes.find(n => Math.abs(n.x - x) <= tol && Math.abs(n.y - y) <= tol);

  /** Barra que contiene el punto (x, y) en su interior → {member, d}. */
  M.memberThrough = (x, y, tol = 1e-6) => {
    for (const b of M.model.members) {
      const a = M.node(b.n1), c = M.node(b.n2);
      const dx = c.x - a.x, dy = c.y - a.y, L = Math.hypot(dx, dy);
      if (L < 1e-12) continue;
      const t = ((x - a.x) * dx + (y - a.y) * dy) / (L * L);
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      const px = a.x + t * dx, py = a.y + t * dy;
      if (Math.hypot(px - x, py - y) <= tol) return { member: b, d: t * L };
    }
    return null;
  };

  /* ---------- edición ---------- */
  M.addNode = (x, y) => {
    const ex = M.nodeAt(x, y);
    if (ex) return ex.id;
    const id = M.newId();
    M.model.nodes.push({ id, x, y });
    return id;
  };

  /** Devuelve el id de un nodo en (x, y): existente, partiendo una barra o nuevo. */
  M.resolveNode = (x, y) => {
    const ex = M.nodeAt(x, y, 1e-7);
    if (ex) return ex.id;
    const th = M.memberThrough(x, y, 1e-7);
    if (th) return M.splitMember(th.member.id, th.d);
    return M.addNode(x, y);
  };

  M.addMember = (n1, n2, type = 'frame') => {
    if (n1 === n2) return null;
    if (M.model.members.some(b => (b.n1 === n1 && b.n2 === n2) || (b.n1 === n2 && b.n2 === n1))) return null;
    const id = M.newId();
    M.model.members.push({ id, n1, n2, type, rel: [false, false] });
    return id;
  };

  M.deleteMember = (id) => {
    M.model.members = M.model.members.filter(b => b.id !== id);
    M.model.memberLoads = M.model.memberLoads.filter(l => l.member !== id);
  };

  M.deleteNode = (id) => {
    M.membersAt(id).forEach(b => M.deleteMember(b.id));
    M.model.nodes = M.model.nodes.filter(n => n.id !== id);
    M.model.supports = M.model.supports.filter(s => s.node !== id);
    M.model.nodalLoads = M.model.nodalLoads.filter(l => l.node !== id);
  };

  /** Une el nodo `rem` en `keep` (al soltar un nodo sobre otro). */
  M.mergeNodes = (keep, rem) => {
    if (keep === rem) return;
    M.model.members.forEach(b => { if (b.n1 === rem) b.n1 = keep; if (b.n2 === rem) b.n2 = keep; });
    // quitar barras de longitud cero y duplicadas
    const seen = new Set();
    M.model.members.slice().forEach(b => {
      const key = Math.min(b.n1, b.n2) + '-' + Math.max(b.n1, b.n2);
      if (b.n1 === b.n2 || seen.has(key)) M.deleteMember(b.id); else seen.add(key);
    });
    M.model.nodalLoads.forEach(l => { if (l.node === rem) l.node = keep; });
    if (!M.support(keep)) M.model.supports.forEach(s => { if (s.node === rem) s.node = keep; });
    M.model.supports = M.model.supports.filter(s => s.node !== rem);
    M.model.nodes = M.model.nodes.filter(n => n.id !== rem);
  };

  /** Conecta la barra a los nodos existentes que quedan sobre ella (la parte en tramos). */
  M.splitAtNodes = (id) => {
    let guard = 0;
    let cur = id;
    while (guard++ < 200) {
      const b = M.member(cur);
      if (!b) return;
      const a = M.node(b.n1), c = M.node(b.n2);
      const L = Math.hypot(c.x - a.x, c.y - a.y);
      let best = null;
      for (const n of M.model.nodes) {
        if (n.id === b.n1 || n.id === b.n2) continue;
        const t = ((n.x - a.x) * (c.x - a.x) + (n.y - a.y) * (c.y - a.y)) / (L * L);
        if (t <= 1e-9 || t >= 1 - 1e-9) continue;
        const px = a.x + t * (c.x - a.x), py = a.y + t * (c.y - a.y);
        if (Math.hypot(px - n.x, py - n.y) > 1e-7 * Math.max(1, L)) continue;
        if (!best || t < best.t) best = { t, n };
      }
      if (!best) return;
      const second = M.splitMember(cur, best.t * L, best.n.id);
      if (second == null) return;
      cur = M.model.members[M.model.members.indexOf(M.member(cur)) + 1].id;
    }
  };

  /** Parte la barra a la distancia d del nodo inicial; reparte sus cargas.
      Usa el nodo `useNode` si se indica; si no, crea uno. Devuelve el id del nodo intermedio. */
  M.splitMember = (id, d, useNode) => {
    const b = M.member(id);
    const L = M.length(b);
    if (d <= 1e-9 || d >= L - 1e-9) return null;
    const a = M.node(b.n1), c = M.node(b.n2), t = d / L;
    let nid = useNode;
    if (nid == null) {
      nid = M.newId();
      M.model.nodes.push({ id: nid, x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t });
    }
    const b2 = JSON.parse(JSON.stringify(b));
    b2.id = M.newId(); b2.n1 = nid; b2.rel = [false, b.rel[1]];
    b.n2 = nid; b.rel = [b.rel[0], false];
    const idx = M.model.members.indexOf(b);
    M.model.members.splice(idx + 1, 0, b2);
    M.model.memberLoads.slice().forEach(l => {
      if (l.member !== id) return;
      if (l.kind === 'point' || l.kind === 'moment') {
        if (l.a > d + 1e-12) { l.member = b2.id; l.a -= d; }
      } else {
        const la = l.a, lb = l.b;
        if (lb <= d + 1e-12) return;
        if (la >= d - 1e-12) { l.member = b2.id; l.a = Math.max(0, la - d); l.b = lb - d; return; }
        const wd = l.w1 + (l.w2 - l.w1) * (d - la) / (lb - la);
        M.model.memberLoads.push({ id: M.newId(), member: b2.id, kind: 'dist', dir: l.dir, w1: wd, w2: l.w2, a: 0, b: lb - d });
        l.b = d; l.w2 = wd;
      }
    });
    return nid;
  };

  M.setSupport = (nodeId, type, angle) => {
    M.model.supports = M.model.supports.filter(s => s.node !== nodeId);
    if (type && type !== 'none') M.model.supports.push({ id: M.newId(), node: nodeId, type, angle: angle || 0 });
  };

  /** Ángulo por defecto del apoyo: el terreno queda detrás de la barra. */
  M.defaultSupportAngle = (nodeId, type) => {
    if (type !== 'fixed') return 0;
    const bs = M.membersAt(nodeId);
    if (!bs.length) return 0;
    const b = bs[0], n = M.node(nodeId), o = M.node(b.n1 === nodeId ? b.n2 : b.n1);
    const L = Math.hypot(o.x - n.x, o.y - n.y) || 1;
    const dx = (o.x - n.x) / L, dy = (o.y - n.y) / L;
    return Math.round(Math.atan2(-dx, dy) * 180 / Math.PI);
  };

  /** ¿Todas las barras rígidas del nodo están articuladas en él? */
  M.isHingeNode = (nodeId) => {
    const ends = [];
    M.membersAt(nodeId).forEach(b => { if (b.type !== 'truss') ends.push(b.n1 === nodeId ? b.rel[0] : b.rel[1]); });
    return ends.length > 0 && ends.every(Boolean);
  };
  M.toggleHinge = (nodeId) => {
    const on = !M.isHingeNode(nodeId);
    M.membersAt(nodeId).forEach(b => {
      if (b.type === 'truss') return;
      if (b.n1 === nodeId) b.rel[0] = on;
      if (b.n2 === nodeId) b.rel[1] = on;
    });
  };

  M.addNodalLoad = (nodeId, Fx, Fy, Mz) => {
    const id = M.newId();
    M.model.nodalLoads.push({ id, node: nodeId, Fx: Fx || 0, Fy: Fy || 0, M: Mz || 0 });
    return id;
  };
  M.addMemberLoad = (load) => {
    const id = M.newId();
    M.model.memberLoads.push(Object.assign({ id }, load));
    return id;
  };
  M.removeLoad = (id) => {
    M.model.nodalLoads = M.model.nodalLoads.filter(l => l.id !== id);
    M.model.memberLoads = M.model.memberLoads.filter(l => l.id !== id);
  };
  /** Ajusta las posiciones de las cargas de barra a la longitud actual de cada barra. */
  M.clampLoads = () => {
    M.model.memberLoads = M.model.memberLoads.filter(l => {
      const b = M.member(l.member);
      if (!b) return false;
      const L = M.length(b);
      if (l.kind === 'dist') {
        l.a = Math.min(Math.max(l.a, 0), L);
        l.b = Math.min(Math.max(l.b == null ? L : l.b, 0), L);
        return l.b - l.a > 1e-9;
      }
      l.a = Math.min(Math.max(l.a, 0), L);
      return true;
    });
  };
  M.findLoad = id => M.model.nodalLoads.find(l => l.id === id) || M.model.memberLoads.find(l => l.id === id);

  /** Barras rígidas que, en una estructura con barras de armadura, solo pueden trabajar a fuerza axial:
      sin cargas propias y con ambos extremos sin transmisión de momento (rótula, o nudo sin otra barra
      rígida unida, sin apoyo que impida el giro y sin momento aplicado). */
  M.twoForceFrames = (model) => {
    model = model || M.model;
    if (!model.members.some(b => b.type === 'truss')) return [];
    const SUP = ARM.solver.SUPPORTS;
    const freeEnd = (b, k) => {
      if (b.rel[k]) return true;
      const nid = k ? b.n2 : b.n1;
      const sp = model.supports.find(s => s.node === nid);
      if (sp && SUP[sp.type] && SUP[sp.type].z) return false;
      if (model.nodalLoads.some(l => l.node === nid && Math.abs(l.M || 0) > 1e-12)) return false;
      return !model.members.some(o => o !== b && o.type !== 'truss' && ((o.n1 === nid && !o.rel[0]) || (o.n2 === nid && !o.rel[1])));
    };
    return model.members.filter(b => b.type !== 'truss' && !model.memberLoads.some(l => l.member === b.id) && freeEnd(b, 0) && freeEnd(b, 1));
  };
  /* ---------- secciones: grupos de barras con las mismas propiedades (E, A, I) ----------
     Cada sección guarda E, A, I en SI (sin valor = material por defecto). Las barras con b.sec reciben
     esos valores en b.E, b.A, b.I, así el cálculo no necesita saber de secciones. */
  M.section = id => (M.model.sections || []).find(s => s.id === id);
  M.sectionOf = b => (b && b.sec != null ? M.section(b.sec) || null : null);
  M.applySections = () => {
    const secs = M.model.sections || [];
    M.model.members.forEach(b => {
      if (b.sec == null) return;
      const s = secs.find(q => q.id === b.sec);
      if (!s) { delete b.sec; return; }
      ['E', 'A', 'I'].forEach(k => { if (s[k] > 0) b[k] = s[k]; else delete b[k]; });
    });
  };
  M.addSection = (props, ids) => {
    if (!M.model.sections) M.model.sections = [];
    const used = new Set(M.model.sections.map(s => s.name));
    let k = M.model.sections.length + 1;
    while (used.has('S' + k)) k++;
    const s = { id: M.newId(), name: 'S' + k };
    ['E', 'A', 'I'].forEach(q => { if (props && props[q] > 0) s[q] = props[q]; });
    M.model.sections.push(s);
    (ids || []).forEach(mid => { const b = M.member(mid); if (b) b.sec = s.id; });
    M.applySections();
    return s.id;
  };
  M.deleteSection = (id) => {
    M.model.sections = (M.model.sections || []).filter(s => s.id !== id);
    M.model.members.forEach(b => { if (b.sec === id) delete b.sec; });
  };

  /* ---------- tramo continuo de varias barras (para cargas que abarcan varias barras) ---------- */
  /** Ordena barras que forman un camino simple (sin ramas). Devuelve {start, end, L, segs: [{b, rev, s0, L}]}
      con las distancias medidas desde el nodo inicial (el de más a la izquierda, o el más alto), o null. */
  M.chainOf = (ids) => {
    const mems = ids.map(id => M.member(id)).filter(Boolean);
    if (!mems.length) return null;
    const deg = new Map();
    mems.forEach(b => [b.n1, b.n2].forEach(n => deg.set(n, (deg.get(n) || 0) + 1)));
    if ([...deg.values()].some(v => v > 2)) return null;
    const ends = [...deg.keys()].filter(n => deg.get(n) === 1);
    if (ends.length !== 2) return null;
    ends.sort((p, q) => { const a = M.node(p), c = M.node(q); return Math.abs(a.x - c.x) > 1e-9 ? a.x - c.x : c.y - a.y; });
    const segs = [], left = new Set(mems);
    let cur = ends[0], s = 0;
    while (left.size) {
      const b = [...left].find(m => m.n1 === cur || m.n2 === cur);
      if (!b) return null; // barras sueltas: no forman un solo tramo
      left.delete(b);
      const rev = b.n2 === cur, L = M.length(b);
      segs.push({ b, rev, s0: s, L });
      s += L; cur = rev ? b.n1 : b.n2;
    }
    return { start: ends[0], end: cur, L: s, segs };
  };
  /** Reparte una carga distribuida lineal del tramo (a..b desde el inicio, w1→w2) en cargas por barra. */
  M.addChainDistLoad = (ch, a, b, w1, w2, dir) => {
    const wAt = x => w1 + (w2 - w1) * (x - a) / (b - a);
    let n = 0;
    ch.segs.forEach(sg => {
      const lo = Math.max(a, sg.s0), hi = Math.min(b, sg.s0 + sg.L);
      if (hi - lo < 1e-9) return;
      const sgn = dir === 'perp' && sg.rev ? -1 : 1; // ⊥ se define al recorrer la barra de n1 a n2
      const ld = sg.rev
        ? { a: sg.s0 + sg.L - hi, b: sg.s0 + sg.L - lo, w1: sgn * wAt(hi), w2: sgn * wAt(lo) }
        : { a: lo - sg.s0, b: hi - sg.s0, w1: sgn * wAt(lo), w2: sgn * wAt(hi) };
      if (Math.abs(ld.w1) < 1e-12 && Math.abs(ld.w2) < 1e-12) return;
      M.addMemberLoad(Object.assign({ member: sg.b.id, kind: 'dist', dir }, ld));
      n++;
    });
    return n;
  };

  M.toTruss = (ids) => {
    ids.forEach(id => { const b = M.member(id); if (!b) return; b.type = 'truss'; b.rel = [false, false]; delete b.I; });
  };

  ARM.M = M;
})(window.ARM = window.ARM || {});
