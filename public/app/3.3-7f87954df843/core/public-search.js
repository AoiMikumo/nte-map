'use strict';
// 同名地点的直接命中永远领先于通过站序找到的线路。数字编号按文本保留前导零。
const PublicSearch=(()=>{
  const order={point:0,region:1,road:2,station:3,line:4};
  function match(q,...fields){
    let best=Infinity;
    for(const field of fields){
      if(field==null)continue;
      const text=String(field).toLowerCase();
      if(text===q)return 0;
      if(text.startsWith(q))best=1;
      else if(text.includes(q))best=Math.min(best,2);
    }
    return best;
  }
  function compare(a,b){
    return a.rank-b.rank||(a.quality||0)-(b.quality||0)||(order[a.type]??0)-(order[b.type]??0);
  }
  function rank(item,q){
    if(item.type==='point')return 0;
    return match(q,item.title,item.id,item.original,item.pole,item.group,...(item.poles||[]));
  }
  function lineHit(line,q,lookup){
    const direct=match(q,line.路号,line.数字ID,String(line.数字ID).padStart(3,'0'));
    const dirs=line.方向.map(d=>({d,rank:match(q,d.标签,d.route)})).sort(compare);
    if(Number.isFinite(direct)&&direct<=(dirs[0]?.rank??Infinity))
      return {rank:direct,desc:line.方向.length?line.方向.length+' 个方向':'暂未添加方向'};
    if(Number.isFinite(dirs[0]?.rank)){
      const {d,rank}=dirs[0];
      return {rank,d,desc:[d.标签,d.route].filter(Boolean).join(' · ')};
    }
    let best;
    for(const d of line.方向)for(const [i,id] of d.stops.entries()){
      const p=lookup(id);
      const quality=match(q,id,p?.name,p?.originalName);
      if(!Number.isFinite(quality))continue;
      const terminal=i===0||i===d.stops.length-1;
      const name=p?.name||id;
      const hit={rank:terminal?3:4,quality,d,desc:(terminal?'首末站 · ':'途经 · ')+name};
      if(!best||compare(hit,best)<0)best=hit;
      else if(compare(hit,best)===0&&best.d!==d)best.d=null;
    }
    return best;
  }
  return {compare,rank,lineHit};
})();
if(typeof module==='object')module.exports=PublicSearch;
