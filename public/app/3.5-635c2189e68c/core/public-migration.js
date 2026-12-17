'use strict';
// 公开包升级只从既有道路序列还原轨迹。用户指定的走法可能不是最短路径。
const PublicMigration=(()=>{
  const schema=typeof HaitaSchema==='undefined'?require('./data-schema'):HaitaSchema;
  const routes=typeof HaitaRoutes==='undefined'?require('./route-reader'):HaitaRoutes;
  const ids=typeof module==='object'?require('./station-ids'):StationIds;
  function changesSince(doc,source){
    return doc.compatibility.changes.filter(c=>ids.compare(c.version,source)>0&&ids.compare(c.version,doc.dataVersion)<=0)
      .sort((a,b)=>ids.compare(a.version,b.version));
  }
  // 排版签名使用创建时的编号。只逆推兼容期内、一一对应的改号。
  function originalIds(doc,source){
    if(!source)return null;
    try{ids.checkSource(source,doc.dataVersion,{最低数据版本:doc.compatibility.minimumDataVersion});}
    catch{return null;}
    const steps=[];
    for(const {renamedIds} of changesSince(doc,source).reverse()){
      if(!renamedIds)continue;
      const reverse=new Map();
      for(const [old,now] of Object.entries(renamedIds)){
        if(reverse.has(now))return null;
        reverse.set(now,old);
      }
      steps.push(reverse);
    }
    return id=>steps.reduce((key,map)=>map.get(key)??key,id);
  }
  const roadId=r=>r.id??r;
  function viaRecord(s,routing,after){
    return {roadId:s.road,position:schema.positionAt(s.arc,routing.roadLength(s.road)),前:after};
  }
  function resolveVia(p,roads,routing){
    if(p.position||!Number.isFinite(p.x)||!Number.isFinite(p.y))return p;
    const available=new Set((roads||[]).map(roadId));
    const options=p.roadId?[routing.snapOnRoad(p.roadId,p.x,p.y)].filter(Boolean):routing.candidates(p.x,p.y,5000);
    const snap=options.find(s=>available.has(s.road))||options[0];
    return snap?viaRecord(snap,routing,p.前):p;
  }
  function normalizeVias(d,routing){
    if(!Array.isArray(d.途径点))return;
    d.途径点=d.途径点.map(p=>{
      const v=resolveVia(p,d.roads,routing);
      if(!routing.viaAt(v.roadId,v.position))d.review=true;
      return v;
    });
  }
  // 站间线形按两端编号升序保存。改号可能翻转这个方向，折点也要从另一端读。
  function reverseStyle(style){
    if(!style)return style;
    const opposite={early:'late',late:'early',across:'down',down:'across'};
    if(Object.hasOwn(opposite,style.kind))return {...style,kind:opposite[style.kind]};
    if(style.kind==='via')return {...style,points:style.points.slice().reverse()};
    if(style.kind==='orthogonal'){
      const axis=style.levels.length%2?style.axis:style.axis==='x'?'y':'x';
      return {...style,axis,levels:style.levels.slice().reverse()};
    }
    if(style.kind==='sections')return {...style,parts:style.parts.map((part,i,parts)=>({
      ...part,end:i?parts[i-1].end:null,style:reverseStyle(part.style)
    })).reverse()};
    return style;
  }
  function spanKey(key){
    if(typeof key!=='string'||!key.startsWith('['))return key;
    let span;
    try{span=JSON.parse(key);}catch{return key;}
    if(!Array.isArray(span)||span.length<3||span[1]<=span.at(-1))return key;
    return JSON.stringify([span[0],...span.slice(1).reverse()]);
  }
  function edgeKey(key){
    const ends=key.split(':');
    return ends.length===2&&ends[0]>ends[1]?ends.reverse().join(':'):key;
  }
  function laneKey(key){
    if(!key.startsWith('bundle:'))return edgeKey(key);
    let spans;
    try{spans=JSON.parse(key.slice(7));}catch{return key;}
    return Array.isArray(spans)?'bundle:'+JSON.stringify(spans.map(spanKey).sort()):key;
  }
  // 3.4.1 的缓存和备份可能同时含失配的旧键和用户新画的线形。始终优先保留新键。
  function normalizeLayout(initial){
    if(!initial)return initial;
    const result={...initial};
    function rekey(field,canonical,reverse){
      const saved=initial[field];
      if(!saved)return;
      const entries=[];
      for(const [key,value] of Object.entries(saved)){
        const next=canonical(key);
        if(next===key)entries.push([key,value]);
        else if(!Object.hasOwn(saved,next))entries.push([next,reverse(value,key)]);
      }
      result[field]=Object.fromEntries(entries);
    }
    rekey('shapes',spanKey,reverseStyle);
    // 路径自带 from，合并线束按画面方向排序。只有普通边的线序随端点对调。
    rekey('routes',edgeKey,route=>route);
    rekey('laneOrders',laneKey,(order,key)=>key.startsWith('bundle:')?order:order.slice().reverse());
    return result;
  }
  function normalizeSchemes(schemes){
    return schemes.map(s=>({...s,initial:normalizeLayout(s.initial)}));
  }
  // 只迁移引用字段。线路、站名、作者、题注等用户文本即使与编号同名也应保留。
  function remap(value,changes){
    const maps=changes.map(c=>c.renamedIds).filter(Boolean);
    if(!maps.length&&!value.导视方案?.length)return value;
    const id=key=>maps.reduce((k,map)=>Object.hasOwn(map,k)?map[k]:k,key);
    const road=ref=>typeof ref==='string'?id(ref):{...ref,id:id(ref.id)};
    const via=p=>p.roadId?{...p,roadId:id(p.roadId)}:p;
    function direction(d){
      const next={...d};
      if(d.roads)next.roads=d.roads.map(road);
      if(d.stops)next.stops=d.stops.map(id);
      if(d.stopIds)next.stopIds=d.stopIds.map(id);
      if(d.途径点)next.途径点=d.途径点.map(via);
      if(d.waypoints)next.waypoints=d.waypoints.map(via);
      return next;
    }
    function line(l){
      if(l.directions)return {...l,directions:l.directions.map(direction)};
      return {...l,方向:l.方向.map(direction)};
    }
    function group(g){
      return {...g,poles:g.poles.map(p=>{
        if(!p.snap)return p;
        const snap=p.snap.roadId?via(p.snap):{...p.snap,road:id(p.snap.road)};
        return {...p,snap};
      })};
    }
    if(value.directions||value.方向)return line(value);
    const next={...value};
    if(value.lines)next.lines=value.lines.map(line);
    if(value.groups)next.groups=value.groups.map(group);
    if(value.线路)next.线路=value.线路.map(line);
    if(value.站台组)next.站台组=value.站台组.map(group);
    if(value.导视方案){
      // 导视节点和边的复合键也含站组、路口编号。
      const key=s=>s.replace(/[BCR][0-9]{4,5}(?![0-9])/g,id);
      function layout(v){
        if(typeof v==='string')return key(v);
        if(Array.isArray(v))return v.map(layout);
        if(!v||typeof v!=='object')return v;
        return Object.fromEntries(Object.entries(v).map(([k,item])=>[key(k),layout(item)]));
      }
      next.导视方案=value.导视方案.map(s=>({...s,initial:normalizeLayout(maps.length?layout(s.initial):s.initial),
        ...(value.数据版本?{signatureVersion:s.signatureVersion??value.数据版本}:{})}));
    }
    return next;
  }
  function migrate(value,doc,routing,changes){
    value=remap(value,changes);
    const splits=Object.assign(Object.create(null),...changes.map(c=>c.splitRoads||{}));
    const reshaped=new Set(changes.flatMap(c=>c.reshapedRoads||[]));
    const metrics=new Map(doc.roads.map(r=>[r.id,schema.measure(schema.polyline(r))]));
    const byId=schema.byId(doc.roads);
    const alerts=new Set(),custom=new Set(),poles=new Map();
    function match(id,x,y,old){
      const refs=splits[id]||[id];
      // 拆分时用旧投影消歧，随后以实际杆位求投影。微小坐标变动不能翻转停车方向。
      const anchor=refs.length>1&&Number.isFinite(old?.x)&&Number.isFinite(old?.y)?old:{x,y};
      const nearest=refs.map(key=>routing.snapOnRoad(key,anchor.x,anchor.y)).filter(Boolean)
        .sort((a,b)=>a.d-b.d||Math.abs(a.arc-old?.arc)-Math.abs(b.arc-old?.arc))[0];
      if(!nearest)return null;
      const snap=routing.snapOnRoad(nearest.road,x,y,old?.manualHeading);
      if(!old?.manualHeading&&['ab','ba',null].includes(old?.direction))snap.direction=old.direction;
      return snap;
    }
    const groups=value.站台组.map(g=>{
      custom.add(g.id);
      return {...g,poles:g.poles.map(p=>{
        if(!p.snap)return p;
        const snap=match(p.snap.road,p.x,p.y,p.snap);
        if(!snap||snap.direction!==p.snap.direction)alerts.add(p.id);
        return {...p,snap};
      })};
    });
    const stationGroups=doc.stationGroups.filter(g=>!custom.has(g.id)).concat(groups.map(g=>({
      id:g.id,poles:g.poles.map(p=>{
        const snap=p.snap,point=[p.x,p.y];
        if(!snap)return {id:p.id,point};
        return {id:p.id,point,snap:{roadId:snap.road,stopDirection:snap.direction,
          position:schema.positionAt(snap.arc,metrics.get(snap.road).total)}};
      })
    })));
    for(const g of stationGroups)for(const p of g.poles)poles.set(p.id,p.snap);
    const reader=routes.routeReader({...doc,stationGroups});
    function rebuild(d,oldVias){
      const startVia=d.途径点?.find(v=>v.前===0),endVia=d.途径点?.findLast(v=>v.前===d.stops.length);
      const first=startVia||poles.get(d.stops[0]),last=endVia||poles.get(d.stops.at(-1));
      // 首尾可能只使用拆分后的一部分。已知方向优先，其余由拓扑与站序唯一确定。
      let choices=[[]];
      for(const [i,ref] of d.roads.entries()){
        const ids=splits[roadId(ref)];
        if(!ids){for(const row of choices)row.push(ref);continue;}
        const variants=[];
        for(const dir of ref.direction?[ref.direction]:['ab','ba']){
          const order=dir==='ab'?ids:[...ids].reverse();
          // 在新增路口出发或终到时，选取驶离或驶入的那一段。
          function boundary(snap,entry){
            const at=snap.position?.end;
            if(!at)return order.indexOf(snap.roadId);
            const junction=byId.get(snap.roadId)[at];
            const side=entry===(dir==='ab')?'a':'b';
            return order.findIndex(id=>byId.get(id)[side]===junction);
          }
          const start=i===0&&first?boundary(first,true):0;
          const end=i===d.roads.length-1&&last?boundary(last,false):order.length-1;
          if(start<0||end<start)continue;
          const slice=order.slice(start,end+1);
          if(slice.length)variants.push(slice.map(id=>({id,direction:dir})));
        }
        choices=choices.flatMap(row=>variants.map(refs=>row.concat(refs)));
        if(choices.length>64)throw Error('拆分后的方向组合不唯一');
      }
      const solutions=[];
      for(const roads of choices){
        try{
          const {path,legs}=reader.render({id:d.route,roads,stopIds:d.stops},
            {first:startVia&&routing.viaAt(startVia.roadId,startVia.position),last:endVia&&routing.viaAt(endVia.roadId,endVia.position)});
          // 拆分处的旧坐标可同时落在两段的端点，只保留线路实际驶过的一段。
          const vias=oldVias?.map((v,i)=>v.position?d.途径点[i]:viaPoint(v,roads,true));
          if(path.length>=2&&followsVias({...d,途径点:vias},legs))
            solutions.push({roads,path,...(vias?{途径点:vias}:{})});
        }catch{ /* 不连通或方向不符，继续核对其他走法。 */ }
      }
      if(solutions.length!==1)throw Error('走向需要核对');
      return solutions[0];
    }
    // 按站序逐段消耗锚点，环线重复经过同一路段时不能用较早的一次代替本次。
    function followsVias(d,legs){
      if(!d.途径点?.length)return true;
      let index=0,progress=legs[0].from;
      function pass(s,stop=false){
        if(!s)return false;
        for(;index<legs.length;index++,progress=legs[index]?.from){
          const leg=legs[index],sign=leg.direction==='ab'?1:-1;
          if(leg.id!==s.road||stop&&leg.direction!==s.direction)continue;
          if(sign*(s.arc-progress)<-0.01||sign*(leg.to-s.arc)<-0.01)continue;
          progress=s.arc;return true;
        }
        return false;
      }
      for(let i=0;i<=d.stops.length;i++){
        for(const v of d.途径点)if(v.前===i&&!pass(routing.viaAt(v.roadId,v.position)))return false;
        if(i>=d.stops.length)break;
        const intermediate=i>0&&i<d.stops.length-1;
        if((intermediate||i===0&&d.途径点.some(v=>v.前===0)||i===d.stops.length-1&&d.途径点.some(v=>v.前===d.stops.length))
          &&!pass(reader.stop(d.stops[i]),intermediate))return false;
      }
      return true;
    }
    function viaPoint(p,roads,rebuilt=false){
      const parts=splits[p.roadId];
      if(!p.position){
        if(!parts)return resolveVia(p,rebuilt?roads:(roads||[]).flatMap(r=>splits[roadId(r)]||[r]),routing);
        const used=new Set((roads||[]).map(roadId));
        const options=parts.map(id=>routing.snapOnRoad(id,p.x,p.y)).filter(Boolean);
        options.sort((a,b)=>a.d-b.d||Number(used.has(b.road))-Number(used.has(a.road)));
        return options.length?viaRecord(options[0],routing,p.前):p;
      }
      if(parts){
        // 拆分表按原路 a 到 b 排列。先分配子段，再处理末端误差。
        if(p.position.end)return {...p,roadId:p.position.end==='a'?parts[0]:parts.at(-1)};
        let arc=p.position.offsetCm;
        for(const id of parts){
          const length=metrics.get(id)?.total;
          if(!length)break;
          if(arc<=length)return viaRecord({road:id,arc},routing,p.前);
          arc-=length;
        }
        return null;
      }
      const metric=metrics.get(p.roadId);
      if(!metric)return null;
      const length=metric.total;
      if(p.position.offsetCm>length){
        // 公开坐标每轴跨版本最多相差 20 cm，每段两端误差之和是长度差上界。
        const maxDrift=(metric.points.length-1)*40*Math.SQRT2+1;
        if(reshaped.has(p.roadId)||p.position.offsetCm-length>maxDrift)return null;
        return {...p,position:{end:'b'}};
      }
      return p;
    }
    function direction(d){
      let next={...d};
      if(d.stops?.some(id=>alerts.has(id)))next.review=true;
      if(d.途径点)next.途径点=d.途径点.map(p=>{
        const v=viaPoint(p,d.roads);
        if(!v||!routing.viaAt(v.roadId,v.position))next.review=true;
        return v||p;
      });
      if(d.path?.length&&d.roads?.length&&!next.review){
        try{Object.assign(next,rebuild(next,d.途径点),{走向数据版本:doc.dataVersion});}
        catch{next.review=true;}
      }
      return next;
    }
    return {...value,站台组:groups,线路:value.线路.map(l=>({...l,方向:l.方向.map(direction)}))};
  }
  return {changesSince,originalIds,migrate,remap,normalizeSchemes,resolveVia,viaRecord,normalizeVias};
})();
if(typeof module==='object')module.exports=PublicMigration;
