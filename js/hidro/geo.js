/* FEYStruc — modo Hidrología: lectura de archivos de cuencas.
   Formatos que exportan los programas de delimitación de cuencas y los SIG: shapefile (.zip con .shp/.dbf/.prj, o .shp solo),
   KML / KMZ, GeoJSON y DXF. Las coordenadas geográficas (longitud, latitud) se proyectan a metros con UTM (WGS84).
   Resultado: { polys: [[x, y]…], lines: [{pts, name}], points: [{p, name}], contours: [{z, pts}], geo, zone }. */
(function (ARM) {
  'use strict';

  /* ---------- proyección UTM (WGS84) ---------- */
  function utm(lon, lat, zone) {
    const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const D = Math.PI / 180, z = zone || Math.floor((lon + 180) / 6) + 1, lon0 = ((z - 1) * 6 - 180 + 3) * D;
    const phi = lat * D, lam = lon * D, N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lon0);
    const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
    const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
    let Nn = k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    if (lat < 0) Nn += 10000000;
    return [E, Nn, z];
  }

  /* ---------- ZIP (para .kmz y shapefiles comprimidos) ---------- */
  async function unzip(buf) {
    const b = new Uint8Array(buf), dv = new DataView(buf), out = new Map();
    // directorio central: buscar la firma del final
    let eo = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) throw new Error('zip');
    const n = dv.getUint16(eo + 10, true);
    let p = dv.getUint32(eo + 16, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      const lnl = dv.getUint16(lho + 26, true), lxl = dv.getUint16(lho + 28, true), start = lho + 30 + lnl + lxl, data = b.subarray(start, start + csize);
      if (method === 0) out.set(name, data);
      else if (method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('inflate');
        const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        out.set(name, new Uint8Array(await new Response(ds).arrayBuffer()));
      }
    }
    return out;
  }

  /* ---------- lectores ----------
     Cada geometría guarda sus atributos (props) y la capa (layer), porque los programas de cuencas guardan ahí
     el orden de Strahler de cada tramo (sorder, strahler…), el área y la salida de la cuenca (outlet_lat/outlet_lng).
     Si las coordenadas traen elevación (x, y, z), se conserva como tercer valor. */
  const pnameOf = p => (p ? p.name || p.NAME || p.Name || p.nombre || p.NOMBRE || '' : '');
  const xyz = q => (q.length > 2 && isFinite(q[2]) ? [q[0], q[1], q[2]] : [q[0], q[1]]);
  function fromGeoJSON(text) {
    const g = JSON.parse(text), r = { polys: [], lines: [], points: [] };
    const feats = g.type === 'FeatureCollection' ? g.features : g.type === 'Feature' ? [g] : [{ geometry: g, properties: {} }];
    const add = (geom, props) => {
      if (!geom) return;
      const c = geom.coordinates, name = pnameOf(props);
      if (geom.type === 'Polygon') r.polys.push({ pts: c[0].map(xyz), name, props });
      else if (geom.type === 'MultiPolygon') c.forEach(pg => r.polys.push({ pts: pg[0].map(xyz), name, props }));
      else if (geom.type === 'LineString') r.lines.push({ pts: c.map(xyz), name, props });
      else if (geom.type === 'MultiLineString') c.forEach(l => r.lines.push({ pts: l.map(xyz), name, props }));
      else if (geom.type === 'Point') r.points.push({ p: xyz(c), name, props });
      else if (geom.type === 'GeometryCollection') geom.geometries.forEach(x => add(x, props));
    };
    feats.forEach(f => add(f.geometry, f.properties || {}));
    return r;
  }
  function fromKML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml'), r = { polys: [], lines: [], points: [] };
    const coords = el => (el ? el.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1])).map(xyz) : []);
    const kid = (el, tag) => [...el.children].find(c => c.localName === tag);
    /** atributos: <ExtendedData> con <SimpleData name=…> o <Data name=…><value>…; y la descripción si es una tabla */
    const propsOf = pm => {
      const o = {};
      for (const sd of pm.getElementsByTagName('SimpleData')) o[sd.getAttribute('name')] = sd.textContent.trim();
      for (const d of pm.getElementsByTagName('Data')) { const v = d.getElementsByTagName('value')[0]; if (v) o[d.getAttribute('name')] = v.textContent.trim(); }
      const ds = kid(pm, 'description');
      if (ds) { const t = ds.textContent; t.replace(/<t[dh][^>]*>\s*([\w .-]+?)\s*<\/t[dh]>\s*<td[^>]*>\s*([^<]*?)\s*<\/td>/gi, (m, k, v) => { if (o[k] == null) o[k] = v; return m; }); }
      return o;
    };
    /** capa: nombre de la carpeta que contiene la marca (los SIG ponen cada capa en una carpeta) */
    const layerOf = pm => { for (let e = pm.parentElement; e; e = e.parentElement) if (e.localName === 'Folder') { const n = kid(e, 'name'); if (n) return n.textContent.trim(); } return ''; };
    const marks = doc.getElementsByTagName('Placemark');
    for (const pm of marks) {
      const nm = kid(pm, 'name'), props = propsOf(pm), layer = layerOf(pm), name = (nm ? nm.textContent.trim() : '') || pnameOf(props);
      for (const pg of pm.getElementsByTagName('Polygon')) { const ob = pg.getElementsByTagName('outerBoundaryIs')[0] || pg; const pts = coords(ob.getElementsByTagName('coordinates')[0]); if (pts.length > 2) r.polys.push({ pts, name, props, layer }); }
      for (const ls of pm.getElementsByTagName('LineString')) { const pts = coords(ls.getElementsByTagName('coordinates')[0]); if (pts.length > 1) r.lines.push({ pts, name, props, layer }); }
      for (const pt of pm.getElementsByTagName('Point')) { const pts = coords(pt.getElementsByTagName('coordinates')[0]); if (pts.length) r.points.push({ p: pts[0], name, props, layer }); }
    }
    return r;
  }
  /** shapefile: tipos punto (1, 11, 21), polilínea (3, 13, 23) y polígono (5, 15, 25); atributos desde el .dbf si viene */
  function fromSHP(buf, dbf) {
    const dv = new DataView(buf), r = { polys: [], lines: [], points: [] };
    if (dv.getInt32(0, false) !== 9994) throw new Error('shp');
    const recs = dbf ? dbfRecords(dbf) : [];
    let p = 100, rec = 0;
    while (p + 8 <= buf.byteLength) {
      const len = dv.getInt32(p + 4, false) * 2, c = p + 8, type = dv.getInt32(c, true);
      const props = recs[rec++] || {}, name = pnameOf(props) || props.gnis_name || props.GNIS_NAME || props.label || '';
      if (type === 1 || type === 11 || type === 21) r.points.push({ p: [dv.getFloat64(c + 4, true), dv.getFloat64(c + 12, true)], name, props });
      else if ([3, 13, 23, 5, 15, 25].includes(type)) {
        const np = dv.getInt32(c + 36, true), npt = dv.getInt32(c + 40, true), parts = [];
        for (let i = 0; i < np; i++) parts.push(dv.getInt32(c + 44 + 4 * i, true));
        const base = c + 44 + 4 * np;
        for (let i = 0; i < np; i++) {
          const a = parts[i], b = i + 1 < np ? parts[i + 1] : npt, pts = [];
          for (let k = a; k < b; k++) pts.push([dv.getFloat64(base + 16 * k, true), dv.getFloat64(base + 16 * k + 8, true)]);
          if (type % 10 === 5) r.polys.push({ pts, name, props }); else r.lines.push({ pts, name, props });
        }
      }
      p = c + len;
    }
    return r;
  }
  /** registros del .dbf como objetos {campo: valor} (números convertidos) */
  function dbfRecords(buf) {
    try {
      const dv = new DataView(buf), b = new Uint8Array(buf), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
      const fields = [], dec = new TextDecoder('latin1');
      for (let o = 32; o < hl - 1 && b[o] !== 0x0d; o += 32) fields.push({ name: dec.decode(b.subarray(o, o + 11)).replace(/\0.*$/, '').trim(), type: String.fromCharCode(b[o + 11]), len: b[o + 16] });
      const out = [];
      for (let i = 0; i < n; i++) {
        const o = {}; let off = hl + i * rl + 1;
        fields.forEach(f => { const s = dec.decode(b.subarray(off, off + f.len)).trim(); off += f.len; o[f.name] = (f.type === 'N' || f.type === 'F') && s !== '' && isFinite(+s) ? +s : s; });
        out.push(o);
      }
      return out;
    } catch (e) { return []; }
  }
  const BASIN = /cuenca|divisori|limite|límite|watershed|basin|catch|parteaguas|subcuenca/i, RIVER = /r[ií]o|stream|cauce|drena|quebrada|ca[nñ]o|river|channel|red/i, OUT = /salida|outlet|punto|desag|cierre/i;
  function fromDXF(text) {
    const d = ARM.viasPlanta.parseDXF(text), r = { polys: [], lines: [], points: [], contours: [] };
    d.lines.forEach(l => {
      const P = l.pts, closed = P.length > 3 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-6;
      const lay = l.layer || '';
      if (BASIN.test(lay) || (closed && !l.z && !RIVER.test(lay))) r.polys.push({ pts: P, name: lay });
      else if (RIVER.test(lay)) r.lines.push({ pts: P, name: lay });
      else if (l.z) r.contours.push({ z: l.z, pts: P });
      else r.lines.push({ pts: P, name: lay, maybe: true });
    });
    return r;
  }
  /** detecta coordenadas geográficas y las proyecta a UTM (todas en la zona del centro) */
  function project(r) {
    const all = [];
    r.polys.forEach(p => p.pts.forEach(q => all.push(q)));
    r.lines.forEach(l => l.pts.forEach(q => all.push(q)));
    r.points.forEach(p => all.push(p.p));
    (r.contours || []).forEach(c => c.pts.forEach(q => all.push(q)));
    if (!all.length) return r;
    const geo = all.every(q => Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90);
    r.geo = geo;
    if (!geo) return r;
    const lon = all.reduce((s, q) => s + q[0], 0) / all.length, zone = Math.floor((lon + 180) / 6) + 1;
    r.zone = zone;
    const P = q => { const u = utm(q[0], q[1], zone); return q.length > 2 ? [u[0], u[1], q[2]] : [u[0], u[1]]; };
    r.polys.forEach(p => { p.pts = p.pts.map(P); });
    r.lines.forEach(l => { l.pts = l.pts.map(P); });
    r.points.forEach(p => { p.p = P(p.p); });
    (r.contours || []).forEach(c => { c.pts = c.pts.map(P); });
    // salida guardada como atributo de la cuenca (outlet_lat / outlet_lng)
    r.polys.forEach(p => {
      const o = p.props || {}, la = numProp(o, /^(outlet_?lat|lat_?outlet|pour_?lat|salida_?lat)$/i), ln = numProp(o, /^(outlet_?(lng|lon|long)|(lng|lon|long)_?outlet|pour_?(lng|lon)|salida_?(lng|lon))$/i);
      if (la != null && ln != null && Math.abs(la) <= 90 && Math.abs(ln) <= 180) r.points.push({ p: P([ln, la]), name: 'salida (atributo de la cuenca)', fromProps: true });
    });
    return r;
  }
  /** primer atributo numérico cuyo nombre coincide con la expresión */
  function numProp(o, re) {
    if (!o) return null;
    for (const k of Object.keys(o)) if (re.test(k)) { const v = toNum(o[k]); if (v != null) return v; }
    return null;
  }
  /** número escrito de varias formas: 6450, "6,450" o "6,450.5" (coma de miles, como en las aplicaciones web),
      "6.450,5" o "12,5" (coma decimal) */
  function toNum(x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    let s = String(x == null ? '' : x).trim().replace(/\s/g, '');
    if (!s) return null;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    const v = +s;
    return isFinite(v) ? v : null;
  }
  /** lee un archivo y devuelve sus geometrías en metros */
  async function read(file) {
    const name = file.name.toLowerCase();
    let r;
    if (/\.(geo)?json$/.test(name)) r = fromGeoJSON(await file.text());
    else if (/\.kml$/.test(name)) r = fromKML(await file.text());
    else if (/\.dxf$/.test(name)) r = fromDXF(await file.text());
    else if (/\.shp$/.test(name)) r = fromSHP(await file.arrayBuffer());
    else if (/\.(kmz|zip)$/.test(name)) {
      const z = await unzip(await file.arrayBuffer()), keys = [...z.keys()];
      const kml = keys.find(k => /\.kml$/i.test(k));
      if (kml) r = fromKML(new TextDecoder().decode(z.get(kml)));
      else {
        const shps = keys.filter(k => /\.shp$/i.test(k));
        if (!shps.length) {
          const gj = keys.find(k => /\.(geo)?json$/i.test(k));
          if (!gj) throw new Error('vacio');
          r = fromGeoJSON(new TextDecoder().decode(z.get(gj)));
        } else {
          r = { polys: [], lines: [], points: [] };
          shps.forEach(k => {
            const u = z.get(k), dbfK = keys.find(x => x.toLowerCase() === k.toLowerCase().replace(/\.shp$/, '.dbf')), dbf = dbfK ? z.get(dbfK) : null;
            const s = fromSHP(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength), dbf ? dbf.buffer.slice(dbf.byteOffset, dbf.byteOffset + dbf.byteLength) : null);
            const base = k.replace(/^.*[\\/]/, '');
            s.polys.forEach(p => { p.name = p.name || base; p.layer = base; r.polys.push(p); });
            s.lines.forEach(l => { l.name = l.name || base; l.layer = base; r.lines.push(l); });
            s.points.forEach(p => { p.name = p.name || base; p.layer = base; r.points.push(p); });
          });
        }
      }
    } else throw new Error('formato');
    return project(r);
  }
  /** elige la cuenca (polígono mayor, o el de nombre de cuenca), los ríos y la salida */
  /** orden de Strahler que traen los atributos del tramo (sorder en los programas de cuencas, strahler, ORD_STRA…) */
  const ORDER = /^(sorder|s_?order|strahler(_?order)?|strmorder|strm_?order|stream_?order|streamorde|ord_?stra|orden|order_?|order|grid_?code)$/i;
  function classify(r, H) {
    const polys = r.polys.filter(p => p.pts.length > 2);
    let basin = polys.find(p => BASIN.test(p.name || '') || BASIN.test(p.layer || ''));
    if (!basin && polys.length) basin = polys.reduce((a, b) => (H.area(b.pts) > H.area(a.pts) ? b : a));
    const rivers = r.lines.filter(l => l.pts.length > 1);
    const out = r.points.find(p => p.fromProps) || r.points.find(p => OUT.test(p.name || '') || OUT.test(p.layer || '')) || r.points[0] || null;
    let pts = basin ? basin.pts.slice() : null;
    if (pts && pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-6) pts.pop();
    const areaRef = basin ? numProp(basin.props, /^(area_?km2|areakm2|area_?km|sup_?km2|uparea)$/i) : null;
    return {
      basin: pts, areaRef, outlet: out ? out.p : null, outletFromProps: !!(out && out.fromProps), contours: r.contours || [],
      rivers: rivers.map((l, i) => { const o = numProp(l.props, ORDER); return { name: l.name && !/\.shp$/i.test(l.name) ? l.name : `Río ${i + 1}`, pts: l.pts, order: o > 0 && o < 20 ? Math.round(o) : null }; }),
    };
  }

  ARM.hidroGeo = { utm, unzip, fromGeoJSON, fromKML, fromSHP, fromDXF, project, read, classify, numProp };
})(window.ARM = window.ARM || {});
