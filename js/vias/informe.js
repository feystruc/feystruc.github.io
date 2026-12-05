/* FEYStruc — modo Vías: informe final de la ruta.
   Plano general de la ruta terminada (tangentes + curvas circulares) con las curvas de nivel que se pueden ocultar,
   la ruta recomendada entre las trazadas (y por qué), el cuadro de elementos de las curvas y, al seleccionar una curva,
   sus elementos finales: Δ, R, c, G, T, Lc, CL, E, M, abscisas, azimuts, rectas, coordenadas y deflexiones de replanteo. */
(function (ARM) {
  'use strict';
  const V = ARM.vias, F = ARM.fmt;
  const { ok, esc, num, trim, absK, dms, f1, D2R } = V;
  const PL = () => ARM.viasPlanta;
  const view = { cx: 0, cy: 0, k: 1, ready: false };
  let sel = null;          // número de la curva seleccionada (C1 = 1)
  let shownKey = '';       // ruta mostrada (al cambiar se reinicia la vista y la selección)
  let drag = null, raf = 0;
  let overlay = false;     // pantalla angosta: cuadro de curvas abierto como panel flotante
  let hintOn = true;       // la ayuda se quita al primer movimiento o selección
  let lastW = 800, lastH = 500, planW = 500;
  const BAR = 44, FOOT = 46;

  /* ---------- evaluación de las rutas ---------- */
  function evaluate() {
    const R = ARM.viasRutas.run(), z = R.z, P = PL();
    const tol = z.tol > 0 ? z.tol : 10;
    const items = [];
    z.routes.forEach((r, ri) => {
      if (!P || !P.hasPlan(r) || r.pts.length < 2) return;
      const fa = P.finalAlign(r, z);
      if (!fa) return;
      const o = R.routes.find(q => q.ri === ri) || null;
      const obl = (z.obl || []).map(ob => { const d = fa.path.length > 1 ? P.polyDist([ob.x, ob.y], fa.path) : Infinity; return { o: ob, d, ok: d <= tol }; });
      const cross = [];
      (z.rivers || []).forEach(rv => {
        for (let i = 0; i + 1 < fa.path.length; i++) for (let j = 0; j + 1 < rv.pts.length; j++) {
          const x = P.segX(fa.path[i], fa.path[i + 1], rv.pts[j], rv.pts[j + 1]);
          if (x) cross.push({ river: rv.name, p: x.p });
        }
      });
      const tr = o ? o.ida.tr : [];
      const gmax = tr.reduce((a, t) => Math.max(a, Math.abs(t.p)), 0);
      const real = fa.curves.filter(cv => !cv.none);
      const st = P.steps ? P.steps(r, z) : { on: false, n3: 0, nOver: 0, rows: [] };
      const stepOk = !st.on || (st.n3 === 0 && (z.aMode === 'libre' || st.nOver === 0));
      items.push({ r, ri, fa, o, obl, st, stepOk, oblOk: obl.every(q => q.ok), nObl: obl.filter(q => q.ok).length, cross, gmax,
        hasGrade: !!o && tr.length > 0, gradeOk: z.prec == null || !o || gmax <= z.prec / 100 + 1e-9,
        issues: P.issues(r), geomOk: fa.ok && real.length === fa.curves.length && !P.issues(r).errors.length, noR: fa.curves.some(cv => cv.none && cv.D > 1e-6), x0m: o ? (o.ida.x0 + o.vuelta.x0) / 2 : null,
        Lfin: fa.Lfin, nCurves: real.length, Rmin: real.length ? Math.min(...real.map(cv => cv.R)) : null });
    });
    const key = it => [it.obl.length - it.nObl, it.gradeOk ? 0 : 1, it.stepOk ? 0 : 1, it.geomOk ? 0 : 1, ok(it.x0m) ? it.x0m : Infinity, it.cross.length, it.Lfin];
    const ranked = items.slice().sort((a, b) => { const ka = key(a), kb = key(b); for (let i = 0; i < ka.length; i++) if (Math.abs(ka[i] - kb[i]) > 1e-9) return ka[i] - kb[i]; return 0; });
    return { R, z, items, ranked, best: ranked[0] || null };
  }
  const rep = z => { z.rep = z.rep || {}; return z.rep; };
  function shown(ev) {
    const r = rep(ev.z).route;
    if (r === 'auto' || r == null) return ev.best;
    return ev.items.find(it => it.ri === +r) || ev.best;
  }

  /** por qué se recomienda la ruta: criterios en orden y comparación con las demás */
  function reasons(ev) {
    const b = ev.best, z = ev.z, others = ev.items.filter(it => it !== b), out = { pros: [], cons: [] };
    if (!b) return out;
    const nm = it => `«${esc(it.r.name)}»`;
    if (!others.length) { out.pros.push('Es la única ruta trazada en planta: se presenta su trazado definitivo.'); }
    // 1. puntos obligados
    if ((z.obl || []).length) {
      if (b.oblOk) out.pros.push(`Pasa por ${b.obl.length === 1 ? 'el punto obligado' : `los ${b.obl.length} puntos obligados`} (${b.obl.map(q => `${esc(q.o.name)} a ${num(q.d, 1)} m`).join(', ')}).`);
      else out.cons.push(`No pasa por ${b.obl.filter(q => !q.ok).map(q => esc(q.o.name)).join(', ')} (ninguna ruta pasa por todos).`);
      others.filter(o => !o.oblOk).forEach(o => out.pros.push(`${nm(o)} no pasa por ${o.obl.filter(q => !q.ok).map(q => esc(q.o.name)).join(' ni por ')} (${o.nObl} de ${o.obl.length} puntos obligados).`));
    }
    // 2. pendiente
    if (z.prec != null && b.hasGrade) {
      if (b.gradeOk) out.pros.push(`Cumple la pendiente recomendada de ${trim(z.prec, 2)} %: su tramo más fuerte tiene ${trim(b.gmax * 100, 2)} %.`);
      else out.cons.push(`Su tramo más fuerte tiene ${trim(b.gmax * 100, 2)} %, más que la pendiente recomendada de ${trim(z.prec, 2)} %.`);
      others.filter(o => o.hasGrade && !o.gradeOk).forEach(o => out.pros.push(`${nm(o)} llega a ${trim(o.gmax * 100, 2)} % de pendiente, por encima de la recomendada.`));
    }
    // 3. de curva en curva
    if (b.st && b.st.on) {
      const desc = it => [it.st.n3 ? `${it.st.n3} tramo(s) saltan tres curvas o más` : '', it.st.nOver ? `${it.st.nOver} tramo(s) superan la abertura del compás` : ''].filter(Boolean).join(' y ');
      if (b.stepOk) out.pros.push(`Va de curva en curva: ningún tramo salta tres curvas o más${b.st.nOver ? `; ${b.st.nOver} tramo(s) usan una abertura mayor que la establecida (pendiente menor)` : ' y todos respetan la abertura del compás'}.`);
      else out.cons.push(`${desc(b)}: en el terreno la línea va de curva en curva; agrega vértices intermedios (ninguna ruta lo cumple).`);
      others.filter(o => o.st && o.st.on && !o.stepOk).forEach(o => out.pros.push(`En ${nm(o)} ${desc(o)}.`));
    }
    // 4. curvas
    if (b.geomOk) out.pros.push(`Todas sus curvas caben entre los vértices (entretangencias ≥ 0)${b.Rmin ? `; radio mínimo ${trim(b.Rmin, 2)} m` : ''}.`);
    else if (b.issues.errors.length) out.cons.push(b.issues.cross.length ? 'La ruta se cruza a sí misma: corrige el trazado.' : 'Una curva de nivel tiene más de dos puntos de la ruta: corrige el trazado.');
    else out.cons.push(b.noR ?'Hay vértices sin radio: completa los radios de la tabla de la ruta terminada.' : 'En algún tramo las tangentes de dos curvas se traslapan: reduce los radios.');
    others.filter(o => !o.geomOk).forEach(o => out.pros.push(`En ${nm(o)} ${o.issues.cross.length ? 'la ruta se cruza a sí misma' : o.issues.levels.length ? 'una curva de nivel tiene más de dos puntos de la ruta' : o.noR ?'faltan radios en algunos vértices' : 'las tangentes de dos curvas se traslapan'}.`));
    // 5. Bruce
    if (ok(b.x0m)) {
      others.filter(o => ok(o.x0m)).forEach(o => {
        const ida = b.o.ida.x0 <= o.o.ida.x0, vta = b.o.vuelta.x0 <= o.o.vuelta.x0;
        const t = `x<sub>0</sub> ida ${num(b.o.ida.x0, 0)} frente a ${num(o.o.ida.x0, 0)} m; vuelta ${num(b.o.vuelta.x0, 0)} frente a ${num(o.o.vuelta.x0, 0)} m`;
        if (ida && vta) out.pros.push(`Tiene menor longitud resistente (Bruce) que ${nm(o)} en los dos sentidos (${t}).`);
        else if (!ida && !vta) out.cons.push(`${nm(o)} tiene menor longitud resistente (Bruce) en los dos sentidos (${t}), pero no cumple los criterios anteriores.`);
        else out.cons.push(`Frente a ${nm(o)} gana en ${ida ? 'ida' : 'vuelta'} y pierde en ${ida ? 'vuelta' : 'ida'} con el método de Bruce (${t}).`);
      });
    }
    // 6. ríos
    others.forEach(o => {
      if (b.cross.length < o.cross.length) out.pros.push(`Cruza ${b.cross.length ? b.cross.length + ' río(s)' : 'ningún río'}; ${nm(o)} cruza ${o.cross.length} (${[...new Set(o.cross.map(c => esc(c.river)))].join(', ')}): cada cruce es un puente u obra de drenaje.`);
      else if (b.cross.length > o.cross.length) out.cons.push(`Cruza ${b.cross.length} río(s) y ${nm(o)} ${o.cross.length || 'ninguno'}.`);
    });
    // 7. longitud
    others.forEach(o => {
      if (b.Lfin > o.Lfin + 0.01) out.cons.push(`Es más larga que ${nm(o)} (${num(b.Lfin, 2)} m frente a ${num(o.Lfin, 2)} m de ruta terminada).`);
      else out.pros.push(`Es más corta que ${nm(o)} (${num(b.Lfin, 2)} m frente a ${num(o.Lfin, 2)} m de ruta terminada).`);
    });
    return out;
  }
  const CRIT = 'Criterios, en este orden: 1) pasa por más puntos obligados (idealmente todos); 2) cumple la pendiente recomendada; 3) va de curva en curva: ningún tramo salta tres curvas o más ni supera la abertura del compás; 4) trazado válido: no se cruza, cada curva de nivel tiene como máximo dos puntos y sus curvas caben entre los vértices; 5) menor longitud resistente de Bruce (promedio de ida y vuelta); 6) menos cruces de río; 7) menor longitud terminada.';

  /* ---------- dibujo del plano ---------- */
  function contentBox(it, z, withOthers, ev) {
    const pts = it.fa.path.slice().concat(it.r.pts.map(p => [p.x, p.y]));
    if (withOthers) ev.items.forEach(o => { if (o !== it) o.fa.path.forEach(p => pts.push(p)); });
    (z.obl || []).forEach(o => pts.push([o.x, o.y]));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return { x0, x1, y0, y1 };
  }
  function curveBox(cv) {
    const pts = [cv.PC, cv.PI, cv.PT, cv.MID];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const m = Math.max(x1 - x0, y1 - y0) * 0.35 + 5;
    return { x0: x0 - m, x1: x1 + m, y0: y0 - m, y1: y1 + m };
  }
  /** escala de dibujo del plano general (hoja elegida) y de la hoja de cada curva (A4, como el plano de referencia) */
  function planScale(it, z) {
    const xs = it.r.pts.map(p => p.x), ys = it.r.pts.map(p => p.y);
    return V.drawScale(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), z.sheet || 'A3');
  }
  function curveScale(cv) {
    const pts = [cv.PC, cv.PI, cv.PT, cv.MID], xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return V.drawScale((Math.max(...xs) - Math.min(...xs)) * 1.15, (Math.max(...ys) - Math.min(...ys)) * 1.15, 'A4', 0.62);
  }
  /** transformación que encaja la caja b en W × H (sin la barra de arriba ni el rótulo de abajo) */
  function fitT(b, W, H, top, bottom, side = 80) {
    const bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(b.y1 - b.y0, 1);
    const k = Math.min((W - 2 * side) / bw, (H - top - bottom - 40) / bh);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return { k, cx, cy, X: x => W / 2 + (x - cx) * k, Y: y => top + (H - top - bottom) / 2 - (y - cy) * k };
  }
  const viewT = (W, H) => ({ k: view.k, cx: view.cx, cy: view.cy, X: x => W / 2 + (x - view.cx) * view.k, Y: y => BAR + (H - BAR - FOOT) / 2 - (y - view.cy) * view.k });
  const P2 = (T, p) => `${f1(T.X(p[0]))},${f1(T.Y(p[1]))}`;
  const dPath = (T, pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${f1(T.X(p[0]))} ${f1(T.Y(p[1]))}`).join('');
  function niceStep(k) { return [10, 20, 50, 100, 200, 500, 1000, 2000].find(s => s * k >= 60) || 5000; }

  /** dibujo del plano general: opts = { cn, others, tan, sel, footer } */
  function drawPlan(W, H, it, ev, T, opts) {
    const z = ev.z, P = PL(), cn = P.cn, fa = it.fa;
    let g = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" class="vr-sheet"/>`;
    if (opts.cn && cn) {
      const idx = cn.eq ? cn.eq * 5 : 0;
      let thin = '', thick = '', labs = '';
      cn.lines.forEach(l => {
        const d = dPath(T, l.pts);
        const major = idx && Math.abs(l.z / idx - Math.round(l.z / idx)) < 1e-6;
        if (major) { thick += d; const mid = l.pts[Math.floor(l.pts.length / 2)], sx = T.X(mid[0]), sy = T.Y(mid[1]); if (sx > 0 && sx < W && sy > 0 && sy < H) labs += `<text class="vp-cnl" x="${f1(sx)}" y="${f1(sy)}">${trim(l.z, 2)}</text>`; }
        else thin += d;
      });
      g += `<path d="${thin}" class="vp-cn"/><path d="${thick}" class="vp-cn major"/>${labs}`;
    }
    (z.rivers || []).forEach(rv => {
      if (rv.pts.length < 2) return;
      g += `<polyline points="${rv.pts.map(p => P2(T, p)).join(' ')}" class="vp-river"/>`;
      const m = rv.pts[Math.floor(rv.pts.length / 2)];
      g += `<text class="vp-rl" x="${f1(T.X(m[0]) + 6)}" y="${f1(T.Y(m[1]) - 6)}">${esc(rv.name)}</text>`;
    });
    // otras rutas, en gris (clic para verlas)
    if (opts.others) ev.items.forEach(o => {
      if (o === it) return;
      const d = dPath(T, o.fa.path), m = o.fa.path[Math.floor(o.fa.path.length / 2)];
      g += `<path d="${d}" class="vr-other"/>${opts.footer ? `<path d="${d}" class="vr-hit" data-vro="${o.ri}"><title>Ver ${esc(o.r.name)}</title></path>` : ''}`;
      g += `<text class="vr-otl" x="${f1(T.X(m[0]) + 8)}" y="${f1(T.Y(m[1]) - 8)}">${esc(o.r.name)}${o === ev.best ? ' (recomendada)' : ''}</text>`;
    });
    // tangentes (poligonal) y PI
    if (opts.tan) g += `<polyline points="${it.r.pts.map(p => P2(T, [p.x, p.y])).join(' ')}" class="vr-tan"/>`;
    // eje definitivo
    g += `<path d="${dPath(T, fa.path)}" class="vr-axis"/>`;
    // errores: la ruta se cruza, curvas de nivel con más de dos puntos
    it.issues.cross.forEach(c => { const sx = T.X(c.p[0]), sy = T.Y(c.p[1]); g += `<circle cx="${f1(sx)}" cy="${f1(sy)}" r="9" class="vp-xmark"/><path d="M${f1(sx - 5)} ${f1(sy - 5)}l10 10m0-10l-10 10" class="vp-xline"/><text class="vp-bad" x="${f1(sx)}" y="${f1(sy - 14)}">⚠ la ruta se cruza</text>`; });
    it.issues.levels.forEach(l => l.pts.forEach(p => { g += `<circle cx="${f1(T.X(p[0]))}" cy="${f1(T.Y(p[1]))}" r="6" class="vp-lvmark"/>`; }));
    // errores: curvas que se chocan (o sin entretangencia mínima)
    fa.curves.forEach(cv => { if (cv.bad && cv.path) g += `<path d="${dPath(T, cv.path)}" class="vp-badarc"/>`; });
    fa.segs.forEach(sg => { if (sg.ok) return; const a = it.r.pts[sg.i], b = it.r.pts[sg.i + 1]; g += `<line x1="${f1(T.X(a.x))}" y1="${f1(T.Y(a.y))}" x2="${f1(T.X(b.x))}" y2="${f1(T.Y(b.y))}" class="vp-badseg"/><text class="vp-bad" x="${f1(T.X((a.x + b.x) / 2))}" y="${f1(T.Y((a.y + b.y) / 2) - 8)}">⚠ ${sg.cross ? 'curvas que se chocan' : 'entretangencia corta'}</text>`; });
    const sc = fa.curves.find(cv => cv.num === opts.sel);
    if (sc) {
      // curva seleccionada: arco resaltado, radios, externa y tangentes acotadas
      g += `<path d="${dPath(T, sc.path)}" class="vr-arc-sel"/>`;
      g += `<line x1="${f1(T.X(sc.O[0]))}" y1="${f1(T.Y(sc.O[1]))}" x2="${f1(T.X(sc.PC[0]))}" y2="${f1(T.Y(sc.PC[1]))}" class="vr-rad"/><line x1="${f1(T.X(sc.O[0]))}" y1="${f1(T.Y(sc.O[1]))}" x2="${f1(T.X(sc.PT[0]))}" y2="${f1(T.Y(sc.PT[1]))}" class="vr-rad"/>`;
      g += `<line x1="${f1(T.X(sc.PI[0]))}" y1="${f1(T.Y(sc.PI[1]))}" x2="${f1(T.X(sc.MID[0]))}" y2="${f1(T.Y(sc.MID[1]))}" class="vr-ext"/>`;
      g += `<line x1="${f1(T.X(sc.PC[0]))}" y1="${f1(T.Y(sc.PC[1]))}" x2="${f1(T.X(sc.PI[0]))}" y2="${f1(T.Y(sc.PI[1]))}" class="vr-tsel"/><line x1="${f1(T.X(sc.PI[0]))}" y1="${f1(T.Y(sc.PI[1]))}" x2="${f1(T.X(sc.PT[0]))}" y2="${f1(T.Y(sc.PT[1]))}" class="vr-tsel"/>`;
      const ox = T.X(sc.O[0]), oy = T.Y(sc.O[1]);
      if (ox > 0 && ox < W && oy > 0 && oy < H) g += `<circle cx="${f1(ox)}" cy="${f1(oy)}" r="3" class="vr-o"/><text class="vr-dl" x="${f1(ox + 6)}" y="${f1(oy - 6)}">O</text>`;
      const lab = (a, b, t) => { const mx = (T.X(a[0]) + T.X(b[0])) / 2, my = (T.Y(a[1]) + T.Y(b[1])) / 2; let ang = Math.atan2(T.Y(b[1]) - T.Y(a[1]), T.X(b[0]) - T.X(a[0])) / D2R; if (ang > 90) ang -= 180; if (ang < -90) ang += 180; return `<text class="vr-dl" transform="translate(${f1(mx)} ${f1(my)}) rotate(${f1(ang)})" y="-5">${t}</text>`; };
      if (Math.hypot(T.X(sc.PC[0]) - T.X(sc.PI[0]), T.Y(sc.PC[1]) - T.Y(sc.PI[1])) > 70) g += lab(sc.PC, sc.PI, `T = ${num(sc.T, 2)} m`) + lab(sc.PI, sc.PT, `T = ${num(sc.T, 2)} m`);
      if (Math.hypot(T.X(sc.PI[0]) - T.X(sc.MID[0]), T.Y(sc.PI[1]) - T.Y(sc.MID[1])) > 45) g += lab(sc.MID, sc.PI, `E = ${num(sc.E, 2)}`);
      // estaciones de replanteo sobre el arco
      if (sc.Lc * T.k / (sc.Lc / sc.c) > 9) V.cartera(sc.absPC, sc.Lc, sc.c, sc.D).slice(1, -1).forEach(row => { const q = fa.pointAt(row.x).p; g += `<circle cx="${f1(T.X(q[0]))}" cy="${f1(T.Y(q[1]))}" r="2.2" class="vr-st"/>`; });
      const mid = T.X(sc.MID[0]), mdy = T.Y(sc.MID[1]), vx = T.X(sc.O[0]) - mid, vy = T.Y(sc.O[1]) - mdy, lv = Math.hypot(vx, vy) || 1;
      g += `<text class="vr-dl red" x="${f1(mid + vx / lv * 18)}" y="${f1(mdy + vy / lv * 18)}" text-anchor="middle">Lc = ${num(sc.Lc, 2)} m · R = ${trim(sc.R, 2)} m</text>`;
    }
    // abscisas a lo largo del eje
    const step = niceStep(T.k);
    for (let x = Math.ceil((fa.abs0 + 1e-6) / step) * step; x < fa.absEnd - 1e-6; x += step) {
      const q = fa.pointAt(x), sx = T.X(q.p[0]), sy = T.Y(q.p[1]), nx = -q.d[1], ny = -q.d[0]; // normal en pantalla (y hacia abajo)
      if (sx < 0 || sx > W || sy < 0 || sy > H) continue;
      g += `<line x1="${f1(sx - nx * 7)}" y1="${f1(sy - ny * 7)}" x2="${f1(sx + nx * 7)}" y2="${f1(sy + ny * 7)}" class="vr-tick"/><text class="vr-tkl" x="${f1(sx + nx * 16)}" y="${f1(sy + ny * 16 + 3)}" text-anchor="middle">${trim(x, 2)}</text>`;
    }
    // curvas: hit, PC/PT y PI
    fa.curves.forEach(cv => {
      if (cv.none) return;
      if (opts.footer) g += `<path d="${dPath(T, cv.path)}" class="vr-hit" data-vrc="${cv.num}"><title>C${cv.num} · vértice ${esc(cv.name)}: clic para ver sus elementos</title></path>`;
      [cv.PC, cv.PT].forEach(q => { g += `<circle cx="${f1(T.X(q[0]))}" cy="${f1(T.Y(q[1]))}" r="3" class="vr-pcpt"/>`; });
    });
    if (sc) [['PC', sc.PC, sc.absPC], ['PT', sc.PT, sc.absPT]].forEach(([l, q, a]) => { g += `<text class="vr-dl" x="${f1(T.X(q[0]) + 6)}" y="${f1(T.Y(q[1]) + 14)}">${l} ${trim(a, 2)}</text>`; });
    const n = it.r.pts.length;
    it.r.pts.forEach((p, i) => {
      const sx = T.X(p.x), sy = T.Y(p.y);
      if (i === 0 || i === n - 1) {
        const a = i === 0 ? fa.abs0 : fa.absEnd;
        const lx = sx > W - 150 ? sx - 10 : sx + 10, an = sx > W - 150 ? 'end' : 'start';
        g += `<rect x="${f1(sx - 5)}" y="${f1(sy - 5)}" width="10" height="10" class="vr-end"/><text class="vr-endl" x="${f1(lx)}" y="${f1(sy + (i === 0 ? 16 : -16))}" text-anchor="${an}">${esc(p.name)}${ok(p.cota) ? `  (cota ${trim(p.cota, 1)} m)` : ''}</text><text class="vr-endl sm" x="${f1(lx)}" y="${f1(sy + (i === 0 ? 29 : -4))}" text-anchor="${an}">abscisa ${absK(a, 2)}</text>`;
        return;
      }
      const cv = fa.curves.find(c => c.i === i);
      if (opts.tan) g += `<circle cx="${f1(sx)}" cy="${f1(sy)}" r="3.6" class="vr-pi${cv && cv.num === opts.sel ? ' on' : ''}"/>`;
      g += `<text class="vr-pil${cv && cv.num === opts.sel ? ' on' : ''}" x="${f1(sx + 7)}" y="${f1(sy - 7)}"${cv && !cv.none && opts.footer ? ` data-vrc="${cv.num}"` : ''}>${esc(p.name)}${cv && !cv.none ? `  (C${cv.num})` : ''}</text>`;
    });
    // puntos obligados
    (z.obl || []).forEach(o => {
      const q = it.obl.find(x => x.o === o), sx = T.X(o.x), sy = T.Y(o.y);
      g += `<path d="M${f1(sx)} ${f1(sy - 8)}l7 8-7 8-7-8z" class="vp-obl${q && q.ok ? ' ok' : ''}"/><text class="vp-ol" x="${f1(sx + 9)}" y="${f1(sy + 4)}">${esc(o.name)}</text>`;
    });
    // norte y escala gráfica
    const nx0 = W - 34, ny0 = (opts.footer ? BAR : 10) + 18;
    g += `<g class="vr-north"><text x="${nx0}" y="${ny0}" text-anchor="middle">N</text><path d="M${nx0} ${ny0 + 6}l7 26-7-6-7 6z"/><line x1="${nx0}" y1="${ny0 + 26}" x2="${nx0}" y2="${ny0 + 46}"/></g>`;
    const tgt = 110 / T.k, p10 = Math.pow(10, Math.floor(Math.log10(tgt))), sb = [1, 2, 2.5, 5, 10].map(v => v * p10).find(v => v >= tgt * 0.7) || p10, bx = 16, by = H - (opts.footer ? FOOT : 0) - 18, bw = sb * T.k;
    g += `<g class="vr-scale">${[0, 1, 2, 3].map(j => `<rect x="${f1(bx + j * bw / 4)}" y="${by}" width="${f1(bw / 4)}" height="6" class="${j % 2 ? 'w' : 'b'}"/>`).join('')}<text x="${bx}" y="${by - 4}">0</text><text x="${f1(bx + bw)}" y="${by - 4}" text-anchor="middle">${trim(sb, 2)} m</text><text x="${f1(bx + bw + 8)}" y="${by + 6}" text-anchor="start" class="lt">escala gráfica</text></g>`;
    if (opts.footer) {
      const y = H - FOOT;
      g += `<rect x="1" y="${y}" width="${W - 2}" height="${FOOT - 1}" class="vr-foot"/>`;
      g += `<text class="vr-title" x="14" y="${y + 19}">${esc((it.r.name || 'Ruta').toUpperCase())}  ·  PLANO GENERAL DE LAS CURVAS HORIZONTALES</text>`;
      const ps = planScale(it, z);
      g += `<text class="vr-sub" x="14" y="${y + 36}">${it === ev.best && ev.items.length > 1 ? 'Ruta recomendada · ' : ''}Escala de dibujo 1:${trim(ps.E, 0)} (hoja ${ps.sheet}) · Longitud con curvas ${num(fa.Lfin, 2)} m · poligonal ${num(fa.Lpoly, 2)} m · ${fa.curves.filter(c => !c.none).length} curvas${cn ? ` · curvas de nivel cada ${trim(cn.eq, 2)} m ${opts.cn ? '' : '(ocultas)'}` : ''}</text>`;
    }
    return g;
  }

  /* ---------- barra lateral: cuadro o curva seleccionada ---------- */
  function cuadroHtml(fa, clickable) {
    const real = fa.curves.filter(cv => !cv.none);
    const dA = d => { const s = dms(d, 0); return s.endsWith('′00″') ? s.replace(/00′00″$/, '').replace(/′00″$/, '′') : s; };
    return `<div class="tblwrap"><table class="rtbl vr-cuadro${clickable ? ' cmp' : ''}"><thead><tr><th>Curva</th><th>PI</th><th>${clickable ? 'Δ' : 'Sent.</th><th>Δ'}</th><th>R</th><th>T</th><th>Lc</th><th>Abs. PC</th><th>Abs. PT</th></tr></thead><tbody>${real.map(cv => `<tr${clickable ? ` data-vrc="${cv.num}" title="Ver los elementos de C${cv.num}"` : ''} class="${clickable && cv.num === sel ? 'on' : ''}${cv.bad ? ' bad' : ''}"><td><b>C${cv.num}</b>${cv.bad ? ' ⚠' : ''}</td><td>${esc(cv.name)}</td><td>${clickable ? `${dA(cv.D)} ${cv.dir}` : `${cv.dir === 'D' ? 'Der.' : 'Izq.'}</td><td>${dms(cv.D, 0)}`}</td><td>${trim(cv.R, 2)}</td><td>${num(cv.T, 2)}</td><td>${num(cv.Lc, 2)}</td><td>${num(cv.absPC, 2)}</td><td>${num(cv.absPT, 2)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function paramsHtml(cv) {
    const row = (a, b) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`;
    return `<table class="vr-params">${row('Δ (deflexión)', dms(cv.D, 2))}${row('R (radio)', trim(cv.R, 3) + ' m')}${row('c (cuerda)', trim(cv.c, 2) + ' m')}${row('G (grado)', dms(cv.G, 2))}${row('T (tangente)', num(cv.T, 2) + ' m')}${row('Lc (long. curva)', num(cv.Lc, 2) + ' m')}${row('CL (cuerda larga)', num(cv.CL, 2) + ' m')}${row('E (externa)', num(cv.E, 2) + ' m')}${row('M (ordenada media)', num(cv.M, 2) + ' m')}${row('Abscisa PC', absK(cv.absPC, 2))}${row('Abscisa PT', absK(cv.absPT, 2))}${row('Azimut entrada', dms(cv.azIn, 0))}${row('Azimut salida', dms(cv.azOut, 0))}${row('Recta antes del PC', num(cv.before, 2) + ' m')}${row('Recta después del PT', num(cv.after, 2) + ' m')}${row('Escala de dibujo (hoja A4)', '1:' + trim(curveScale(cv).E, 0))}</table>`;
  }
  function coordHtml(cv) {
    const c = (l, p) => `<tr><td>${l}</td><td>${num(p[1], 2)} ; ${num(p[0], 2)}</td></tr>`;
    return `<table class="vr-params">${c('PC', cv.PC)}${c('PI', cv.PI)}${c('PT', cv.PT)}${c('Centro O', cv.O)}</table>`;
  }
  function deflHtml(cv) {
    const rows = V.cartera(cv.absPC, cv.Lc, cv.c, cv.D);
    return `<div class="tblwrap"><table class="rtbl vr-defl"><thead><tr><th>Estación</th><th>Abscisa</th><th>Deflexión</th></tr></thead><tbody>${rows.map(r => `<tr${r.st ? ' class="sum"' : ''}><td>${esc(r.st)}</td><td>${trim(r.x, 2)}</td><td>${dms(r.def, 2)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function sideHtml(ev, it) {
    const fa = it.fa, real = fa.curves.filter(cv => !cv.none), cv = real.find(c => c.num === sel);
    if (cv) {
      const k = real.indexOf(cv);
      return `<div class="vr-sh"><button class="tbtn icon sm" data-vrt="prev"${k ? '' : ' disabled'} title="Curva anterior">◀</button><div><b>CURVA ${cv.num} · vértice ${esc(cv.name)}</b><small>Curva simple a la ${cv.dir === 'D' ? 'derecha' : 'izquierda'}</small></div><button class="tbtn icon sm" data-vrt="next"${k < real.length - 1 ? '' : ' disabled'} title="Curva siguiente">▶</button><button class="tbtn icon sm" data-vrt="close" title="Volver al cuadro">✕</button></div>
        <button class="btn block sm" data-vrt="zoomc">🔍 Acercar a la curva</button>
        ${paramsHtml(cv)}<h4>Coordenadas (N ; E)</h4>${coordHtml(cv)}<h4>Deflexiones desde el PC (replanteo)</h4>${deflHtml(cv)}
        <p class="rnote">Instrumento en el PC, visual al PI (azimut de entrada); se gira la deflexión de cada estación y se mide la cuerda c desde la estación anterior.</p>`;
    }
    const b = ev.best;
    let h = '';
    if (ev.items.length > 1 && b) {
      const rs = reasons(ev);
      h += `<div class="vr-best"><b>Ruta recomendada: «${esc(b.r.name)}»</b>${rs.pros.length ? `<span>${rs.pros[0]}</span>` : ''}${it !== b ? `<em>Estás viendo «${esc(it.r.name)}».</em>` : ''}</div>`;
    }
    const allE = it.issues.errors.concat(fa.errors);
    if (allE.length) h += `<div class="vp-errs"><b>⚠ ${allE.length === 1 ? 'Hay un error' : `Hay ${allE.length} errores`} en esta ruta</b><ul>${allE.map(e => `<li>${esc(e.txt)}</li>`).join('')}</ul></div>`;
    h += `<h4>CUADRO DE ELEMENTOS DE LAS CURVAS</h4>${real.length ? cuadroHtml(fa, true) : '<p class="rnote">La ruta no tiene curvas: necesita al menos tres vértices y un radio.</p>'}
      <p class="rnote">Longitud de la poligonal: <b>${num(fa.Lpoly, 2)} m</b><br>Longitud de la ruta con curvas: <b>${num(fa.Lfin, 2)} m</b><br>Abscisas en metros desde ${esc(it.r.pts[0].name)} (${absK(fa.abs0, 0)}). Círculos negros: PC y PT; círculos blancos: PI.</p>
      ${real.length ? '<p class="rnote vr-tip">Haz clic en una curva del plano o en una fila del cuadro para ver sus elementos finales.</p>' : ''}`;
    return h;
  }

  /* ---------- figura del escenario ---------- */
  function figure(W, H, cls) {
    const ev = evaluate(), z = ev.z, rp = rep(z);
    lastW = W; lastH = H;
    if (!ev.items.length) return { svg: `<div class="vr-wrap vr-empty-wrap" style="width:${W}px;height:${H}px"><div class="vp-empty">Para el informe final traza las rutas en la vista «Planta (plano)» (al menos tres vértices) y da el radio de las curvas.</div></div>` };
    const it = shown(ev);
    const key = it.ri + '|' + it.r.pts.length;
    if (key !== shownKey) { shownKey = key; sel = null; view.ready = false; }
    if (sel != null && !it.fa.curves.some(cv => cv.num === sel)) sel = null;
    const narrow = W < 760, side = narrow ? 0 : Math.min(400, Math.round(W * 0.42));
    planW = W - side;
    const others = rp.others !== false;
    if (!view.ready) { const T = fitT(contentBox(it, z, others, ev), planW, H, BAR, FOOT); view.k = T.k; view.cx = T.cx; view.cy = T.cy; view.ready = true; }
    const T = viewT(planW, H);
    const g = drawPlan(planW, H, it, ev, T, { cn: !!rp.cn, others, tan: rp.tan !== false, sel, footer: true });
    const P = PL(), hasCn = !!(P && P.cn);
    const bar = `<div class="vp-bar vr-bar">
      <label class="tbtn chk${rp.cn ? ' on' : ''}"${hasCn ? '' : ' title="No hay curvas de nivel cargadas"'}><input type="checkbox" data-vrk="cn"${rp.cn ? ' checked' : ''}${hasCn ? '' : ' disabled'}> Curvas de nivel</label>
      <label class="tbtn chk${others ? ' on' : ''}"><input type="checkbox" data-vrk="others"${others ? ' checked' : ''}> Otras rutas</label>
      <label class="tbtn chk${rp.tan !== false ? ' on' : ''}"><input type="checkbox" data-vrk="tan"${rp.tan !== false ? ' checked' : ''}> Tangentes y PI</label>
      <button class="tbtn" data-vrt="fit" title="Ver toda la ruta">Ajustar</button>${narrow ? `<button class="tbtn${overlay || sel != null ? ' on' : ''}" data-vrt="cuadro">☰ Cuadro de curvas</button>` : ''}</div>`;
    let sideH = '';
    if (side) sideH = `<aside class="vr-side" style="width:${side}px">${sideHtml(ev, it)}</aside>`;
    else if (overlay || sel != null) sideH = `<aside class="vr-side over" style="width:${Math.min(340, W - 30)}px"><button class="tbtn sm vr-hide" data-vrt="hide">✕ Cerrar</button>${sideHtml(ev, it)}</aside>`;
    const svg = `<div class="vr-wrap" style="width:${W}px;height:${H}px">${bar}<svg viewBox="0 0 ${planW} ${H}" width="${planW}" height="${H}" style="width:${planW}px;height:${H}px;max-width:none" class="${cls || 'fig'} soilfig vifig vr-svg" xmlns="http://www.w3.org/2000/svg">${g}</svg>${sideH}${hintOn ? '<div class="vp-hint vr-hint">Arrastra para mover · rueda para acercar · clic en una curva para ver sus elementos</div>' : ''}</div>`;
    return { svg };
  }
  function redraw() {
    const st = document.getElementById('soilStage');
    if (!st || !st.querySelector('.vr-wrap')) return;
    const sd = st.querySelector('.vr-side'), sc = sd ? sd.scrollTop : 0;
    const r = st.getBoundingClientRect(), w = Math.max(520, Math.round(r.width - 16)), h = Math.max(360, Math.round(r.height - 16));
    st.innerHTML = figure(w, h, 'soil-canvas').svg;
    const sd2 = st.querySelector('.vr-side');
    if (sd2) sd2.scrollTop = sc;
  }
  const req = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
  function select(numC, scrollTop) {
    sel = numC;
    hintOn = false;
    redraw();
    if (scrollTop) { const sd = document.querySelector('#soilStage .vr-side'); if (sd) sd.scrollTop = 0; }
  }
  function zoomCurve() {
    const ev = evaluate(), it = shown(ev), cv = it && it.fa.curves.find(c => c.num === sel);
    if (!cv) return;
    const T = fitT(curveBox(cv), planW, lastH, BAR, FOOT);
    view.k = T.k; view.cx = T.cx; view.cy = T.cy; view.ready = true;
    redraw();
  }

  /* ---------- interacción ---------- */
  function init() {
    const st = document.getElementById('soilStage');
    if (!st) return;
    st.addEventListener('click', e => {
      if (!e.target.closest('.vr-wrap')) return;
      const t = e.target.closest('[data-vrt]');
      if (t) {
        const k = t.dataset.vrt;
        if (k === 'fit') { view.ready = false; redraw(); }
        else if (k === 'zoomc') zoomCurve();
        else if (k === 'close') select(null);
        else if (k === 'cuadro') { overlay = !(overlay || sel != null); sel = null; redraw(); }
        else if (k === 'hide') { overlay = false; select(null); }
        else if (k === 'prev' || k === 'next') {
          const ev = evaluate(), real = shown(ev).fa.curves.filter(cv => !cv.none), i = real.findIndex(cv => cv.num === sel), j = i + (k === 'next' ? 1 : -1);
          if (real[j]) select(real[j].num, true);
        }
        return;
      }
      const row = e.target.closest('.vr-side [data-vrc]');
      if (row) select(+row.dataset.vrc, true);
    });
    st.addEventListener('change', e => {
      const t = e.target.closest('[data-vrk]');
      if (!t) return;
      const z = ARM.viasRutas.model(), rp = rep(z);
      rp[t.dataset.vrk] = t.checked;
      ARM.soilUI.changed();
    });
    st.addEventListener('wheel', e => {
      const svg = e.target.closest('.vr-svg');
      if (!svg) return;
      e.preventDefault();
      const rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top, T = viewT(planW, lastH);
      const wx = view.cx + (sx - planW / 2) / view.k, wy = view.cy - (sy - T.Y(view.cy)) / view.k;
      view.k *= Math.exp(-e.deltaY * 0.0015);
      const T2 = viewT(planW, lastH);
      view.cx += (T2.X(wx) - sx) / view.k; view.cy -= (T2.Y(wy) - sy) / view.k;
      req();
    }, { passive: false });
    st.addEventListener('pointerdown', e => {
      const svg = e.target.closest('.vr-svg');
      if (!svg || e.button !== 0) return;
      const rc = svg.getBoundingClientRect();
      drag = { sx: e.clientX - rc.left, sy: e.clientY - rc.top, cx: view.cx, cy: view.cy, moved: false, hit: e.target.closest('[data-vrc],[data-vro]') };
      svg.setPointerCapture(e.pointerId);
    });
    st.addEventListener('pointermove', e => {
      if (!drag) return;
      const svg = document.querySelector('#soilStage .vr-svg');
      if (!svg) return;
      const rc = svg.getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if (Math.hypot(sx - drag.sx, sy - drag.sy) > 4) drag.moved = true;
      if (drag.moved) { hintOn = false; view.cx = drag.cx - (sx - drag.sx) / view.k; view.cy = drag.cy + (sy - drag.sy) / view.k; req(); }
    });
    st.addEventListener('pointerup', () => {
      const d = drag; drag = null;
      if (!d || d.moved || !d.hit) return;
      if (d.hit.dataset.vrc != null) { const n = +d.hit.dataset.vrc; select(sel === n ? null : n, true); }
      else if (d.hit.dataset.vro != null) { const z = ARM.viasRutas.model(); rep(z).route = +d.hit.dataset.vro; ARM.soilUI.changed(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ---------- panel ---------- */
  function criteriaTable(ev) {
    const z = ev.z, hasObl = (z.obl || []).length > 0, hasG = z.prec != null && ev.items.some(it => it.hasGrade), hasB = ev.items.some(it => ok(it.x0m)), hasS = ev.items.some(it => it.st && it.st.on);
    const mk = (c, t) => `<td class="${c ? 'okv' : 'badv'}">${t}</td>`;
    return `<div class="tblwrap"><table class="rtbl soil-res vr-crit"><tr><th>Ruta</th>${hasObl ? '<th>Obligados</th>' : ''}${hasG ? '<th>Pend. máx.</th>' : ''}${hasS ? '<th>Curva en curva</th>' : ''}<th>Curvas</th>${hasB ? '<th>x<sub>0</sub> ida</th><th>x<sub>0</sub> vuelta</th>' : ''}<th>Ríos</th><th>L con curvas</th></tr>
      ${ev.ranked.map(it => `<tr class="${it === ev.best ? 'best' : ''}"><td><b>${esc(it.r.name)}</b>${it === ev.best && ev.items.length > 1 ? ' ★' : ''}</td>${hasObl ? mk(it.oblOk, `${it.nObl}/${it.obl.length}`) : ''}${hasG ? (it.hasGrade ? mk(it.gradeOk, trim(it.gmax * 100, 2) + ' %') : '<td>—</td>') : ''}${hasS ? mk(it.stepOk, it.stepOk ? '✓' : `✗ ${it.st.n3 + (z.aMode === 'libre' ? 0 : it.st.nOver)}`) : ''}${mk(it.geomOk, `${it.nCurves}${it.geomOk ? ' ✓' : ' ✗'}`)}${hasB ? (it.o ? `<td>${num(it.o.ida.x0, 0)}</td><td>${num(it.o.vuelta.x0, 0)}</td>` : '<td>—</td><td>—</td>') : ''}<td>${it.cross.length}</td><td>${num(it.Lfin, 2)}</td></tr>`).join('')}</table></div>`;
  }
  function panel(z) {
    const ev = evaluate(), rp = rep(z), P = PL();
    let x = '';
    if (!ev.items.length) {
      return x + `<div class="card info"><ul><li>El informe final usa las rutas trazadas en la vista «Planta (plano)». Traza al menos una ruta con tres vértices o carga el ejemplo «Informe final…» del menú Ejemplos.</li></ul></div>`;
    }
    const it = shown(ev);
    x += `<div class="card"><h3>Informe final <small>ruta terminada con sus curvas</small></h3>
      <label class="field"><span>Ruta del informe</span><select data-k="repRoute"><option value="auto"${rp.route === 'auto' || rp.route == null ? ' selected' : ''}>La recomendada${ev.best ? ` (${esc(ev.best.r.name)})` : ''}</option>${ev.items.map(o => `<option value="${o.ri}"${rp.route !== 'auto' && rp.route != null && +rp.route === o.ri ? ' selected' : ''}>${esc(o.r.name)}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" data-k="repCn"${rp.cn ? ' checked' : ''}${P && P.cn ? '' : ' disabled'}> Mostrar las curvas de nivel</label>
      <label class="check"><input type="checkbox" data-k="repOth"${rp.others !== false ? ' checked' : ''}> Mostrar las otras rutas (en gris)</label>
      <label class="check"><input type="checkbox" data-k="repTan"${rp.tan !== false ? ' checked' : ''}> Mostrar las tangentes y los PI</label>
      <p class="rnote">Haz clic en una curva del plano o en una fila del cuadro para ver sus elementos finales. Las curvas de nivel se pueden ocultar para ver bien la ruta.</p></div>`;
    const rs = reasons(ev);
    x += `<div class="card"><h3>Ruta seleccionada <small>y por qué</small></h3>
      ${ev.items.length > 1 ? `<p class="rvals">Ruta recomendada: <b>${esc(ev.best.r.name)}</b></p>` : ''}
      ${criteriaTable(ev)}
      ${rs.pros.length ? `<h4 class="nf-h">A favor</h4><ul class="rlist vr-pros">${rs.pros.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
      ${rs.cons.length ? `<h4 class="nf-h">A tener en cuenta</h4><ul class="rlist vr-cons">${rs.cons.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
      <p class="rnote">${CRIT}</p></div>`;
    x += P.finCard(z, it.ri, false);
    x += `<div class="btn-row"><button class="btn primary" data-act="vrreport">Ver informe en la aplicación</button><button class="btn" data-act="vrpdf"${window.ARM_HOSTED ? ' disabled title="En esta vista no se pueden descargar archivos"' : ''}>Descargar PDF</button></div>`;
    if (window.ARM_HOSTED) x += `<p class="rnote">La descarga en PDF funciona en la versión completa (https://feystruc.github.io).</p>`;
    return x;
  }
  function change(t) {
    const z = ARM.viasRutas.model(), rp = rep(z), k = t.dataset.k;
    if (k === 'repRoute') { rp.route = t.value === 'auto' ? 'auto' : +t.value; return true; }
    if (k === 'repCn') { rp.cn = t.checked; return true; }
    if (k === 'repOth') { rp.others = t.checked; view.ready = false; return true; }
    if (k === 'repTan') { rp.tan = t.checked; return true; }
    return null;
  }
  function click(act) {
    const fname = () => { const ev = evaluate(), it = ev.items.length ? shown(ev) : null; return `Informe ${it ? it.r.name : 'ruta'}.pdf`.replace(/[\/:*?"<>|]/g, '-'); };
    if (act === 'vrreport') { ARM.report.openDoc(build, { pdf: fname() }); return false; }
    if (act === 'vrpdf') { ARM.report.openDoc(build, { pdf: fname(), autoPdf: true }); return false; }
    return null;
  }

  /* ---------- informe completo ---------- */
  function curveSteps(cv, prev, fa, it) {
    const h2 = dms(cv.D / 2, 2);
    let raw = cv.azOut - cv.azIn, adj = '';
    if (raw > 180) { raw -= 360; adj = ' − 360°'; } else if (raw < -180) { raw += 360; adj = ' + 360°'; }
    let h = `<p>Curva circular simple a la ${cv.dir === 'D' ? 'derecha' : 'izquierda'} en el vértice ${esc(cv.name)}.</p>`;
    h += F.eqLine('Δ =', `Az<sub>salida</sub> − Az<sub>entrada</sub> = ${dms(cv.azOut, 0)} − ${dms(cv.azIn, 0)}${adj} = ${dms(raw, 2)} → Δ = <b>${dms(Math.abs(raw), 2)}</b> a la ${raw >= 0 ? 'derecha (positivo)' : 'izquierda (negativo)'}`, '');
    h += F.eqLine('G =', `2·arcsen(c / 2R) = 2·arcsen(${trim(cv.c, 2)} / (2·${trim(cv.R, 3)})) = <b>${dms(cv.G, 2)}</b>`, '');
    h += F.eqLine('T =', `R·tan(Δ/2) = ${trim(cv.R, 3)}·tan(${h2}) = <b>${num(cv.T, 3)} m</b>`, '');
    h += fa.arc ? F.eqLine('Lc =', `π·R·Δ / 180 = π·${trim(cv.R, 3)}·${trim(cv.D, 4)} / 180 = <b>${num(cv.Lc, 3)} m</b>`, '') : F.eqLine('Lc =', `c·Δ / G = ${trim(cv.c, 2)}·${trim(cv.D, 4)} / ${trim(cv.G, 4)} = <b>${num(cv.Lc, 3)} m</b>`, '');
    h += F.eqLine('CL =', `2R·sen(Δ/2) = 2·${trim(cv.R, 3)}·sen(${h2}) = <b>${num(cv.CL, 3)} m</b>`, '');
    h += F.eqLine('E =', `R·(1/cos(Δ/2) − 1) = ${trim(cv.R, 3)}·(1/cos(${h2}) − 1) = <b>${num(cv.E, 3)} m</b>`, '');
    h += F.eqLine('M =', `R·(1 − cos(Δ/2)) = ${trim(cv.R, 3)}·(1 − cos(${h2})) = <b>${num(cv.M, 3)} m</b>`, '');
    const from = prev ? `Abs. PT de C${prev.num} + recta = ${trim(prev.absPT, 3)} + ${num(cv.before, 3)}` : `Abs. de ${esc(it.r.pts[0].name)} + recta = ${trim(fa.abs0, 3)} + ${num(cv.before, 3)}`;
    h += F.eqLine('Abs. PC =', `${from} = <b>${absK(cv.absPC, 3)}</b>`, '');
    h += F.eqLine('Abs. PT =', `Abs. PC + Lc = ${trim(cv.absPC, 3)} + ${num(cv.Lc, 3)} = <b>${absK(cv.absPT, 3)}</b>`, '');
    h += F.eqLine('Deflexión por metro =', `Δ / (2·Lc) = ${trim(cv.D, 4)} / (2·${num(cv.Lc, 3)}) = ${trim(cv.D / (2 * cv.Lc), 6)}°/m`, '');
    h += `<div class="vr-two"><div><h4>Elementos</h4>${paramsHtml(cv)}</div><div><h4>Coordenadas (N ; E)</h4>${coordHtml(cv)}<h4>Deflexiones desde el PC</h4>${deflHtml(cv)}</div></div>`;
    return h;
  }
  function build() {
    const ev = evaluate(), z = ev.z, rp = rep(z);
    const doc = { name: 'Informe final de la ruta', sub: 'Plano general de las curvas horizontales', steps: [] };
    if (!ev.items.length) { doc.msg = 'Traza las rutas en la vista «Planta (plano)».'; return doc; }
    const it = shown(ev), fa = it.fa, W = 900, H = 600;
    const T = fitT(contentBox(it, z, rp.others !== false, ev), W, H, 10, 10);
    doc.fig = `<svg viewBox="0 0 ${W} ${H}" class="fig soilfig vifig" xmlns="http://www.w3.org/2000/svg">${drawPlan(W, H, it, ev, T, { cn: !!rp.cn, others: rp.others !== false, tan: rp.tan !== false, sel: null, footer: false })}</svg>`;
    const ps = planScale(it, z);
    doc.caption = `Escala de dibujo recomendada 1:${trim(ps.E, 0)} en hoja ${ps.sheet} (la ruta ocupa ${num(Math.max(...it.r.pts.map(p => p.x)) - Math.min(...it.r.pts.map(p => p.x)), 0)} × ${num(Math.max(...it.r.pts.map(p => p.y)) - Math.min(...it.r.pts.map(p => p.y)), 0)} m; se necesita 1:${num(ps.need, 0)}). ${esc(it.r.name)}: eje de la ruta con sus curvas (rojo), tangentes y PI (gris)${rp.cn && PL().cn ? ', curvas de nivel' : ''}${rp.others !== false && ev.items.length > 1 ? ', otras rutas en gris' : ''}. Números sobre el eje: abscisas.`;
    if (ev.items.length > 1) {
      const rs = reasons(ev);
      doc.steps.push({ title: 'Selección de la ruta', html: `<p>Se trazaron ${ev.items.length} rutas. Se recomienda <b>${esc(ev.best.r.name)}</b>${it !== ev.best ? ` (este informe muestra «${esc(it.r.name)}», elegida en el panel)` : ''}.</p>${criteriaTable(ev)}
        ${rs.pros.length ? `<h4>A favor</h4><ul class="rlist">${rs.pros.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}${rs.cons.length ? `<h4>A tener en cuenta</h4><ul class="rlist">${rs.cons.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}<p class="rnote">${CRIT}</p>` });
    }
    const real = fa.curves.filter(cv => !cv.none);
    doc.steps.push({ title: 'Cuadro de elementos de las curvas', html: `${real.length ? cuadroHtml(fa, false) : '<p>La ruta no tiene curvas.</p>'}<p>Longitud de la poligonal: <b>${num(fa.Lpoly, 2)} m</b>. Longitud de la ruta con curvas: <b>${num(fa.Lfin, 2)} m</b>. ${fa.arc ? 'Longitud de curva por arco, Lc = π·R·Δ/180' : 'Longitud de curva por cuerdas, Lc = c·Δ/G'}; T = R·tan(Δ/2).</p>` +
      fa.segs.map(sg => `<p class="rnote">Tramo ${esc(it.r.pts[sg.i].name)}–${esc(it.r.pts[sg.i + 1].name)}: ${num(sg.L, 2)} m − tangentes = recta de ${num(sg.free, 2)} m ${sg.ok ? '✓' : '✗ (las curvas se traslapan)'}</p>`).join('') });
    real.forEach((cv, k) => {
      const Tc = fitT(curveBox(cv), 640, 380, 10, 10);
      const fig = `<svg viewBox="0 0 640 380" class="fig soilfig vifig" xmlns="http://www.w3.org/2000/svg">${drawPlan(640, 380, it, ev, Tc, { cn: false, others: false, tan: true, sel: cv.num, footer: false })}</svg>`;
      doc.steps.push({ title: `Curva ${cv.num} · vértice ${cv.name}`, html: `<figure class="rfig">${fig}<figcaption>Curva ${cv.num} (escala de dibujo 1:${trim(curveScale(cv).E, 0)} en hoja A4): eje (rojo), tangentes (gris), radios (azul), externa (naranja) y estaciones de replanteo.</figcaption></figure>` + curveSteps(cv, real[k - 1], fa, it) });
    });
    return doc;
  }

  ARM.viasInforme = { figure, panel, change, click, evaluate, reasons, criteriaTable, CRIT, build, reset: () => { sel = null; shownKey = ''; view.ready = false; } };
})(window.ARM = window.ARM || {});
