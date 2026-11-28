/* Armazón — sistemas de unidades.
   Internamente todo se guarda en kN, m (E en kN/m², A en m², I en m⁴; esfuerzos en kPa).
   Cada magnitud puede cambiarse a mano (p. ej. E de GPa a kPa): la elección se guarda por sistema
   (SI o inglés) y se aplica encima de las unidades por defecto. */
(function (ARM) {
  'use strict';

  const KIP = 4.4482216152605, FT = 0.3048, IN = 0.0254, KGF = 9.80665e-3, LB = KIP / 1000;
  const STORE = 'armazon.units.custom';

  // [símbolo, factor a SI interno]
  const SYSTEMS = {
    SI: {
      id: 'SI', name: 'SI · kN, m',
      force: ['kN', 1], length: ['m', 1], moment: ['kN·m', 1], dist: ['kN/m', 1],
      E: ['GPa', 1e6], A: ['cm²', 1e-4], I: ['cm⁴', 1e-8],
      disp: ['mm', 1e-3], rot: ['rad', 1], grid: 0.5,
      EI: ['kN·m²', 1], AE: ['kN', 1],
      press: ['kPa', 1], gamma: ['kN/m³', 1],
    },
    US: {
      id: 'US', name: 'Inglés · k, ft',
      force: ['k', KIP], length: ['ft', FT], moment: ['k·ft', KIP * FT], dist: ['k/ft', KIP / FT],
      E: ['ksi', KIP / (IN * IN)], A: ['in²', IN * IN], I: ['in⁴', IN ** 4],
      disp: ['in', IN], rot: ['rad', 1], grid: FT,
      EI: ['k·ft²', KIP * FT * FT], AE: ['k', KIP],
      // suelos: esfuerzos en lb/ft² y pesos unitarios en lb/ft³, como es habitual en mecánica de suelos
      press: ['lb/ft²', LB / (FT * FT)], gamma: ['lb/ft³', LB / (FT * FT * FT)],
    },
  };

  /* Unidades que se pueden elegir para cada magnitud (de ambos sistemas). */
  const CATALOG = {
    force: { name: 'Fuerza', list: [['kN', 1], ['N', 1e-3], ['MN', 1e3], ['kgf', KGF], ['tf', 1000 * KGF], ['k', KIP], ['lb', LB]] },
    length: { name: 'Longitud', list: [['m', 1], ['cm', 0.01], ['mm', 1e-3], ['ft', FT], ['in', IN]] },
    moment: { name: 'Momento', list: [['kN·m', 1], ['N·m', 1e-3], ['kN·cm', 0.01], ['kgf·m', KGF], ['kgf·cm', KGF * 0.01], ['tf·m', 1000 * KGF], ['k·ft', KIP * FT], ['k·in', KIP * IN], ['lb·ft', LB * FT], ['lb·in', LB * IN]] },
    dist: { name: 'Carga distribuida', list: [['kN/m', 1], ['N/m', 1e-3], ['kgf/m', KGF], ['tf/m', 1000 * KGF], ['k/ft', KIP / FT], ['lb/ft', LB / FT], ['k/in', KIP / IN], ['lb/in', LB / IN]] },
    E: { name: 'Módulo de elasticidad E', list: [['GPa', 1e6], ['MPa', 1e3], ['kPa', 1], ['Pa', 1e-3], ['kgf/cm²', KGF / 1e-4], ['tf/m²', 1000 * KGF], ['ksi', KIP / (IN * IN)], ['psi', LB / (IN * IN)], ['ksf', KIP / (FT * FT)]] },
    A: { name: 'Área de la sección', list: [['cm²', 1e-4], ['m²', 1], ['mm²', 1e-6], ['in²', IN * IN], ['ft²', FT * FT]] },
    I: { name: 'Inercia', list: [['cm⁴', 1e-8], ['m⁴', 1], ['mm⁴', 1e-12], ['in⁴', IN ** 4], ['ft⁴', FT ** 4]] },
    disp: { name: 'Desplazamiento', list: [['mm', 1e-3], ['cm', 0.01], ['m', 1], ['in', IN], ['ft', FT]] },
    EI: { name: 'Rigidez a flexión EI', list: [['kN·m²', 1], ['kN·cm²', 1e-4], ['N·mm²', 1e-9], ['kgf·cm²', KGF * 1e-4], ['tf·m²', 1000 * KGF], ['k·ft²', KIP * FT * FT], ['k·in²', KIP * IN * IN], ['lb·in²', LB * IN * IN]] },
    AE: { name: 'Rigidez axial AE', list: [['kN', 1], ['N', 1e-3], ['MN', 1e3], ['kgf', KGF], ['tf', 1000 * KGF], ['k', KIP], ['lb', LB]] },
    press: { name: 'Esfuerzo y presión (suelos)', list: [['kPa', 1], ['Pa', 1e-3], ['MPa', 1e3], ['kN/m²', 1], ['kgf/cm²', KGF / 1e-4], ['tf/m²', 1000 * KGF], ['lb/ft²', LB / (FT * FT)], ['ksf', KIP / (FT * FT)], ['psi', LB / (IN * IN)], ['ksi', KIP / (IN * IN)]] },
    gamma: { name: 'Peso unitario', list: [['kN/m³', 1], ['N/m³', 1e-3], ['kgf/m³', KGF], ['tf/m³', 1000 * KGF], ['lb/ft³', LB / (FT * FT * FT)], ['k/ft³', KIP / (FT * FT * FT)], ['lb/in³', LB / (IN * IN * IN)]] },
  };

  let overrides = {};
  try { overrides = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { overrides = {}; }
  let curId = 'SI', cur = SYSTEMS.SI;

  /* ---------- unidades coherentes: todo derivado de la fuerza y la longitud ---------- */
  const SUP = { 2: '²', 3: '³', 4: '⁴' };
  const DERIVED = ['moment', 'dist', 'E', 'press', 'gamma', 'A', 'I', 'EI', 'AE', 'disp'];
  function coherentFrom(f, l) {
    const [fs, ff] = f, [ls, lf] = l;
    return {
      moment: [fs + '·' + ls, ff * lf], dist: [fs + '/' + ls, ff / lf],
      E: [fs + '/' + ls + SUP[2], ff / (lf * lf)], press: [fs + '/' + ls + SUP[2], ff / (lf * lf)],
      gamma: [fs + '/' + ls + SUP[3], ff / (lf * lf * lf)],
      A: [ls + SUP[2], lf * lf], I: [ls + SUP[4], lf ** 4], EI: [fs + '·' + ls + SUP[2], ff * lf * lf], AE: [fs, ff], disp: [ls, lf],
    };
  }
  /** magnitudes cuya unidad actual no es la coherente con la fuerza y la longitud elegidas */
  function incoherent(set) {
    const s = set || cur, coh = coherentFrom(s.force, s.length);
    return DERIVED.filter(k => Math.abs(s[k][1] / coh[k][1] - 1) > 1e-9).map(k => ({ kind: k, unit: s[k][0], coherent: coh[k][0], factor: coh[k][1] / s[k][1] }));
  }

  function build() {
    const base = SYSTEMS[curId], o = overrides[curId] || {};
    cur = Object.assign({}, base);
    Object.keys(o).forEach(k => {
      const c = CATALOG[k], it = c && c.list.find(x => x[0] === o[k]);
      if (it && (o.mode !== 'coherent' || k === 'force' || k === 'length')) cur[k] = it.slice();
    });
    if (o.mode === 'coherent') {
      Object.assign(cur, coherentFrom(cur.force, cur.length));
      cur.name = base.name + ` (unidades coherentes en ${cur.force[0]} y ${cur.length[0]})`;
    } else {
      const ks = Object.keys(o).filter(k => CATALOG[k]);
      if (ks.length) cur.name = base.name + ' (con unidades personalizadas: ' + ks.map(k => o[k]).join(', ') + ')';
    }
  }
  function saveOverrides() { try { localStorage.setItem(STORE, JSON.stringify(overrides)); } catch (e) { /* */ } }

  /** notación científica como en Excel: 2.1E+08, 3.5E-05 */
  function expo(v, digits = 4) {
    const [m, e] = v.toExponential(Math.max(1, Math.min(digits, 8))).split('e');
    const mm = m.indexOf('.') >= 0 ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
    const n = Math.abs(+e);
    return mm + 'E' + (+e < 0 ? '-' : '+') + (n < 10 ? '0' : '') + n;
  }
  /** ¿conviene notación científica? (muy grande, o muy pequeño pero no despreciable) */
  const useExp = (v, dec) => { const a = Math.abs(v); return a >= 1e7 || (a > 0 && a < 1e-4 && a >= 0.5 * Math.pow(10, -dec)); };
  function fix(v, dec) {
    if (!isFinite(v)) return '—';
    if (Math.abs(v) < 0.5 * Math.pow(10, -dec)) v = 0;
    if (useExp(v, dec)) return expo(v, dec >= 4 ? 4 : 3);
    const s = v.toFixed(dec);
    return s.replace(/^-(0\.?0*)$/, '$1');
  }
  /** Valor para un campo de entrada: no pierde cifras por redondear a pocos decimales
      (6.75E-4 m⁴ no debe volverse 0). Usa los decimales pedidos si bastan; si no, 6 cifras significativas. */
  function inp(v, dec) {
    if (!isFinite(v)) return '';
    const s = trim(v, dec);
    if (v === 0 || Math.abs(Number(s) - v) <= 1e-9 * Math.abs(v)) return s;
    const a = Math.abs(v);
    if (a >= 1e7 || a < 1e-4) return expo(v, 5);
    if (a >= 1) return s;
    return String(Number(v.toPrecision(6)));
  }
  function trim(v, dec) {
    let s = fix(v, dec);
    if (s.indexOf('E') < 0 && s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  /** Decimales suficientes para mostrar al menos tres cifras significativas en valores menores que 1
      (p. ej. 0.0909 en vez de 0.091 en los sistemas de carga unitaria). */
  function sdec(v, dec) {
    const a = Math.abs(v);
    if (!(a < 1) || a < 1e-6) return dec;
    return Math.min(Math.max(dec, 6), Math.max(dec, Math.ceil(-Math.log10(a)) + 2));
  }

  ARM.units = {
    systems: SYSTEMS, CATALOG,
    get sys() { return cur; },
    set(id) { curId = SYSTEMS[id] ? id : 'SI'; build(); },
    /** unidad elegida a mano para una magnitud en el sistema actual (null = la del sistema) */
    custom(kind) { return (overrides[curId] || {})[kind] || null; },
    setCustom(kind, sym) {
      overrides[curId] = overrides[curId] || {};
      if (!sym || sym === SYSTEMS[curId][kind][0]) delete overrides[curId][kind];
      else overrides[curId][kind] = sym;
      saveOverrides(); build();
    },
    resetCustom() { delete overrides[curId]; saveOverrides(); build(); },
    hasCustom() { return !!overrides[curId] && Object.keys(overrides[curId]).length > 0; },
    /** 'coherent' (todo se deriva de fuerza y longitud) o 'free' (cada magnitud por separado) */
    get mode() { return (overrides[curId] || {}).mode === 'coherent' ? 'coherent' : 'free'; },
    setMode(m) {
      overrides[curId] = overrides[curId] || {};
      if (m === 'coherent') overrides[curId].mode = 'coherent'; else delete overrides[curId].mode;
      if (m === 'coherent') { overrides[curId].force = cur.force[0]; overrides[curId].length = cur.length[0]; }
      saveOverrides(); build();
    },
    /** en el paso a paso, escribir las operaciones en unidades coherentes cuando las elegidas no lo son */
    get repCoherent() { return (overrides[curId] || {}).repCoherent !== false; },
    setRepCoherent(v) { overrides[curId] = overrides[curId] || {}; if (v) delete overrides[curId].repCoherent; else overrides[curId].repCoherent = false; saveOverrides(); },
    coherentFrom, incoherent,
    /** Ejecuta fn con las unidades coherentes derivadas de la fuerza y la longitud actuales; devuelve { value, conv } */
    withCoherent(fn) {
      const saved = cur, conv = incoherent();
      cur = Object.assign({}, cur, coherentFrom(cur.force, cur.length));
      cur.name = saved.name;
      try { return { value: fn(), conv }; } finally { cur = saved; }
    },
    expo,
    u(kind) { return cur[kind][0]; },
    toSI(kind, v) { return v * cur[kind][1]; },
    fromSI(kind, v) { return v / cur[kind][1]; },
    fix, trim, sdec, inp,
    /** valor SI → texto en unidades actuales */
    show(kind, v, dec = 2, withUnit = true) {
      const x = v / cur[kind][1], d = sdec(x, dec), t = d > dec ? trim(x, d) : fix(x, dec);
      return withUnit ? t + ' ' + cur[kind][0] : t;
    },
    showTrim(kind, v, dec = 3, withUnit = true) {
      const x = v / cur[kind][1], t = trim(x, sdec(x, dec));
      return withUnit ? t + ' ' + cur[kind][0] : t;
    },
  };
})(window.ARM = window.ARM || {});
