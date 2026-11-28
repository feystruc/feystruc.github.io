/* Armazón — rigidez de las barras: E, A, I por separado; EI y AE directos; o EI y AE simbólicos.
   En modo simbólico el cálculo usa los valores del material como referencia (EI = E·I, AE = E·A del
   material) y cada barra guarda su múltiplo n (EI_barra = n·EI). Los resultados que dependen de la rigidez
   (desplazamientos, giros, coeficientes de flexibilidad) se presentan como C/EI o C/AE, con
   C = valor numérico × rigidez de referencia. En vigas y pórticos las barras se toman axialmente
   rígidas (solo interviene EI). Una estructura mixta necesita valores numéricos (influye EI/AE). */
(function (ARM) {
  'use strict';
  const U = ARM.units;
  const MODES = ['EAI', 'direct', 'sym'];
  const RIGID = 1e5;

  const mode = m => (m && MODES.indexOf(m.stiffMode) >= 0 ? m.stiffMode : 'EAI');
  function props(m, b) {
    const mat = m.material;
    const E = b && b.E > 0 ? b.E : mat.E, A = b && b.A > 0 ? b.A : mat.A, I = b && b.I > 0 ? b.I : mat.I;
    return { E, A, I, EI: E * I, EA: E * A };
  }
  const ref = m => ({ EI: m.material.E * m.material.I, EA: m.material.E * m.material.A });
  const nI = (m, b) => props(m, b).EI / ref(m).EI;
  const nA = (m, b) => props(m, b).EA / ref(m).EA;
  function kind(m) {
    const t = m.members.some(b => b.type === 'truss'), f = m.members.some(b => b.type !== 'truss');
    return t && f ? 'mixed' : t ? 'truss' : 'frame';
  }
  /** 'EI' o 'AE' si los resultados se presentan en forma simbólica; null si son numéricos. */
  function base(m) {
    if (mode(m) !== 'sym' || !m.members.length) return null;
    const k = kind(m);
    return k === 'mixed' ? null : k === 'truss' ? 'AE' : 'EI';
  }
  const axialRigid = m => mode(m) === 'sym' && m.members.length > 0 && kind(m) === 'frame';

  /** Múltiplo como texto: 1 → "EI", 2 → "2EI", 1.5 → "1.5EI". */
  function mult(n, b) {
    const s = U.trim(n, 4);
    return (s === '1' ? '' : s) + b;
  }
  /** Rigidez de referencia en unidades de pantalla. */
  const refDisp = (m, b) => (b === 'AE' ? U.fromSI('AE', ref(m).EA) : U.fromSI('EI', ref(m).EI));

  /** Numerador C (unidades de pantalla) y su unidad para un desplazamiento (m) o giro (rad) en SI. */
  function coef(m, vSI, k, b) {
    const f = U.toSI('force', 1), l = U.toSI('length', 1), fu = U.u('force'), lu = U.u('length');
    if (b === 'AE') return { v: vSI * ref(m).EA / (f * l), unit: `${fu}·${lu}` };
    if (k === 'rot') return { v: vSI * ref(m).EI / (f * l * l), unit: `${fu}·${lu}²` };
    return { v: vSI * ref(m).EI / (f * l * l * l), unit: `${fu}·${lu}³` };
  }
  /** Texto "C unidad/EI" para un desplazamiento o giro en SI. */
  function text(m, vSI, k, b, dec = 3) {
    const c = coef(m, vSI, k, b);
    return `${ARM.fmt ? ARM.fmt.num(c.v, dec) : U.trim(c.v, dec)} ${c.unit}/${b}`;
  }
  /** Igual, partiendo de un valor en unidades de pantalla (longitud, no "disp") o rad. */
  const textDisp = (m, v, k, b, dec = 3) => text(m, k === 'rot' ? v : U.toSI('length', v), k, b, dec);

  ARM.stiff = { MODES, RIGID, mode, props, ref, nI, nA, kind, base, axialRigid, mult, refDisp, coef, text, textDisp };
})(window.ARM = window.ARM || {});
