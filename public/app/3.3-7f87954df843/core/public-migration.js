'use strict';
// 公开包升级只从既有道路序列还原轨迹。用户指定的走法可能不是最短路径。
const PublicMigration=(()=>{
  const schema=typeof HaitaSchema==='undefined'?require('./data-schema'):HaitaSchema;
  const routes=typeof HaitaRoutes==='undefined'?require('./route-reader'):HaitaRoutes;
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
  function migrate(value,doc,routing,changes){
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
  return {migrate,resolveVia,viaRecord,normalizeVias};
})();
if(typeof module==='object')module.exports=PublicMigration;
