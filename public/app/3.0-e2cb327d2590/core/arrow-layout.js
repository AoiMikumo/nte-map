// 方向箭头共用布局：输入/输出均为最终成图像素，绘制端只负责填充三角形。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RouteArrowLayout = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const point = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const segmentDistance = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const boxDistance = (p, b) => Math.hypot(p[0] - clamp(p[0], b.x, b.x + b.w), p[1] - clamp(p[1], b.y, b.y + b.h));

  const DARK = [15,16,20], LIGHT = [255,255,255];
  const rgb = c => Array.isArray(c) && c.length === 3 && c.every(v=>Number.isFinite(v)&&v>=0&&v<=255);
  function colors({lineColor, preserveColor = false}) {
    if (!rgb(lineColor)) throw new Error('箭头配色需要有效的 RGB 线芯颜色');
    // 暗色地图统一用白芯、近黑描边；调整示意仅保留路段的状态芯色。
    return {fill:(preserveColor ? lineColor : LIGHT).slice(),outline:DARK.slice()};
  }

  function indexPath(path) {
    // 去重、合并共线采样点，使布局不受道路折线的采样密度影响。
    const points = [];
    for (const p of path) {
      if (points.length && distance(points[points.length - 1], p) < 1e-6) continue;
      while (points.length > 1) {
        const a = points[points.length - 2], b = points[points.length - 1];
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = p[0] - b[0], vy = p[1] - b[1];
        if (ux * vx + uy * vy <= 0 || Math.abs(ux * vy - uy * vx) > 1e-8 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) break;
        points.pop();
      }
      points.push(p);
    }
    const edges = [], turns = []; let length = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], len = distance(a, b);
      const edge = { a, b, len, start:length, end:length + len, ux:(b[0] - a[0]) / len, uy:(b[1] - a[1]) / len };
      if (edges.length) {
        const prev = edges[edges.length - 1];
        turns.push({ s:length, angle:Math.acos(clamp(prev.ux * edge.ux + prev.uy * edge.uy, -1, 1)) });
      }
      edges.push(edge); length += len;
    }
    const closed = points.length > 2 && distance(points[0], points[points.length - 1]) < 0.01;
    if (closed) {
      const a = edges[edges.length - 1], b = edges[0];
      const angle = Math.acos(clamp(a.ux * b.ux + a.uy * b.uy, -1, 1));
      turns.push({ s:0, angle }, { s:length, angle });
    }
    function at(s) {
      s = clamp(s, 0, length);
      let lo = 0, hi = edges.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (edges[mid].end < s) lo = mid + 1; else hi = mid; }
      const edge = edges[lo], t = s - edge.start;
      return { p:[edge.a[0] + edge.ux * t, edge.a[1] + edge.uy * t], edge };
    }
    return { edges, turns, length, closed, at };
  }

  function layout(options) {
    const { path, stations = [], obstacles = [], leaders = [], occupied = [], spacing = 180 } = options;
    if (!Array.isArray(path) || !path.every(point) || !stations.every(point) ||
        !leaders.every(s => Array.isArray(s) && s.length === 4 && s.every(Number.isFinite)) ||
        !obstacles.every(b => [b.x,b.y,b.w,b.h].every(Number.isFinite) && b.w >= 0 && b.h >= 0) ||
        !Number.isFinite(spacing) || spacing < 60) throw new Error('箭头布局坐标或间距无效');
    const route = indexPath(path), arrows = [];
    const diagnostics = { candidates:0, corner:0, station:0, obstacle:0, retraced:0, crowded:0 };
    // 中心前后 32px 内累计转角不得超过 25°；局部弦方向用于消除短折线抖动。
    const clearance = 32, radius = 18, endMargin = 32, minAlong = spacing * 0.65, minScreen = 76;
    if (route.length < endMargin * 2) return { arrows, diagnostics };
    const alongDistance = (a, b) => {
      const d = Math.abs(a - b); return route.closed ? Math.min(d, route.length - d) : d;
    };
    function retraced(s) {
      // 只省略本条路径中实际重合且反向的路段。三处都匹配才成立，交叉/平行道路不会仅因接近而合并。
      return [-20,0,20].every(offset => {
        const { p, edge } = route.at(s + offset);
        return route.edges.some(other => other !== edge &&
          edge.ux * other.ux + edge.uy * other.uy < -0.98 && segmentDistance(p, other.a, other.b) < 1e-4);
      });
    }
    function candidate(s, target) {
      diagnostics.candidates++;
      const bend = route.turns.reduce((sum, t) => sum + (Math.abs(t.s - s) < clearance ? t.angle : 0), 0);
      if (bend > 25 * Math.PI / 180) { diagnostics.corner++; return null; }
      const p = route.at(s).p, before = route.at(s - 10).p, after = route.at(s + 10).p;
      const len = distance(before, after), ux = (after[0] - before[0]) / len, uy = (after[1] - before[1]) / len;
      if (!len || [-12,-6,6,12].some(d => {
        const q = route.at(s + d).p; return Math.abs((q[0] - p[0]) * uy - (q[1] - p[1]) * ux) > 1.5;
      })) { diagnostics.corner++; return null; }
      const stationDistance = Math.min(Infinity, ...stations.map(q => distance(p, q)));
      if (stationDistance < 42) { diagnostics.station++; return null; }
      if (obstacles.some(b => boxDistance(p, b) < radius + 6) ||
          leaders.some(l => segmentDistance(p, l.slice(0,2), l.slice(2)) < radius + 3)) {
        diagnostics.obstacle++; return null;
      }
      if (arrows.some(a => alongDistance(a.s, s) < minAlong) ||
          [...arrows, ...occupied].some(a => Math.hypot(a.x - p[0], a.y - p[1]) < minScreen)) {
        diagnostics.crowded++; return null;
      }
      if (retraced(s)) { diagnostics.retraced++; return null; }
      return { s, x:p[0], y:p[1], ux, uy,
        cost:Math.abs(s - target) / spacing * 24 + bend * 30 + Math.max(0, 72 - stationDistance) * 0.18 };
    }
    // 每个等长区间内搜索最佳位置；不从线路起点直接撒箭头，端点与闭环接缝自然留白。
    const count = Math.max(1, Math.round(route.length / spacing)), step = route.length / count;
    for (let i = 0; i < count; i++) {
      const target = (i + 0.5) * step;
      const lo = Math.max(endMargin, target - step * 0.46), hi = Math.min(route.length - endMargin, target + step * 0.46);
      let best = null;
      const consider = s => { const c = candidate(s, target); if (c && (!best || c.cost < best.cost - 1e-6)) best = c; };
      if (target >= lo && target <= hi) consider(target);
      for (let s = lo; s <= hi; s += 6) consider(s);
      if (best) arrows.push(best);
    }
    // 细长三角：22×16px，外描边 2.2px；两端使用完全相同的顶点。
    for (const a of arrows) {
      const polygon = border => [[12 + border,0],[-10 - border,8 + border],[-10 - border,-8 - border]]
        .map(([u,v]) => [a.x + a.ux * u - a.uy * v, a.y + a.uy * u + a.ux * v]);
      a.inner = polygon(0); a.outer = polygon(2.2); delete a.cost;
    }
    return { arrows, diagnostics };
  }
  return { layout, colors };
});
