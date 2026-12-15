'use strict';
importScripts('road-curves.js','road-shape.js','data-schema.js','route-reader.js','schematic.js','schematic-edit.js','orthogonal-draft.js');
self.onmessage=({data:{traffic,poles,lines}})=>{
  try{
    const roads=new Map(traffic.roads.map(r=>[r.id,r]));
    const groups=new Map();
    for(const p of poles){
      const snap=p.snap,road=roads.get(snap?.road);
      if(!road)throw Error(p.name+' 缺少有效站位，请先检查线路走向。');
      const length=HaitaSchema.measure(HaitaSchema.polyline(road)).total;
      if(!groups.has(p.group))groups.set(p.group,{id:p.group,name:p.name,poles:[]});
      groups.get(p.group).poles.push({id:p.id,point:[p.x,p.y],snap:{roadId:road.id,
        position:HaitaSchema.positionAt(snap.arc,length),stopDirection:snap.direction}});
    }
    traffic.stationGroups=[...groups.values()];
    const reader=HaitaRoutes.routeReader(traffic);
    const graph=Schematic.topology(traffic,lines,reader);
    if(!graph.edges.length)throw Error('没有足够的不同站点可供排版。');
    const drawing=OrthogonalDraft.draft(Schematic.layout(graph),'我的线网');
    postMessage({drawing});
  }catch(e){postMessage({error:e.message});}
};
