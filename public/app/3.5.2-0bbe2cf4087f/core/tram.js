'use strict';
// 站名即电车站 ID，候选和换乘顺序来自交通包。旧包不提供电车时返回空列表。
const TramNetwork=(()=>{
 function create(lines=[]){
  if(!Array.isArray(lines))throw Error('电车线路列表无效。');
  const names=new Set(),valid=s=>typeof s==='string'&&s.length>0&&s.trim()===s;
  for(const line of lines){
   if(!valid(line?.name)||names.has(line.name)||typeof line.loop!=='boolean'||
      !Array.isArray(line.stops)||line.stops.length<2||!line.stops.every(valid))
    throw Error('电车线路名称或站序无效：'+(line?.name??''));
   names.add(line.name);
  }
  const stations=[...new Set(lines.flatMap(l=>l.stops))];
  const serving=(ids=[])=>lines.filter(l=>l.stops.some(s=>ids.includes(s))).map(l=>l.name);
  function check(ids,group){
   if(!Array.isArray(ids)||ids.some(id=>!stations.includes(id)))throw Error('站组 '+group.id+' 关联的电车站不存在。');
  }
  function setStations(group,ids,{publicMode}){
   if(publicMode&&(group.类??group.class)!=='D')throw Error('公开版不能修改 A、B、C 类站组的电车关联。');
   check(ids,group);
   if(ids.length)group.tramStationIds=[...new Set(ids)];
   else delete group.tramStationIds;
  }
  function validate(groups){
   for(const g of groups)if(g.tramStationIds!==undefined){
    check(g.tramStationIds,g);
    if(new Set(g.tramStationIds).size!==g.tramStationIds.length)throw Error('站组 '+g.id+' 重复关联电车站。');
   }
  }
  return {lines,stations,serving,setStations,validate};
 }
 return {create};
})();
if(typeof module!=='undefined')module.exports=TramNetwork;
