/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

// Build a single undirected drawing from the edited runs before lane spacing.
// Snap locally: roads elsewhere on the sheet must not influence a junction.
const SchematicCoverage=(()=>{
  const geometry=typeof module==='object'?require('./schematic'):Schematic;
  const editor=typeof module==='object'?require('./schematic-edit'):SchematicEdit;
  const eps=0.01,near=geometry.scale/2;
  const key=p=>p.x+','+p.y;

  function align(points,parts,axis){
    const along=axis==='x'?'y':'x';
    const groups=new Map();
    for(const p of points)groups.set(p,{members:[p],lo:p[axis],hi:p[axis],fixed:p.station||p.edited?p[axis]:null});
    function join(p,q){
      const a=groups.get(p),b=groups.get(q);
      if(a===b||a.fixed!=null&&b.fixed!=null&&a.fixed!==b.fixed)return;
      const lo=Math.min(a.lo,b.lo),hi=Math.max(a.hi,b.hi);
      // Both sides of a stop can be offset by up to half a grid cell.
      // Without a fixed stop, cap the whole cluster to prevent drift.
      const fixed=a.fixed??b.fixed;
      if((fixed==null?hi-lo:Math.max(hi-fixed,fixed-lo))>near+eps)return;
      const large=a.members.length>=b.members.length?a:b,small=large===a?b:a;
      large.lo=lo;large.hi=hi;large.fixed??=small.fixed;
      for(const item of small.members){large.members.push(item);groups.set(item,large);}
    }
    const runs=[],links=[];
    for(const {start:p,end:q} of parts){
      const width=Math.abs(p[axis]-q[axis]),length=Math.abs(p[along]-q[along]);
      if(width<eps){
        join(p,q);
        if(length>near)runs.push({p,lo:Math.min(p[along],q[along]),hi:Math.max(p[along],q[along])});
      }else if(width<=near&&length<=near)links.push({p,q,width});
    }
    // Adjacent parallel runs can overlap only in part, or end at the same turn.
    runs.sort((a,b)=>a.p[axis]-b.p[axis]);
    for(let i=0;i<runs.length;i++)for(let j=i+1;j<runs.length;j++){
      const a=runs[i],b=runs[j],width=b.p[axis]-a.p[axis];
      if(width>near+eps)break;
      if(Math.min(a.hi,b.hi)<Math.max(a.lo,b.lo)-near)continue;
      links.push({p:a.p,q:b.p,width});
    }
    for(const {p,q} of links.sort((a,b)=>a.width-b.width))join(p,q);
    for(const g of new Set(groups.values())){
      if(g.lo===g.hi)continue;
      const coords=g.members.map(p=>p[axis]).sort((a,b)=>a-b);
      const middle=(coords[(coords.length-1)>>1]+coords[coords.length>>1])/2;
      const value=g.fixed??middle;
      for(const p of g.members)p[axis]=value;
    }
  }

  // Each cut is one atomic interval. If a hidden bend overshoots a join,
  // the next interval retraces the previous one. Cancel only within a
  // stop-to-stop run, before taking the union of different services.
  function trace(chains,parts){
    const routes=new Map();
    for(const [path,chain] of chains.entries()){
      const runs=[];
      for(const {lane,forward=true,span,spanForward=true} of chain){
        let run=runs.at(-1);
        if(!run||run.span!==span||run.spanForward!==spanForward||run.line!==lane.line){
          run={span,spanForward,line:lane.line,points:[]};
          runs.push(run);
        }
        const points=run.points;
        for(const piece of forward?lane.pieces:lane.pieces.slice().reverse()){
          const cuts=parts.get(piece).cuts;
          if(!cuts)continue;
          for(const v of forward?cuts:cuts.slice().reverse()){
            if(v===points.at(-1))continue;
            if(v===points.at(-2))points.pop();
            else points.push(v);
          }
        }
      }
      routes.set(path,runs);
    }
    return routes;
  }

  // Follow actual turn pairs, including turns across the seam of a loop.
  function junctionTurns(routes){
    const turns=new Map();
    function connect(a,v,b){
      if(v.station||v.edges.length<3||a===b)return;
      const cross=(v.x-a.x)*(b.y-v.y)-(v.y-a.y)*(b.x-v.x);
      if(Math.abs(cross)<eps)return;
      const id=v.id+';'+(a.id<b.id?a.id+';'+b.id:b.id+';'+a.id);
      if(!turns.has(id))turns.set(id,{a,v,b});
    }
    for(const [path,runs] of routes){
      let first,after,before,last;
      for(const {points} of runs)for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        if(last===a)connect(before,a,b);
        first??=a;after??=b;
        before=a;last=b;
      }
      if(last&&last===first&&path.nodes?.length&&path.nodes[0]===path.nodes.at(-1))
        connect(before,last,after);
    }
    return [...turns.values()];
  }

  function reverseStyle(style){
    const opposite={early:'late',late:'early',across:'down',down:'across'};
    if(opposite[style.kind])return {kind:opposite[style.kind]};
    if(style.kind==='orthogonal'){
      const axis=style.levels.length%2?style.axis:style.axis==='x'?'y':'x';
      return {...style,axis,levels:style.levels.slice().reverse()};
    }
    if(style.kind==='via')return {...style,points:style.points.slice().reverse()};
    return style;
  }

  // Recover each stop-to-stop run in its saved direction, after alignment
  // and splitting. A through service may span several visible branches.
  function editableHits(routes,stations,shapes){
    const stops=new Map(stations.map(s=>[key(s),s.id]));
    const groups=new Map(),seen=new Set();
    const point=({x,y})=>({x,y});
    function register(span,path){
      const sections=[],previous=shapes[span.key];
      let first=0;
      for(let i=1;i<path.length;i++){
        if(i<path.length-1&&!path[i].station&&path[i].edges.length===2)continue;
        const run=path.slice(first,i+1);
        first=i;
        const forward=run[0].id<run.at(-1).id;
        const points=editor.simplify(run).map(point);
        const end=i===path.length-1?null:{...points.at(-1)};
        if(end&&stops.has(path[i].id))end.station=stops.get(path[i].id);
        const index=sections.length;
        let style;
        if(previous?.kind==='sections'){
          const a=previous.parts[index-1]?.end,b=previous.parts[index]?.end;
          const matches=(at,p)=>at&&(at.station?at.station===stops.get(p.id):key(at)===p.id);
          if((!index||matches(a,run[0]))&&(end?matches(b,run.at(-1)):index===previous.parts.length-1))
            style=previous.parts[index].style;
        }else if(!index&&!end)style=previous;
        sections.push({end,style:style||{kind:'via',points:points.slice(1,-1)}});
        const id=(forward?run:run.reverse()).map(v=>v.id).join(';');
        if(!groups.has(id))groups.set(id,{points:forward?points:points.reverse(),owners:[],lines:new Set()});
        const group=groups.get(id);
        group.lines.add(span.line);
        group.owners.push({key:span.key,sections,index,forward});
        if(style&&style.kind!=='via')group.previous??=forward?style:reverseStyle(style);
      }
    }
    for(const runs of routes.values())for(const {span,points,spanForward} of runs){
      if(!span||seen.has(span.key))continue;
      seen.add(span.key);
      register(span,spanForward?points:points.slice().reverse());
    }
    const hits=[];
    for(const {points,owners,lines,previous} of groups.values()){
      const interval={start:points[0],end:points.at(-1),points};
      for(let i=1;i<points.length;i++)hits.push({coverage:true,interval,owners,previous,
        lines:[...lines],start:points[i-1],end:points[i],segment:i-1});
    }
    return hits;
  }

  function drag(hit,point,origin,scale,mode,shapes){
    if(!mode&&geometry.distance(point,origin)*scale<3)return null;
    const change=editor.reshape(hit.interval,point,mode,hit.previous,hit);
    if(!change)return null;
    const next={...shapes};
    for(const {key,sections,index,forward} of hit.owners){
      const style=forward?change.style:reverseStyle(change.style);
      if(sections.length===1)next[key]=style;
      else{
        if(next[key]===shapes[key])next[key]={kind:'sections',parts:sections.slice()};
        next[key].parts[index]={...sections[index],style};
      }
    }
    return {shapes:next,style:change.style};
  }

  function build(chains,stations,{shapes=null,editable=false}={}){
    const points=new Map(),parts=new Map();
    function point(p){
      const id=key(p);
      if(!points.has(id))points.set(id,{x:p.x,y:p.y});
      const v=points.get(id);
      if(p.soft)v.soft=true;
      return v;
    }
    for(const station of stations)point(station).station=true;
    for(const chain of chains.values())for(const {lane} of chain)for(const piece of lane.pieces){
      if(parts.has(piece))continue;
      const start=point(piece.start),end=point(piece.end);
      // A deliberate small drag must survive the half-cell merge tolerance.
      if(editable&&lane.manual)start.edited=end.edited=true;
      parts.set(piece,{start,end});
    }
    align(points.values(),parts.values(),'x');
    align(points.values(),parts.values(),'y');

    // Split at endpoints and T junctions, never at a bare crossing. Each
    // resulting interval is drawn once, even for partial or reverse overlaps.
    const vertices=new Map();
    for(const p of points.values()){
      const id=key(p);
      if(!vertices.has(id))vertices.set(id,{...p,id,edges:[]});
      const v=vertices.get(id);
      if(p.station)v.station=true;
      if(p.soft)v.soft=true;
    }
    for(const part of parts.values()){
      const {start,end}=part;
      if(key(start)===key(end))continue;
      const minX=Math.min(start.x,end.x)-eps,maxX=Math.max(start.x,end.x)+eps;
      const minY=Math.min(start.y,end.y)-eps,maxY=Math.max(start.y,end.y)+eps;
      const cuts=[];
      for(const v of vertices.values()){
        if(v.x<minX||v.x>maxX||v.y<minY||v.y>maxY)continue;
        if(geometry.gap(v,start,end)<eps)cuts.push(v);
      }
      cuts.sort((a,b)=>a.x-b.x||a.y-b.y);
      part.cuts=cuts[0].id===key(start)?cuts:cuts.reverse();
    }
    const routes=trace(chains,parts),edges=new Map();
    for(const runs of routes.values())for(const {points,line} of runs){
      for(let i=1;i<points.length;i++){
        const p=points[i-1],q=points[i];
        const [a,b]=p.x<q.x||p.x===q.x&&p.y<q.y?[p,q]:[q,p];
        const id=a.id+';'+b.id;
        if(!edges.has(id)){
          const edge={start:a,end:b,lines:new Set(),buffer:13};
          edges.set(id,edge);a.edges.push(edge);b.edges.push(edge);
        }
        edges.get(id).lines.add(line);
      }
    }

    const paths=[],used=new Set();
    function walk(origin,edge){
      const path=[origin];
      let v=origin;
      while(!used.has(edge)){
        used.add(edge);
        v=edge.start===v?edge.end:edge.start;
        path.push(v);
        if(v.edges.length!==2||v===origin)break;
        edge=v.edges[0]===edge?v.edges[1]:v.edges[0];
      }
      // Keep the full straight for corner rounding even when it contains many stops.
      const clean=[];
      for(const p of path){
        if(clean.length>1&&geometry.gap(clean.at(-1),clean.at(-2),p)<eps)clean.pop();
        clean.push(p);
      }
      paths.push(clean);
    }
    for(const v of vertices.values())if(v.edges.length!==2)
      for(const e of v.edges)if(!used.has(e))walk(v,e);
    for(const e of edges.values())if(!used.has(e))walk(e.start,e);
    const hits=shapes?editableHits(routes,stations,shapes):null;
    return {paths,segments:[...edges.values()],turns:junctionTurns(routes),hits};
  }
  return {build,drag};
})();
if(typeof module==='object')module.exports=SchematicCoverage;
