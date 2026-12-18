// 地图文字与路网共用世界坐标。只在视口或图层变化后排版，平移期间跟随 Leaflet 的 pane。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RoadLabels = factory();
})(globalThis, function () {
  'use strict';
  const paneName = 'roadLabels';
  const inside = (p, size) => p.x >= 0 && p.x <= size.x && p.y >= 0 && p.y <= size.y;

  // 裁剪后按可见弧长采样。折线离开视口再进入时，分两次计算，不能跨空白排字。
  function clips(points, project, size) {
    const parts = [];
    let a = project(...points[0]), part;
    for (let i = 1; i < points.length; i++) {
      const b = project(...points[i]), dx = b.x - a.x, dy = b.y - a.y;
      let lo = 0, hi = 1;
      for (const [u, d, max] of [[a.x, dx, size.x], [a.y, dy, size.y]]) {
        if (!d) {
          if (u < 0 || u > max) hi = -1;
          continue;
        }
        const t = -u / d, v = (max - u) / d;
        lo = Math.max(lo, Math.min(t, v));
        hi = Math.min(hi, Math.max(t, v));
      }
      if (hi > lo && (dx || dy)) {
        if (!part || lo > 0) {
          part = { points: [{ x: a.x + lo * dx, y: a.y + lo * dy, s: 0 }], length: 0 };
          parts.push(part);
        }
        part.length += Math.hypot(dx, dy) * (hi - lo);
        part.points.push({ x: a.x + hi * dx, y: a.y + hi * dy, s: part.length });
      }
      if (!inside(b, size)) part = null;
      a = b;
    }
    return parts;
  }

  function sample(part, arc) {
    const pts = part.points;
    let i = 1;
    while (i + 1 < pts.length && pts[i].s < arc) i++;
    const a = pts[i - 1], b = pts[i], f = (arc - a.s) / (b.s - a.s);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }

  function along(part, width, place) {
    if (part.length < width + 6) return false;
    for (const t of [.5, .31, .69, .15, .85]) {
      const arc = part.length * t, r = width / 2;
      if (arc < r || arc > part.length - r) continue;
      const p = sample(part, arc), a = sample(part, arc - r), b = sample(part, arc + r);
      const dx = b.x - a.x, dy = b.y - a.y;
      // 急弯留白。按正向阅读旋转，反向存储的线段不会让文字倒立。
      if (Math.hypot(dx, dy) < width * .95) continue;
      const angle = Math.atan2(dx < 0 ? -dy : dy, Math.abs(dx));
      for (const gap of [-14, 14]) {
        if (place(p.x - gap * Math.sin(angle), p.y + gap * Math.cos(angle), angle)) return true;
      }
    }
    return false;
  }

  function render({ map, w2ll, junctions, segments, namedRoads = [], visibleIds, visibleJunctionIds,
    stations = [], selectedIds = [], showNames, showRoadIds, showJunctionIds }) {
    let pane = map.getPane(paneName);
    if (!showRoadIds && !showJunctionIds && !(showNames && namedRoads.length)) {
      pane?.replaceChildren();
      return;
    }
    if (!pane) {
      pane = map.createPane(paneName);
      pane.classList.add('road-labels', 'leaflet-zoom-hide');
    }
    const container = map.getContainer(), size = map.getSize(), zoom = map.getZoom();
    const origin = map.containerPointToLayerPoint([0, 0]);
    const layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.transform = 'translate(' + origin.x + 'px,' + origin.y + 'px)';
    const roads = segments.filter(s => !visibleIds || visibleIds.has(s.id));
    const selected = new Set(selectedIds);
    const ends = list => new Set(list.flatMap(s => [s.a, s.b]));
    const visible = visibleJunctionIds || ends(roads), active = ends(roads.filter(s => selected.has(s.id)));
    const busy = [], base = container.getBoundingClientRect();
    for (const el of container.querySelectorAll('.leaflet-tooltip, .area-name, .station-name, .leaflet-control, .map-search, .map-tools')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) busy.push([r.left - base.left, r.top - base.top, r.right - base.left, r.bottom - base.top]);
    }
    // CRS.Simple 是仿射投影。保留亚像素精度，避免逐点取整使近竖直的文字反复翻转。
    const project = (x, y) => map.project(w2ll(x, y), zoom);
    const zero = project(0, 0), unit = project(100000, 100000);
    const offset = map.layerPointToContainerPoint(zero.subtract(map.getPixelOrigin()));
    const pixel = (x, y) => ({
      x: offset.x + x * (unit.x - zero.x) / 100000, y: offset.y + y * (unit.y - zero.y) / 100000
    });
    const nodes = junctions.filter(j => visible.has(j.id)).map(j => ({ id: j.id, ...pixel(j.x, j.y) }));
    for (const p of [...nodes, ...stations.map(s => pixel(s.x, s.y))]) {
      if (inside(p, size)) busy.push([p.x - 7, p.y - 7, p.x + 7, p.y + 7]);
    }
    const ctx = document.createElement('canvas').getContext('2d');
    const font = getComputedStyle(container).fontFamily;
    function label(kind, id, text, active, parts, node) {
      const name = kind === 'name';
      ctx.font = '600 ' + (name ? 14 : 12) + 'px ' + font;
      const w = ctx.measureText(text).width + 12, h = name ? 24 : 21;
      function place(x, y, angle) {
        const cos = Math.cos(angle), sin = Math.abs(Math.sin(angle));
        const rx = (w * cos + h * sin) / 2, ry = (w * sin + h * cos) / 2;
        if (x - rx < 3 || x + rx > size.x - 3 || y - ry < 3 || y + ry > size.y - 3) return false;
        if (busy.some(([l, t, r, b]) => x + rx > l && x - rx < r && y + ry > t && y - ry < b)) return false;
        busy.push([x - rx, y - ry, x + rx, y + ry]);
        const el = document.createElement('span');
        el.className = 'rl-' + kind + (active ? ' rl-selected' : '');
        el.dataset.label = id;
        el.textContent = text;
        el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%) rotate(' + angle + 'rad)';
        layer.append(el);
        return true;
      }
      if (!node) return parts.some(part => along(part, w, place));
      return [[0,-21], [0,21], [w / 2 + 9,0], [-w / 2 - 9,0]].some(([dx, dy]) => place(node.x + dx, node.y + dy, 0));
    }
    const paths = new Map();
    function parts(s) {
      if (!paths.has(s.id)) paths.set(s.id, clips(s.pts, pixel, size).sort((a, b) => b.length - a.length));
      return paths.get(s.id);
    }
    const byId = new Map(roads.map(s => [s.id, s]));
    const groups = showNames ? namedRoads.map(n => ({
      ...n, active: n.roadIds.some(id => selected.has(id)), members: n.roadIds.map(id => byId.get(id)).filter(Boolean)
    })) : [];
    // 空间不足时优先所选对象。每个命名只标一次，在各个可见成员之间择优。
    for (const g of groups.sort((a, b) => Number(b.active) - Number(a.active))) {
      label('name', g.id, g.name, g.active, g.members.flatMap(parts).sort((a, b) => b.length - a.length));
    }
    for (const priority of [true, false]) {
      if (showRoadIds) for (const s of roads) {
        if (selected.has(s.id) !== priority) continue;
        label('road', s.id, s.id, priority, parts(s));
      }
      if (showJunctionIds) for (const j of nodes) {
        if ((active.has(j.id) || selected.has(j.id)) !== priority || !inside(j, size)) continue;
        label('node', j.id, j.id, priority, null, j);
      }
    }
    pane.replaceChildren(layer);
  }
  return { render, clips, along };
});
