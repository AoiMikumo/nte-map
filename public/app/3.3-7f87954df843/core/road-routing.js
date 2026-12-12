// 道路吸附与有方向的线路寻路；单位为厘米，Y 轴向下。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RoadRouting = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  class MinQueue {
    constructor() { this.items = []; }
    push(item) {
      const a = this.items; let i = a.length; a.push(item);
      while (i) { const p = (i - 1) >> 1; if (a[p].distance <= item.distance) break; a[i] = a[p]; i = p; }
      a[i] = item;
    }
    pop() {
      const a = this.items, first = a[0], last = a.pop();
      if (a.length) {
        let i = 0;
        while (i * 2 + 1 < a.length) {
          let child = i * 2 + 1;
          if (child + 1 < a.length && a[child + 1].distance < a[child].distance) child++;
          if (last.distance <= a[child].distance) break;
          a[i] = a[child]; i = child;
        }
        a[i] = last;
      }
      return first;
    }
  }
  function create(network, readLegacy=true) {
    const junctions = new Map(network.junctions.map(j => [j.id, j]));
    const roads = new Map(network.segments.map(record => {
      const segment = record.pts ? record : (typeof RoadShape==='undefined'?require('./road-shape'):RoadShape).expand(record);
      const cumulative = [0];
      for (let i = 1; i < segment.pts.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(segment.pts[i][0] - segment.pts[i - 1][0], segment.pts[i][1] - segment.pts[i - 1][1]));
      const ground = id => !junctions.get(id).层 || junctions.get(id).层 === '地面';
      return [segment.id, { segment, cumulative, length:cumulative.at(-1), layer:2 - Number(ground(segment.a)) - Number(ground(segment.b)) }];
    }));
    function pointAt(road, arc) {
      const { segment:s, cumulative:c } = road;
      let i = 1; while (i < c.length - 1 && (c[i] < arc || c[i]===c[i-1])) i++;
      const a = s.pts[i - 1], b = s.pts[i], fraction = (arc - c[i - 1]) / (c[i] - c[i - 1] || 1);
      return { x:a[0] + (b[0] - a[0]) * fraction, y:a[1] + (b[1] - a[1]) * fraction, dx:b[0] - a[0], dy:b[1] - a[1] };
    }
    function direction(roadId, arc, x, y) {
      const p = pointAt(roads.get(roadId), arc), side = p.dx * (y - p.y) - p.dy * (x - p.x);
      // Y 向下时，a→b 右侧的叉积为正；中心线上的站位无法从侧别确定方向。
      return Math.abs(side) < 1e-6 ? null : side > 0 ? 'ab' : 'ba';
    }
    // 手动指定的是世界坐标中的行车方向。即使道路重新描线或反向编号，也能判断新的 ab / ba。
    function withHeading(snap,heading) {
      if(!snap||!heading)return snap;
      const {dx,dy}=pointAt(roads.get(snap.road),snap.arc);
      return {...snap,manualHeading:heading,direction:dx*heading[0]+dy*heading[1]>=0?'ab':'ba'};
    }
    function setStopDirection(snap,x,y,choice) {
      const {manualHeading,...automatic}=snap;
      if(choice==='auto')return {...automatic,direction:direction(snap.road,snap.arc,x,y)};
      if(!['ab','ba'].includes(choice))throw Error('停靠方向无效');
      const {dx,dy}=pointAt(roads.get(snap.road),snap.arc);
      return withHeading(snap,choice==='ab'?[dx,dy]:[-dx,-dy]);
    }
    function snapOnRoad(roadId, x, y, manualHeading) {
      const road = roads.get(roadId);
      if(!road)return null;
      const pts=road.segment.pts;
      let best = null;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], square = dx * dx + dy * dy;
        if (!square) continue;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / square));
        const px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(x - px, y - py);
        if (!best || d < best.d) best = { road:roadId, arc:t===1 ? road.cumulative[i] : road.cumulative[i - 1] + Math.sqrt(square) * t, x:px, y:py, d };
      }
      if (!best) return null;
      best.direction = direction(roadId, best.arc, x, y);
      return withHeading(best,manualHeading);
    }
    // 编辑候选使用闭区间。保留 project 的历史半径和层级，供旧设计还原。
    const snapLimit=2500;
    function candidates(x,y,radius=snapLimit) {
      const found=[];
      for(const [id] of roads){
        const snap=snapOnRoad(id,x,y);
        if(snap && snap.d<=radius)found.push(snap);
      }
      return found.sort((a,b)=>roads.get(a.road).layer-roads.get(b.road).layer||a.d-b.d);
    }
    // 新操作使用同一个闭区间，历史设计的还原仍可使用原来的投影范围。
    function stationSnap(x,y,previous,roadId){
      if(roadId){
        const fixed=snapOnRoad(roadId,x,y,previous?.road===roadId?previous.manualHeading:null);
        return fixed&&fixed.d<=snapLimit?fixed:null;
      }
      const options=candidates(x,y);
      const same=previous&&options.find(s=>s.road===previous.road);
      return same?withHeading(same,previous.manualHeading):options[0]||null;
    }
    // 途径点不区分道路层级。落笔后以投影位置重新取候选，不能沿用鼠标周围的集合。
    function nearestVia(x,y) {
      return candidates(x,y).reduce((best,s)=>!best||s.d<best.d?s:best,null);
    }
    function viaAt(roadId,position) {
      const road=roads.get(roadId);
      if(!road||!position)return null;
      const arc=position.end==='a'?0:position.end==='b'?road.length:position.offsetCm;
      if(!Number.isFinite(arc)||arc<0||arc>road.length)return null;
      const {x,y}=pointAt(road,arc);
      return {road:roadId,arc,x,y,d:0,direction:null,requireRoad:true};
    }
    function roadLength(id){return roads.get(id)?.length;}
    function heading(snap) {
      if(!snap?.direction||!roads.has(snap.road))return null;
      const {dx,dy}=pointAt(roads.get(snap.road),snap.arc);
      return Math.atan2(dy,dx)+(snap.direction==='ba'?Math.PI:0);
    }
    function project(x, y, radius = 5000, previous) {
      for (let layer = 0; layer <= 2; layer++) {
        let best = null;
        for (const [id, road] of roads) {
          if (road.layer !== layer) continue;
          const snap = snapOnRoad(id, x, y);
          if (snap && snap.d < radius && (!best || snap.d < best.d)) best = snap;
        }
        if (best) return withHeading(best,previous?.road===best.road?previous.manualHeading:null);
      }
      return null;
    }
    function validSnap(snap) {
      const road = roads.get(snap?.road);
      return !!road && [snap.arc,snap.x,snap.y,snap.d].every(Number.isFinite) &&
        snap.arc >= 0 && snap.arc <= road.length && snap.d >= 0 && ['ab','ba',null].includes(snap.direction) &&
        (snap.manualHeading===undefined || Array.isArray(snap.manualHeading)&&snap.manualHeading.length===2&&
          snap.manualHeading.every(Number.isFinite)&&snap.manualHeading.some(v=>v!==0)&&['ab','ba'].includes(snap.direction));
    }
    function migrateSnap(snap, aliases=network.旧号映射?.路段, pole, legacy=readLegacy) {
      if (!snap) return snap;
      const hasPole=Number.isFinite(pole?.x)&&Number.isFinite(pole?.y);
      const aliasesAll=network.旧号映射;
      const mergedId=aliasesAll?.路段?.[snap.road]||snap.road;
      const source=aliasesAll?.合并路段?.[mergedId]?.find(part=>part.路段===snap.road);
      if(source&&roads.has(mergedId)){
        if(mergedId===snap.road&&validSnap(snap)){
          const at=pointAt(roads.get(mergedId),snap.arc);
          if(Math.hypot(at.x-snap.x,at.y-snap.y)<1e-6)return snap;
        }
        const xy=hasPole?pole:snap;
        if(!Number.isFinite(xy.x)||!Number.isFinite(xy.y))return null;
        const family=aliasesAll.拆分路段?.[mergedId]||[mergedId];
        const projected=family.filter(id=>roads.has(id)).map(id=>snapOnRoad(id,xy.x,xy.y)).filter(Boolean).sort((a,b)=>a.d-b.d)[0];
        if(!projected)return null;
        if(!hasPole)projected.d=snap.d;
        projected.direction=source.方向==='ba'&&snap.direction?(snap.direction==='ab'?'ba':'ab'):snap.direction;
        return withHeading(projected,snap.manualHeading);
      }
      if(!legacy){
        if(hasPole&&roads.has(snap.road)&&aliasesAll?.修形路段?.includes(snap.road)){
          const projected=snapOnRoad(snap.road,pole.x,pole.y,snap.manualHeading);
          if(projected&&(Math.hypot(projected.x-snap.x,projected.y-snap.y)+Math.abs(projected.arc-snap.arc)>1e-6||snap.manualHeading&&projected.direction!==snap.direction))return projected;
        }
        return snap;
      }
      function restore(id){
        if(!hasPole)return null;
        const projected=snapOnRoad(id,pole.x,pole.y);
        if(projected&&['ab','ba'].includes(snap.direction))projected.direction=snap.direction;
        return withHeading(projected,snap.manualHeading);
      }
      const parts=network.旧号映射?.拆分路段?.[snap.road];
      if (parts && [snap.x,snap.y,snap.arc].every(Number.isFinite)) {
        // 同一编号曾代表合并后的整段。按旧吸附点在各子段的投影复位，共端点按弧长消歧。
        const candidates=parts.filter(id=>roads.has(id)).map(id=>snapOnRoad(id,snap.x,snap.y)).filter(Boolean);
        candidates.sort((a,b)=>a.d-b.d || Math.abs(a.arc-snap.arc)-Math.abs(b.arc-snap.arc));
        const best=candidates[0];
        if(best){
          if(best.road===snap.road&&best.d<1e-6&&Math.abs(best.arc-snap.arc)<1e-6&&validSnap(snap))return snap;
          return restore(best.road)||withHeading({...snap,road:best.road,arc:best.arc},snap.manualHeading);
        }
      }
      if(network.旧号映射?.修形路段?.includes(snap.road)&&roads.has(snap.road)&&hasPole){
        return snapOnRoad(snap.road,pole.x,pole.y,snap.manualHeading);
      }
      if (!aliases) return snap;
      const id = Object.hasOwn(aliases,snap.road) ? aliases[snap.road] : snap.road;
      if (id === null) return null;
      if (!roads.has(id) || !Object.values(aliases).includes(id)) return snap;
      if(id!==snap.road&&hasPole)return restore(id);
      const mapped = id === snap.road ? snap : { ...snap, road:id };
      if (![mapped.arc,mapped.x,mapped.y,mapped.d].every(Number.isFinite)||mapped.d<0||!['ab','ba',null].includes(mapped.direction))return mapped;
      // 合并可能移动保留路段的弧长起点。按已确认的吸附坐标找回里程，保留停靠侧别。
      if(validSnap(mapped)){
        const at=pointAt(roads.get(id),mapped.arc);
        if(Math.hypot(at.x-mapped.x,at.y-mapped.y)<1e-6)return mapped;
      }
      const projection = snapOnRoad(id,mapped.x,mapped.y);
      return projection ? withHeading({ ...mapped, arc:projection.arc },mapped.manualHeading) : mapped;
    }
    function graphFor(anchors) {
      const nodes = new Map([...junctions.keys()].map(id => [id, { junction:true, edges:[] }]));
      const anchorNodes = new Array(anchors.length), cuts = new Map();
      anchors.forEach((anchor, index) => {
        if (!cuts.has(anchor.road)) cuts.set(anchor.road, []);
        cuts.get(anchor.road).push({ arc:anchor.arc, index });
      });
      for (const [id, road] of roads) {
        const { segment:s, length } = road;
        const positions = [{ arc:0, node:s.a }];
        for (const cut of (cuts.get(id) || []).sort((a,b) => a.arc - b.arc)) {
          if (!Number.isFinite(cut.arc) || cut.arc < 0 || cut.arc > length) throw new Error('道路吸附弧长超出路段：' + id);
          let node;
          if (cut.arc === 0) node = s.a;
          else if (cut.arc === length) node = s.b;
          else if (positions.at(-1).arc === cut.arc) node = positions.at(-1).node;
          else { node = id + '@' + cut.arc; nodes.set(node, { junction:false, edges:[] }); positions.push({ arc:cut.arc, node }); }
          anchorNodes[cut.index] = node;
        }
        positions.push({ arc:length, node:s.b });
        for (let i = 1; i < positions.length; i++) {
          const a = positions[i - 1], b = positions[i];
          if (!s.单向 || s.单向 === 'ab') nodes.get(a.node).edges.push({ to:b.node, road:id, direction:'ab', from:a.arc, end:b.arc, length:b.arc - a.arc });
          if (!s.单向 || s.单向 === 'ba') nodes.get(b.node).edges.push({ to:a.node, road:id, direction:'ba', from:b.arc, end:a.arc, length:b.arc - a.arc });
        }
      }
      return { nodes, anchorNodes };
    }
    function solve(anchors) {
      const { nodes, anchorNodes } = graphFor(anchors);
      const stopIndices = anchors.flatMap((a,i) => a.stop ? [i] : []);
      const intermediate = i => anchors[i].stop && i !== stopIndices[0] && i !== stopIndices.at(-1);
      for (let i = 0; i < anchors.length; i++) if (intermediate(i) && !anchors[i].direction) return { path:null, failedAt:i, reason:'站位在道路中心线上，无法确定停靠方向，请调整位置或重新吸附' };
      function advance(node, index, incoming, outgoing = null) {
        while (index < anchors.length && node === anchorNodes[index]) {
          // 仅带路段约束的途径点需要实际驶入或驶出指定路段。共用路口本身不足以满足约束。
          const via=anchors[index];
          if(!via.stop&&via.requireRoad&&incoming?.road!==via.road){
            if(outgoing?.road!==via.road)break;
            do{index++;}while(index<anchors.length&&node===anchorNodes[index]&&
              !anchors[index].stop&&anchors[index].requireRoad&&anchors[index].road===via.road);
            return index;
          }
          if (intermediate(index)) {
            const anchor = anchors[index], length = roads.get(anchor.road).length;
            // 道路起始端的顺向站台、终止端的逆向站台，在离开路口时完成停靠。
            const departing = anchor.arc === 0 && anchor.direction === 'ab' || anchor.arc === length && anchor.direction === 'ba';
            const passage = departing ? outgoing : incoming;
            if (!passage || passage.road !== anchor.road || passage.direction !== anchor.direction) break;
            // 离开动作须先走完，后续同位置站点留待下一次实际到达时处理。
            if (departing) return index + 1;
          }
          index++;
        }
        return index;
      }
      const queue = new MinQueue(), distances = new Map(), previous = new Map();
      const keyOf = s => s.node + '|' + s.index + '|' + (s.incoming ? s.incoming.road + ':' + s.incoming.direction : '');
      const start = { node:anchorNodes[0], index:advance(anchorNodes[0], 0, null), incoming:null, distance:0 };
      start.key = keyOf(start); distances.set(start.key, 0); queue.push(start);
      let found = null, progress = start.index;
      while (queue.items.length) {
        const state = queue.pop();
        if (state.distance !== distances.get(state.key)) continue;
        progress = Math.max(progress, state.index);
        if (state.index === anchors.length) { found = state; break; }
        const node = nodes.get(state.node);
        for (const edge of node.edges) {
          // 站位和途径点只是道路上的切分点；跨站寻路也必须延续进入方向。
          if (!node.junction && state.incoming && edge.direction !== state.incoming.direction) continue;
          const index = advance(state.node, state.index, state.incoming, edge);
          const next = { node:edge.to, index:advance(edge.to, index, edge), incoming:edge, distance:state.distance + edge.length };
          next.key = keyOf(next);
          if (next.distance >= (distances.get(next.key) ?? Infinity)) continue;
          distances.set(next.key, next.distance); previous.set(next.key, { key:state.key, edge }); queue.push(next);
        }
      }
      if (!found) return { path:null, failedAt:progress, reason:'道路不连通，或站台方向、单向道路限制使该站序无法通行' };
      const edges = [];
      for (let key = found.key; previous.has(key);) { const p = previous.get(key); edges.push(p.edge); key = p.key; }
      edges.reverse();
      const path = [];
      function append(p) { if (!path.length || p[0] !== path.at(-1)[0] || p[1] !== path.at(-1)[1]) path.push(p); }
      for (const edge of edges) {
        const road = roads.get(edge.road), lo = Math.min(edge.from, edge.end), hi = Math.max(edge.from, edge.end);
        const a = pointAt(road, edge.from), b = pointAt(road, edge.end);
        const middle = road.segment.pts.filter((_,i) => road.cumulative[i] > lo && road.cumulative[i] < hi);
        append([a.x,a.y]); for (const p of edge.direction === 'ab' ? middle : middle.slice().reverse()) append(p.slice()); append([b.x,b.y]);
      }
      if (!found.distance || path.length < 2) return { path:null, failedAt:anchors.length - 1, reason:'首末位置相同且没有实际行程，请增加中途站或途径点' };
      const legs=[];
      for(const e of edges){const last=legs.at(-1);if(!last||last.id!==e.road||last.direction!==e.direction)legs.push({id:e.road,direction:e.direction});}
      return { path, roads:legs, length:found.distance };
    }
    function endpoint(snap) {
      const road = roads.get(snap.road);
      // 历史投影有浮点尾差。此容差仅为十亿分之一米。
      if (snap.arc < 1e-7) return road.segment.a;
      if (road.length - snap.arc < 1e-7) return road.segment.b;
      return null;
    }
    function nearbyPoles(group, snap, stations, limit = 3000) {
      if (!validSnap(snap)) return [];
      const matches = [], node = endpoint(snap);
      for (const pole of stations) {
        const other = pole.snap;
        if (pole.group === group || !validSnap(other)) continue;
        const otherNode = endpoint(other);
        if (node && otherNode && node !== otherNode) continue;
        const junction = node && node === otherNode ? node : null;
        if (!junction && (other.road !== snap.road || !snap.direction || other.direction !== snap.direction)) continue;
        const distance = junction ? 0 : Math.abs(other.arc - snap.arc);
        if (distance < limit) matches.push({id:pole.id, group:pole.group, name:pole.name, distance, junction});
      }
      return matches.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
    }
    return { candidates, stationSnap, nearestVia, viaAt, roadLength, heading, project, snapOnRoad, direction, setStopDirection, validSnap, migrateSnap, solve, nearbyPoles };
  }
  function matchLabel(p) {
    const metres=Number((p.distance/100).toFixed(2));
    const distance=metres===30 && p.distance<3000?'略小于 30 米':metres===0 && p.distance>0?'小于 0.01 米':metres+' 米';
    return p.name+' · '+p.id+'（'+(p.junction?'同一路口 '+p.junction:'同向，相距 '+distance)+'）';
  }
  return { create, matchLabel };
});
