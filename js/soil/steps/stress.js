/* FEYStruc — modo Suelos: desarrollo paso a paso de los esfuerzos geostáticos (σ, u, σ′). */
(function (ARM) {
  'use strict';
  const U = ARM.units, F = ARM.fmt, S = ARM.soil;
  const { esc, eqLine } = F;
  const n = (kind, v, dec = 3) => F.q(kind, v, dec);
  const nu = (kind, v, dec = 3) => F.qu(kind, v, dec);
  const sym = (b, s) => `<i>${b}</i>${s ? `<sub>${s}</sub>` : ''}`;

  function layerName(l, i) { return `${i + 1}. ${esc(l.name || S.TYPES[l.type].name)}`; }

  function build(opts) {
    const p = S.model.profile, res = S.stresses(p);
    const doc = { name: 'Esfuerzos en el perfil de suelo', sub: `Esfuerzo total, presión de poros y esfuerzo efectivo · unidades ${U.sys.name}`, steps: [] };
    if (!res.ok) { doc.msg = res.errors.map(esc).join('<br>'); return doc; }
    doc.fig = ARM.soilDraw.profileSVG(p, res, { w: 900, h: 480 });
    doc.caption = 'Perfil del suelo y diagramas de esfuerzo total σ, presión de poros u y esfuerzo efectivo σ′.';
    const P = res.pts, ul = U.u('length'), up = U.u('press'), ug = U.u('gamma');

    /* 1. datos */
    let h = `<table class="rtbl"><tr><th>Estrato</th><th>Tipo</th><th>Espesor h (${ul})</th><th>Profundidad (${ul})</th><th>γ (${ug})</th><th>γ<sub>sat</sub> (${ug})</th></tr>`;
    res.layers.forEach((l, i) => {
      h += `<tr><td>${layerName(l, i)}</td><td>${S.TYPES[l.type].name}</td><td>${n('length', l.h)}</td><td>${n('length', res.tops[i])} – ${n('length', res.tops[i] + l.h)}</td><td>${l.g > 0 ? n('gamma', l.g) : '—'}</td><td>${l.gsat > 0 ? n('gamma', l.gsat) : '—'}</td></tr>`;
    });
    h += '</table>';
    h += `<ul class="rlist">
      <li>Nivel freático: ${res.nf == null ? 'no hay (el suelo está seco o húmedo en todo el perfil)' : `a ${nu('length', res.nf)} de profundidad`}.</li>
      <li>Peso unitario del agua: γ<sub>w</sub> = ${nu('gamma', res.gw)}.</li>
      <li>Sobrecarga en la superficie: q = ${nu('press', res.q)}.</li></ul>`;
    h += `<p class="rnote">Sobre el nivel freático se usa el peso unitario γ del estrato; bajo el nivel freático, el peso unitario saturado γ<sub>sat</sub>.</p>`;
    doc.steps.push({ title: 'Datos del perfil', html: h });

    /* 2. puntos */
    h = `<p>Los esfuerzos varían linealmente dentro de cada tramo en el que no cambia el peso unitario, así que basta calcularlos en estos puntos:</p><table class="rtbl"><tr><th>Punto</th><th>z (${ul})</th><th>Ubicación</th></tr>`;
    P.forEach((pt, i) => { h += `<tr><td>${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}</td><td>${n('length', pt.z)}</td><td>${pt.tags.join(' · ')}</td></tr>`; });
    h += '</table>';
    doc.steps.push({ title: 'Puntos de cálculo', html: h });
    const lab = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');

    /* 3. esfuerzo total */
    h = `<p>El esfuerzo vertical total a la profundidad z es el peso de todo lo que hay encima por unidad de área:</p>`;
    h += eqLine('', `${sym('σ')} = q + Σ γ<sub>i</sub> · h<sub>i</sub>`);
    h += eqLine(`Punto ${lab(0)} (z = ${n('length', 0)})`, `${sym('σ', lab(0))} = q = ${n('press', P[0].s)}`, up);
    for (let i = 1; i < P.length; i++) {
      const sg = res.segs[i - 1], dz = P[i].z - P[i - 1].z;
      const gtxt = sg.sat ? `γ<sub>sat</sub>` : 'γ';
      h += eqLine(`Punto ${lab(i)} (z = ${n('length', P[i].z)})`,
        `${sym('σ', lab(i))} = ${sym('σ', lab(i - 1))} + ${gtxt}·Δz = ${n('press', P[i - 1].s)} + ${n('gamma', sg.gam)} × ${n('length', dz)} = <b>${n('press', P[i].s)}</b>`, up);
    }
    h += `<p class="rnote">Peso unitario de cada tramo: ${res.segs.map((sg, i) => `${lab(i)}–${lab(i + 1)}: estrato ${sg.lay + 1}, ${sg.sat ? 'γ<sub>sat</sub>' : 'γ'} = ${nu('gamma', sg.gam)}`).join('; ')}.</p>`;
    doc.steps.push({ title: 'Esfuerzo total σ', html: h });

    /* 4. presión de poros */
    h = `<p>La presión de poros es hidrostática: vale cero sobre el nivel freático y crece con la profundidad bajo él.</p>`;
    if (res.nf == null) h += `<p>Como no hay nivel freático, u = 0 en todo el perfil.</p>`;
    else {
      h += eqLine('', `${sym('u')} = γ<sub>w</sub> · (z − z<sub>w</sub>)`, `para z > z<sub>w</sub> = ${nu('length', res.nf)}`);
      P.forEach((pt, i) => {
        if (pt.z <= res.nf + 1e-9) h += eqLine(`Punto ${lab(i)} (z = ${n('length', pt.z)})`, `${sym('u', lab(i))} = 0`, 'sobre el NF o en él');
        else h += eqLine(`Punto ${lab(i)} (z = ${n('length', pt.z)})`, `${sym('u', lab(i))} = ${n('gamma', res.gw)} × (${n('length', pt.z)} − ${n('length', res.nf)}) = <b>${n('press', pt.u)}</b>`, up);
      });
    }
    doc.steps.push({ title: 'Presión de poros u', html: h });

    /* 5. esfuerzo efectivo */
    h = `<p>Principio de esfuerzos efectivos: el esqueleto de suelo soporta la diferencia entre el esfuerzo total y la presión del agua.</p>`;
    h += eqLine('', `${sym('σ')}′ = ${sym('σ')} − ${sym('u')}`);
    P.forEach((pt, i) => {
      h += eqLine(`Punto ${lab(i)} (z = ${n('length', pt.z)})`, `${sym('σ', lab(i))}′ = ${n('press', pt.s)} − ${n('press', pt.u)} = <b>${n('press', pt.se)}</b>`, up);
    });
    doc.steps.push({ title: 'Esfuerzo efectivo σ′', html: h });

    /* 6. puntos de consulta: comprobación con γ′ */
    const qp = (p.points || []).map((z, i) => ({ z: Math.min(z, res.H), i })).filter(o => o.z > 1e-9);
    if (qp.length) {
      h = `<p>Comprobación del esfuerzo efectivo en los puntos de consulta, usando el peso unitario sumergido γ′ = γ<sub>sat</sub> − γ<sub>w</sub> bajo el nivel freático:</p>`;
      h += eqLine('', `${sym('σ')}′ = q + Σ γ<sub>i</sub>·h<sub>i</sub> (sobre el NF) + Σ γ′<sub>i</sub>·h<sub>i</sub> (bajo el NF)`);
      qp.forEach(o => {
        const terms = [], nums = [];
        let tot = res.q;
        if (res.q > 0) { terms.push('q'); nums.push(n('press', res.q)); }
        res.segs.forEach(sg => {
          if (sg.z1 >= o.z - 1e-9) return;
          const dz = Math.min(sg.z2, o.z) - sg.z1;
          if (sg.sat) {
            const gp = sg.gam - res.gw;
            nums.push(`(${n('gamma', sg.gam)} − ${n('gamma', res.gw)}) × ${n('length', dz)}`);
            tot += gp * dz;
          } else {
            nums.push(`${n('gamma', sg.gam)} × ${n('length', dz)}`);
            tot += sg.gam * dz;
          }
        });
        const r = S.at(res, o.z);
        h += `<h4>P${o.i + 1} · z = ${nu('length', o.z)}</h4>`;
        h += eqLine('', `${sym('σ')}′ = ${nums.join(' + ')} = <b>${n('press', tot)}</b>`, up);
        h += `<p class="rnote">Coincide con σ − u = ${n('press', r.s)} − ${n('press', r.u)} = ${nu('press', r.se)}.</p>`;
      });
      doc.steps.push({ title: 'Puntos de consulta', html: h });
    }

    /* 7. resumen */
    h = `<table class="rtbl"><tr><th>Punto</th><th>z (${ul})</th><th>σ (${up})</th><th>u (${up})</th><th>σ′ (${up})</th></tr>`;
    P.forEach((pt, i) => { h += `<tr><td>${lab(i)}</td><td>${n('length', pt.z)}</td><td>${n('press', pt.s)}</td><td>${n('press', pt.u)}</td><td><b>${n('press', pt.se)}</b></td></tr>`; });
    h += '</table>';
    h += `<figure class="rfig">${ARM.soilDraw.profileSVG(p, res, { w: 900, h: 420 })}<figcaption>Diagramas de σ, u y σ′ con la profundidad.</figcaption></figure>`;
    doc.steps.push({ title: 'Resumen y diagramas', html: h });
    return doc;
  }

  ARM.soilSteps = ARM.soilSteps || {};
  ARM.soilSteps.stress = { name: 'Esfuerzos en el perfil de suelo', build };
})(window.ARM = window.ARM || {});
