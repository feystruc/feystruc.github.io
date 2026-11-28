/* Armazón — paso a paso: método de áreas (relaciones entre carga, cortante y momento).
   dV/dx = w  →  ΔV = área bajo el diagrama de carga; una carga concentrada produce un salto en V.
   dM/dx = V  →  ΔM = área bajo el diagrama de cortante; un par horario aumenta M, uno antihorario lo disminuye. */
(function (ARM) {
  'use strict';
  const U = ARM.units, M = ARM.M, F = ARM.fmt, P = F.P;
  const n3 = v => F.num(v, 3);
  const fL = v => U.fromSI('length', v);
  const lu = () => U.u('length'), fu = () => U.u('force'), mu = () => U.u('moment'), wu = () => U.u('dist');
  const sg = v => (v < 0 ? '− ' + n3(Math.abs(v)) : '+ ' + n3(v));

  function check(model, res, cls) {
    if (!model.members.length) return 'Dibuja una estructura.';
    if (cls.type !== 'viga') return 'Solo para vigas.';
    if (cls.status === 'inestable' || cls.status === 'geom' || !res.ok) return 'La estructura es inestable o tiene datos por revisar.';
    return null;
  }

  function build(model, res, cls) {
    const S = ARM.stepsSections.util;
    const steps = [{ title: 'Clasificación', html: ARM.reportUtil.classHtml(cls) }, S.reactionsBlock(model, res, cls)];
    const ax = S.beamAxis(model), items = S.beamItems(model, res, ax), L = fL(ax.L);
    const bp = S.breakpoints(items, L);
    const nodeAt = s => ax.nodes.find(nd => Math.abs(fL(ax.proj(nd.x, nd.y)) - s) < 1e-6);
    const name = s => { const n = nodeAt(s); return n ? M.nodeLabel(n.id) : `x = ${n3(s)}`; };
    const segs = [];
    for (let i = 0; i < bp.length - 1; i++) segs.push(S.tramo(items, L, bp[i], bp[i + 1], 'L'));

    steps.push({ title: 'Relaciones entre carga, cortante y momento', html:
      '<ul class="rlist">' +
      '<li>La pendiente del diagrama de cortante es la intensidad de la carga: d<i>V</i>/d<i>x</i> = <i>w</i>. Entre dos puntos, <b>ΔV = área bajo el diagrama de carga</b>.</li>' +
      '<li>Una carga concentrada produce un <b>salto</b> en V igual a su valor (hacia arriba suma, hacia abajo resta).</li>' +
      '<li>La pendiente del diagrama de momento es el cortante: d<i>M</i>/d<i>x</i> = <i>V</i>. Entre dos puntos, <b>ΔM = área bajo el diagrama de cortante</b>.</li>' +
      '<li>Un par produce un salto en M: horario suma, antihorario resta. El momento es máximo o mínimo donde V = 0.</li></ul>' +
      `<p>Puntos clave (desde ${M.nodeLabel(ax.O.id)}): ${bp.map(s => `${name(s)}${nodeAt(s) ? ` (x = ${n3(s)})` : ''}`).join(', ')} ${lu()}.</p>` });

    /* ---------- cortante ---------- */
    let V = 0, h = '<table class="rtbl walk"><thead><tr><th>Punto / tramo</th><th>Operación</th><th>V (' + fu() + ')</th></tr></thead><tbody>';
    const loadAt = (s, t) => items.filter(it => it.t === t && Math.abs(it.s - s) < 1e-6);
    const qAt = (s, i) => {
      // intensidad perpendicular total (+ hacia arriba) en s, dentro del tramo i
      let q = 0;
      items.forEach(it => { if (it.t === 'W' && it.a <= bp[i] + 1e-9 && it.b >= bp[i + 1] - 1e-9) q += it.qn1 + (it.qn2 - it.qn1) * (s - it.a) / (it.b - it.a); });
      return q;
    };
    bp.forEach((s, i) => {
      const pts = loadAt(s, 'P').filter(it => Math.abs(it.fn) > 1e-9);
      if (pts.length) {
        const dv = pts.reduce((a, it) => a + it.fn, 0);
        const desc = pts.map(it => (it.kind === 'R' ? `reacción ${it.name}` : 'carga') + ` de ${n3(Math.abs(it.fn))} ${it.fn > 0 ? '↑' : '↓'}`).join(', ');
        h += `<tr><td>${name(s)}</td><td>${desc}: V⁺ = ${n3(V)} ${sg(dv)}</td><td>${n3(V + dv)}</td></tr>`;
        V += dv;
      } else if (i === 0) {
        h += `<tr><td>${name(s)}</td><td>extremo libre, sin carga concentrada</td><td>0</td></tr>`;
      }
      if (i < bp.length - 1) {
        const s1 = bp[i + 1], d = s1 - s, q0 = qAt(s, i), q1 = qAt(s1, i), A = (q0 + q1) / 2 * d;
        let op, shape;
        if (Math.abs(q0) < 1e-9 && Math.abs(q1) < 1e-9) { op = 'sin carga distribuida: ΔV = 0'; shape = 'constante'; }
        else if (Math.abs(q0 - q1) < 1e-9) { op = `ΔV = w·L = (${n3(q0)})(${n3(d)}) = ${n3(A)}`; shape = 'lineal'; }
        else { op = `ΔV = ½(w₁ + w₂)·L = ½(${n3(q0)} ${sg(q1)})(${n3(d)}) = ${n3(A)}`; shape = 'parabólico'; }
        h += `<tr class="span"><td>${name(s)} → ${name(s1)}</td><td>${op} <small>(V ${shape})</small></td><td>V⁻ = ${n3(V + A)}</td></tr>`;
        V += A;
      }
    });
    const vOk = Math.abs(V) < 1e-6 * (1 + Math.max(...items.map(it => Math.abs(it.fn || 0))));
    h += `</tbody></table><p class="rvals">A la derecha del último punto: V = ${n3(V)} ${vOk ? '✓ (el diagrama cierra en cero)' : '✗'}</p>`;
    steps.push({ title: 'Diagrama de cortante (áreas de carga)', html: '<p class="rnote">Se recorre la viga de izquierda a derecha. Las cargas hacia abajo son negativas (w &lt; 0).</p>' + h });

    /* ---------- momento ---------- */
    let Mv = 0;
    let hm = '<table class="rtbl walk"><thead><tr><th>Punto / tramo</th><th>Operación</th><th>M (' + mu() + ')</th></tr></thead><tbody>';
    const extremes = [];
    bp.forEach((s, i) => {
      const cs = loadAt(s, 'C').filter(it => Math.abs(it.M) > 1e-9);
      if (cs.length) {
        const dm = -cs.reduce((a, it) => a + it.M, 0);
        const desc = cs.map(it => (it.kind === 'R' ? `momento de empotramiento ${it.name}` : 'par') + ` de ${n3(Math.abs(it.M))} ${it.M > 0 ? '↺ (resta)' : '↻ (suma)'}`).join(', ');
        hm += `<tr><td>${name(s)}</td><td>${desc}: M⁺ = ${n3(Mv)} ${sg(dm)}</td><td>${n3(Mv + dm)}</td></tr>`;
        Mv += dm;
      } else if (i === 0) {
        hm += `<tr><td>${name(s)}</td><td>sin par aplicado en el extremo</td><td>0</td></tr>`;
      }
      if (i < bp.length - 1) {
        const tr = segs[i], s1 = bp[i + 1];
        const cuts = [s].concat(tr.ext.map(e => e.s)).concat([s1]);
        for (let k = 0; k < cuts.length - 1; k++) {
          const a = cuts[k], b = cuts[k + 1], d = b - a;
          const Va = tr.ev('V', a), Vb = tr.ev('V', b);
          const A = tr.ev('M', b) - tr.ev('M', a);
          const deg = Math.abs(tr.e.V[2]) > 1e-12 || Math.abs(tr.e.V[3]) > 1e-12 ? 2 : Math.abs(tr.e.V[1]) > 1e-12 ? 1 : 0;
          let op;
          if (deg === 0) op = `área = V·L = (${n3(Va)})(${n3(d)}) = ${n3(A)}`;
          else if (deg === 1 && (Math.abs(Va) < 1e-9 || Math.abs(Vb) < 1e-9)) op = `área del triángulo = ½(${n3(Math.abs(Va) < 1e-9 ? Vb : Va)})(${n3(d)}) = ${n3(A)}`;
          else if (deg === 1) op = `área del trapecio = ½(${n3(Va)} ${sg(Vb)})(${n3(d)}) = ${n3(A)}`;
          else op = `área bajo la curva = ∫V dx = ${n3(A)}`;
          const bName = k < cuts.length - 2 ? `V = 0 (x = ${n3(b)})` : name(b);
          hm += `<tr class="span"><td>${k === 0 ? name(a) : `V = 0 (x = ${n3(a)})`} → ${bName}</td><td>${op}</td><td>${n3(Mv + A)}</td></tr>`;
          Mv += A;
          if (k < cuts.length - 2) extremes.push({ s: b, M: Mv, V0: Va });
        }
      }
    });
    const mOk = Math.abs(Mv) < 1e-6 * (1 + Math.max(...segs.map(t => Math.max(Math.abs(t.ev('M', t.s0)), Math.abs(t.ev('M', t.s1))))));
    hm += `</tbody></table><p class="rvals">A la derecha del último punto: M = ${n3(Mv)} ${mOk ? '✓ (el diagrama cierra en cero)' : '✗'}</p>`;
    let exHtml = '';
    if (extremes.length) {
      exHtml = '<h4>Puntos donde V = 0</h4>' + extremes.map(e => {
        const i = segs.findIndex(t => e.s > t.s0 && e.s < t.s1), t = segs[i];
        const V0 = t.ev('V', t.s0), w = qAt(t.s0, i);
        const how = Math.abs(t.e.V[2]) < 1e-12 && Math.abs(w) > 1e-12
          ? `V decrece linealmente desde ${n3(V0)} con pendiente ${n3(w)} ⇒ d = ${n3(Math.abs(V0))} / ${n3(Math.abs(w))} = ${n3(e.s - t.s0)} ${lu()} desde ${name(t.s0)}`
          : `raíz de V(x) en el tramo ⇒ x = ${n3(e.s)} ${lu()}`;
        return `<p class="rvals">${how} ⇒ <b>M = ${n3(e.M)} ${mu()}</b> (${e.M >= 0 ? 'máximo' : 'mínimo'} local)</p>`;
      }).join('');
    }
    steps.push({ title: 'Diagrama de momento (áreas del cortante)', html: '<p class="rnote">El momento en cada punto es el del punto anterior más el área del diagrama de cortante entre ambos (las áreas bajo el eje son negativas).</p>' + hm + exHtml });

    /* ---------- diagramas y resumen ---------- */
    steps.push({ title: 'Diagramas', html: S.chartSVG(segs, 'V', 'Cortante V', fu(), 'cV', L) + S.chartSVG(segs, 'M', 'Momento flector M', mu(), 'cM', L) +
      `<p class="rnote">Eje horizontal: distancia desde ${M.nodeLabel(ax.O.id)} (${lu()}). V: constante sin carga, lineal con carga uniforme. M: lineal donde V es constante, parabólico donde V es lineal.</p>` });
    let mMax = null, mMin = null;
    segs.forEach(t => { [{ s: t.s0, m: t.ev('M', t.s0) }, { s: t.s1, m: t.ev('M', t.s1) }].concat(t.ext.map(e => ({ s: e.s, m: e.M }))).forEach(c => { if (!mMax || c.m > mMax.m) mMax = c; if (!mMin || c.m < mMin.m) mMin = c; }); });
    const tol = 1e-6 * (Math.abs(mMax.m) + Math.abs(mMin.m) + 1);
    steps.push({ title: 'Resumen', html: `<ul class="rlist"><li>${mMax.m > tol ? `Momento máximo positivo: <b>${n3(mMax.m)} ${mu()}</b> a ${n3(mMax.s)} ${lu()} de ${M.nodeLabel(ax.O.id)}` : 'No hay momento positivo.'}</li>
      <li>${mMin.m < -tol ? `Momento máximo negativo: <b>${n3(mMin.m)} ${mu()}</b> a ${n3(mMin.s)} ${lu()} de ${M.nodeLabel(ax.O.id)}` : 'No hay momento negativo.'}</li></ul>` });
    return { steps, figure: { reactions: true }, debug: { segs, Vend: V, Mend: Mv } };
  }

  ARM.stepsAreas = { check, build };
})(window.ARM = window.ARM || {});
