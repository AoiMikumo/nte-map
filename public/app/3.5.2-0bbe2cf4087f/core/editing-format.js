'use strict';
const EditingFormat=(()=>{
 const schema=typeof HaitaSchema==='undefined'?require('./data-schema'):HaitaSchema;
 const routes=typeof HaitaRoutes==='undefined'?require('./route-reader'):HaitaRoutes;
 function junctionLevel(j){
  const level={ground:'地面',bridge:'桥',underground:'地下'}[j.level];
  if(!level||j.editing?.open===false)throw Error('交通原稿只能收录公开区域的路口，请核对 '+j.id);
  return j.level==='ground'?{}:{层:level};
 }
 function editableRoads(view,model){
  model.junctions.forEach((j,i)=>j.editing.class=view.junctions[i].类);
  const editing={},changes=view.旧号映射;
  if(Object.values(changes||{}).some(v=>Object.keys(v).length))editing.roadChanges=changes;
  if(view.namedRoads?.length)editing.namedRoads=view.namedRoads;
  return {junctions:model.junctions,roads:model.roads,...(Object.keys(editing).length?{editing}:{})};
 }
 function roadDraft(view){
  return editableRoads(view,schema.roadData(view));
 }
 function transport(view){
  const model=schema.network(view,{站台组:view.stationGroups,tramLines:view.tramLines},{吸附:view.stationSnaps});
  model.stationGroups.forEach((g,i)=>{if(view.stationGroups[i].临时)g.editing.temporary=true;});
  const policy=view.stationRegistryMeta.兼容;
  return {datasetId:'haita.transport',schemaVersion:1,dataVersion:view.meta.数据版本,
   ...(view.basemapVersion?{basemapVersion:view.basemapVersion}:{}),
   compatibility:{minimumDataVersion:policy.最低数据版本,changes:policy.变更},...editableRoads(view,model),stationGroups:model.stationGroups,
   ...(model.tramLines?{tramLines:model.tramLines}:{}),
   registrations:Object.entries(view.stationOriginals).map(([poleId,r])=>({poleId,point:schema.xy([r.x,r.y]),source:r.来源,registeredOn:r.登记日期,sourcePoleId:r.导出ID,revisedOn:r.修订日期}))};
 }
 function roads(doc){
  if(doc.schemaVersion!==1||doc.datasetId!=='haita.transport')throw Error('请选择当前交通编辑文件');
  return {数据版本:doc.dataVersion,旧号映射:doc.editing?.roadChanges||{路口:{},路段:{}},namedRoads:doc.editing?.namedRoads??[],
   junctions:doc.junctions.map(j=>({id:j.id,x:j.point[0],y:j.point[1],类:j.editing.class,确认:j.editing.confirmed,...junctionLevel(j)})),
   segments:doc.roads.map(r=>({id:r.id,a:r.a,b:r.b,类:r.class,确认:r.editing.confirmed,标定:r.editing.calibration,...(r.curve?{geometry:r.curve}:{pts:r.path}),...(r.travelDirection==='both'?{}:{单向:r.travelDirection})}))};
 }
 function area(model,T,version){
  const n=T.noded(model),byId=new Map(n.regions.map(r=>[r.id,r.uniqueCode||'draft:'+r.id]));
  const vertices=Object.fromEntries(Object.entries(n.nodes).map(([k,p])=>[k,schema.xy(p)]));
  T.validate({nodes:vertices,regions:n.regions});
  return {datasetId:'haita.regions',schemaVersion:1,dataVersion:version,vertices,
   regions:n.regions.map(r=>({id:byId.get(r.id),name:r.name,parentId:r.parent===null?null:byId.get(r.parent),ring:r.ring,
   editing:{localId:r.id,reference:r.reference,draftSequence:r.draftSequence}})),
   ...(model.reservedRegions?{reservedRegions:model.reservedRegions}:{}),source:T.source};
 }
 function calibration(doc,T){
  if(doc.datasetId!=='haita.regions'||doc.schemaVersion!==1||doc.source.outlineSHA256!==T.source.outlineSHA256)throw Error('区界文件与标定底图不匹配');
  const ids=new Map(doc.regions.map(r=>[r.id,r.editing.localId]));
  return T.validate({nodes:doc.vertices,...(doc.reservedRegions?{reservedRegions:doc.reservedRegions}:{}),regions:doc.regions.map(r=>{const {localId,...fields}=r.editing;return {id:localId,uniqueCode:r.id.startsWith('draft:')?null:r.id,name:r.name,parent:r.parentId===null?null:ids.get(r.parentId),ring:r.ring,...fields};})});
 }
 function line(l,net,workshopVersion){
  const family=l.公交体系===false||l.scope==='班车'?'coach':'bus',reader=routes.routeReader(net);
  return {schemaVersion:1,baseDataVersion:net.dataVersion,workshopVersion,...(l.historyVersion?{historyVersion:l.historyVersion}:{}),...(l.scope?.startsWith('临时/')?{editingScope:l.scope}:{}),id:family+':'+l.数字ID,name:l.路号,type:l.类型,color:l.线色,...(l.开行日期?{operatingDates:l.开行日期}:{}),
   ...(l.走向版本?{alignmentVersion:l.走向版本}:{}),...(l.运营主体?{operator:l.运营主体}:{}),...(l.运营性质?{serviceType:l.运营性质}:{}),...(l.公交体系!==undefined?{inBusSystem:l.公交体系}:{}),
   ...(l.变更类型?{changeType:l.变更类型}:{}),directions:l.方向.map(d=>{
    if(d.review||!d.roads?.length)throw Error(d.route+' 请确认站序并重算走向后导出');
    const value={...(d.editing?{editing:d.editing}:{}),id:d.route,label:d.标签,stopIds:d.stops,roads:d.roads,waypoints:(d.途径点||[]).map(w=>({point:schema.xy([w.x,w.y]),afterStops:w.前})),
    ...(d.去向?{destination:d.去向}:{}),...(d.首末班?{service:{first:d.首末班.首班.padStart(5,'0'),last:d.首末班.末班.padStart(5,'0')}}:{}),...(d.发车方式?{departurePattern:d.发车方式}:{}),
    ...(d.首末班状态?{serviceStatus:d.首末班状态}:{}),...(d.旧版首末班参考?{previousService:d.旧版首末班参考}:{})};
    const resolved=reader.render(value);
    value.roads=resolved.legs.map(leg=>leg.id);
    let options=reader.orientations(value);
    for(const [index,leg] of resolved.legs.entries()){
     if(options.length===1)break;
     if(options.some(candidate=>candidate[index].direction!==leg.direction)){
      value.roads[index]={id:leg.id,direction:leg.direction};options=reader.orientations(value);
     }
    }
    if(options.length!==1)throw Error('走向方向无法唯一还原 '+d.route);
    return value;
   })};
 }
 function lineView(l,reader){
  return {...(l.editingScope?{scope:l.editingScope}:{}),...(l.historyVersion?{historyVersion:l.historyVersion}:{}),线路属性:'玩家自制',数据版本:l.baseDataVersion,数字ID:Number(l.id.split(':')[1]),路号:l.name,类型:l.type,线色:l.color,...(l.operatingDates?{开行日期:l.operatingDates}:{}),
   ...(l.alignmentVersion?{走向版本:l.alignmentVersion}:{}),...(l.changeType?{变更类型:l.changeType}:{}),...(l.operator?{运营主体:l.operator}:{}),
   ...(l.serviceType?{运营性质:l.serviceType}:{}),...(l.id.startsWith('coach:')?{公交体系:false}:l.inBusSystem!==undefined?{公交体系:l.inBusSystem}:{}),
   方向:l.directions.map(d=>({...(d.editing?{editing:d.editing}:{}),route:d.id,标签:d.label,stops:d.stopIds,roads:d.roads,path:reader.render(d).path,途径点:d.waypoints.map(w=>({x:w.point[0],y:w.point[1],前:w.afterStops})),
    ...(d.destination?{去向:d.destination}:{}),...(d.service?{首末班:{首班:d.service.first.replace(/^0(?=\d:)/,''),末班:d.service.last.replace(/^0(?=\d:)/,'')}}:{}),...(d.serviceStatus?{首末班状态:d.serviceStatus}:{}),
    ...(d.previousService?{旧版首末班参考:d.previousService}:{}),...(d.departurePattern?{发车方式:d.departurePattern}:{})}))};
 }
function views(net){
 const junctions=net.junctions.map(j=>({id:j.id,x:j.point[0],y:j.point[1],确认:j.editing?.confirmed,类:j.editing?.class,...junctionLevel(j)}));
 const segments=net.roads.map(r=>({id:r.id,a:r.a,b:r.b,类:r.class,...(r.curve?{geometry:r.curve}:{pts:r.path}),确认:r.editing?.confirmed,标定:r.editing?.calibration,...(r.travelDirection==='both'?{}:{单向:r.travelDirection})}));
 const metrics=new Map(net.roads.map(r=>[r.id,schema.measure(schema.polyline(r))]));
 const snaps={},counts={A:{},B:{},C:{},D:{}};
 const groups=net.stationGroups.map(g=>{
  counts[g.class][g.districtName]=(counts[g.class][g.districtName]||0)+1;
  return {...(g.editing?.temporary?{临时:true}:{}),...(g.tramStationIds?.length?{tramStationIds:[...g.tramStationIds]}:{}),
   id:g.id,名称:g.name,区:g.districtName,序号:g.editing?.allocationSequence,类:g.class,...(g.editing?.introduced?{启用版本:g.editing?.introduced}:{}),站位:g.poles.map(s=>{
   if(s.snap)snaps[s.id]={...schema.resolveSnap(s,metrics.get(s.snap.roadId)),...(s.editing?.manualHeading?{manualHeading:s.editing?.manualHeading}:{})};
   return {id:s.id,x:s.point[0],y:s.point[1],...(s.editing?.gameStationId!=null?{A类全局编号:s.editing?.gameStationId}:{})};
  })};
 });
 const header={数据版本:net.dataVersion};
 return {本项目路网:{...header,junctions,segments,旧号映射:net.editing?.roadChanges||{路口:{},路段:{}},...(net.editing?.namedRoads?{namedRoads:net.editing.namedRoads}:net.namedRoads?{namedRoads:net.namedRoads}:{})},
  站点ID:{...header,...(net.tramLines?{tramLines:net.tramLines}:{}),统计:counts,站台组:groups,兼容:{最低数据版本:net.compatibility.minimumDataVersion,截至版本:net.dataVersion,变更:net.compatibility.changes},站位旧号映射:{},站位迁移:[],已撤销站台组:[]},
  站位吸附:{...header,吸附:snaps},站位原始坐标:{...header,站位:Object.fromEntries((net.registrations||[]).map(r=>[r.poleId,{x:r.point[0],y:r.point[1],来源:r.source,登记日期:r.registeredOn,导出ID:r.sourcePoleId,修订日期:r.revisedOn}]))}};
}

 return {transport,roadDraft,roads,area,calibration,line,lineView,views};
})();
if(typeof module==='object')module.exports=EditingFormat;

