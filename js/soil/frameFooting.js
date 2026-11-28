/* FEYStruc — modo Suelos: pórtico + zapatas (fase 1).
   Las reacciones de los apoyos del pórtico dibujado en Estructuras son las cargas de las zapatas.
   Para cada zapata: carga y momento en la base (con el peso propio y el del relleno), excentricidad, presiones de contacto,
   capacidad portante (Terzaghi, Meyerhof o ecuación general, con footing.js) y asentamiento elástico (footingSettle.js);
   luego, asentamientos diferenciales y distorsión angular entre zapatas vecinas.
   Solo la parte geotécnica: el diseño estructural en concreto de la zapata no se incluye.
   Unidades internas: kN, m, kPa, kN/m³. */
(function (ARM) {
  'use strict';
  const U = ARM.units, S = ARM.soil, F = ARM.fmt;
  const ok = v => v != null && isFinite(v);
  const Hh = () => ARM.soilUI.h;

  /* ================= datos ================= */
  function defaults() {
    return {
      shape: 'cuadrada', B: null, ratio: 1.5, Df: null, hf: null, bc: null, gc: 24, selfW: true, design: false,
      cond: 'drenado', c: null, phi: null, cu: null, g: null, gsat: null, gw: 9.81, nfOn: false, Dw: null,
      method: 'meyerhof', FS: null,
      Es: null, mu: null, Sadm: null, dlim: 500,
      over: {}, // ancho propio de cada zapata (por nudo)
    };
  }
  function model() {
    if (!S.model.pz) S.model.pz = defaults();
    const d = defaults(), m = S.model.pz;
    Object.keys(d).forEach(k => { if (!(k in m)) m[k] = d[k]; });
    return m;
  }
  const LIMITS = [[150, '1/150 · daño estructural'], [300, '1/300 · fisuras en muros'], [500, '1/500 · límite seguro usual'], [750, '1/750 · equipos sensibles']];

  /* ================= apoyos del pórtico ================= */
  /** Apoyos que llevan zapata: los que transmiten la carga hacia abajo (no los apoyos en una pared). */
  function supports() {
    const M = ARM.M, mdl = M.model, res = ARM.app && ARM.app.result();
    if (!mdl.members.length) return { err: 'Dibuja un pórtico en el modo Estructuras (o carga un ejemplo de este tema). Sus reacciones serán las cargas de las zapatas.', incomplete: true };
    if (!res || !res.ok) return { err: 'El pórtico del modo Estructuras no tiene solución: revísalo primero.' };
    const list = [];
    res.reactions.forEach(rr => {
      const sp = mdl.supports.find(s => s.node === rr.node), nd = M.node(rr.node);
      if (!sp || !nd) return;
      const ang = (((sp.angle || 0) % 360) + 360) % 360;
      if (!(ang < 1 || ang > 359)) return;
      list.push({ id: rr.node, name: M.nodeLabel(rr.node), x: nd.x, y: nd.y, type: sp.type, P: rr.Ry, H: rr.Rx, Mr: rr.hasM ? rr.M : 0, hasM: !!rr.hasM });
    });
    if (!list.length) return { err: 'El pórtico no tiene apoyos que descarguen hacia abajo (los apoyos en una pared no llevan zapata).' };
    list.sort((a, b) => a.x - b.x);
    return { list };
  }

  /* ================= cálculo de una zapata ================= */
  /** peso total del suelo por unidad de área desde la superficie hasta la profundidad d */
  function soilWeight(z, d) {
    if (!(d > 0)) return 0;
    const nf = z.nfOn && ok(z.Dw) ? z.Dw : null;
    if (nf == null || d <= nf) return z.g * d;
    return z.g * nf + (z.gsat > 0 ? z.gsat : z.g) * (d - nf);
  }
  function calcOne(z, f, Bover) {
    const out = { f, errors: [], warnings: [] };
    const miss = m => { out.errors.push(m); out.incomplete = true; };
    const ov = z.over && z.over[f.id];
    const B = Bover != null ? Bover : ov && ov.B > 0 ? ov.B : z.B;
    if (!(B > 0)) { miss(z.design ? 'Completa los datos para dimensionar.' : 'Indica el ancho B de las zapatas.'); return out; }
    const L = z.shape === 'cuadrada' ? B : (z.ratio > 0 ? z.ratio : 1) * B;
    if (!ok(z.Df) || z.Df <= 0) miss('Indica la profundidad de desplante Df.');
    if (!(z.g > 0)) miss('Indica el peso unitario γ del suelo.');
    if (z.selfW) {
      if (!(z.hf > 0)) miss('Indica el espesor h de la zapata (o desactiva el peso propio).');
      if (!(z.bc > 0)) miss('Indica el lado c de la columna (o desactiva el peso propio).');
    }
    if (out.errors.length) return out;
    if (z.selfW && z.hf > z.Df) { out.errors.push('El espesor de la zapata no puede ser mayor que Df.'); return out; }
    Object.assign(out, { B, L, A: B * L });
    // cargas en la base
    out.Wf = z.selfW ? z.gc * B * L * z.hf : 0;
    out.Ws = z.selfW ? soilWeight(z, z.Df - z.hf) * Math.max(0, B * L - z.bc * z.bc) : 0;
    out.Q = f.P + out.Wf + out.Ws;
    if (!(out.Q > 0)) { out.errors.push(`La zapata ${f.name} queda en tracción (la reacción es hacia abajo): no se puede apoyar sobre el suelo.`); return out; }
    // momento en la base (antihorario +): el pórtico le aplica a la zapata −M y −Rx en el nudo, a Df sobre la base
    out.Mb = -f.Mr + f.H * z.Df;
    out.eS = -out.Mb / out.Q; // posición de la resultante (+ hacia la derecha)
    out.e = Math.abs(out.eS);
    const zz = {
      shape: z.shape === 'cuadrada' ? 'cuadrada' : 'rectangular', B, L, Df: z.Df, design: false,
      cond: z.cond, c: z.c, phi: z.phi, cu: z.cu, g: z.g, gsat: z.gsat, gw: z.gw || 9.81, nfOn: z.nfOn, Dw: z.Dw, nfAlt: [], nfNone: false,
      method: z.method, failure: 'general', ngT: 'formula', ngG: 'vesic', fac: 'libro', twoWay: 'casos',
      Q: out.Q, MB: out.e * out.Q, ML: 0, H: Math.abs(f.H), FS: z.FS,
      st: { q0: null, Es: z.Es, mu: z.mu, Hel: null, Sadm: z.Sadm, clay: { on: false } },
    };
    out.zz = zz;
    const r = ARM.soilFooting.analyze(zz);
    out.r = r;
    if (r.errors.length) { out.errors.push(...r.errors); out.incomplete = r.incomplete; return out; }
    out.warnings.push(...r.warnings);
    if (z.Es > 0 && ok(z.mu)) {
      const s = ARM.soilFootingSettle.settle(zz);
      if (!s.errors.length) out.s = s; else out.warnings.push(...s.errors);
    }
    // comprobaciones
    out.full = out.e <= B / 6 + 1e-9;
    out.okFS = r.FSQ >= r.FSreq - 1e-9;
    out.okq = r.press && r.press.qmax != null ? r.press.qmax <= r.qadm + 1e-9 : true;
    out.okS = out.s && z.Sadm > 0 ? out.s.S <= z.Sadm + 1e-12 : null;
    out.ok = out.okFS && out.okq && out.full && out.okS !== false;
    return out;
  }
  /** menor B (cada 5 cm) que cumple FS, q máx ≤ q adm, e ≤ B/6 y el asentamiento admisible */
  function designOne(z, f) {
    const tries = [];
    let last = null;
    for (let B = 0.5; B <= 8.0001; B += 0.05) {
      const Bt = Math.round(B * 100) / 100, o = calcOne(z, f, Bt);
      if (o.errors.length) { if (o.incomplete) return o; last = o; continue; }
      tries.push(o);
      if (o.ok) { o.design = { prev: last && !last.errors.length ? last : null, B: Bt }; return o; }
      last = o;
    }
    const o = last || calcOne(z, f, 8);
    o.errors = o.errors.length ? o.errors : [`No se encontró un ancho hasta 8 m que cumpla todas las condiciones en la zapata ${f.name}.`];
    return o;
  }
  function run() {
    const z = model(), sp = supports();
    if (sp.err) return { errors: [sp.err], incomplete: sp.incomplete, z };
    const rows = sp.list.map(f => (z.design ? designOne(z, f) : calcOne(z, f)));
    const out = { z, rows, errors: [], warnings: [] };
    const firstErr = rows.find(o => o.errors.length);
    if (firstErr) { out.errors = firstErr.errors; out.incomplete = firstErr.incomplete; }
    // asentamientos diferenciales entre zapatas vecinas
    out.diffs = [];
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i], b = rows[i + 1];
      if (!a.s || !b.s) continue;
      const Lab = Math.abs(b.f.x - a.f.x);
      if (!(Lab > 0)) continue;
      const d = Math.abs(a.s.S - b.s.S);
      out.diffs.push({ a, b, L: Lab, d, beta: d / Lab, ok: d / Lab <= 1 / (z.dlim || 500) + 1e-12 });
    }
    return out;
  }

  /* ================= dibujo: el pórtico sobre el terreno con sus zapatas ================= */
  const sh = (k, v, d = 2) => U.showTrim(k, v, d, false);
  function figure(W, Hh0, cls) {
    const R = run(), z = R.z, mdl = ARM.M.model;
    if (!mdl.members.length || !R.rows) {
      return { svg: `<svg viewBox="0 0 ${W} ${Hh0}" class="${cls} soilfig" xmlns="http://www.w3.org/2000/svg"></svg>`, hint: R.errors.join('<br>') };
    }
    const rows = R.rows, nodes = mdl.nodes;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const Df = z.Df > 0 ? z.Df : 1;
    const Bof = o => (o.B > 0 ? o.B : z.B > 0 ? z.B : 1);
    rows.forEach(o => { x0 = Math.min(x0, o.f.x - Bof(o) / 2); x1 = Math.max(x1, o.f.x + Bof(o) / 2); });
    const yg = Math.min(...rows.map(o => o.f.y));
    const Hf = Math.max(y1 - yg, 1), hp = Math.max(1.1 * Df, 0.12 * Math.max(Hf, x1 - x0)); // altura del diagrama de presiones (mundo)
    const bottom = yg - Df - hp - 0.15 * Hf;
    const mt = 46, mb = 34, ml = 40, mr = 40;
    const k = Math.min((W - ml - mr) / Math.max(x1 - x0, 1e-6), (Hh0 - mt - mb) / Math.max(y1 - bottom, 1e-6));
    const X = x => ml + (W - ml - mr - (x1 - x0) * k) / 2 + (x - x0) * k, Y = y => mt + (y1 - y) * k;
    let g = '';
    // terreno
    const gy = Y(yg);
    g += `<rect x="0" y="${gy}" width="${W}" height="${Hh0 - gy}" class="ic-soil"/><line x1="0" y1="${gy}" x2="${W}" y2="${gy}" class="ic-ground"/>`;
    if (z.nfOn && ok(z.Dw)) {
      const y = Y(yg - z.Dw);
      g += `<rect x="0" y="${y}" width="${W}" height="${Hh0 - y}" class="zp-wet"/><line x1="0" y1="${y}" x2="${W}" y2="${y}" class="sp-nf"/><path d="M${38} ${y - 11}h14l-7 10z" class="sp-nftri"/><text class="sp-nft" x="${56}" y="${y - 3}">NF</text>`;
    }
    // barras del pórtico
    mdl.members.forEach(b => {
      const a = ARM.M.node(b.n1), c = ARM.M.node(b.n2);
      if (a && c) g += `<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(c.x)}" y2="${Y(c.y)}" class="pz-mem"/>`;
    });
    // zapatas
    const qAll = Math.max(1e-9, ...rows.map(o => (o.r && o.r.press && o.r.press.qmax) || 0));
    rows.forEach(o => {
      const B = Bof(o), xc = o.f.x, hf = z.selfW && z.hf > 0 ? z.hf : Math.min(0.4, 0.4 * Df), bc = z.bc > 0 ? z.bc : Math.max(0.3, 0.2 * B);
      const yb = Y(yg - Df), yt = Y(yg - Df + hf);
      g += `<rect x="${X(xc - bc / 2)}" y="${Y(o.f.y)}" width="${bc * k}" height="${Math.max(0, yt - Y(o.f.y))}" class="zp-col"/>`;
      g += `<rect x="${X(xc - B / 2)}" y="${yt}" width="${B * k}" height="${yb - yt}" class="zp-foot"/>`;
      g += `<circle cx="${X(o.f.x)}" cy="${Y(o.f.y)}" r="3.4" class="pz-node"/>`;
      // presiones
      const p = o.r && !o.errors.length && o.r.press;
      if (p && p.qmax != null) {
        const kq = hp * k * 0.8 / qAll, xl = X(xc - B / 2), xr = X(xc + B / 2);
        const right = o.eS >= 0; // la presión máxima del lado de la resultante
        let poly;
        if (p.kind === 'triangulo') {
          const cL = p.contact * k;
          poly = right ? `${xr - cL},${yb} ${xr},${yb} ${xr},${yb + p.qmax * kq}` : `${xl},${yb} ${xl + cL},${yb} ${xl},${yb + p.qmax * kq}`;
        } else {
          const qL = right ? p.qmin : p.qmax, qR = right ? p.qmax : p.qmin;
          poly = `${xl},${yb} ${xr},${yb} ${xr},${yb + qR * kq} ${xl},${yb + qL * kq}`;
        }
        g += `<polygon points="${poly}" class="zp-press"/>`;
        g += `<text class="sp-dv" x="${right ? xr + 4 : xl - 4}" y="${yb + p.qmax * kq}" text-anchor="${right ? 'start' : 'end'}">${sh('press', p.qmax, 1)}</text>`;
        if (p.kind !== 'triangulo' && p.qmin > 0 && Math.abs(p.qmax - p.qmin) > 1e-6 * p.qmax) g += `<text class="sp-dv" x="${right ? xl - 4 : xr + 4}" y="${yb + p.qmin * kq + 4}" text-anchor="${right ? 'end' : 'start'}">${sh('press', p.qmin, 1)}</text>`;
      }
      // rótulos
      const lx = X(xc), ly = Y(yg) - 8;
      const st = o.errors.length ? '' : o.ok ? 'pz-ok' : 'pz-bad';
      g += `<text class="pz-name" x="${lx}" y="${yb + (p && p.qmax != null ? p.qmax * hp * k * 0.8 / qAll : 0) + 18}" text-anchor="middle">Zapata ${o.f.name}</text>`;
      if (!o.errors.length) {
        g += `<text class="zp-dimt" x="${lx + bc * k / 2 + 6}" y="${ly - 14}">Q = ${sh('force', o.Q, 1)}</text>`;
        g += `<text class="zp-dimt" x="${lx + bc * k / 2 + 6}" y="${ly}">${z.shape === 'cuadrada' ? `B = ${sh('length', B)}` : `${sh('length', B)} × ${sh('length', o.L)}`}</text>`;
        g += `<text class="pz-st ${st}" x="${lx}" y="${yb + (p && p.qmax != null ? p.qmax * hp * k * 0.8 / qAll : 0) + 33}" text-anchor="middle">FS = ${U.trim(o.r.FSQ, 2)}${o.s ? ` · S = ${U.show('disp', o.s.S, 1)}` : ''}</text>`;
      }
    });
    // cota Df
    const xd = 16;
    g += `<line x1="${xd}" y1="${Y(yg)}" x2="${xd}" y2="${Y(yg - Df)}" class="zp-dim"/><path d="M${xd - 4} ${Y(yg)}h8M${xd - 4} ${Y(yg - Df)}h8" class="zp-dim"/><text class="zp-dimt" x="${xd + 5}" y="${(Y(yg) + Y(yg - Df)) / 2 + 4}">Df</text>`;
    const svg = `<svg viewBox="0 0 ${W} ${Hh0}" class="${cls || 'fig'} soilfig" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
    if (R.errors.length) return R.incomplete ? { svg, hint: R.errors.join('<br>') } : { svg, msg: R.errors.join('<br>') };
    return { svg };
  }

  /* ================= panel ================= */
  function sel(label, k, cur, items) {
    return `<label class="field"><span>${label}</span><select data-k="${k}">${items.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }
  function panel() {
    const z = model(), h = Hh(), ul = U.u('length'), up = U.u('press'), ug = U.u('gamma');
    const sp = supports(), R = run();
    const on3 = ARM.soilFrameFooting3d && ARM.soilFrameFooting3d.isOn();
    let x = ARM.soilFrameFooting3d ? h.seg('view', on3 ? '3d' : '2d', [['2d', 'Vista plana'], ['3d', 'Vista 3D animada']]) : '';
    x += `<div class="card"><h3>Pórtico <small>del modo Estructuras</small></h3>`;
    if (sp.err) x += `<p class="empty-note">${h.esc(sp.err)}</p><button class="btn block" data-act="gotoStruct">Ir a Estructuras</button>`;
    else {
      x += `<p class="rnote">Las reacciones de los apoyos son las cargas que cada columna le pasa a su zapata. Si cambias el pórtico en Estructuras, aquí se actualiza solo.</p>
        <table class="rtbl soil-res"><tr><th>Apoyo</th><th>R<sub>y</sub></th><th>R<sub>x</sub></th><th>M</th></tr>
        ${sp.list.map(f => `<tr><td><b>${h.esc(f.name)}</b></td><td>${U.show('force', f.P, 2, false)}</td><td>${U.show('force', f.H, 2, false)}</td><td>${f.hasM ? U.show('moment', f.Mr, 2, false) : '—'}</td></tr>`).join('')}
        </table><p class="rnote">${U.u('force')} y ${U.u('moment')} · R<sub>x</sub> + →, R<sub>y</sub> + ↑, M + antihorario.</p>
        <button class="btn block" data-act="gotoStruct">Editar el pórtico en Estructuras</button>`;
    }
    x += '</div>';
    x += `<div class="card"><h3>Zapatas</h3>
      ${h.seg('shape', z.shape, [['cuadrada', 'Cuadradas'], ['rectangular', 'Rectangulares']])}
      <label class="check"><input type="checkbox" data-k="design"${z.design ? ' checked' : ''}> Calcular el ancho B necesario de cada zapata</label>
      <div class="grid2">
        ${z.design ? '' : h.num('Ancho B (todas)', 'data-k="B"', 'length', z.B, ul)}
        ${z.shape === 'rectangular' ? h.num('Relación L/B', 'data-k="ratio"', null, z.ratio, '') : ''}
        ${h.num('Profundidad de desplante Df', 'data-k="Df"', 'length', z.Df, ul)}
      </div>
      ${z.shape === 'rectangular' ? `<p class="rnote">B va en el plano del pórtico (la dirección del momento) y L perpendicular a él.</p>` : ''}
      <label class="check"><input type="checkbox" data-k="selfW"${z.selfW ? ' checked' : ''}> Incluir el peso de la zapata y del relleno sobre ella</label>
      ${z.selfW ? `<div class="grid2">${h.num('Espesor h de la zapata', 'data-k="hf"', 'length', z.hf, ul)}${h.num('Lado c de la columna', 'data-k="bc"', 'length', z.bc, ul)}${h.num('γ del concreto', 'data-k="gc"', 'gamma', z.gc, ug)}</div>` : ''}
      ${!z.design && !sp.err && sp.list.length > 1 ? `<details class="pz-over"><summary>Ancho propio de alguna zapata</summary>
        ${sp.list.map(f => `<div class="pt-row"><span class="pt-lab">${h.esc(f.name)}</span>${h.num('B', `data-ob="${f.id}" placeholder="${z.B > 0 ? U.showTrim('length', z.B, 3, false) : 'el de todas'}"`, 'length', z.over[f.id] ? z.over[f.id].B : null, ul)}</div>`).join('')}
        <p class="rnote">Vacío = el ancho de todas.</p></details>` : ''}
    </div>`;
    x += `<div class="card"><h3>Suelo de apoyo</h3>
      ${h.seg('cond', z.cond, [['drenado', 'Drenado (c′, φ′)'], ['nodrenado', 'No drenado (cu, φ = 0)']])}
      <div class="grid2">
        ${z.cond === 'drenado' ? h.num('Cohesión c′', 'data-k="c"', 'press', z.c, up) + h.num('Ángulo de fricción φ′', 'data-k="phi"', null, z.phi, '°') : h.num('Resistencia no drenada cu', 'data-k="cu"', 'press', z.cu, up) + '<span></span>'}
        ${h.num('γ (sobre el NF)', 'data-k="g"', 'gamma', z.g, ug)}${h.num('γ<sub>sat</sub> (bajo el NF)', 'data-k="gsat" placeholder="si hay NF"', 'gamma', z.gsat, ug)}
      </div>
      <label class="check"><input type="checkbox" data-k="nfOn"${z.nfOn ? ' checked' : ''}> Hay nivel freático</label>
      ${z.nfOn ? `<div class="grid2">${h.num('Profundidad del NF', 'data-k="Dw"', 'length', z.Dw, ul)}${h.num('γ<sub>w</sub>', 'data-k="gw"', 'gamma', z.gw, ug)}</div>` : ''}
    </div>`;
    x += `<div class="card"><h3>Capacidad portante</h3>
      ${h.seg('method', z.method, [['terzaghi', 'Terzaghi'], ['meyerhof', 'Meyerhof'], ['general', 'Ecuación general']])}
      <div class="grid2">${h.num('Factor de seguridad', 'data-k="FS" placeholder="3"', null, z.FS, '')}<span></span></div>
      ${z.method === 'terzaghi' && z.shape === 'rectangular' ? '<p class="rnote">Terzaghi no tiene ecuación para zapatas rectangulares: usa Meyerhof o la ecuación general.</p>' : ''}
    </div>`;
    x += `<div class="card"><h3>Asentamientos <small>opcional</small></h3>
      <div class="grid2">${h.num('Módulo de elasticidad del suelo E<sub>s</sub>', 'data-k="Es"', 'press', z.Es, up)}${h.num('Relación de Poisson μ', 'data-k="mu"', null, z.mu, '')}
      ${h.num('Asentamiento admisible', 'data-k="Sadm"', 'disp', z.Sadm, U.u('disp'))}${sel('Distorsión angular admisible', 'dlim', z.dlim, LIMITS)}</div>
      <p class="rnote">Asentamiento elástico en el centro de cada zapata (área flexible). Con dos o más zapatas se revisan el asentamiento diferencial y la distorsión angular δ/L entre vecinas.</p>
    </div>`;
    if (R.errors.length && (!R.rows || !R.rows.length || R.rows.every(o => o.errors.length))) return x + h.msgCard(R);
    if (R.rows && R.rows.length) {
      const p = v => U.show('press', v, 1, false);
      x += `<div class="card"><h3>Resultados</h3><div class="tblwrap"><table class="rtbl soil-res">
        <tr><th>Zapata</th><th>B${z.shape === 'rectangular' ? ' × L' : ''}</th><th>Q</th><th>e</th><th>q<sub>máx</sub></th><th>q<sub>adm</sub></th><th>FS</th>${R.rows.some(o => o.s) ? `<th>S</th>` : ''}<th></th></tr>
        ${R.rows.map(o => o.errors.length ? `<tr><td><b>${h.esc(o.f.name)}</b></td><td colspan="8" class="badv">${h.esc(o.errors[0])}</td></tr>` : `<tr>
          <td><b>${h.esc(o.f.name)}</b></td><td>${U.showTrim('length', o.B, 2, false)}${z.shape === 'rectangular' ? ' × ' + U.showTrim('length', o.L, 2, false) : ''}</td>
          <td>${U.show('force', o.Q, 1, false)}</td><td class="${o.full ? '' : 'badv'}">${U.showTrim('length', o.e, 3, false)}</td>
          <td class="${o.okq ? '' : 'badv'}">${o.r.press && o.r.press.qmax != null ? p(o.r.press.qmax) : '—'}</td><td>${p(o.r.qadm)}</td>
          <td class="${o.okFS ? 'okv' : 'badv'}"><b>${U.trim(o.r.FSQ, 2)}</b></td>${R.rows.some(q => q.s) ? `<td class="${o.okS === false ? 'badv' : ''}">${o.s ? U.show('disp', o.s.S, 1, false) : '—'}</td>` : ''}
          <td class="${o.ok ? 'okv' : 'badv'}">${o.ok ? '✓' : '✗'}</td></tr>`).join('')}
        </table></div>
        <p class="rnote">B y e en ${ul}; Q en ${U.u('force')}; presiones en ${up}${R.rows.some(o => o.s) ? `; S en ${U.u('disp')}` : ''}. ✓ = cumple FS, q<sub>máx</sub> ≤ q<sub>adm</sub>, e ≤ B/6${z.Sadm > 0 ? ' y S ≤ S<sub>adm</sub>' : ''}.</p>`;
      if (R.diffs.length) {
        x += `<h4 class="nf-h">Asentamiento diferencial</h4><table class="rtbl soil-res"><tr><th>Entre</th><th>δ</th><th>L</th><th>δ/L</th><th></th></tr>
          ${R.diffs.map(d => `<tr><td>${h.esc(d.a.f.name)}–${h.esc(d.b.f.name)}</td><td>${U.show('disp', d.d, 1, false)}</td><td>${U.showTrim('length', d.L, 2, false)}</td><td>1/${d.beta > 0 ? Math.round(1 / d.beta) : '∞'}</td><td class="${d.ok ? 'okv' : 'badv'}">${d.ok ? '✓' : '✗'}</td></tr>`).join('')}
          </table><p class="rnote">Distorsión admisible 1/${z.dlim}.</p>`;
      }
      const warns = [...new Set(R.rows.flatMap(o => o.warnings))];
      x += warns.map(w => `<p class="rnote">${h.esc(w)}</p>`).join('');
      if (!R.errors.length) x += `<button class="btn primary block" data-act="report">Ver paso a paso</button>`;
      x += '</div>';
      if (R.errors.length) x += h.msgCard(R);
    }
    return x;
  }
  function change(t) {
    const z = model(), h = Hh(), k = t.dataset.k;
    if (t.dataset.ob != null) {
      const v = h.read(t, 'length', { allowNull: true, min: 0 });
      if (v === undefined) return true;
      if (v > 0) z.over[t.dataset.ob] = { B: v }; else delete z.over[t.dataset.ob];
      return true;
    }
    if (!k) return false;
    if (k === 'nfOn' || k === 'design' || k === 'selfW') { z[k] = t.checked; return true; }
    if (k === 'dlim') { z.dlim = +t.value; return true; }
    const kind = { B: 'length', Df: 'length', hf: 'length', bc: 'length', Dw: 'length', c: 'press', cu: 'press', Es: 'press', g: 'gamma', gsat: 'gamma', gw: 'gamma', gc: 'gamma', Sadm: 'disp', phi: null, FS: null, ratio: null, mu: null }[k];
    if (kind === undefined && !(k in { phi: 1, FS: 1, ratio: 1, mu: 1 })) return false;
    const v = h.read(t, kind, { allowNull: true, min: 0 });
    if (v === undefined) return true;
    z[k] = v;
    return true;
  }
  function click(act, b) {
    const z = model();
    if (act === 'seg:view') { ARM.soilFrameFooting3d.setOn(b.dataset.segv === '3d'); ARM.soilUI.refresh(); return false; }
    if (act.indexOf('seg:') === 0) { z[act.slice(4)] = b.dataset.segv; return true; }
    if (act === 'report') { ARM.report.openDoc(build); return false; }
    if (act === 'gotoStruct') { ARM.soilUI.setMode('est'); return false; }
    return false;
  }

  /* ================= paso a paso ================= */
  const n = (k, v, dec = 4) => F.q(k, v, dec), nu = (k, v, dec = 4) => F.qu(k, v, dec), t4 = v => U.trim(v, 4);
  const eq = F.eqLine, pn = (k, v) => F.paren(n(k, v), v);
  function capHtml(o) {
    const r = o.r, z = o.zz, up = U.u('press');
    let h = '';
    h += eq('Sobrecarga en la base:', `q = ${r.case === 1 ? `γD<sub>1</sub> + γ′D<sub>2</sub>` : 'γD<sub>f</sub>'} = <b>${nu('press', r.q)}</b>`, '');
    if (r.eccentric) h += eq('Ancho efectivo:', `B′ = B − 2e = ${n('length', r.B)} − 2(${n('length', o.e)}) = <b>${nu('length', r.B - 2 * o.e)}</b>`, '');
    h += eq('Factores de capacidad:', `φ = ${U.trim(r.phi, 2)}° → N<sub>c</sub> = ${t4(r.N.Nc)}, N<sub>q</sub> = ${t4(r.N.Nq)}, N<sub>γ</sub> = ${t4(r.N.Ng)}`, '');
    if (z.method === 'terzaghi') {
      const co = r.co;
      h += eq('Terzaghi (cuadrada):', `q<sub>u</sub> = ${t4(co[0])}cN<sub>c</sub> + qN<sub>q</sub> + ${t4(co[1])}γB${r.eccentric ? '′' : ''}N<sub>γ</sub>`, '');
      h += eq('', `q<sub>u</sub> = ${t4(co[0])}(${n('press', r.c)})(${t4(r.N.Nc)}) + (${n('press', r.q)})(${t4(r.N.Nq)}) + ${t4(co[1])}(${n('gamma', r.gN)})(${n('length', r.Bg)})(${t4(r.N.Ng)})`, '');
    } else {
      const f = r.fac;
      h += eq('Factores:', `F<sub>cs</sub> = ${t4(f.cs)}, F<sub>qs</sub> = ${t4(f.qs)}, F<sub>γs</sub> = ${t4(f.gs)}; F<sub>cd</sub> = ${t4(f.cd)}, F<sub>qd</sub> = ${t4(f.qd)}, F<sub>γd</sub> = ${t4(f.gd)}${r.beta > 0 ? `; β = ${U.trim(r.beta, 2)}° → F<sub>ci</sub> = F<sub>qi</sub> = ${t4(f.ci)}, F<sub>γi</sub> = ${t4(f.gi)}` : ''}`, '');
      h += eq('Ecuación general:', `q<sub>u</sub> = cN<sub>c</sub>F<sub>cs</sub>F<sub>cd</sub>F<sub>ci</sub> + qN<sub>q</sub>F<sub>qs</sub>F<sub>qd</sub>F<sub>qi</sub> + ½γB′N<sub>γ</sub>F<sub>γs</sub>F<sub>γd</sub>F<sub>γi</sub>`, '');
      h += eq('', `q<sub>u</sub> = (${n('press', r.c)})(${t4(r.N.Nc)})(${t4(f.cs)})(${t4(f.cd)})(${t4(f.ci)}) + (${n('press', r.q)})(${t4(r.N.Nq)})(${t4(f.qs)})(${t4(f.qd)})(${t4(f.qi)}) + ½(${n('gamma', r.gN)})(${n('length', r.Bp)})(${t4(r.N.Ng)})(${t4(f.gs)})(${t4(f.gd)})(${t4(f.gi)})`, '');
    }
    h += eq('', `q<sub>u</sub> = ${r.terms.map(v => n('press', v)).join(' + ')} = <b>${nu('press', r.qu)}</b>`, '');
    const l1 = U.fromSI('length', 1);
    h += eq('Carga última:', `Q<sub>u</sub> = q<sub>u</sub>·A′ = q<sub>u</sub>·B′·L′ = ${n('press', r.qu)}(${n('length', r.Bp)})(${n('length', r.Lp)}) = ${n('press', r.qu)} × ${t4(r.Ap * l1 * l1)} ${U.u('length')}² = <b>${nu('force', r.Qu)}</b>`, '');
    h += eq('Factor de seguridad:', `FS = Q<sub>u</sub>/Q = ${n('force', r.Qu)}/${n('force', o.Q)} = <b class="${o.okFS ? 'okv' : 'badv'}">${U.trim(r.FSQ, 3)}</b> ${o.okFS ? '≥' : '<'} ${U.trim(r.FSreq, 2)} ${o.okFS ? '✓' : '✗'}`, '');
    h += eq('Capacidad admisible:', `q<sub>adm</sub> = q<sub>u</sub>/FS = ${n('press', r.qu)}/${U.trim(r.FSreq, 2)} = <b>${nu('press', r.qadm)}</b>`, '');
    if (r.press && r.press.qmax != null) h += eq('', `q<sub>máx</sub> = ${n('press', r.press.qmax)} ${o.okq ? '≤' : '>'} q<sub>adm</sub> = ${n('press', r.qadm)} ${o.okq ? '✓' : '✗'}`, up);
    return h;
  }
  function build() {
    const R = run(), z = R.z;
    const doc = { name: 'Pórtico + zapatas', sub: `${z.method === 'terzaghi' ? 'Terzaghi' : z.method === 'meyerhof' ? 'Meyerhof' : 'Ecuación general'} · unidades ${U.sys.name}`, steps: [] };
    if (R.errors.length) { doc.msg = R.errors.join('<br>'); return doc; }
    doc.fig = figure(900, 460, 'fig').svg;
    doc.caption = 'Pórtico con sus zapatas, presiones de contacto bajo cada una y factor de seguridad.';
    const ul = U.u('length');
    // 1. reacciones
    const mdl = ARM.M.model, res = ARM.app.result();
    let h = '<p>El pórtico se resolvió en el modo Estructuras. Las reacciones de cada apoyo son las fuerzas que el suelo le da a la estructura; la columna le transmite a su zapata las mismas fuerzas con sentido contrario.</p>';
    h += `<figure class="rfig">${ARM.render.snapshot(mdl, res, { w: 680, h: 300, reactions: true })}<figcaption>Pórtico y reacciones en los apoyos.</figcaption></figure>`;
    h += `<table class="rtbl"><thead><tr><th>Apoyo</th><th>R<sub>x</sub> (${U.u('force')})</th><th>R<sub>y</sub> (${U.u('force')})</th><th>M (${U.u('moment')})</th></tr></thead><tbody>${R.rows.map(o => `<tr><td>${o.f.name}</td><td>${n('force', o.f.H)}</td><td>${n('force', o.f.P)}</td><td>${o.f.hasM ? n('moment', o.f.Mr) : '0 (articulado)'}</td></tr>`).join('')}</tbody></table><p class="rnote">R<sub>x</sub> + →, R<sub>y</sub> + ↑, M + antihorario.</p>`;
    doc.steps.push({ title: 'Reacciones del pórtico', html: h });
    // 2. datos
    h = `<ul class="rlist"><li>Zapatas ${z.shape === 'cuadrada' ? 'cuadradas' : `rectangulares (L = ${t4(z.ratio)}B; B en el plano del pórtico)`}, desplantadas a D<sub>f</sub> = ${nu('length', z.Df)}.</li>
      ${z.selfW ? `<li>Espesor h = ${nu('length', z.hf)}, columna de ${nu('length', z.bc)} de lado, γ<sub>c</sub> = ${nu('gamma', z.gc)}.</li>` : '<li>No se incluye el peso de la zapata ni del relleno.</li>'}
      <li>Suelo: ${z.cond === 'drenado' ? `c′ = ${nu('press', z.c)}, φ′ = ${U.trim(z.phi, 2)}°` : `c<sub>u</sub> = ${nu('press', z.cu)}, φ = 0`}, γ = ${nu('gamma', z.g)}${z.nfOn ? `, γ<sub>sat</sub> = ${nu('gamma', z.gsat)}, nivel freático a ${nu('length', z.Dw)}` : ', sin nivel freático'}.</li>
      <li>Factor de seguridad requerido: ${U.trim(R.rows[0].r.FSreq, 2)}.</li>
      ${z.Es > 0 ? `<li>Asentamiento: E<sub>s</sub> = ${nu('press', z.Es)}, μ = ${t4(z.mu)}${z.Sadm > 0 ? `, S<sub>adm</sub> = ${F.qu('disp', z.Sadm, 4)}` : ''}; distorsión admisible 1/${z.dlim}.</li>` : ''}</ul>`;
    if (z.design) h += '<p>Se busca el <b>menor ancho B</b> (probando cada 5 cm) con el que la zapata cumple FS ≥ FS requerido, q<sub>máx</sub> ≤ q<sub>adm</sub>, e ≤ B/6 (toda la base comprimida)' + (z.Sadm > 0 && z.Es > 0 ? ' y S ≤ S<sub>adm</sub>' : '') + '.</p>';
    doc.steps.push({ title: 'Datos de las zapatas y del suelo', html: h });
    // 3. cada zapata
    R.rows.forEach(o => {
      const f = o.f, r = o.r, p = r.press;
      let s = '';
      if (o.design) s += `<p class="rnote">Ancho adoptado: B = ${nu('length', o.B)}${o.design.prev ? ` (con B = ${nu('length', o.design.prev.B)} no cumple: ${[!o.design.prev.okFS && 'FS', !o.design.prev.okq && 'q máx > q adm', !o.design.prev.full && 'e > B/6', o.design.prev.okS === false && 'asentamiento'].filter(Boolean).join(', ')})` : ''}.</p>`;
      s += `<h4>Cargas en la base</h4>`;
      if (z.selfW) {
        s += eq('Peso de la zapata:', `W<sub>z</sub> = γ<sub>c</sub>·B·L·h = ${n('gamma', z.gc)}(${n('length', o.B)})(${n('length', o.L)})(${n('length', z.hf)}) = <b>${nu('force', o.Wf)}</b>`, '');
        const dry = !z.nfOn || !ok(z.Dw) || z.Dw >= z.Df - z.hf;
        const gTxt = dry ? `${n('gamma', z.g)}(${n('length', z.Df - z.hf)})` : `[${n('gamma', z.g)}(${n('length', z.Dw)}) + ${n('gamma', z.gsat)}(${n('length', z.Df - z.hf - z.Dw)})]`;
        s += eq('Peso del relleno:', `W<sub>s</sub> = ${dry ? 'γ(D<sub>f</sub> − h)' : '[γD<sub>w</sub> + γ<sub>sat</sub>(D<sub>f</sub> − h − D<sub>w</sub>)]'}(B·L − c²) = ${gTxt}(${n('length', o.B)}·${n('length', o.L)} − ${n('length', z.bc)}²) = <b>${nu('force', o.Ws)}</b>`, '');
        s += eq('Carga vertical:', `Q = R<sub>y</sub> + W<sub>z</sub> + W<sub>s</sub> = ${n('force', f.P)} + ${n('force', o.Wf)} + ${n('force', o.Ws)} = <b>${nu('force', o.Q)}</b>`, '');
      } else s += eq('Carga vertical:', `Q = R<sub>y</sub> = <b>${nu('force', o.Q)}</b>`, '');
      s += eq('Momento en la base:', `M<sub>b</sub> = −M + R<sub>x</sub>·D<sub>f</sub> = ${F.paren(n('moment', -f.Mr), -f.Mr)} + ${pn('force', f.H)}(${n('length', z.Df)}) = <b>${nu('moment', o.Mb)}</b>`, '');
      s += `<p class="rnote">La columna le aplica a la zapata el momento −M y la fuerza horizontal −R<sub>x</sub> en la superficie; respecto al centro de la base, esa fuerza tiene brazo D<sub>f</sub>.${Math.abs(f.H) > 1e-9 && z.method === 'terzaghi' ? ' Terzaghi no considera la inclinación de la carga.' : ''}</p>`;
      s += eq('Excentricidad:', `e = |M<sub>b</sub>|/Q = ${n('moment', Math.abs(o.Mb))}/${n('force', o.Q)} = <b>${nu('length', o.e)}</b>; B/6 = ${nu('length', o.B / 6)} → ${o.full ? 'e ≤ B/6: toda la base está comprimida ✓' : 'e > B/6: parte de la base se despega ✗'}`, '');
      s += `<h4>Presiones de contacto</h4>`;
      if (p.kind === 'uniforme') s += eq('', `q = Q/(B·L) = ${n('force', o.Q)}/(${n('length', o.B)}·${n('length', o.L)}) = <b>${nu('press', p.qmax)}</b>`, '');
      else if (p.kind === 'trapecio') {
        s += eq('', `q<sub>máx, mín</sub> = (Q/(B·L))(1 ± 6e/B) = (${n('force', o.Q)}/(${n('length', o.B)}·${n('length', o.L)}))(1 ± 6·${n('length', o.e)}/${n('length', o.B)})`, '');
        s += eq('', `q<sub>máx</sub> = <b>${nu('press', p.qmax)}</b>, q<sub>mín</sub> = <b>${nu('press', p.qmin)}</b>`, '');
      } else if (p.kind === 'triangulo') {
        s += eq('', `q<sub>máx</sub> = 4Q/(3L(B − 2e)) = 4(${n('force', o.Q)})/(3·${n('length', o.L)}(${n('length', o.B)} − 2·${n('length', o.e)})) = <b>${nu('press', p.qmax)}</b>`, '');
        s += eq('', `longitud en contacto = 3(B/2 − e) = <b>${nu('length', p.contact)}</b>`, '');
      }
      s += `<h4>Capacidad portante</h4>` + capHtml(o);
      if (o.s && o.s.el) {
        const st = o.s, el = st.el;
        s += `<h4>Asentamiento elástico</h4>`;
        s += eq('Presión neta:', `q<sub>0</sub> = Q/A − σ<sub>v</sub>(D<sub>f</sub>) = ${n('press', st.qa)} − ${n('press', st.qover)} = <b>${nu('press', st.q0)}</b>`, '');
        s += eq('Factor de forma:', `L/B = ${t4(el.m1)} → α = ${t4(el.alpha)}`, '');
        s += eq('Centro (área flexible):', `S<sub>e</sub> = B·q<sub>0</sub>(1 − μ²)α/E<sub>s</sub> = ${n('length', o.B)}(${n('press', st.q0)})(1 − ${t4(z.mu)}²)(${t4(el.alpha)})/${n('press', z.Es)} = <b>${F.qu('disp', st.S, 4)}</b>${z.Sadm > 0 ? ` ${o.okS ? '≤' : '>'} S<sub>adm</sub> = ${F.qu('disp', z.Sadm, 4)} ${o.okS ? '✓' : '✗'}` : ''}`, '');
      }
      doc.steps.push({ title: `Zapata ${f.name}`, html: s });
    });
    // 4. diferenciales
    if (R.diffs.length) {
      let d = '<p>Entre zapatas vecinas, el asentamiento diferencial es δ = |S<sub>i</sub> − S<sub>j</sub>| y la distorsión angular β = δ/L, con L la distancia entre ellas. Se compara con el límite elegido.</p>';
      R.diffs.forEach(x => {
        d += eq(`${x.a.f.name}–${x.b.f.name}:`, `δ = |${F.q('disp', x.a.s.S, 4)} − ${F.q('disp', x.b.s.S, 4)}| = ${F.qu('disp', x.d, 4)}; β = δ/L = ${n('length', x.d)}/${n('length', x.L)} = ${x.beta > 0 ? '1/' + Math.round(1 / x.beta) : '0'} ${x.ok ? '≤' : '>'} 1/${z.dlim} ${x.ok ? '✓' : '✗'}`, '');
      });
      doc.steps.push({ title: 'Asentamiento diferencial y distorsión angular', html: d });
    }
    // 5. resumen
    const anyS = R.rows.some(o => o.s);
    let t = `<table class="rtbl"><thead><tr><th>Zapata</th><th>B${z.shape === 'rectangular' ? ' × L' : ''} (${ul})</th><th>Q (${U.u('force')})</th><th>e (${ul})</th><th>q<sub>máx</sub> (${U.u('press')})</th><th>q<sub>adm</sub> (${U.u('press')})</th><th>FS</th>${anyS ? `<th>S (${U.u('disp')})</th>` : ''}<th>Cumple</th></tr></thead><tbody>`;
    R.rows.forEach(o => { t += `<tr><td>${o.f.name}</td><td>${n('length', o.B)}${z.shape === 'rectangular' ? ' × ' + n('length', o.L) : ''}</td><td>${n('force', o.Q)}</td><td>${n('length', o.e)}</td><td>${o.r.press && o.r.press.qmax != null ? n('press', o.r.press.qmax) : '—'}</td><td>${n('press', o.r.qadm)}</td><td>${U.trim(o.r.FSQ, 2)}</td>${anyS ? `<td>${o.s ? F.q('disp', o.s.S, 3) : '—'}</td>` : ''}<td>${o.ok ? '✓' : '✗'}</td></tr>`; });
    t += '</tbody></table>';
    const allOk = R.rows.every(o => o.ok) && R.diffs.every(x => x.ok);
    t += `<p class="${allOk ? 'rnote' : 'rwarn'}">${allOk ? 'Todas las zapatas cumplen.' : 'Hay zapatas o distorsiones que no cumplen: aumenta B, cambia la profundidad o revisa el pórtico.'}</p>`;
    doc.steps.push({ title: 'Resumen', html: t });
    return doc;
  }

  /* ================= ejemplos: cargan también el pórtico en Estructuras ================= */
  function frame(def) {
    const m = ARM.M.emptyModel();
    let id = 1;
    m.units = ARM.M.model.units || 'SI';
    const nid = def.nodes.map(([x, y]) => { const nd = { id: id++, x, y }; m.nodes.push(nd); return nd.id; });
    const mem = def.members.map(([i, j]) => { const b = { id: id++, n1: nid[i], n2: nid[j], type: 'frame', rel: [false, false] }; m.members.push(b); return b; });
    def.supports.forEach(([i, type]) => m.supports.push({ id: id++, node: nid[i], type, angle: 0 }));
    (def.mloads || []).forEach(([k, w]) => m.memberLoads.push({ id: id++, member: mem[k].id, kind: 'dist', dir: 'down', w1: w, w2: w, a: 0, b: null }));
    (def.nloads || []).forEach(([i, Fx, Fy]) => m.nodalLoads.push({ id: id++, node: nid[i], Fx, Fy, M: 0 }));
    m.nextId = id;
    // longitud de las cargas distribuidas
    m.memberLoads.forEach(l => { const b = m.members.find(x => x.id === l.member), a = m.nodes.find(x => x.id === b.n1), c = m.nodes.find(x => x.id === b.n2); l.b = Math.hypot(c.x - a.x, c.y - a.y); });
    return m;
  }
  function loadFrame(def) {
    ARM.M.setModel(frame(def), true);
    ARM.app.changed();
    ARM.app.fit();
  }
  const EXAMPLES = [
    { name: 'Pórtico articulado en la base sobre arena, zapatas cuadradas de 1.6 m (reemplaza el pórtico de Estructuras)', apply() {
      loadFrame({ nodes: [[0, 0], [0, 4], [6, 4], [6, 0]], members: [[0, 1], [1, 2], [2, 3]], supports: [[0, 'pin'], [3, 'pin']], mloads: [[1, 40]], nloads: [[1, 10, 0]] });
      S.model.pz = Object.assign(defaults(), { shape: 'cuadrada', B: 1.6, Df: 1.2, hf: 0.4, bc: 0.35, selfW: true, cond: 'drenado', c: 0, phi: 32, g: 18, method: 'meyerhof', FS: 3, Es: 25000, mu: 0.3, Sadm: 0.025, dlim: 500 });
    } },
    { name: 'Pórtico de dos vanos empotrado sobre arcilla con nivel freático: dimensionar las zapatas (reemplaza el pórtico de Estructuras)', apply() {
      loadFrame({ nodes: [[0, 0], [0, 3.5], [5, 3.5], [5, 0], [10, 3.5], [10, 0]], members: [[0, 1], [1, 2], [3, 2], [2, 4], [5, 4]], supports: [[0, 'fixed'], [3, 'fixed'], [5, 'fixed']], mloads: [[1, 30], [3, 30]], nloads: [[1, 15, 0]] });
      S.model.pz = Object.assign(defaults(), { shape: 'cuadrada', design: true, Df: 1.0, hf: 0.35, bc: 0.3, selfW: true, cond: 'drenado', c: 12, phi: 24, g: 17.5, gsat: 18.5, nfOn: true, Dw: 1.5, method: 'general', FS: 3, Es: 12000, mu: 0.35, Sadm: 0.04, dlim: 500 });
    } },
  ];

  ARM.soilFrameFooting = { run, calcOne, supports, build, defaults, model };
  ARM.soilTopics = ARM.soilTopics || {};
  ARM.soilTopics.portzap = {
    panel, change, click,
    svg(w, h) { return ARM.soilFrameFooting3d && ARM.soilFrameFooting3d.isOn() ? ARM.soilFrameFooting3d.stage(w, h) : figure(w, h, 'soil-canvas'); },
    reset() { S.model.pz = defaults(); },
    examples: EXAMPLES.map(ex => ({ name: ex.name, apply: ex.apply })),
  };
})(window.ARM = window.ARM || {});
