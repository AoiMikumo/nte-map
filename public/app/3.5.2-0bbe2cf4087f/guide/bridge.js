'use strict';
const GuideBridge=(()=>{
  const page=new URL('index.html',document.currentScript.src).href;
  let pendingCopy;
  const signPresets=new Map();
  async function signData(){
    const source=library.source,personal=source==='mine';
    const regions=bundle.regions.areas.filter(a=>a.parent==null);
    const merged=new Set(regions.filter(a=>/^[01]1\d\d$/.test(a.id)).map(a=>a.name));
    const areas={};
    function register(p,registered){
      const area=WorkshopRegions.district({poles:[p]},regions);
      const name=area==='未划定区域'&&registered?registered:area;
      areas[p.id]=merged.has(name)?'郊区和特殊区域':name;
    }
    for(const g of net.stationGroups)for(const p of g.站位)register(p,g.区);
    if(personal)for(const g of project.groups)for(const p of g.poles)register(p);
    const groups=net.stationGroups.map(g=>({
      id:g.id,name:personal&&project.presetNames?.[g.id]||g.名称,poles:g.站位.map(p=>p.id),
      tramStationIds:personal&&g.类==='D'?(project.presetTrams?.[g.id]??g.tramStationIds):g.tramStationIds
    }));
    let lines,skips=[];
    if(personal){
      for(const g of project.groups)groups.push({id:g.id,name:g.name,poles:g.poles.map(p=>p.id),tramStationIds:g.tramStationIds});
      const ids=activeIds();
      lines=[];
      for(const l of project.lines){
        const directions=[];
        for(const d of l.方向){
          const why=P.problem(l,d,ids);
          if(why){skips.push(l.路号+' '+d.route+' · '+why);continue;}
          directions.push({id:d.route,label:d.标签,stopIds:d.stops,
            service:d.首末班&&{first:d.首末班.首班.padStart(5,'0'),last:d.首末班.末班.padStart(5,'0')}});
        }
        if(directions.length)lines.push({id:'bus:'+l.数字ID,name:l.路号,directions});
        if(!l.方向.length)skips.push(l.路号+' · 缺少方向');
      }
    }else{
      if(!signPresets.has(source)){
        const [doc,layout]=await Promise.all([bundle.loadNetwork(source),source==='mikumo'?bundle.loadGuide(source):null]);
        signPresets.set(source,[...doc.lines,...(layout?.coaches||[])]);
      }
      lines=signPresets.get(source);
    }
    return structuredClone({source,groups,lines,skips,areas,tramLines:net.tramLines});
  }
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
  return {enter,copied,persist,snapshot,signData,
    get current(){return library.source;},
    get signAuthor(){return library.source==='mine'?project.author||undefined:undefined},
    signPNG:(canvas,author)=>ImageWatermark.exportSignPNG(canvas,author),
    source:key=>library.guide(key),copy:key=>library.copyGuide(key).catch(e=>toast(e.message)),
    originalIds:version=>PublicMigration.originalIds(bundle.transportBase,version),
    loadGuide:key=>bundle.loadGuide(key),
    design:()=>library.mine('editor'),traffic:()=>bundle.transportBase,
    bitmap:(canvas,author)=>ImageWatermark.exportPNG(canvas,author||undefined)};
})(); 
window.guideHost=GuideBridge;
