/* Armazón — interacción con el lienzo: herramientas, ajuste a grilla, arrastre y zoom. */
(function (ARM) {
  'use strict';
  const M = ARM.M, R = ARM.render, U = ARM.units;

  const E = {
    tool: 'select', supportType: 'pin', mloadKind: 'point',
    pending: null, cursor: null, hover: null, sel: null, drag: null, probe: null,
    diagram: 'none', showReactions: true, tensionSide: false, diagScale: 1, defScale: 1,
    spaceDown: false, resultMember: null,
  };

  const TOOLS = {
    select: { key: 'v', name: 'Seleccionar', hint: 'Clic para seleccionar; Ctrl+clic agrega o quita barras de la selección. Arrastra un nodo para moverlo; arrastra el fondo para desplazar la vista. Rueda: zoom.' },
    member: { key: 'b', name: 'Barra', hint: 'Barra rígida (viga o pórtico): clic en dos puntos y sigue encadenando. Esc o clic derecho para terminar.' },
    truss: { key: 't', name: 'Armadura', hint: 'Barra de armadura (biarticulada, solo fuerza axial): clic en dos puntos. Esc para terminar.' },
    support: { key: 'a', name: 'Apoyo', hint: 'Elige el tipo de apoyo y haz clic en un nodo. Clic otra vez con el mismo tipo para quitarlo.' },
    hinge: { key: 'r', name: 'Rótula', hint: 'Clic en un nodo para articular las barras que llegan a él, o para quitar la rótula.' },
    nload: { key: 'n', name: 'Carga nodal', hint: 'Clic en un nodo para aplicarle una fuerza o un momento.' },
    mload: { key: 'c', name: 'Carga en barra', hint: 'Elige el tipo de carga y haz clic en una barra.' },
    del: { key: 'x', name: 'Borrar', hint: 'Clic en un nodo o en una barra para borrarlo.' },
  };

  let svg, app;
  const clean = v => Math.round(v * 1e9) / 1e9;

  function local(e) {
    const r = svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /* ---------- detección ---------- */
  function hitNode(sx, sy, r = 10, except) {
    let best = null, bd = r;
    for (const n of M.model.nodes) {
      if (n.id === except) continue;
      const [x, y] = R.toS(n.x, n.y), d = Math.hypot(x - sx, y - sy);
      if (d <= bd) { bd = d; best = n.id; }
    }
    return best;
  }
  /** Cota (línea de dimensión) bajo el puntero, con sus datos de pantalla. */
  function hitDim(sx, sy, r = 7) {
    if (!M.model.view.showLengths) return null;
    let best = null, bd = r;
    for (const d of E.dims || []) {
      const vx = d.bx - d.ax, vy = d.by - d.ay, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((sx - d.ax) * vx + (sy - d.ay) * vy) / L2));
      const dist = Math.hypot(sx - (d.ax + vx * t), sy - (d.ay + vy * t));
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  function hitMember(sx, sy, r = 7) {
    let best = null, bd = r;
    for (const b of M.model.members) {
      const a = M.node(b.n1), c = M.node(b.n2);
      const [x1, y1] = R.toS(a.x, a.y), [x2, y2] = R.toS(c.x, c.y);
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((sx - x1) * dx + (sy - y1) * dy) / L2));
      const d = Math.hypot(x1 + t * dx - sx, y1 + t * dy - sy);
      if (d <= bd) { bd = d; best = { id: b.id, t }; }
    }
    return best;
  }

  /** Punto de ajuste: nodo existente, punto sobre una barra o punto de la grilla. */
  function snap(sx, sy) {
    const nid = hitNode(sx, sy, 11);
    if (nid) { const n = M.node(nid); return { x: n.x, y: n.y, nodeId: nid }; }
    const g = M.model.grid > 0 ? M.model.grid : 0.5;
    const [wx, wy] = R.toW(sx, sy);
    const gx = clean(Math.round(wx / g) * g), gy = clean(Math.round(wy / g) * g);
    const hm = hitMember(sx, sy, 7);
    if (hm) {
      const b = M.member(hm.id), L = M.length(b), a = M.node(b.n1), c = M.node(b.n2);
      const th = M.memberThrough(gx, gy, 1e-6 * Math.max(1, L));
      if (th && th.member.id === b.id) return { x: gx, y: gy, mid: b.id };
      let d = Math.round(hm.t * L / g) * g;
      if (d <= 1e-9 || d >= L - 1e-9) d = hm.t * L;
      if (d > 1e-9 && d < L - 1e-9) return { x: clean(a.x + (c.x - a.x) * d / L), y: clean(a.y + (c.y - a.y) * d / L), mid: b.id };
    }
    return { x: gx, y: gy };
  }

  /* ---------- acciones ---------- */
  function memberClick(sp) {
    if (!E.pending) { E.pending = sp; app.redraw(); return; }
    if (Math.hypot(sp.x - E.pending.x, sp.y - E.pending.y) < 1e-9) return;
    const ex1 = M.nodeAt(E.pending.x, E.pending.y, 1e-7), ex2 = M.nodeAt(sp.x, sp.y, 1e-7);
    if (ex1 && ex2 && M.model.members.some(b => (b.n1 === ex1.id && b.n2 === ex2.id) || (b.n1 === ex2.id && b.n2 === ex1.id))) {
      app.toast('Ya existe una barra entre esos nodos.');
      E.pending = { x: sp.x, y: sp.y };
      return;
    }
    M.commit();
    const n1 = M.resolveNode(E.pending.x, E.pending.y);
    const n2 = M.resolveNode(sp.x, sp.y);
    const id = M.addMember(n1, n2, E.tool === 'truss' ? 'truss' : 'frame');
    if (id != null) M.splitAtNodes(id);
    const n = M.node(n2);
    E.pending = { x: n.x, y: n.y, nodeId: n2 };
    app.changed();
  }

  function applySupport(nid) {
    const cur = M.support(nid);
    M.commit();
    if (cur && cur.type === E.supportType) M.setSupport(nid, null);
    else M.setSupport(nid, E.supportType, M.defaultSupportAngle(nid, E.supportType));
    app.changed();
  }

  function clearSelIfGone() {
    if (!E.sel) return;
    if (E.sel.kind === 'members') { E.sel.ids = E.sel.ids.filter(id => M.member(id)); return; }
    const ok = E.sel.kind === 'node' ? M.node(E.sel.id) : M.member(E.sel.id);
    if (!ok) E.sel = null;
  }

  function deleteSelection() {
    if (!E.sel) return;
    if (E.sel.kind === 'members' && !E.sel.ids.length) return;
    M.commit();
    if (E.sel.kind === 'node') M.deleteNode(E.sel.id);
    else if (E.sel.kind === 'members') E.sel.ids.forEach(id => { if (M.member(id)) M.deleteMember(id); });
    else M.deleteMember(E.sel.id);
    E.sel = null;
    app.changed();
  }

  /** Ctrl/Shift + clic en una barra: la agrega o la quita de la selección múltiple. */
  function toggleMemberSel(id) {
    let ids = E.sel && E.sel.kind === 'members' ? E.sel.ids.slice() : E.sel && E.sel.kind === 'member' ? [E.sel.id] : [];
    const i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    E.sel = ids.length ? { kind: 'members', ids } : null;
  }

  function setTool(id) {
    E.tool = id; E.pending = null; E.cursor = null; E.hover = null;
    app.toolChanged();
  }

  /* ---------- sonda de valores sobre los diagramas ---------- */
  function updateProbe(sx, sy, cx, cy) {
    const res = app.result();
    const tip = document.getElementById('tooltip');
    if (E.diagram === 'none' || !res || !res.ok || E.drag) { E.probe = null; tip.hidden = true; return; }
    const hm = hitMember(sx, sy, 14);
    if (!hm) { E.probe = null; tip.hidden = true; return; }
    const mr = res.members.find(m => m.id === hm.id);
    if (!mr) { E.probe = null; tip.hidden = true; return; }
    const x = hm.t * mr.L;
    E.probe = { mid: hm.id, x };
    const f = ARM.solver.internalAt(mr, x);
    // desplazamiento global interpolado
    const k = Math.min(mr.defl.length - 2, Math.floor(x / mr.L * (mr.defl.length - 1)));
    const p0 = mr.defl[k], p1 = mr.defl[k + 1], w = (x - p0.x) / ((p1.x - p0.x) || 1);
    const u = p0.u + (p1.u - p0.u) * w, v = p0.v + (p1.v - p0.v) * w;
    const dx = u * mr.c - v * mr.s, dy = u * mr.s + v * mr.c;
    tip.innerHTML =
      `<b>Barra ${M.memberLabel(hm.id)}</b> · x = ${U.show('length', x, 3)}` +
      `<div><span class="k kN">N</span>${U.show('force', f.N, 3)}</div>` +
      `<div><span class="k kV">V</span>${U.show('force', f.V, 3)}</div>` +
      `<div><span class="k kM">M</span>${U.show('moment', f.M, 3)}</div>` +
      `<div><span class="k kD">δx</span>${U.show('disp', dx, 4)}</div>` +
      `<div><span class="k kD">δy</span>${U.show('disp', dy, 4)}</div>`;
    tip.hidden = false;
    const host = svg.getBoundingClientRect();
    let left = sx + 16, top = sy + 16;
    if (left + 190 > host.width) left = sx - 200;
    if (top + 140 > host.height) top = sy - 150;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }

  /* ---------- eventos ---------- */
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    svg.setPointerCapture(e.pointerId);
    const [sx, sy] = local(e);
    if (e.button === 2 && E.pending) { E.pending = null; app.redraw(); return; }
    if (e.button === 1 || e.button === 2 || (e.button === 0 && E.spaceDown)) {
      E.drag = { type: 'pan', sx, sy, ox: R.V.ox, oy: R.V.oy, moved: false };
      return;
    }
    if (e.button !== 0) return;
    switch (E.tool) {
      case 'select': {
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          const hmm = hitMember(sx, sy);
          if (hmm && !hitNode(sx, sy)) { toggleMemberSel(hmm.id); app.selectionChanged(); E.drag = { type: 'pan', sx, sy, ox: R.V.ox, oy: R.V.oy, moved: false }; return; }
        }
        const nid = hitNode(sx, sy);
        const hd = !nid && hitDim(sx, sy);
        if (hd) { E.drag = { type: 'dim', id: hd.id, rec: hd, sx, sy, moved: false }; E.dragDim = hd.id; app.redraw(); return; }
        if (nid) {
          E.sel = { kind: 'node', id: nid };
          E.drag = { type: 'node', id: nid, sx, sy, moved: false };
          app.selectionChanged();
          return;
        }
        const hm = hitMember(sx, sy);
        if (hm) { E.sel = { kind: 'member', id: hm.id }; app.selectionChanged(); }
        E.drag = { type: 'pan', sx, sy, ox: R.V.ox, oy: R.V.oy, moved: false, clearSel: !hm };
        return;
      }
      case 'member': case 'truss': memberClick(snap(sx, sy)); return;
      case 'support': { const nid = hitNode(sx, sy); if (nid) applySupport(nid); return; }
      case 'hinge': {
        const nid = hitNode(sx, sy);
        if (!nid) return;
        if (!M.membersAt(nid).some(b => b.type !== 'truss')) { app.toast('Las barras de armadura ya están articuladas en sus nodos.'); return; }
        M.commit(); M.toggleHinge(nid); app.changed();
        return;
      }
      case 'nload': { const nid = hitNode(sx, sy); if (nid) ARM.panels.openNodalLoad(nid); return; }
      case 'mload': {
        const hm = hitMember(sx, sy, 10);
        if (!hm) return;
        // con varias barras seleccionadas que forman un tramo, la carga distribuida abarca todo el tramo
        const ms = E.sel && E.sel.kind === 'members' ? E.sel.ids : null;
        if (E.mloadKind === 'dist' && ms && ms.length > 1 && ms.indexOf(hm.id) >= 0 && M.chainOf(ms)) { ARM.panels.openChainLoad(ms); return; }
        ARM.panels.openMemberLoad(hm.id, null, E.mloadKind, hm.t * M.length(M.member(hm.id)));
        return;
      }
      case 'del': {
        const nid = hitNode(sx, sy);
        if (nid) { M.commit(); M.deleteNode(nid); clearSelIfGone(); app.changed(); return; }
        const hm = hitMember(sx, sy);
        if (hm) { M.commit(); M.deleteMember(hm.id); clearSelIfGone(); app.changed(); }
        return;
      }
    }
  }

  function onMove(e) {
    const [sx, sy] = local(e);
    const [wx, wy] = R.toW(sx, sy);
    app.setCoords(wx, wy);
    const d = E.drag;
    if (d) {
      if (d.type === 'pan') {
        if (Math.hypot(sx - d.sx, sy - d.sy) > 3) d.moved = true;
        if (d.moved) { R.V.ox = d.ox + sx - d.sx; R.V.oy = d.oy + sy - d.sy; app.redraw(); }
        return;
      }
      if (d.type === 'dim') {
        if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 3) return;
        const b = M.member(d.id);
        if (!b) return;
        if (!d.moved) { M.commit(); d.moved = true; }
        let o = (sx - d.rec.mx) * d.rec.nx + (sy - d.rec.my) * d.rec.ny;
        if (Math.abs(o) < 16) o = 16 * (Math.sign(o) || 1);
        b.dim = Math.round(Math.max(-300, Math.min(300, o)));
        app.redraw();
        return;
      }
      if (d.type === 'node') {
        if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 4) return;
        if (!d.moved) { M.commit(); d.moved = true; }
        const n = M.node(d.id);
        const other = hitNode(sx, sy, 10, d.id);
        let p;
        if (other) { const o = M.node(other); p = { x: o.x, y: o.y }; d.mergeInto = other; }
        else {
          const g = M.model.grid > 0 ? M.model.grid : 0.5;
          p = { x: clean(Math.round(wx / g) * g), y: clean(Math.round(wy / g) * g) };
          d.mergeInto = null;
        }
        if (n.x !== p.x || n.y !== p.y) { n.x = p.x; n.y = p.y; app.changed(true); }
        return;
      }
    }
    let hover = null;
    const nid = hitNode(sx, sy);
    if (nid) hover = { kind: 'node', id: nid };
    else { const hm = hitMember(sx, sy); if (hm) hover = { kind: 'member', id: hm.id }; }
    if (['support', 'hinge', 'nload'].includes(E.tool) && hover && hover.kind !== 'node') hover = null;
    if (E.tool === 'mload') { const hm = hitMember(sx, sy, 10); hover = hm ? { kind: 'member', id: hm.id } : null; }
    if (E.tool === 'member' || E.tool === 'truss') { hover = null; E.cursor = snap(sx, sy); } else E.cursor = null;
    E.hover = hover;
    updateProbe(sx, sy);
    const overDim = E.tool === 'select' && !(hover && hover.kind === 'node') && hitDim(sx, sy);
    svg.style.cursor = overDim ? 'grab' : E.tool === 'select' ? (hover && hover.kind === 'node' ? 'move' : 'default') : (E.tool === 'member' || E.tool === 'truss') ? 'crosshair' : hover ? 'pointer' : 'default';
    app.redraw();
  }

  function onUp() {
    const d = E.drag;
    E.drag = null;
    if (!d) return;
    if (d.type === 'dim') { E.dragDim = null; if (d.moved) app.changed(); else app.redraw(); return; }
    if (d.type === 'pan' && !d.moved && d.clearSel) { E.sel = null; app.selectionChanged(); }
    if (d.type === 'node' && d.moved) {
      if (d.mergeInto) { M.mergeNodes(d.mergeInto, d.id); E.sel = { kind: 'node', id: d.mergeInto }; }
      app.changed();
    }
  }

  function onWheel(e) {
    e.preventDefault();
    const [sx, sy] = local(e);
    zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015));
  }
  function zoomAt(sx, sy, k) {
    const [wx, wy] = R.toW(sx, sy);
    R.V.s = Math.min(5000, Math.max(2, R.V.s * k));
    R.V.ox = sx - wx * R.V.s; R.V.oy = sy + wy * R.V.s;
    app.redraw();
  }

  function onKey(e) {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    if (document.body.classList.contains('mode-soil')) return; // el modo Suelos tiene su propia interfaz
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); app.redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'escape') {
      if (ARM.panels.modalOpen()) { ARM.panels.closeModal(); return; }
      if (E.pending) { E.pending = null; app.redraw(); return; }
      E.sel = null; app.selectionChanged();
      return;
    }
    if (ARM.panels.modalOpen()) return;
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelection(); return; }
    if (k === ' ') { E.spaceDown = true; e.preventDefault(); return; }
    if (k === 'f') { app.fit(); return; }
    for (const id in TOOLS) if (TOOLS[id].key === k) { setTool(id); return; }
  }

  function init(svgEl, appApi) {
    svg = svgEl; app = appApi;
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    svg.addEventListener('pointerleave', () => {
      E.hover = null; E.cursor = null; E.probe = null;
      document.getElementById('tooltip').hidden = true;
      app.redraw();
    });
    svg.addEventListener('wheel', onWheel, { passive: false });
    // doble clic en una cota: vuelve a su posición automática
    svg.addEventListener('dblclick', e => {
      if (E.tool !== 'select') return;
      const [sx, sy] = local(e), hd = hitDim(sx, sy), b = hd && M.member(hd.id);
      if (b && typeof b.dim === 'number') { M.commit(); delete b.dim; app.changed(); }
    });
    svg.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', e => { if (e.key === ' ') E.spaceDown = false; });
  }

  ARM.editor = { E, TOOLS, init, setTool, zoomAt, deleteSelection };
})(window.ARM = window.ARM || {});
