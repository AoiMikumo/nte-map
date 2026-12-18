'use strict';
const HaitaSchema=(()=>{
const shapes=typeof RoadShape==='undefined'?require('./road-shape'):RoadShape;
function assert(ok,message){if(!ok)throw Error(message||'数据结构无效');}
assert.equal=(a,b,message)=>assert(a===b,message);
const cm = value => {
  assert(Number.isFinite(value));
  const n = Math.round(value);
  assert(Number.isSafeInteger(n));
  return n || 0;
};
const xy = pair => {
  assert.equal(pair.length, 2);
  return pair.map(cm);
};
const byId = (items, key = 'id') => {
  const index = new Map(items.map(item => [item[key], item]));
  assert.equal(index.size, items.length, '编号重复 ' + key);
  return index;
};
const levels = { 地面:'ground', 桥:'bridge', 地下:'underground' };
function polyline(road) {
  return road.path || shapes.expand({geometry:road.curve}).pts;
}

function measure(points) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [x,y] = points[i], [u,v] = points[i-1];
    lengths.push(lengths[i-1] + Math.hypot(x-u, y-v));
  }
  assert(lengths.at(-1) > 0);
  return {points, lengths, total:lengths.at(-1)};
}

function locate(line, offset) {
  const {points, lengths, total} = line;
  assert(offset >= 0 && offset <= total);
  if (offset === total) return points.at(-1);
  const i = lengths.findIndex(length => length > offset);
  const t = (offset-lengths[i-1]) / (lengths[i]-lengths[i-1]);
  return points[i-1].map((v, axis) => v + t * (points[i][axis]-v));
}

function positionAt(arc, length) {
  assert(Number.isFinite(arc) && arc >= -1e-6 && arc <= length + 1e-6, '吸附弧长超出当前路段 ' + [arc,length]);
  if (arc <= 1e-6) return {end:'a'};
  if (arc >= length-1e-6) return {end:'b'};
  // Quantizing an interior offset must never put it outside the measured path.
  const offsetCm = cm(arc);
  if (!offsetCm) return {end:'a'};
  if (offsetCm >= length) return {end:'b'};
  return {offsetCm};
}

function resolveSnap(pole, line) {
  const {roadId, position, stopDirection} = pole.snap;
  const arc = position.end === 'a' ? 0 : position.end === 'b' ? line.total : position.offsetCm;
  const [x,y] = locate(line, arc);
  return {road:roadId, arc, x, y, d:Math.hypot(x-pole.point[0],y-pole.point[1]), direction:stopDirection};
}

function roadData(roadDoc) {
  const junctions = roadDoc.junctions.map(j => {
    const level = levels[j.层 || '地面'];
    assert(level, '路口层级无效 ' + j.id);
    return {id:j.id, point:xy([j.x,j.y]), level, editing:{open:true, confirmed:j.确认}};
  });
  const roads = roadDoc.segments.map(s => ({
    id:s.id, a:s.a, b:s.b, class:s.类, travelDirection:s.单向 || 'both',
    ...(s.geometry ? {curve:s.geometry.map(command => command.map(n => Array.isArray(n) ? xy(n) : cm(n)))} : {path:s.pts.map(xy)}),
    editing:{confirmed:s.确认, calibration:s.标定}
  }));
  return {junctions,roads};
}
function network(roadDoc, registry, snapDoc) {
  const {junctions,roads}=roadData(roadDoc);
  const metrics = new Map(roads.map(r => [r.id, measure(polyline(r))]));
  const stationGroups = registry.站台组.map(g => ({
    ...(g.tramStationIds?.length?{tramStationIds:[...g.tramStationIds]}:{}),
    id:g.id, name:g.名称, districtName:g.区, class:g.类, editing:{introduced:g.启用版本, allocationSequence:g.序号},
    poles:g.站位.map(s => {
      const old = snapDoc.吸附[s.id];
      const pole = {id:s.id, point:xy([s.x,s.y]), editing:{gameStationId:s.A类全局编号}};
      if (old) {
        assert(['ab','ba',null].includes(old.direction));
        pole.snap = {roadId:old.road, position:positionAt(old.arc, metrics.get(old.road).total), stopDirection:old.direction};
        if (old.manualHeading) pole.editing.manualHeading = old.manualHeading;
      }
      return pole;
    })
  }));
  return {junctions, roads, stationGroups,...(registry.tramLines?{tramLines:registry.tramLines}:{})};
}


return {cm,xy,byId,polyline,measure,locate,positionAt,resolveSnap,roadData,network};
})();
if(typeof module==='object')module.exports=HaitaSchema;
