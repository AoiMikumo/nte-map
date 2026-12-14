// 站名布局共用内核：全部坐标为最终输出像素；浏览器/Node 仅提供文字尺寸与绘制适配。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StationLabelLayout = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function groupKey(station, index) {
    if (String(station.group ?? station.组 ?? '').trim()) return 'group:' + (station.group ?? station.组);
    if (/^B\d{5}$/.test(String(station.id))) return 'group:' + String(station.id).slice(0, -1);
    // 旧输入没有唯一编号时保留同名合并；提供编号的异组同名站不会误合并。
    return station.id != null ? 'id:' + station.id : station.name != null ? 'name:' + station.name : 'index:' + index;
  }
  function groupStations(stations) {
    const groups = new Map();
    stations.forEach((s, i) => {
      const key = groupKey(s, i);
      if (!groups.has(key)) groups.set(key, { key, name: s.name, indices: [], own: [] });
      const group = groups.get(key); group.indices.push(i);
      if (!group.own.some(p => Math.hypot(p[0] - s.x, p[1] - s.y) < 0.01)) group.own.push([s.x, s.y]);
    });
    return [...groups.values()];
  }
  const pointDistance = (p, b) => Math.hypot(p[0] - clamp(p[0], b.x, b.x + b.w), p[1] - clamp(p[1], b.y, b.y + b.h));
  function overlap(a, b, gap = 0) {
    return Math.max(0, Math.min(a.x + a.w + gap, b.x + b.w + gap) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h + gap, b.y + b.h + gap) - Math.max(a.y, b.y));
  }
  // Liang–Barsky：度量真正穿过矩形的线长，不再用“碰到一个网格”作为全部惩罚。
  function clippedLength(s, b, pad = 0) {
    const dx = s[2] - s[0], dy = s[3] - s[1]; let lo = 0, hi = 1;
    for (const [p, q] of [[-dx, s[0] - b.x + pad], [dx, b.x + b.w + pad - s[0]], [-dy, s[1] - b.y + pad], [dy, b.y + b.h + pad - s[1]]]) {
      if (Math.abs(p) < 1e-9) { if (q < 0) return 0; }
      else { const t = q / p; if (p < 0) lo = Math.max(lo, t); else hi = Math.min(hi, t); if (lo >= hi) return 0; }
    }
    return Math.hypot(dx, dy) * (hi - lo);
  }
  function crosses(a, b) {
    const side = (s, x, y) => (s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0]);
    return side(a, b[0], b[1]) * side(a, b[2], b[3]) < -1e-6 && side(b, a[0], a[1]) * side(b, a[2], a[3]) < -1e-6;
  }
  function routeIndex(paths, cell = 96) {
    const segments = [], cells = new Map(); let length = 0, cx = 0, cy = 0;
    for (const path of paths) for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const id = segments.length; segments.push([...a, ...b]); length += len; cx += (a[0] + b[0]) * len / 2; cy += (a[1] + b[1]) * len / 2;
      for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++)
        for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.floor(Math.max(a[1], b[1]) / cell); y++) {
          const key = x + ',' + y; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(id);
        }
    }
    return { center: length ? [cx / length, cy / length] : [0, 0], through(box, pad) {
      const ids = new Set();
      for (let x = Math.floor((box.x - pad) / cell); x <= Math.floor((box.x + box.w + pad) / cell); x++)
        for (let y = Math.floor((box.y - pad) / cell); y <= Math.floor((box.y + box.h + pad) / cell); y++)
          for (const id of cells.get(x + ',' + y) || []) ids.add(id);
      let len = 0; for (const id of ids) len += clippedLength(segments[id], box, pad); return len;
    } };
  }
  function pairCost(a, b) {
    const area = overlap(a, b, 4); let cost = area ? 20000 + area * 12 : 0;
    for (const line of a.leaders) { const len = clippedLength(line, b, 3); if (len > 0.5) cost += 500 + len * 8; }
    for (const line of b.leaders) { const len = clippedLength(line, a, 3); if (len > 0.5) cost += 500 + len * 8; }
    for (const x of a.leaders) for (const y of b.leaders) if (crosses(x, y)) cost += 12;
    return cost;
  }
  function layout(options) {
    const started = Date.now(), full = options.profile === 'full';
    const { width, height, stations, path = [], obstacles = [] } = options;
    // 总网路径分别索引，避免不同线路的首尾之间形成不存在的连接。
    const paths = options.paths ?? [path];
    if (![width,height].every(v=>Number.isFinite(v)&&v>0) || !Array.isArray(stations) || stations.some(s => !Number.isFinite(s.x) || !Number.isFinite(s.y) || typeof s.name!=='string') || !Array.isArray(paths) || paths.some(line=>!Array.isArray(line)||line.some(p=>!Array.isArray(p)||!Number.isFinite(p[0])||!Number.isFinite(p[1])))) throw new Error('站名布局坐标、站名或画布尺寸无效');
    const edge = options.padding ?? 64, radius = options.dotRadius ?? 14, border = options.border ?? 3, fontSize = options.fontSize ?? 38;
    const route = routeIndex(paths), routePad = (options.lineWidth ?? 10) / 2 + 2;
    const entities = groupStations(stations);
    const measure = options.measure || (text => [...text].reduce((n, c) => n + (/[\x00-\x7f]/.test(c) ? 0.5 : 1) * fontSize, 0));
    const diagnostics = { initialCost: 0, finalCost: 0, improvements: 0, pairImprovements: 0, continuousImprovements: 0, candidates: 0 };
    const allDots = stations.map(s => [s.x, s.y]);
    function candidate(ent, x, y) {
      x = clamp(x, edge, Math.max(edge, width - edge - ent.w)); y = clamp(y, edge, Math.max(edge, height - edge - ent.h));
      const box = { x, y, w: ent.w, h: ent.h, leaders: [], cost: 0 };
      for (const obstacle of obstacles) { const area = overlap(box, obstacle, 4); if (area) box.cost += 30000 + area * 15; }
      for (const dot of allDots) { const d = pointDistance(dot, box), penetration = radius + 4 - d; if (penetration > 0) box.cost += 4000 + penetration * penetration * 200; }
      box.lineLength = route.through(box, routePad); if (box.lineLength > 0.5) box.cost += 40 + box.lineLength * 12;
      let distance = 0;
      for (const dot of ent.own) {
        const nx = clamp(dot[0], x, x + box.w), ny = clamp(dot[1], y, y + box.h), dx = nx - dot[0], dy = ny - dot[1], d = Math.hypot(dx, dy);
        distance += d;
        if (d > radius + 2) box.leaders.push([dot[0] + dx / d * (radius + 1), dot[1] + dy / d * (radius + 1), nx - dx / d * 2, ny - dy / d * 2]);
      }
      distance /= ent.own.length;
      box.cost += distance * 0.35 + distance * distance * 0.0008;
      const other = allDots.reduce((d, p, i) => ent.indices.includes(i) ? d : Math.min(d, pointDistance(p, box)), Infinity);
      if (other < distance + 8) box.cost += (distance + 8 - other) * 0.7;
      const dx = x + ent.w / 2 - ent.sx, dy = y + ent.h / 2 - ent.sy;
      // 同样无冲突且距离接近时，文字中心与站点对齐比贴着文字角落更易读。
      box.cost += Math.min(Math.abs(dx), Math.abs(dy)) * 0.04;
      const ox = ent.sx - route.center[0], oy = ent.sy - route.center[1];
      box.cost += 0.25 * (1 - (dx * ox + dy * oy) / ((Math.hypot(dx, dy) || 1) * (Math.hypot(ox, oy) || 1)));
      // 超长文字的越界也参与诊断，画布尺寸不足时仍有可返回的最小冲突布局。
      box.cost += Math.max(0, x + ent.w + edge - width) * 1000 + Math.max(0, y + ent.h + edge - height) * 1000;
      return box;
    }
    for (const ent of entities) {
      ent.sx = ent.own.reduce((n, p) => n + p[0], 0) / ent.own.length; ent.sy = ent.own.reduce((n, p) => n + p[1], 0) / ent.own.length;
      ent.w = measure(ent.name) + border * 2; ent.h = fontSize * 1.35 + border * 2;
      const found = new Map(), anchors = [[ent.sx, ent.sy], ...ent.own.slice(0, 4)];
      const add = (x, y) => { const c = candidate(ent, x, y), key = Math.round(c.x * 2) + ',' + Math.round(c.y * 2); if (!found.has(key)) found.set(key, c); };
      for (const anchor of anchors) for (const gap of (full ? [10, 24, 44, 76, 124, 196] : [10, 24, 48, 88])) {
        const d = radius + gap, u = ent.w / 2, v = ent.h / 2, angles = full ? 40 : 24;
        // 沿文字矩形与站点安全圆的外边界连续采样，角度/距离不局限于固定十二个位置。
        for (let i = 0; i < angles; i++) {
          const angle = i * Math.PI * 2 / angles, dx = Math.cos(angle), dy = Math.sin(angle), a = Math.abs(dx), b = Math.abs(dy);
          let t;
          if (a > 1e-8 && b * ((u + d) / a) <= v) t = (u + d) / a;
          else if (b > 1e-8 && a * ((v + d) / b) <= u) t = (v + d) / b;
          else { const k = a * u + b * v; t = k + Math.sqrt(Math.max(0, k * k - u * u - v * v + d * d)); }
          add(anchor[0] + dx * t - u, anchor[1] + dy * t - v);
        }
        // 文字角落也沿安全间距布点，保证“站位右下方一小段距离”不会被候选生成漏掉。
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) add(anchor[0] + (sx > 0 ? d : -d - ent.w), anchor[1] + (sy > 0 ? d : -d - ent.h));
      }
      const sorted = [...found.values()].sort((a, b) => a.cost - b.cost || a.x - b.x || a.y - b.y);
      ent.candidates = sorted.slice(0, full ? 120 : 64); diagnostics.candidates += sorted.length;
      ent.difficulty = sorted.filter(c => c.cost < 500).length;
    }
    const order = entities.map((_, i) => i).sort((a, b) => entities[a].difficulty - entities[b].difficulty || a - b);
    const localCost = (c, i, state, skip = -1) => state.reduce((cost, other, j) => cost + (other && j !== i && j !== skip ? pairCost(c, other) : 0), c.cost);
    const totalCost = state => state.reduce((sum, c, i) => sum + c.cost + state.slice(i + 1).reduce((n, d) => n + pairCost(c, d), 0), 0);
    let bestState, bestCost = Infinity;
    const starts = full ? 3 : entities.length <= 24 ? 2 : 1;
    for (let start = 0; start < starts; start++) {
      const sequence = start === 1 ? order.slice().reverse() : start === 2 ? entities.map((_, i) => i) : order;
      const state = new Array(entities.length).fill(null);
      for (const i of sequence) state[i] = entities[i].candidates.reduce((best, c) => !best || localCost(c, i, state) < localCost(best, i, state) ? c : best, null);
      const initial = totalCost(state); if (!start) diagnostics.initialCost = initial;
      // 回看全部站名；已放置的文字可被后续全局目标重新定位。
      for (let pass = 0; pass < (full ? 8 : 4); pass++) {
        let changed = false;
        for (const i of (pass % 2 ? sequence.slice().reverse() : sequence)) {
          let chosen = state[i], score = localCost(chosen, i, state);
          for (const c of entities[i].candidates) { const value = localCost(c, i, state); if (value < score - 1e-6) { chosen = c; score = value; } }
          if (chosen !== state[i]) { state[i] = chosen; changed = true; diagnostics.improvements++; }
        }
        if (!changed) break;
      }
      // 联合移动邻近两组，越过“单独移动任一组都变差”的局部最优。
      const pairs = [];
      for (let i = 0; i < state.length; i++) for (let j = i + 1; j < state.length; j++)
        if (Math.hypot(entities[i].sx - entities[j].sx, entities[i].sy - entities[j].sy) < 460 || pairCost(state[i], state[j]) > 0) pairs.push({ i, j, conflict: pairCost(state[i], state[j]) });
      pairs.sort((a, b) => b.conflict - a.conflict || a.i - b.i || a.j - b.j);
      for (const { i, j } of pairs.slice(0, full ? 36 : 10)) {
        const shortlist = k => {
          const cost=c=>localCost(c,k,state,k===i?j:i);
          return [{c:state[k],cost:cost(state[k])},...entities[k].candidates.filter(c=>c!==state[k]).map(c=>({c,cost:cost(c)})).sort((a,b)=>a.cost-b.cost).slice(0,full?11:7)];
        };
        const a = shortlist(i), b = shortlist(j); let score = localCost(state[i], i, state, j) + localCost(state[j], j, state, i) + pairCost(state[i], state[j]), move;
        for (const x of a) for (const y of b) { const value = x.cost + y.cost + pairCost(x.c, y.c); if (value < score - 1e-6) { score = value; move = [x.c, y.c]; } }
        if (move) { [state[i], state[j]] = move; diagnostics.pairImprovements++; }
      }
      // 不同方向都先细调再比较，避免某方向因采样距离略远而提前落选。
      // 第二轮允许前面的站名响应后面站名的新位置。
      for (let pass = 0; pass < 2; pass++) for (const i of (pass ? sequence.slice().reverse() : sequence)) {
        const seeds = [state[i], ...entities[i].candidates.slice().sort((a,b)=>localCost(a,i,state)-localCost(b,i,state)).slice(0, full ? 12 : 6)];
        let chosen = state[i], score = localCost(chosen, i, state);
        for (let seed of seeds) {
          let value = localCost(seed, i, state);
          for (const step of (full ? [16, 8, 4, 2, 1] : [12, 6, 3])) {
            let next = seed, nextValue = value;
            for (const dx of [-step, 0, step]) for (const dy of [-step, 0, step]) {
              if (!dx && !dy) continue;
              const c = candidate(entities[i], seed.x + dx, seed.y + dy), cost = localCost(c, i, state);
              if (cost < nextValue - 1e-6) { next = c; nextValue = cost; }
            }
            seed = next; value = nextValue;
          }
          if (value < score - 1e-6) { chosen = seed; score = value; }
        }
        if (chosen !== state[i]) { state[i] = chosen; diagnostics.continuousImprovements++; }
      }
      const cost = totalCost(state); if (cost < bestCost) { bestCost = cost; bestState = state; }
    }
    diagnostics.finalCost = entities.length ? bestCost : 0; diagnostics.elapsedMs = Date.now() - started;
    const labels = entities.map((ent, i) => ({ key: ent.key, name: ent.name, indices: ent.indices, own: ent.own, sx: ent.sx, sy: ent.sy, ...bestState[i], textX: bestState[i].x + border, textY: bestState[i].y + border }));
    return { labels, diagnostics };
  }
  return { layout, groupStations, groupKey, clippedLength, overlap, pointDistance };
});
