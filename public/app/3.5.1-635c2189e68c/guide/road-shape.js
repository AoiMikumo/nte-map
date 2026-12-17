// 原稿中的折线沿用 pts。含曲线时只导出 geometry，显示、吸附和寻路共用展开后的 pts。
'use strict';
const RoadShape=(()=>{
  const G=typeof LabGeometry==='undefined'?require('./road-curves'):LabGeometry;
  const commands=s=>s.geometry||s.pts;
  function apply(s,geo){
    if(!Array.isArray(geo)||geo.length<2||!geo.every((c,i)=>G.validCommand(c,i)))throw Error(s.id+' 的几何命令无效');
    geo=G.asBeziers(geo);
    if(geo.some(c=>c.length!==2)){s.geometry=geo;s.pts=G.flatten(geo);}
    else{delete s.geometry;s.pts=geo;}
    return s;
  }
  function expand(s){return s.geometry?apply({...s},s.geometry):s;}
  function pack(s){if(!s.geometry)return s;const {pts,...record}=s;return record;}
  function unpack(doc,version){
    if(!doc||doc.数据版本!==version||!Array.isArray(doc.segments)||!Array.isArray(doc.junctions))throw Error('请选择当前数据版本的工坊路网原稿');
    const nodes=new Map(),ids=new Set();
    for(const j of doc.junctions){
      if(!/^C[1-9]\d{4}$/.test(j.id)||nodes.has(j.id)||![j.x,j.y].every(Number.isSafeInteger)||!['地面','桥','地下'].includes(j.层||'地面'))throw Error('路口编号、层级或坐标无效');
      nodes.set(j.id,j);
    }
    const segments=doc.segments.map(s=>{
      const a=nodes.get(s.a),b=nodes.get(s.b),g=commands(s);
      if(!/^R[1-9]\d{4}$/.test(s.id)||ids.has(s.id)||!a||!b||!['A','B','C'].includes(s.类)||s.单向!=null&&!['ab','ba'].includes(s.单向)||
        !Array.isArray(g)||g.length<2||!g.every((c,i)=>G.validCommand(c,i)&&(s.geometry||c.length===2))||s.标定!=null&&!['已标定','待标定'].includes(s.标定))throw Error('道路 '+s.id+' 的属性或几何无效');
      if(s.标定==='已标定'&&(G.distance(g[0],[a.x,a.y])||G.distance(G.end(g.at(-1)),[b.x,b.y])))throw Error(s.id+' 的已标定线端未对齐');
      ids.add(s.id);return s.geometry?expand(s):s;
    });
    const aliases=doc.旧号映射;
    for(const [key,prefix] of [['路口','C'],['路段','R']]){
      const valid=id=>typeof id==='string'&&id[0]===prefix&&/^[CR][1-9]\d{4}$/.test(id);
      if(!aliases?.[key]||Array.isArray(aliases[key])||typeof aliases[key]!=='object'||Object.entries(aliases[key]).some(([k,v])=>!valid(k)||v!==null&&!valid(v)))throw Error('路网旧号映射无效');
    }
    if(Object.entries(aliases.拆分路段||{}).some(([k,v])=>!/^R[1-9]\d{4}$/.test(k)||!Array.isArray(v)||v.some(id=>!/^R[1-9]\d{4}$/.test(id))))throw Error('路段拆分映射无效');
    for(const [id,parts] of Object.entries(aliases.合并路段||{})){
      if(!/^R[1-9]\d{4}$/.test(id)||!Array.isArray(parts)||parts.length<2||
         parts.some(p=>!/^R[1-9]\d{4}$/.test(p?.路段)||!['ab','ba'].includes(p.方向))||
         new Set(parts.map(p=>p.路段)).size!==parts.length)throw Error('路段合并映射无效');
    }
    return {junctions:doc.junctions,segments,旧号映射:aliases};
  }
  function moveAnchor(geo,i,p){
    const old=G.end(geo[i]),next=geo.slice();
    function adjust(index,startMoved){
      const cmd=geo[index],a=G.end(geo[index-1]),b=G.end(cmd);
      const na=startMoved?p:a,nb=startMoved?b:p;
      if(G.distance(na,nb)<1)throw Error('相邻形状点重合');
      if(cmd.length===2)return nb;
      if(cmd.length===6)return [cmd[0]+na[0]-a[0],cmd[1]+na[1]-a[1],cmd[2]+nb[0]-b[0],cmd[3]+nb[1]-b[1],...nb];
      const q=cmd[0],dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
      const x=q[0]-a[0],y=q[1]-a[1],u=(x*dx+y*dy)/den,v=(y*dx-x*dy)/den;
      const nx=nb[0]-na[0],ny=nb[1]-na[1],control=G.round([na[0]+u*nx-v*ny,na[1]+u*ny+v*nx]);
      return [control,...nb];
    }
    if(G.distance(old,p)===0)return next;
    next[i]=i?adjust(i,false):p;
    if(i+1<geo.length)next[i+1]=adjust(i+1,true);
    return next;
  }
  function cut(geo,hit,point){
    const i=hit.index,a=G.end(geo[i-1]),b=G.end(geo[i]);
    if(i>1&&G.distance(point,a)<3)return [moveAnchor(geo.slice(0,i),i-1,point),moveAnchor([a,...geo.slice(i)],0,point)];
    if(i<geo.length-1&&G.distance(point,b)<3)return [moveAnchor(geo.slice(0,i+1),i,point),moveAnchor([b,...geo.slice(i+1)],0,point)];
    const halves=G.splitCommand(a,geo[i],hit.fraction);
    if(!halves)throw Error('请在道路内部设路口。');
    return [moveAnchor([...geo.slice(0,i),halves[0]],i,point),moveAnchor([G.end(halves[0]),halves[1],...geo.slice(i+1)],0,point)];
  }
  return {commands,apply,expand,pack,moveAnchor,cut,unpack};
})();
if(typeof module==='object'&&module.exports)module.exports=RoadShape;
