/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const OrthogonalDraft=(()=>{
const geometry=typeof module==='object'?require('../../../工坊v3/core/schematic'):Schematic;
const editor=typeof module==='object'?require('../../../工坊v3/core/schematic-edit'):SchematicEdit;
const {scale,distance}=geometry;
// Keep a small margin for the difference between the two map scales.
const minBearingCos=0.75;

// A crossing with two independent through services needs no shared bend.
// Preserve every call and every actual fork, including one-way branches.
function drawingPlan(source) {
  const plan=geometry.plan(source);
  const skip=new Set();
  for(const node of source.nodes) {
    if(node.name||node.links.length!==4)continue;
    const edges=source.edges.filter(e=>e.start===node||e.end===node);
    const groups=new Map();
    for(const e of edges) {
      const lines=[...e.lanes.keys()].sort(),key=JSON.stringify(lines);
      if(!groups.has(key))groups.set(key,{lines,count:0});
      groups.get(key).count++;
    }
    if(groups.size!==2)continue;
    const [a,b]=groups.values();
    if(a.count===2&&b.count===2&&!a.lines.some(id=>b.lines.includes(id)))skip.add(node.id);
  }
  for(const path of plan.paths)path.nodes=path.nodes.filter(id=>!skip.has(id));
  plan.nodes=plan.nodes.filter(n=>!skip.has(n.id));
  return plan;
}

function grid(source,plan,selected) {
  const graph=geometry.restore(plan,new Set(selected),{});
  const old=new Map(source.nodes.map(n=>[n.id,n]));
  const current=new Map(graph.nodes.map(n=>[n.id,n]));
  for(const node of graph.nodes) {
    node.x/=scale;
    node.y/=scale;
    const previous=old.get(node.id);
    node.origin={x:node.x,y:node.y};
    node.target=previous.target;
    node.adjacent=[...previous.adjacent].map(n=>current.get(n.id));
    node.edges=graph.edges.filter(e=>e.start===node||e.end===node);
  }
  for(const edge of graph.edges)for(const p of edge.points.slice(1,-1)) {
    p.x/=scale;
    p.y/=scale;
  }
  return graph;
}

const port=(edge,node)=>edge.start===node?edge.points[1]:edge.points.at(-2);
const aligned=(a,b)=>a.x===b.x||a.y===b.y;
function options(a,b) {
  if(aligned(a,b))return [[a,b]];
  const result=[[a,{x:a.x,y:b.y},b],[a,{x:b.x,y:a.y},b]];
  const x=Math.round((a.x+b.x)/2),y=Math.round((a.y+b.y)/2);
  if(x!==a.x&&x!==b.x)result.push([a,{x,y:a.y},{x,y:b.y},b]);
  if(y!==a.y&&y!==b.y)result.push([a,{x:a.x,y},{x:b.x,y},b]);
  return result;
}

// Clearance of two axis-aligned segments, in grid units.
function gap(a,b,c,d=c) {
  return Math.max(0,Math.min(a.x,b.x)-Math.max(c.x,d.x),Math.min(c.x,d.x)-Math.max(a.x,b.x),
    Math.min(a.y,b.y)-Math.max(c.y,d.y),Math.min(c.y,d.y)-Math.max(a.y,b.y));
}

function score(graph,edge,points) {
  let cost=(points.length-2)*(10+6*edge.lanes.size);
  for(const n of [edge.start,edge.end]) {
    const p=n===edge.start?points[1]:points.at(-2);
    for(const other of n.edges)if(other!==edge) {
      const q=port(other,n),dot=(p.x-n.x)*(q.x-n.x)+(p.y-n.y)*(q.y-n.y);
      const shared=[...edge.lanes.keys()].filter(id=>other.lanes.has(id)).length;
      if(dot>0)cost+=shared?5000:130;
      if(!dot)cost+=shared*4;
    }
  }
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i],length=distance(a,b);
    cost+=length*.25+Math.max(0,2-length)**2*5;
    for(const n of graph.nodes)if(n!==edge.start&&n!==edge.end) {
      const clearance=gap(a,b,n);
      if(clearance<1.5)cost+=(1.5-clearance)**2*(n.name?95:18);
    }
    for(const other of graph.edges)if(other!==edge)for(let j=1;j<other.points.length;j++) {
      const c=other.points[j-1],d=other.points[j];
      if(a===c||a===d||b===c||b===d)continue;
      if(geometry.intersects(a,b,c,d))cost+=19;
      else cost+=Math.max(0,1.6-gap(a,b,c,d))**2*20;
    }
  }
  return cost;
}

function route(graph,edges,passes) {
  for(let i=0;i<passes;i++)for(const edge of edges) {
    const paths=options(edge.start,edge.end);
    edge.points=paths.length===1?paths[0]:paths.map(points=>({points,cost:score(graph,edge,points)}))
      .sort((a,b)=>a.cost-b.cost)[0].points;
  }
}

