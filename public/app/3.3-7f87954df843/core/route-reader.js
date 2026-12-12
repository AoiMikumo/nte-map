'use strict';

const HaitaRoutes=(()=>{
const assert=(ok,msg)=>{if(!ok)throw Error(msg||'线路数据无效');};
assert.equal=(a,b,msg)=>assert(a===b,msg);
const m=typeof HaitaSchema==='undefined'?require('./data-schema'):HaitaSchema;

// This reader uses only the two public JSON payloads. No waypoint projection or shortest-path search.
function routeReader(net) {
  assert.equal(net.datasetId,'haita.transport');
  const roads = m.byId(net.roads);
  const poles = m.byId(net.stationGroups.flatMap(g => g.poles));
  const metrics = new Map(net.roads.map(r => [r.id,m.measure(m.polyline(r))]));

  function stop(id) {
    const pole = poles.get(id);
    assert(pole?.snap, '缺少站位吸附 ' + id);
    const s = pole.snap, r = roads.get(s.roadId);
    assert(r);
    return {...m.resolveSnap(pole,metrics.get(r.id)), junction:s.position.end ? r[s.position.end] : null};
  }

  function orientations(dir,terminals={}) {
    assert(dir.roads.length && dir.stopIds.length >= 2);
    const stops = dir.stopIds.map(stop), first = terminals.first||stops[0], last = terminals.last||stops.at(-1);
    let options = [[]];
    for (const [index,ref] of dir.roads.entries()) {
      const road = roads.get(typeof ref === 'string' ? ref : ref.id);
      assert(road, '找不到所经道路 ' + ref);
      const total = metrics.get(road.id).total;
      const next = [];
      for (const previous of options) for (const direction of ['ab','ba']) {
        if ((ref.direction && ref.direction !== direction) ||
            (road.travelDirection !== 'both' && road.travelDirection !== direction)) continue;
        const ab = direction === 'ab', entry = ab ? road.a : road.b, exit = ab ? road.b : road.a;
        let from = ab ? 0 : total, to = ab ? total : 0;
        if (index) {
          if (previous.at(-1).exit !== entry) continue;
        } else if (first.junction ? first.junction !== entry : first.road !== road.id) continue;
        else if (!first.junction) from = first.arc;
        if (index === dir.roads.length-1) {
          if (last.junction ? last.junction !== exit : last.road !== road.id) continue;
          if (!last.junction) to = last.arc;
        }
        if (ab ? from >= to : from <= to) continue;
        next.push([...previous,{id:road.id,direction,exit,from,to}]);
      }
      options = next;
    }
    return options.filter(legs => {
      let i = 1;
      for (const leg of legs) {
        let progress = leg.from;
        while (i < stops.length-1) {
          const s = stops[i];
          if (s.road !== leg.id || s.direction !== leg.direction ||
              (leg.direction === 'ab' ? s.arc < progress || s.arc > leg.to : s.arc > progress || s.arc < leg.to)) break;
          progress = s.arc;
          i++;
        }
      }
      return i === stops.length-1;
    });
  }

  function render(dir,terminals) {
    const options = orientations(dir,terminals);
    assert.equal(options.length,1,'方向 '+dir.id+' 的道路顺序无法唯一还原');
    const legs = options[0], path = [];
    let length = 0;
    for (const leg of legs) {
      const line = metrics.get(leg.id), lo = Math.min(leg.from,leg.to), hi = Math.max(leg.from,leg.to);
      const middle = line.points.filter((_,i) => line.lengths[i] > lo && line.lengths[i] < hi);
      if (leg.direction === 'ba') middle.reverse();
      for (const pt of [m.locate(line,leg.from),...middle,m.locate(line,leg.to)]) {
        const [x,y] = pt.map(m.cm);
        if (!path.length || path.at(-1)[0] !== x || path.at(-1)[1] !== y) path.push([x,y]);
      }
      length += hi-lo;
    }
    return {legs,length,path};
  }
  return {render,orientations,metrics,stop};
}

return {routeReader};
})();
if(typeof module==='object')module.exports=HaitaRoutes;

