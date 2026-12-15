// 预设站和自建站共用站位格式，站组后再接一位杆号。
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.StationIds=factory();
})(globalThis,function(){
  const presetGroup=id=>/^B99\d{2}$/.test(id);
  const numbered=v=>typeof v==='string' && /^\d+\.\d+(?:\.\d+)?$/.test(v);
  function compare(a,b){
    const left=a.split('.').map(Number),right=b.split('.').map(Number);
    return left[0]-right[0] || left[1]-right[1] || (left[2]||0)-(right[2]||0);
  }
  function checkSource(source,target,policy){
    if(!target)return;
    if(!policy||!numbered(policy.最低数据版本)||!numbered(target)||compare(policy.最低数据版本,target)>0)
      throw Error('数据包缺少有效的兼容下限。');
    if(source==null){
      if(!policy.早期无版本站号)throw Error('无数据版本的设计须先使用支持旧站号的归档数据包确认并重新导出。');
      return;
    }
    if(!numbered(source))throw Error('数据版本无效：'+source);
    if(compare(source,target)>0)throw Error('文件来自较新的数据版本 '+source+'，请使用对应版本的工坊。');
    if(compare(source,policy.最低数据版本)<0)
      throw Error('本包最低兼容 '+policy.最低数据版本+'，请先用覆盖 '+source+' 的归档数据包升级并导出。');
  }
  function activeRules(registry,target){
    const game=target.split('.').slice(0,2).join('.');
    return (registry.站位迁移||[]).filter(rule=>compare(target,rule.生效版本)>=0 &&
      (registry.兼容 ? compare(rule.生效版本,registry.兼容.最低数据版本)>0 : compare(game,rule.兼容至)<=0))
      .sort((a,b)=>compare(a.生效版本,b.生效版本));
  }
  function aliasesFor(registry,source,target){
    const result={...registry.站位旧号映射};
    for(const rule of activeRules(registry,target)){
      if(source!=null && compare(source,rule.生效版本)>=0)continue;
      const step=rule.站位映射;
      for(const id of Object.keys(result))result[id]=step[result[id]]??result[id];
      for(const [old,next] of Object.entries(step))if(!Object.hasOwn(result,old))result[old]=next;
    }
    return result;
  }
  function affectedStops(policy,source,target){
    const stops=new Set();
    for(const change of policy?.变更||[]){
      const version=change.version??change.版本;
      if(compare(version,target)>0 || (source && compare(source,version)>=0))continue;
      for(const id of [...change.撤销站位||[],...change.无自动替代||[],...change.移动站位||[],...change.停靠方向变更||[]])stops.add(id);
    }
    return stops;
  }
  function nextCustom(used){
    for(let n=1;n<=899;n++){
      const id='B9'+String(n).padStart(3,'0');
      if(!used.has(id))return id;
    }
    throw Error('899 个自建站组编号已用满');
  }
  function relocate(g,used,mapping,existing=[]){
    const old=g.id;
    // 同一份旧站册再次导入时，识别此前迁移的同一站组。
    const prior=existing.find(x=>x.原自建组号===old&&x.name===g.name&&x.poles.length===g.poles.length&&
      g.poles.every(p=>x.poles.some(q=>p.id.slice(-1)===q.id.slice(-1)&&p.x===q.x&&p.y===q.y)));
    const next=prior?.id||nextCustom(used);
    used.add(next);g.原自建组号=old;g.id=next;
    for(const p of g.poles){const id=next+p.id.slice(-1);mapping.set(p.id,id);p.id=id;}
  }
  function presetVersions(groups){
    return new Map(groups.filter(g=>g.类==='D'&&presetGroup(g.id)).map(g=>[g.id,g.启用版本||'1.5.2']));
  }
  function oldReference(id,version,presets){
    const introduced=presets.get(String(id).slice(0,-1));
    if(!introduced)return false;
    return !numbered(version)||compare(version,introduced)<0;
  }
  function personalPole(id,groups){
    const group=id.slice(0,-1),matches=groups.filter(g=>g.原自建组号===group&&g.poles.some(p=>p.id===g.id+id.slice(-1)));
    return matches.length===1?matches[0].id+id.slice(-1):null;
  }
  return {presetGroup,nextCustom,relocate,presetVersions,oldReference,personalPole,compare,checkSource,activeRules,aliasesFor,affectedStops};
});
