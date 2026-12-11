// 世界坐标单位为厘米，地图像素的 Y 轴向下；浏览器与构建工具共用。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MapGeometry = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const XMIN = -398230.9, YMIN = -318230.9, SPAN = 796461.8, CONTENT = 26112;
  const worldToPixel = (x, y, size = CONTENT) => [(x - XMIN) / SPAN * size, (y - YMIN) / SPAN * size];
  const pixelToWorld = (x, y, size = CONTENT) => [XMIN + x / size * SPAN, YMIN + y / size * SPAN];
  const point = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  function validateNetwork(network) {
    if (!network || !Array.isArray(network.junctions) || !Array.isArray(network.segments)) throw new Error('路网缺少路口或路段数组');
    const junctionIds = new Set(), segmentIds = new Set();
    for (const j of network.junctions) {
      if (!j || typeof j.id !== 'string' || !j.id || junctionIds.has(j.id) || !Number.isFinite(j.x) || !Number.isFinite(j.y)) throw new Error('路口编号重复或坐标无效');
      junctionIds.add(j.id);
    }
    for (const s of network.segments) {
      if (!s || typeof s.id !== 'string' || !s.id || segmentIds.has(s.id)) throw new Error('路段编号无效或重复');
      if (!junctionIds.has(s.a) || !junctionIds.has(s.b)) throw new Error('路段 ' + s.id + ' 引用了不存在的路口');
      if (!Array.isArray(s.pts) || s.pts.length < 2 || !s.pts.every(point)) throw new Error('路段 ' + s.id + ' 的折线坐标无效');
      if (s.单向 != null && !['ab', 'ba'].includes(s.单向)) throw new Error('路段 ' + s.id + ' 的单向属性无效');
      segmentIds.add(s.id);
    }
    return network;
  }
  function signature(value) {
    const text = JSON.stringify(value); let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return text.length + ':' + (hash >>> 0).toString(16);
  }
  function openNetwork(network) {
    validateNetwork(network);
    const open = new Set(network.junctions.filter(j => j.层 !== '未开放').map(j => j.id));
    const segments = network.segments.filter(s => open.has(s.a) && open.has(s.b));
    const used = new Set(segments.flatMap(s => [s.a, s.b]));
    return { junctions: network.junctions.filter(j => used.has(j.id)), segments };
  }
  function cropRect(segments, margin = 0.03) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of segments) for (const p of s.pts) {
      const [x, y] = worldToPixel(...p);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (!Number.isFinite(x0)) throw new Error('开放路网为空，无法构建底图');
    if (x0 < 0 || y0 < 0 || x1 > CONTENT || y1 > CONTENT) throw new Error('开放路网超出地图覆盖');
    const pad = (x1 - x0) * margin;
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(CONTENT, Math.ceil(x1 + pad)); y1 = Math.min(CONTENT, Math.ceil(y1 + pad));
    return [x0, y0, x1 - x0, y1 - y0];
  }
  function findCrossings(segments) {
    const edges = [], grid = new Map(), cell = 4000;
    for (const s of segments) for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], b = s.pts[i], index = edges.length; edges.push({ s, a, b });
      // 包含整条线段经过的格子，长线段不能只登记两个端点。
      for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++)
        for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.floor(Math.max(a[1], b[1]) / cell); y++) {
          const key = x + ',' + y;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(index);
        }
    }
    const checked = new Set(), found = new Map();
    for (const ids of grid.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const pair = ids[i] + ':' + ids[j];
      if (checked.has(pair)) continue; checked.add(pair);
      const a = edges[ids[i]], b = edges[ids[j]];
      if (a.s === b.s || a.s.a === b.s.a || a.s.a === b.s.b || a.s.b === b.s.a || a.s.b === b.s.b) continue;
      const key = [a.s.id, b.s.id].sort().join('|'); if (found.has(key)) continue;
      const dx = a.b[0] - a.a[0], dy = a.b[1] - a.a[1], ex = b.b[0] - b.a[0], ey = b.b[1] - b.a[1];
      const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
      const qx = b.a[0] - a.a[0], qy = b.a[1] - a.a[1];
      const t = (qx * ey - qy * ex) / den, u = (qx * dy - qy * dx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) found.set(key, { x: Math.round(a.a[0] + dx * t), y: Math.round(a.a[1] + dy * t), s1: a.s.id, s2: b.s.id });
    }
    return [...found.values()];
  }
  function constrainView(leaflet,map,rect=[0,0,CONTENT,CONTENT]){
    const [x,y,width,height]=rect;
    map.options.maxBoundsViscosity=1;
    function panLimits(){
      const z=map.getZoom(),size=map.getSize();
      if(!Number.isFinite(z)||!size.x||!size.y)return;
      // 留白按屏幕像素计算，放大后仍可点选边缘，也不会拖进整屏空白。
      const scale=map.getZoomScale(7,z);
      const dx=Math.min(64,size.x*.12)*scale,dy=Math.min(64,size.y*.12)*scale;
      const bounds=leaflet.latLngBounds(map.unproject([x-dx,y-dy],7),map.unproject([x+width+dx,y+height+dy],7));
      map.setMaxBounds(bounds);
    }
    function resize(){
      const size=map.getSize();if(!size.x||!size.y)return;
      const snap=map.options.zoomSnap||.25;
      const fit=map.getScaleZoom(.96*Math.min(size.x/width,size.y/height),7);
      map.setMinZoom(Math.min(map.getMaxZoom(),Math.floor(fit/snap)*snap));
      panLimits();
    }
    const observer=new ResizeObserver(()=>{
      const container=map.getContainer();
      if(container.clientWidth&&container.clientHeight)map.invalidateSize({animate:false,pan:false});
    });
    observer.observe(map.getContainer());
    map.on('resize',resize).on('zoomend',panLimits);
    map.once('unload',()=>observer.disconnect());
    resize();
  }
  function createMap(L,target,{tileRoot,image,tiles,rect=[0,0,CONTENT,CONTENT],addRegions,...options}){
    const map=L.map(target,{crs:L.CRS.Simple,minZoom:0,maxZoom:9,zoomSnap:.25,
      attributionControl:false,preferCanvas:true,doubleClickZoom:false,...options});
    const [x,y,w,h]=rect;
    const bounds=L.latLngBounds(map.unproject([x,y+h],7),map.unproject([x+w,y],7));
    constrainView(L,map,rect);
    if(tiles){
      const layer=L.tileLayer('',{bounds,noWrap:true,minZoom:-Infinity,minNativeZoom:0,maxNativeZoom:tiles.maxNativeZoom,maxZoom:map.getMaxZoom()});
      layer.getTileUrl=tiles.url;
      layer.addTo(map);
    } else if(image)L.imageOverlay(image,bounds,{pane:'tilePane'}).addTo(map);
    else L.tileLayer(tileRoot+'/tiles/{z}/{x}/{y}.png',{bounds,noWrap:true,maxNativeZoom:7,maxZoom:map.getMaxZoom()}).addTo(map);
    addRegions?.(L,map);
    return {map,bounds,toLatLng:(x,y)=>map.unproject(worldToPixel(x,y),7),
      toWorld:latlng=>{const p=map.project(latlng,7);return pixelToWorld(p.x,p.y);}};
  }
  return { XMIN, YMIN, SPAN, CONTENT, worldToPixel, pixelToWorld, validateNetwork, signature, openNetwork, cropRect, findCrossings, constrainView, createMap };
});
