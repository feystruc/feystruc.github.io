/* Armazón — ejemplos precargados (unidades SI: kN, m). */
(function (ARM) {
  'use strict';

  function make(def) {
    let id = 1;
    const m = ARM.M.emptyModel();
    if (def.material) Object.assign(m.material, def.material);
    const nid = def.nodes.map(([x, y]) => { const n = { id: id++, x, y }; m.nodes.push(n); return n.id; });
    const mem = def.members.map(([i, j, type]) => {
      const b = { id: id++, n1: nid[i], n2: nid[j], type: type || def.type || 'frame', rel: [false, false] };
      m.members.push(b);
      return b;
    });
    (def.supports || []).forEach(([i, type, angle]) => m.supports.push({ id: id++, node: nid[i], type, angle: angle || 0 }));
    (def.hinges || []).forEach(i => mem.forEach(b => {
      if (b.type === 'truss') return;
      if (b.n1 === nid[i]) b.rel[0] = true;
      if (b.n2 === nid[i]) b.rel[1] = true;
    }));
    (def.nloads || []).forEach(([i, Fx, Fy, Mz]) => m.nodalLoads.push({ id: id++, node: nid[i], Fx, Fy, M: Mz || 0 }));
    (def.mloads || []).forEach(([k, ld]) => m.memberLoads.push(Object.assign({ id: id++, member: mem[k].id }, ld)));
    m.nextId = id;
    return m;
  }

  const dist = (w1, w2, a, b, dir) => ({ kind: 'dist', dir: dir || 'down', w1, w2, a, b });
  const point = (P, a, dir) => ({ kind: 'point', dir: dir || 'down', P, a });

  const LIST = [
    {
      name: 'Viga simplemente apoyada', group: 'Vigas',
      def: { nodes: [[0, 0], [6, 0]], members: [[0, 1]], supports: [[0, 'pin'], [1, 'roller']],
        mloads: [[0, dist(10, 10, 0, 6)], [0, point(20, 2)]] },
    },
    {
      name: 'Viga con voladizo', group: 'Vigas',
      def: { nodes: [[0, 0], [6, 0], [8, 0]], members: [[0, 1], [1, 2]], supports: [[0, 'pin'], [1, 'roller']],
        mloads: [[0, dist(15, 15, 0, 6)]], nloads: [[2, 0, -10, 0]] },
    },
    {
      name: 'Viga continua (hiperestática)', group: 'Vigas',
      def: { nodes: [[0, 0], [6, 0], [12, 0], [16, 0]], members: [[0, 1], [1, 2], [2, 3]],
        supports: [[0, 'fixed', -90], [1, 'roller'], [2, 'roller'], [3, 'roller']],
        mloads: [[0, dist(20, 20, 0, 6)], [1, point(40, 3)], [2, dist(0, 15, 0, 4)]] },
    },
    {
      name: 'Viga Gerber (con rótula)', group: 'Vigas',
      def: { nodes: [[0, 0], [5, 0], [9, 0]], members: [[0, 1], [1, 2]],
        supports: [[0, 'fixed', -90], [2, 'roller']], hinges: [1],
        mloads: [[0, point(25, 2.5)], [1, dist(10, 10, 0, 4)]] },
    },
    {
      name: 'Pórtico biempotrado', group: 'Pórticos',
      def: { nodes: [[0, 0], [0, 4], [6, 4], [6, 0]], members: [[0, 1], [1, 2], [2, 3]],
        supports: [[0, 'fixed', 0], [3, 'fixed', 0]],
        mloads: [[1, dist(20, 20, 0, 6)]], nloads: [[1, 15, 0, 0]] },
    },
    {
      name: 'Pórtico de tres articulaciones', group: 'Pórticos',
      def: { nodes: [[0, 0], [0, 4], [4, 5.5], [8, 4], [8, 0]], members: [[0, 1], [1, 2], [2, 3], [3, 4]],
        supports: [[0, 'pin'], [4, 'pin']], hinges: [2],
        mloads: [[1, dist(12, 12, 0, Math.hypot(4, 1.5))], [2, dist(12, 12, 0, Math.hypot(4, 1.5))]],
        nloads: [[1, 10, 0, 0]] },
    },
    {
      name: 'Armadura Pratt', group: 'Armaduras',
      def: { type: 'truss', material: { A: 0.0025 },
        nodes: [[0, 0], [3, 0], [6, 0], [9, 0], [12, 0], [3, 3], [6, 3], [9, 3]],
        members: [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [0, 5], [7, 4], [1, 5], [2, 6], [3, 7], [5, 2], [7, 2]],
        supports: [[0, 'pin'], [4, 'roller']],
        nloads: [[1, 0, -20, 0], [2, 0, -20, 0], [3, 0, -20, 0]] },
    },
    {
      name: 'Armadura de techo (Howe)', group: 'Armaduras',
      def: { type: 'truss', material: { A: 0.0025 },
        nodes: [[0, 0], [3, 0], [6, 0], [9, 0], [12, 0], [3, 1.5], [6, 3], [9, 1.5]],
        members: [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 4], [1, 5], [2, 6], [3, 7], [1, 6], [3, 6]],
        supports: [[0, 'pin'], [4, 'roller']],
        nloads: [[5, 0, -15, 0], [6, 0, -15, 0], [7, 0, -15, 0]] },
    },
  ];

  ARM.examples = { list: LIST, make: i => make(LIST[i].def) };
})(window.ARM = window.ARM || {});
