'use strict';
const GuideBridge=(()=>{
  const page=new URL('index.html',document.currentScript.src).href;
  let pendingCopy;
  function enter(){
    const key=library.source;
    $('import').parentElement.hidden=$('cleanup').hidden=$('save-status').hidden=key!=='mine';
    $('copy-link').disabled=false;
    document.title=PublicNetworks.names[key]+' · 导视设计 · 海塔地图';
    let frame=frames.get('guidance');
    if(!frame){
      frame=el('iframe');frame.title='导视设计';frame.src=page;
      frames.set('guidance',frame);$('modules').append(frame);
    }else frame.contentWindow.openGuide?.();
  }
  function copied(source,records){
    pendingCopy={source,map:Object.fromEntries(records.filter(r=>r.id&&!r.skipped).map(r=>[r.line.sourceId,'bus:'+r.id])),ids:records.filter(r=>r.id&&!r.skipped).map(r=>'bus:'+r.id)};
  }
  function snapshot(){
    const source=library.source;
    if(source!=='mine')return {source};
    const copy=pendingCopy;pendingCopy=null;
    const ids=activeIds(),lines=[],skips=[];
    for(const l of project.lines){
      const directions=[];
      if(!l.方向.length)skips.push(l.路号+' · 缺少方向');
      for(const d of l.方向){
        const reason=P.problem(l,d,ids);
        if(reason){skips.push(l.路号+' '+d.route+' · '+reason);continue;}
        directions.push({id:d.route,label:d.标签,roads:d.roads,stopIds:d.stops});
      }
      if(directions.length)lines.push({id:'bus:'+l.数字ID,name:l.路号,color:l.线色,directions});
    }
    const used=new Set(lines.flatMap(l=>l.directions.flatMap(d=>d.stopIds)));
    const poles=[...used].map(id=>{
      const s=stations.get(id);
      return {id,group:s.group,name:s.name,x:s.x,y:s.y,snap:s.snap};
    });
    return structuredClone({source,copy,lines,skips,poles,version:net.meta.数据版本,
      schemes:project.schemes||[],author:project.author||'',revision});
  }
  function persist(list,expected){
    if(library.source!=='mine'||tab!=='guidance'||revision!==expected||unreadableDesign)throw Error('个人设计已变化，请重新进入导视设计。');
    checkStorageBase();
    const next={...project,schemes:P.checkedSchemes(structuredClone(list))};
    const json=storedDesign(next);
    localStorage.setItem(STORE,json);
    storageBase=json;project=next;revision++;
    $('save-status').textContent='已保存到本浏览器';
    return revision;
  }
  return {enter,copied,persist,snapshot,
    source:key=>library.guide(key),copy:key=>library.copyGuide(key).catch(e=>toast(e.message)),
    originalIds:version=>PublicMigration.originalIds(bundle.transportBase,version),
    loadGuide:key=>bundle.loadGuide(key),
    design:()=>library.mine('editor'),traffic:()=>bundle.transportBase,
    bitmap:(canvas,author)=>ImageWatermark.exportPNG(canvas,author||undefined)};
})(); 
window.guideHost=GuideBridge;