function bearing(n,m) {
  const dx=m.target.x-n.target.x,dy=m.target.y-n.target.y;
  return (dx*(m.x-n.x)+dy*(m.y-n.y))/(Math.hypot(dx,dy)*distance(n,m)||1);
}

function displacement(graph,block,axis) {
  let cost=0;
  for(const n of block) {
    cost+=(n[axis]-n.origin[axis])**2*(n.name?0.38:0.095);
    for(const m of n.adjacent) {
      if(block.has(m))continue;
      const cos=bearing(n,m);
      if(cos<minBearingCos)return Infinity;
      cost+=Math.max(0,.78-cos)**2*190;
    }
    for(const m of graph.nodes)if(!block.has(m)) {
      const d=distance(n,m);
      if(d<1.5)return Infinity;
      cost+=Math.max(0,(n.name&&m.name?3.8:2)-d)**2*14;
    }
  }
  return cost;
}

// Translate a column or row as a unit. Only its boundary needs rerouting.
function propose(graph,block,axis,delta) {
  const incident=new Set([...block].flatMap(n=>n.edges));
  const boundary=[...incident].filter(e=>!(block.has(e.start)&&block.has(e.end)));
  const interior=[...incident].filter(e=>block.has(e.start)&&block.has(e.end));
  const previous=new Map(boundary.map(e=>[e,e.points]));
  function shift(amount) {
    for(const n of block)n[axis]+=amount;
    for(const e of interior)for(const pt of e.points.slice(1,-1))pt[axis]+=amount;
  }
  shift(delta);
  const next=displacement(graph,block,axis);
  shift(-delta);
  if(!Number.isFinite(next))return false;
  const total=()=>[...incident].reduce((sum,e)=>sum+score(graph,e,e.points),0);
  const before=displacement(graph,block,axis)+total();
  shift(delta);
  for(const e of boundary)e.points=options(e.start,e.end)[0];
  route(graph,boundary,2);
  if(next+total()+0.01<before)return true;
  shift(-delta);
  for(const [e,points] of previous)e.points=points;
  return false;
}

function alignRuns(graph) {
  route(graph,graph.edges,3);
  for(let pass=0;pass<5;pass++) {
    for(const axis of ['x','y']) {
      const tested=new Set();
      for(const n of graph.nodes)for(const together of [true,false]) {
        const block=new Set([n]);
        if(together) {
          for(const point of block)for(const link of point.links)if(link[axis]===n[axis])block.add(link);
          if(block.size<2||block.size>12)continue;
          const key=[...block].map(point=>point.id).sort().join(',');
          if(tested.has(key))continue;
          tested.add(key);
        }
        const candidates=new Set();
        for(const point of block)for(const link of [...point.links,...point.adjacent]) {
          const delta=link[axis]-n[axis];
          if(delta&&Math.abs(delta)<=6)candidates.add(delta);
        }
        if(pass===1||pass===2)for(const d of [1,-1,2,-2])candidates.add(d);
        for(const d of [...candidates].sort((a,b)=>Math.abs(a)-Math.abs(b)))if(propose(graph,block,axis,d))break;
      }
    }
    route(graph,graph.edges,3);
  }
}

// Remove at least two turns at a time. Protect small loops and separate
// approaches to split stops. Keep edits as ordinary draggable span shapes.
function shortcuts(graph) {
  const result={};
  const paths=editor.sections(graph,graph.nodes.filter(n=>n.name));
  for(const [path,runs] of paths) {
    if(runs.length<3&&path.nodes[0]===path.nodes.at(-1))continue;
    for(const {span,steps} of runs) {
      if(result[span.key]||span.start.pair||span.end.pair)continue;
      const chain=[];
      for(const step of steps) {
        const points=step.forward?step.edge.points:step.edge.points.slice().reverse();
        if(!chain.length)chain.push(points[0]);
        for(const p of points.slice(1)) {
          if(chain.length>1&&aligned(chain.at(-2),p))chain.pop();
          chain.push(p);
        }
      }
      if(chain.length<4)continue;
      const a=chain[0],b=chain[1],e=chain.at(-2),f=chain.at(-1);
      const clear=points=>!graph.nodes.some(n=>n.name&&n!==a&&n!==f&&
        points.slice(1).some((p,i)=>gap(points[i],p,n)<1.4));
      // Only reuse an arm in its existing direction. Avoid folding two
      // consecutive services back on top of one another at a stop.
      const direct=options(a,f).filter(points=>points.length<=3&&points.length+1<chain.length&&clear(points));
      const dot=(origin,p,q)=>(p.x-origin.x)*(q.x-origin.x)+(p.y-origin.y)*(q.y-origin.y);
      const shortcut=direct.find(ps=>dot(a,b,ps[1])>=0&&dot(f,e,ps.at(-2))>=0&&
        ![a,f].some(n=>n.edges.some(edge=>edge.lanes.has(path.line)&&!steps.some(s=>s.edge===edge)&&
          dot(n,port(edge,n),n===a?ps[1]:ps.at(-2))>0)));
      if(shortcut) {
        const corner=shortcut[1];
        result[span.key]={kind:corner.y===span.start.y?'across':'down'};
      }
    }
  }
  return result;
}

