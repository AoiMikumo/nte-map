'use strict';
// 只读线网和个人项目之间的转换。浏览只沿给定路段还原，不调用寻路。
const PublicNetworks=(()=>{
  const node=typeof module==='object';
  const S=node?require('./data-schema'):HaitaSchema;
  const R=node?require('./route-reader'):HaitaRoutes;
  const E=node?require('./editing-format'):EditingFormat;
  const P=node?require('../project'):WorkshopProject;
  const ids=node?require('./station-ids'):StationIds;
  const names={mikumo:'四季秋自制',game:'游戏原版',mine:'我的线网'};
  const datasets={mikumo:'mikumo.bus',game:'haita.game-bus'};
  const legacyName=l=>l.slug||String(Number(l.id.split(':')[1]));
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};

  // 一个锚点可以落在重复经过的路段上。按顺序匹配，给后续锚点保留可行位置。
  function anchors(dir,reader,legs,routing){
    const steps=[],cuts=new Map();
    function step(options,stop){
      const possible=[];
      for(const s of options){
        if(!s)continue;
        for(const [i,leg] of legs.entries()){
          if(leg.id!==s.road||stop&&s.direction!==leg.direction)continue;
          const sign=leg.direction==='ab'?1:-1;
          if((s.arc-leg.from)*sign<0||(leg.to-s.arc)*sign<0)continue;
          possible.push({s,i,offset:(s.arc-leg.from)*sign,stop});
        }
      }
      check(possible.length,dir.id+' 的站位或途径点不在走向内');
      steps.push(possible);
    }
    const stops=dir.stopIds.map(reader.stop);
    for(let i=1;i<stops.length;i++){
      for(const w of dir.waypoints.filter(w=>w.afterStops===i)){
        if(w.position)step([routing.viaAt(w.roadId,w.position)],false);
        else step(routing.candidates(...w.point,5000).sort((a,b)=>a.d-b.d),false);
      }
      if(i<stops.length-1)step([stops[i]],true);
    }
    const follows=(a,b)=>b.i>a.i||b.i===a.i&&b.offset>=a.offset;
    for(let i=steps.length-2;i>=0;i--)steps[i]=steps[i].filter(row=>steps[i+1].some(b=>follows(row,b)));
    const vias=[];
    let prev,after=1;
    for(const options of steps){
      const step=options.find(x=>!prev||follows(prev,x));
      check(step,dir.id+' 途径点和站序不一致');
      prev=step;
      const {s}=step;
      if(step.stop)after++;
      else vias.push({roadId:s.road,position:S.positionAt(s.arc,routing.roadLength(s.road)),前:after});
      if(!cuts.has(s.road))cuts.set(s.road,new Set());
      cuts.get(s.road).add(s.arc);
    }
    check(vias.length===dir.waypoints.length,dir.id+' 途径点序号无效');
    return {vias,cuts};
  }
  // 公开工坊在站位和途径点处切分路段，逐次经过时需要同一组切分点。
  function splitPath(reader,legs,cuts){
    const path=[];
    for(const {id,from,to} of legs){
      const m=reader.metrics.get(id),lo=Math.min(from,to),hi=Math.max(from,to);
      const arcs=[from,to,...m.lengths,...(cuts.get(id)||[])].filter(a=>a>=lo&&a<=hi);
      arcs.sort((a,b)=>from<to?a-b:b-a);
      for(const arc of arcs){
        const p=S.xy(S.locate(m,arc)),q=path.at(-1);
        if(!q||p[0]!==q[0]||p[1]!==q[1])path.push(p);
      }
    }
    return path;
  }
  function read(source,doc,traffic,routing){
    check(doc.datasetId===datasets[source]&&doc.schemaVersion===1,'线网来源或格式无效');
    const dep=doc.dependencies.find(d=>d.datasetId===traffic.datasetId);
    check(dep,'缺少路网版本');
    if(source==='game')check(dep.baseDataVersion===traffic.dataVersion,'游戏线网需要交通数据 '+dep.baseDataVersion);
    else{
      check(ids.compare(traffic.dataVersion,dep.baseDataVersion)>=0,'线网需要更新的路网');
      if(dep.throughGameVersion)check(ids.compare(traffic.dataVersion.split('.').slice(0,2).join('.')+'.0',dep.throughGameVersion+'.0')<=0,'已超出线网兼容范围');
    }
    const reader=R.routeReader(traffic),base=new Set(traffic.stationGroups.flatMap(g=>g.poles.map(p=>p.id)));
    const seen=new Set(),directions=new Set();
    return doc.lines.map(raw=>{
      const number=Number(raw.id.split(':')[1]);
      check(raw.id===(source==='game'?'game:':'bus:')+number&&!seen.has(number),raw.id+' 线路编号或类别无效');
      seen.add(number);
      const rendered=new Map();
      const directionsForView=raw.directions.map(d=>{
        rendered.set(d.id,reader.render(d));
        return {...d,waypoints:[]};
      });
      const line=E.lineView({...raw,baseDataVersion:traffic.dataVersion,directions:directionsForView},
        {render:d=>rendered.get(d.id)});
      line.scope=doc.datasetId+'/'+raw.id.split(':')[0];
      line.sourceId=raw.id;line.slug=legacyName(raw);
      check(raw.directions.length,raw.id+' 缺少方向');
      for(const [index,d] of raw.directions.entries()){
        check(!directions.has(d.id),d.id+' 重复方向');directions.add(d.id);
        const result=rendered.get(d.id);
        const {vias,cuts}=anchors(d,reader,result.legs,routing);
        const dir=line.方向[index];
        dir.途径点=vias;
        if(source==='game')dir.path=splitPath(reader,result.legs,cuts);
        const why=P.problem(line,dir,base);
        check(!why,line.路号+' '+d.id+' '+why);
      }
      return line;
    });
  }
  const videoKey=(id,line,dir,v)=>JSON.stringify([id,line,dir,v]);
  function videos(doc,lines,strict=false){
    const out=new Map(),seen=new Set();
    check(doc.schemaVersion===1&&doc.networkDatasetId===datasets.mikumo&&Array.isArray(doc.pov),'投稿索引无效');
    for(const v of doc.pov){
      const key=videoKey(doc.networkDatasetId,v.lineId,v.directionId,v.alignmentVersion);
      const line=lines.find(l=>l.sourceId===v.lineId);
      const ok=line?.方向.some(d=>d.route===v.directionId)&&line.走向版本===v.alignmentVersion&&/^BV[a-zA-Z0-9]{10}$/.test(v.bvid)&&!seen.has(key);
      seen.add(key);
      if(ok)out.set(key,'https://www.bilibili.com/video/'+v.bvid+'/');
      else {out.delete(key);if(strict)throw Error('投稿索引重复、失效或找不到对应方向 '+key);}
    }
    return out;
  }
  function personal(line,id){
    const {sourceId,slug,公交体系,scope,...fields}=P.copy(line);
    return {...fields,scope:'公交',线路属性:'玩家自制',数字ID:id,方向:fields.方向.map(d=>({...d,route:P.prefix(id)+d.route.slice(3)}))};
  }
  // 整批预留未占用的原号，再给同号线分号。副本编号变化不影响重复导入判定。
  function plan(project,lines,base,version,registry,skip=new Set()){
    const used=new Set(project.lines.map(l=>l.数字ID)),reserved=new Set([...used,...lines.map(l=>l.数字ID)]);
    const records=[],add=[];
    for(const line of lines){
      if(skip.has(line.sourceId)){records.push({line,skipped:true});continue;}
      const same=project.lines.find(l=>l.路号===line.路号&&P.equal(l,personal(line,l.数字ID)));
      if(same){records.push({line,id:same.数字ID,same:true});continue;}
      let id=line.数字ID;
      if(used.has(id)){
        id=1;while(reserved.has(id))id++;
        check(id<=999,'没有足够的空闲线路编号，请减少复制线路。');
      }
      reserved.add(id);used.add(id);
      const copy=personal(line,id);
      for(const dir of copy.方向){
        const why=P.problem(copy,dir,base);
        check(!why,line.路号+' '+dir.route+' '+why);
      }
      records.push({line,id});add.push(copy);
    }
    if(!add.length)return {records,add,project};
    const file=P.unpack(P.workBackup({lines:add,groups:[]},version),'公开线网');
    const result=P.plan(project,[file],{base,publicMode:true,dataVersion:version,registry});
    check(!result.skipped.length&&!result.conflicts.length&&result.addedDirections===add.reduce((n,l)=>n+l.方向.length,0),
      '复制中存在未解决的冲突 '+result.skipped.join('、'));
    return {records,add,project:result.project};
  }
  return {read,plan,videos,videoKey,names,datasets};
})();
if(typeof module==='object')module.exports=PublicNetworks;
