/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

// Pairing is a view of the full plan. Filtering visible lines must never make
// an invalid pair eligible, or erase the original direction-specific calls.
const SchematicStops=(()=>{
  const geometry=typeof module==='object'?require('./schematic'):Schematic;
  const {scale}=geometry;
  const limit=4;
  function overflow(graph) {
    return graph.nodes.filter(node=>node.name&&node.calls.size>limit).map(node=>node.name+'（'+node.calls.size+' 条）');
  }
  const calls=(node,line)=>node.calls?.find(([id])=>id===line)?.[1]||[];

  function reason(plan,from,to) {
    const nodes=new Map(plan.nodes.map(n=>[n.id,n]));
    const a=nodes.get(from),b=nodes.get(to);
    if(!a?.name||!b?.name||a===b||a.pair||b.pair)return '只能合并两个独立站点';
    const lines=new Set([...a.calls,...b.calls].map(([line])=>line));
    if(lines.size>limit)return '每站最多停靠 '+limit+' 条线路';
    for(const line of lines) {
      const left=calls(a,line),right=calls(b,line);
      const paths=plan.paths.filter(p=>p.line===line);
      const name=plan.lines.find(item=>item.id===line).name;
      if(paths.length!==2||left.length!==1||right.length!==1||left[0]===right[0]||
        !paths.every(p=>left.includes(p.dir)||right.includes(p.dir)))return name+' 不满足上下行各停一站';
      const neighbors=[];
      for(const path of paths) {
        const closed=path.nodes[0]===path.nodes.at(-1);
        const stops=(closed?path.nodes.slice(0,-1):path.nodes).filter(id=>nodes.get(id).name);
        const here=left.includes(path.dir)?from:to,other=here===from?to:from;
        const i=stops.indexOf(here),j=stops.indexOf(other);
        if(i<0||i!==stops.lastIndexOf(here)||j!==stops.lastIndexOf(other))return name+' 的停站顺序不唯一';
        if(j>=0) {
          const gap=Math.abs(i-j);
          if(gap!==1&&!(closed&&gap===stops.length-1))return name+' 的两站不相邻';
        }
        const served=stops.filter(id=>calls(nodes.get(id),line).includes(path.dir));
        const at=served.indexOf(here);
        neighbors.push([served[at-1]??(closed?served.at(-1):null),served[at+1]??(closed?served[0]:null)]);
      }
      // On separate streets neither direction may pass the other pole.
      // They must then occupy the same gap between two common stops.
      if(!paths.every(p=>p.nodes.includes(from)&&p.nodes.includes(to))) {
        const [up,down]=neighbors;
        if(!up[0]||!up[1]||up[0]!==down[1]||up[1]!==down[0])return name+' 的两站不在同一对相邻站之间';
      }
    }
    return '';
  }

  function apply(plan,stops) {
    if(!stops)return plan;
    const nodes=new Map(plan.nodes.map(n=>[n.id,n]));
    const paths=plan.paths.map(p=>({...p,nodes:p.nodes.slice()}));
    for(const [id,neighbor] of Object.entries(stops.opened||{})) {
      const combined=nodes.get(id);
      const [first,second]=combined.pair;
      for(const item of combined.pair) {
        const calls=combined.calls.map(([line,dirs])=>[line,dirs.filter(dir=>item.dirs.includes(dir))]);
        nodes.set(item.id,{...combined,id:item.id,name:item.name,pair:undefined,calls,split:true});
      }
      for(const path of paths) {
        const at=path.nodes.indexOf(first.id);
        if(at<0)continue;
        // A circular route may start at either member of the pair. Insert
        // the second pole once, then close the ring at the served pole.
        const seam=at===0&&path.nodes.at(-1)===first.id;
        const servesSecond=second.dirs.includes(path.dir);
        if(seam)path.nodes.pop();
        if(path.nodes[at-1]===neighbor)path.nodes.splice(at,0,second.id);
        else if(path.nodes[at+1]===neighbor)path.nodes.splice(at+1,0,second.id);
        else if(seam&&path.nodes.at(-1)===neighbor)path.nodes.push(second.id);
        else if(servesSecond)path.nodes[at]=second.id;
        if(seam) {
          const pivot=path.nodes.indexOf(servesSecond?second.id:first.id);
          path.nodes.push(...path.nodes.splice(0,pivot));
          path.nodes.push(path.nodes[0]);
        }
      }
    }
    for(const [id,{other}] of Object.entries(stops.joined||{})) {
      const a=nodes.get(id),b=nodes.get(other);
      const pair=[a,b].map(n=>({id:n.id,name:n.name,dirs:n.calls.flatMap(([,dirs])=>dirs)}));
      const merged=a.calls.map(([line,dirs])=>[line,[...dirs,...calls(b,line)]]);
      nodes.set(id,{...a,split:false,pair,name:a.name+'/'+b.name,calls:merged});
      nodes.delete(other);
      for(const path of paths) {
        if(!path.nodes.includes(id))path.nodes=path.nodes.map(key=>key===other?id:key);
        else if(path.nodes[0]===other&&path.nodes.at(-1)===other) {
          const pivot=path.nodes.indexOf(id);
          path.nodes=path.nodes.slice(pivot,-1).concat(path.nodes.slice(1,pivot+1));
        }else path.nodes=path.nodes.filter(key=>key!==other);
      }
    }
    return {...plan,nodes:[...nodes.values()],paths};
  }

  function merge(plan,state,from,to) {
    if(reason(plan,from,to))return null;
    const opened=state.stops?.opened||{};
    const id=opened[from]?from:to,other=id===from?to:from;
    const at=key=>state.positions[key]||plan.nodes.find(n=>n.id===key);
    const {x,y}=at(to);
    const dx=at(other).x-at(id).x,dy=at(other).y-at(id).y;
    const joined={...state.stops?.joined,[id]:{other,dx,dy,anchorOther:to===other}};
    return {stops:{opened,joined},positions:{...state.positions,[id]:{x,y}}};
  }

  function split(graph,state,id) {
    const node=graph.nodes.find(n=>n.id===id);
    if(!node?.pair)return null;
    const opened={...state.stops?.opened},joined={...state.stops?.joined};
    const previous=joined[id],other=node.pair[1].id;
    const options=[];
    if(previous)options.push(previous.anchorOther?{dx:-previous.dx,dy:-previous.dy,anchorOther:true}:previous);
    for(const edge of graph.edges) {
      if(edge.start!==node&&edge.end!==node)continue;
      const forward=edge.start===node,next=forward?edge.points[1]:edge.points.at(-2);
      const dx=next.x-node.x,dy=next.y-node.y,length=Math.max(Math.abs(dx),Math.abs(dy))/scale;
      if(length<2)continue;
      const step=Math.min(3,Math.floor(length/2));
      options.push({neighbor:forward?edge.to:edge.from,dx:Math.sign(dx)*step,dy:Math.sign(dy)*step,length});
    }
    if(!previous)options.sort((a,b)=>b.length-a.length);
    for(const d of [2,3,4])options.push({dx:d,dy:0},{dx:-d,dy:0},{dx:0,dy:d},{dx:0,dy:-d});
    for(const {dx,dy,neighbor,anchorOther} of options) {
      const x=node.x/scale+dx,y=node.y/scale+dy;
      if(graph.nodes.some(n=>n.x===x*scale&&n.y===y*scale))continue;
      if(previous)delete joined[id];
      else opened[id]=neighbor||node.links[0]?.id;
      const positions={...state.positions,[other]:{x,y}};
      if(anchorOther){positions[id]={x,y};positions[other]={x:node.x/scale,y:node.y/scale};}
      return {stops:{opened,joined},positions};
    }
    return null;
  }
  return {apply,reason,merge,split,limit,overflow};
})();
if(typeof module==='object')module.exports=SchematicStops;