// Remove empty bands without changing the order of rows, columns or bends.
function compact(graph) {
  const points=new Set(graph.edges.flatMap(e=>e.points));
  for(const axis of ['x','y']) {
    const levels=[...new Set([...points].map(p=>p[axis]))].sort((a,b)=>b-a);
    const limit=axis==='x'?4:3;
    for(let i=1;i<levels.length;i++) {
      const cut=levels[i];
      const half=graph.nodes.filter(n=>n[axis]>cut);
      const across=half.flatMap(a=>a.adjacent.filter(b=>b[axis]<=cut).map(b=>[a,b]));
      const move=delta=>{for(const p of points)if(p[axis]>cut)p[axis]+=delta;};
      for(let size=levels[i-1]-cut;size>limit;size--) {
        move(-1);
        if(across.some(([n,m])=>bearing(n,m)<minBearingCos)) {
          move(1);
          break;
        }
      }
    }
  }
}

function makeRoom(graph,initial) {
  function widen(axis,cut,amount) {
    const points=new Set(graph.edges.flatMap(e=>e.points));
    for(const p of points)if(p[axis]>=cut)p[axis]+=amount;
  }
  for(const n of graph.nodes.slice())if(n.pair) {
    // Prefer separate symbols on a straight shared approach. Leave a pair
    // intact if no single edge carries all of its services in both directions.
    // combineStops orders the pair west to east.
    const choices=n.edges.filter(e=>graph.edges.includes(e)&&[...n.calls].every(([line,dirs])=>e.lanes.get(line)?.size===dirs.size))
      .map(e=>{
        const p=port(e,n),axis=p.x===n.x?'y':'x';
        return {axis,side:Math.sign(p[axis]-n[axis]),e,length:Math.abs(p[axis]-n[axis])};
      }).sort((a,b)=>(a.axis!=='x')-(b.axis!=='x')||b.side-a.side);
    if(!choices.length)continue;
    const {axis,side,e,length}=choices[0];
    const link=e.start===n?e.end:e.start;
    // Keep both symbols clear of unrelated lines that cross the approach.
    const cross=axis==='x'?'y':'x';
    let room=length;
    for(const other of graph.edges)for(let i=1;i<other.points.length;i++) {
      const a=other.points[i-1],b=other.points[i];
      const offset=side*(a[axis]-n[axis]);
      if(a[axis]===b[axis]&&offset>0&&(a[cross]-n[cross])*(b[cross]-n[cross])<=0)room=Math.min(room,offset);
    }
    if(room<4)widen(axis,n[axis]+(side>0?1:0),4-room);
    initial.stops??={opened:{},joined:{}};
    initial.stops.opened[n.id]=link.id;
    const second={id:n.pair[1].id,x:n.x,y:n.y,name:n.pair[1].name};
    second[axis]+=side*3;
    const chain=e.start===n?e.points:e.points.slice().reverse();
    const section=(a,b,points)=>({key:[a.id,b.id].sort().join(':'),from:a.id,points});
    graph.edges.splice(graph.edges.indexOf(e),1,section(n,second,[n,second]),section(second,link,[second,...chain.slice(1)]));
    graph.nodes.push(second);
  }
  const parts=graph.edges.flatMap(e=>e.points.slice(1).map((p,i)=>[e.points[i],p]));
  const stations=graph.nodes.filter(n=>n.name&&!n.pair).sort((a,b)=>b.name.length-a.name.length);
  for(const n of stations) {
    const columns=parts.filter(([a,b])=>a.x===b.x&&Math.min(a.y,b.y)<=n.y&&Math.max(a.y,b.y)>=n.y).map(([a])=>a.x);
    if(!columns.includes(n.x))continue;
    const left=n.x-Math.max(...columns.filter(x=>x<n.x)),right=Math.min(...columns.filter(x=>x>n.x))-n.x;
    // With four columns already free the label can usually be staggered.
    const width=Math.ceil((n.name.length*(n.calls?.size>1?29:26)+50)/scale);
    if(Math.max(left,right)<Math.min(4,width))widen('x',n.x+(left>right?0:1),width-Math.max(left,right));
  }
}

function draft(source,name) {
  const plan=drawingPlan(source);
  const initial={selected:plan.lines.map(l=>l.id),positions:{},routes:{},offsets:{},shapes:{},laneOrders:{}};
  const graph=grid(source,plan,initial.selected);
  plan.orthogonal=true;
  alignRuns(graph);
  compact(graph);
  makeRoom(graph,initial);
  initial.shapes=shortcuts(graph);
  for(const n of graph.nodes)initial.positions[n.id]={x:n.x,y:n.y};
  for(const e of graph.edges)initial.routes[e.key]={from:e.from,points:e.points.map(({x,y,soft})=>({x,y,soft}))};
  return {name,plan,initial};
}
return {draft};
})();
if(typeof module==='object')module.exports=OrthogonalDraft;
