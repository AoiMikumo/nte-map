/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const Schematic = (() => {
  const distance = (left, right) => Math.hypot(left.x - right.x, left.y - right.y);
  const average = values => values.reduce((total, value) => total + value, 0) / values.length;
  const pairKey = (left, right) => left < right ? left + ':' + right : right + ':' + left;

  function simplifyTerminals(paths,points) {
    for(const path of paths) {
      const end=path.nodes.at(-1);
      if(end===path.nodes[0])continue;
      const back=paths.find(other=>other.line===path.line&&other.nodes[0]===end&&other.nodes.at(-1)===path.nodes[0]);
      if(!back)continue;
      const incoming=path.nodes.slice(0,-1).reverse();
      const outgoing=back.nodes.slice(1);
      const arrival=incoming.findIndex(key=>points.get(key).name);
      const departure=outgoing.findIndex(key=>points.get(key).name);
      if(arrival>=0&&departure>=0&&incoming[arrival]===outgoing[departure]) {
        const shorter=arrival<=departure?incoming.slice(0,arrival):outgoing.slice(0,departure);
        path.nodes.splice(path.nodes.length-arrival-1,arrival,...shorter.slice().reverse());
        back.nodes.splice(1,departure,...shorter);
        continue;
      }
      if(incoming[0]===outgoing[0])continue;
      for(const [index,id] of incoming.entries()) {
        if(points.get(id).name)break;
        const match=outgoing.indexOf(id);
        if(match<0)continue;
        const branch=[...incoming.slice(0,index),...outgoing.slice(0,match)];
        if(branch.some(key=>points.get(key).name||paths.some(other=>other.line!==path.line&&other.nodes.includes(key))))break;
        path.nodes.splice(path.nodes.length-index-1,index);
        back.nodes.splice(1,match);
        break;
      }
    }
  }

  function combineStops(paths,points) {
    const candidates=[...points.values()].filter(node=>node.name&&[...node.calls.values()].every(dirs=>dirs.size===1));
    for(const left of candidates)for(const right of candidates) {
      if(left===right||left.pair||right.pair||distance(left,right)>22000||left.calls.size!==right.calls.size)continue;
      if([...left.calls].some(([line,dirs])=>!right.calls.has(line)||right.calls.get(line).has([...dirs][0])))continue;
      const through=paths.filter(path=>path.nodes.includes(left.id)||path.nodes.includes(right.id));
      if(!through.every(path=>{
        const closed=path.nodes[0]===path.nodes.at(-1);
        const stations=(closed?path.nodes.slice(0,-1):path.nodes).filter(id=>points.get(id).name);
        const start=stations.indexOf(left.id),end=stations.indexOf(right.id);
        const adjacent=Math.abs(start-end)===1||closed&&Math.abs(start-end)===stations.length-1;
        const interior=closed?stations.length>=4:Math.min(start,end)>0&&Math.max(start,end)<stations.length-1;
        return left.calls.has(path.line)&&start>=0&&end>=0&&interior&&adjacent&&
          stations.lastIndexOf(left.id)===start&&stations.lastIndexOf(right.id)===end;
      }))continue;
      const [first,last]=[left,right].sort((before,after)=>before.x-after.x||before.y-after.y);
      const pair=[first,last].map(node=>({id:node.id,name:node.name,dirs:[...node.calls.values()].flatMap(dirs=>[...dirs])}));
      first.pair=last.pair=pair;
      first.name=pair.map(item=>item.name).join('/');
      for(const [line,dirs] of last.calls)first.calls.get(line).add([...dirs][0]);
      for(const path of through) {
        if(path.nodes[0]===last.id) {
          const pivot=path.nodes.indexOf(first.id);
          path.nodes=path.nodes.slice(pivot,-1).concat(path.nodes.slice(0,pivot+1));
        }
        path.nodes=path.nodes.filter(id=>id!==last.id);
      }
    }
  }

  function topology(traffic, lines, reader) {
    const roads = new Map(traffic.roads.map(road => [road.id, road]));
    const points = new Map(traffic.junctions.map(({id, point}) => [id, {id, x:point[0], y:point[1]}]));
    const used = new Set(lines.flatMap(line => line.directions.flatMap(dir => dir.stopIds)));
    const stops = new Map(), along = new Map(), aliases = new Map();
    for (const group of traffic.stationGroups) {
      const poles = group.poles.filter(pole => used.has(pole.id));
      if (!poles.length) continue;
      const snaps = poles.map(pole => reader.stop(pole.id));
      const road = roads.get(snaps[0].road);
      const station = {id:group.id, name:group.name, calls:new Map(), x:average(snaps.map(snap => snap.x)), y:average(snaps.map(snap => snap.y))};
      points.set(group.id, station);
      for (const pole of poles) stops.set(pole.id, station);
      const junction = snaps.every(snap => snap.road === road.id)
        ? snaps.find(snap => snap.junction)?.junction
        : [road.a,road.b].find(key => snaps.every(snap => [roads.get(snap.road).a, roads.get(snap.road).b].includes(key)));
      if (junction && !aliases.has(junction)) aliases.set(junction, group.id);
      else {
        for (const key of new Set(snaps.map(snap => snap.road))) {
          if (!along.has(key)) along.set(key, []);
          along.get(key).push({id:group.id, arc:average(snaps.filter(snap => snap.road === key).map(snap => snap.arc))});
        }
      }
    }
    const paths = [], neighbors = new Map();
    function link(left, right) {
      if (!neighbors.has(left)) neighbors.set(left,new Set());
      neighbors.get(left).add(right);
    }
    for (const line of lines) for (const dir of line.directions) {
      const sequence = dir.stopIds.map(id => stops.get(id));
      for (const station of sequence) {
        if (!station.calls.has(line.id)) station.calls.set(line.id, new Set());
        station.calls.get(line.id).add(dir.id);
      }
      const nodes = [sequence[0].id];
      function append(id) {
        if (nodes.at(-1) !== id) nodes.push(id);
      }
      const {legs} = reader.render(dir);
      for (const [index,leg] of legs.entries()) {
        const cuts = (along.get(leg.id) || []).slice().sort((left,right) => (left.arc-right.arc)*Math.sign(leg.to-leg.from));
        for (const cut of cuts) {
          if (cut.arc >= Math.min(leg.from,leg.to) && cut.arc <= Math.max(leg.from,leg.to)) append(cut.id);
        }
        if (index < legs.length-1) append(aliases.get(leg.exit) || leg.exit);
      }
      append(sequence.at(-1).id);
      let cursor = -1;
      for (const station of sequence) {
        cursor = nodes.indexOf(station.id,cursor+1);
        if (cursor < 0) throw Error(dir.id + ' 未能按序定位 ' + station.name);
      }
      paths.push({line:line.id, dir:dir.id, label:dir.label, nodes});
    }
    simplifyTerminals(paths,points);
    combineStops(paths,points);
    for(const {nodes} of paths) {
      for (let index=1; index<nodes.length; index++) {
        link(nodes[index-1],nodes[index]);
        link(nodes[index],nodes[index-1]);
      }
    }
    const keep = new Set([...neighbors.keys()].filter(id => points.get(id).name || neighbors.get(id).size !== 2));
    const corridors = new Map();
    for (const path of paths) {
      let start = 0;
      for (let index=1; index<path.nodes.length; index++) {
        const end = path.nodes[index], first = path.nodes[start];
        if (!keep.has(end)) continue;
        const key = pairKey(first,end);
        const span = path.nodes.slice(start,index+1);
        if (first === end || (corridors.has(key) && corridors.get(key) !== (first<end ? span[1] : span.at(-2)))) {
          const interior = span.slice(1,-1);
          const other = corridors.get(key);
          if (interior.length) keep.add(interior[Math.floor(interior.length/2)]);
          else if (other) keep.add(other);
          if (first === end) interior.forEach(id => keep.add(id));
        }
        corridors.set(key,first<end ? span[1] : span.at(-2));
        start = index;
      }
    }
    for (const path of paths) path.nodes=path.nodes.filter(id=>keep.has(id));
    return connect(lines,paths,[...keep].map(id=>points.get(id)));
  }

  function connect(lines,paths,nodes) {
    const edges=new Map(), byId=new Map(nodes.map(node=>[node.id,node]));
    for(const node of nodes) {
      node.links=[];
      node.turns=[];
    }
    for (const path of paths) {
      path.steps = [];
      for (let index=1; index<path.nodes.length; index++) {
        const from = path.nodes[index-1], to = path.nodes[index], key = pairKey(from,to);
        if (!edges.has(key)) {
          const start=byId.get(from),end=byId.get(to);
          edges.set(key,{key,from,to,start,end,lanes:new Map()});
          start.links.push(end);
          end.links.push(start);
        }
        const edge = edges.get(key), forward = from === edge.from;
        if (!edge.lanes.has(path.line)) edge.lanes.set(path.line,new Set());
        edge.lanes.get(path.line).add(forward);
        path.steps.push({edge,forward});
      }
      for (let index=1;index<path.nodes.length-1;index++) {
        const triple=path.nodes.slice(index-1,index+2).map(id=>byId.get(id));
        for(const item of triple)item.turns.push(triple);
      }
    }
    return {lines, paths, nodes, edges:[...edges.values()]};
  }

  function gap(point, start, end) {
    const dx=end.x-start.x, dy=end.y-start.y;
    const fraction=Math.max(0,Math.min(1,((point.x-start.x)*dx+(point.y-start.y)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(point.x-start.x-fraction*dx,point.y-start.y-fraction*dy);
  }
  function cross(start,end,point) {
    return (end.x-start.x)*(point.y-start.y)-(end.y-start.y)*(point.x-start.x);
  }
  function intersects(start,end,left,right) {
    return cross(start,end,left)*cross(start,end,right)<0 && cross(left,right,start)*cross(left,right,end)<0;
  }
  function turn(left,mid,right) {
    const cosine=((left.x-mid.x)*(right.x-mid.x)+(left.y-mid.y)*(right.y-mid.y))/(distance(left,mid)*distance(mid,right)||1);
    return Math.max(0,cosine+0.01)*36+(1+cosine)*2;
  }
  function bearingCos(node,other) {
    const dx=other.target.x-node.target.x,dy=other.target.y-node.target.y;
    const length=Math.hypot(dx,dy);
    if(length<0.1)return 1;
    return ((other.x-node.x)*dx+(other.y-node.y)*dy)/(length*distance(node,other)||1);
  }
  function bearingCost(node) {
    if(!node.preserveBearing)return 0;
    let cost=0;
    for(const other of node.adjacent)cost+=Math.max(0,0.94-bearingCos(node,other))*95;
    return cost;
  }
  function align(graph) {
    const {nodes,edges}=graph;
    const index=new Map(nodes.map(node=>[node.id,node]));
    for (const node of nodes) {
      node.adjacent=new Set();
      node.preserveBearing=false;
      node.target={x:node.x/4600,y:node.y/5100};
    }
    for(const path of graph.paths) {
      let previous;
      for(const id of path.nodes) {
        const node=index.get(id);
        if(!node.calls?.get(path.line)?.has(path.dir))continue;
        if(previous) {
          node.adjacent.add(previous);
          previous.adjacent.add(node);
        }
        previous=node;
      }
    }
    arrange(graph);
    for(const node of nodes)node.preserveBearing=[...node.adjacent].some(other=>bearingCos(node,other)<Math.cos(40*Math.PI/180));
    if(nodes.some(node=>node.preserveBearing))arrange(graph);
    for(const node of nodes) {
      if(!node.pair||node.calls.size<2)continue;
      const overhead=edges.some(({start,end})=>start.y===end.y&&node.y-start.y===2&&
        Math.min(start.x,end.x)<=node.x&&Math.max(start.x,end.x)>=node.x);
      if(overhead)for(const point of nodes)if(point.y<node.y)point.y--;
    }
  }
  function arrange(graph) {
    const {nodes,edges}=graph;
    for(const node of nodes) {
      node.x=Math.round(node.target.x);
      node.y=Math.round(node.target.y);
    }
    function cost(node,others,remote,strength) {
      let score=distance(node,node.target)**2*0.65+bearingCost(node);
      for(const triple of node.turns)score+=turn(...triple)*0.55;
      for (const other of others) {
        const nearest=node.name&&other.name?4.2:node.name||other.name?2.6:2;
        const apart=distance(node,other);
        if (apart<nearest) score+=15*(nearest-apart)**2+(apart===0?500:0);
      }
      for (const edge of remote) {
        const apart=gap(node,edge.start,edge.end);
        if (apart<1.8) score+=15*(1.8-apart)**2;
      }
      for (const end of node.links) {
        const dx=Math.abs(node.x-end.x),dy=Math.abs(node.y-end.y);
        const off=Math.min(dx,dy,Math.abs(dx-dy));
        const length=Math.hypot(dx,dy);
        score+=strength*(off?4+off:0)+0.48*(length-Math.min(6,Math.max(3,distance(node.target,end.target))))**2;
        for (const other of others) if (other!==end) {
          const apart=gap(other,node,end);
          if (apart<1.8) score+=15*(1.8-apart)**2;
        }
        for (const edge of remote) if (edge.start!==end&&edge.end!==end&&intersects(node,end,edge.start,edge.end)) score+=22;
      }
      return score;
    }
    for (const step of [2,2,1,1,1,1,1,1]) {
      for (const node of nodes) {
        const reach=Math.max(9,...node.links.map(end=>distance(node,end)+5));
        const others=nodes.filter(other=>node!==other&&distance(node,other)<reach);
        const remote=edges.filter(edge=>edge.start!==node&&edge.end!==node);
        const origin={x:node.x,y:node.y};
        let best=cost(node,others,remote,3/step),winner=origin;
        for (const dx of [-step,0,step]) for (const dy of [-step,0,step]) {
          if (!dx&&!dy) continue;
          node.x=origin.x+dx;
          node.y=origin.y+dy;
          const value=cost(node,others,remote,3/step);
          if (value<best) { best=value;winner={x:node.x,y:node.y}; }
        }
        Object.assign(node,winner);
      }
    }
    straighten(graph);
  }

  function straighten({nodes,edges,paths}) {
    function score(block,stationSpacing=3.5) {
      let total=0;
      const near=[],far=[];
      for(const edge of edges)(block.has(edge.start)||block.has(edge.end)?near:far).push(edge);
      for(const point of block) {
        total+=distance(point,point.target)**2*0.6+bearingCost(point);
        for(const other of nodes)if(!block.has(other)) {
          const minimum=point.name&&other.name?stationSpacing:2;
          total+=Math.max(0,minimum-distance(point,other))**2*30;
        }
        for(const edge of far)total+=Math.max(0,1.65-gap(point,edge.start,edge.end))**2*45;
      }
      const turns=new Set([...block].flatMap(point=>point.turns));
      for(const [left,mid,right] of turns) {
        const bend=turn(left,mid,right);
        total+=bend+(bend>0.001?3:0);
      }
      for(const {start,end} of near) {
        const dx=Math.abs(start.x-end.x),dy=Math.abs(start.y-end.y);
        const off=Math.min(dx,dy,Math.abs(dx-dy));
        const extra=Math.hypot(dx,dy)-Math.min(6,Math.max(3,distance(start.target,end.target)));
        total+=extra**2*0.4+(off?17+off*3:0);
        for(const other of nodes) if(other!==start&&other!==end) total+=Math.max(0,1.6-gap(other,start,end))**2*45;
        for(const edge of far)if(intersects(start,end,edge.start,edge.end))total+=50;
      }
      return total;
    }
    for(let pass=0;pass<3;pass++)for(const axis of ['y','x']) {
      for(const node of nodes) {
        const group=new Set([node]);
        for(const point of group)for(const link of point.links)if(link[axis]===node[axis])group.add(link);
        if(group.size>1&&group.size<10)tryMove(group,axis);
        tryMove(new Set([node]),axis);
      }
    }
    for(const edge of edges)for(const axis of ['x','y']) {
      if(Math.abs(edge.start[axis]-edge.end[axis])!==1)continue;
      const otherAxis=axis==='x'?'y':'x';
      if(Math.abs(edge.start[otherAxis]-edge.end[otherAxis])<3)continue;
      for(const [point,end] of [[edge.start,edge.end],[edge.end,edge.start]]) {
        if(point.links.some(link=>link!==end&&link[otherAxis]!==point[otherAxis]&&link[axis]!==point[axis]))continue;
        const delta=end[axis]-point[axis];
        const block=new Set([point]);
        for(const current of block)for(const link of current.links) {
          if(link===end||link[otherAxis]!==current[otherAxis])continue;
          if((link[axis]-current[axis])*delta===2&&link.links.every(next=>next[otherAxis]===link[otherAxis]))block.add(link);
        }
        const before=score(block,2.5);
        for(const current of block)current[axis]+=delta;
        const clear=[...block].every(current=>nodes.every(node=>block.has(node)||distance(node,current)>=2));
        const after=score(block,2.5);
        if(clear&&after<before)break;
        for(const current of block)current[axis]-=delta;
      }
    }
    function tryMove(block,axis) {
      const initial=block.values().next().value[axis];
      const targets=new Set();
      for(const point of block)for(const link of point.links) {
        if(link[axis]!==initial&&Math.abs(link[axis]-initial)<=2)targets.add(link[axis]);
      }
      if(!targets.size)return;
      let best=score(block),chosen=initial;
      for(const target of targets) {
        for(const point of block)point[axis]=target;
        const value=score(block);
        if(value<best){best=value;chosen=target;}
      }
      for(const point of block)point[axis]=chosen;
    }
    for(const joint of nodes) {
      if(joint.name||joint.links.length!==3)continue;
      for(const [left,mid,right] of joint.turns) {
        if(mid!==joint||!left.name||!right.name)continue;
        const axis=Math.abs(left.x-right.x)>Math.abs(left.y-right.y)?'y':'x';
        const along=axis==='x'?'y':'x';
        if(Math.abs(left[axis]-right[axis])>1||Math.abs(left[along]-right[along])<4)continue;
        if((left[along]-mid[along])*(right[along]-mid[along])>=0)continue;
        const block=new Set([left,mid,right]);
        for(const target of new Set([left[axis],right[axis]])) {
          const before=score(block,2.5);
          const initial=[...block].map(point=>point[axis]);
          for(const point of block)point[axis]=target;
          if(score(block,2.5)>=before)[...block].forEach((point,index)=>point[axis]=initial[index]);
        }
      }
    }
    for(const edge of edges)for(const axis of ['x','y']) {
      if(Math.abs(edge.start[axis]-edge.end[axis])!==1)continue;
      const other=axis==='x'?'y':'x';
      if(edge.start[other]===edge.end[other])continue;
      for(const [start,end] of [[edge.start,edge.end],[edge.end,edge.start]]) {
        const block=new Set([start]);
        for(const point of block)for(const next of point.links)if(next[axis]===start[axis])block.add(next);
        if(block.size>4)continue;
        const initial=start[axis],before=score(block,2.5);
        for(const point of block)point[axis]=end[axis];
        if(score(block,2.5)<before&&[...block].every(point=>nodes.every(node=>block.has(node)||distance(node,point)>=2)))break;
        for(const point of block)point[axis]=initial;
      }
    }
    for(const {start,end} of edges) {
      const dx=Math.abs(end.x-start.x),dy=Math.abs(end.y-start.y);
      if(Math.abs(dx-dy)!==1||Math.min(dx,dy)<2)continue;
      const limit=start.preserveBearing||end.preserveBearing?10:1;
      if(!alignDiagonal(start,end,limit))alignDiagonal(end,start,limit);
    }
    function alignDiagonal(origin,dest,limit) {
      for(const axis of ['y','x']) {
        const other=axis==='y'?'x':'y';
        const offset=origin[axis]-dest[axis];
        const shift=Math.sign(offset)*(Math.abs(origin[other]-dest[other])-Math.abs(offset));
        const block=new Set([origin]);
        for(const point of block) {
          if(block.size>limit)break;
          for(const link of point.links) {
            if(link===dest||point[other]===link[other])continue;
            if(point[axis]===link[axis]||Math.abs(point.x-link.x)===Math.abs(point.y-link.y))block.add(link);
          }
        }
        if(block.size>limit)continue;
        const before=score(block,2.5);
        for(const point of block)point[axis]+=shift;
        if(score(block,2.5)<before&&[...block].every(point=>nodes.every(node=>block.has(node)||distance(node,point)>=2)))return true;
        for(const point of block)point[axis]-=shift;
      }
      return false;
    }
    const byId=new Map(nodes.map(node=>[node.id,node]));
    for(const path of paths) {
      for(let index=2;index<path.nodes.length-2;index++) {
        const [prev,left,joint,right,next]=path.nodes.slice(index-2,index+3).map(id=>byId.get(id));
        if(joint.name||joint.links.length!==3)continue;
        for(const axis of ['x','y']) {
          const along=axis==='x'?'y':'x';
          if(![prev,right,next].every(node=>node[axis]===left[axis]))continue;
          const initial=joint[axis],target=left[axis];
          if(initial===target||Math.abs(initial-target)>2)continue;
          const direction=Math.sign(next[along]-prev[along]);
          const chain=[prev,left,joint,right,next];
          if(!chain.slice(1).every((node,position)=>(node[along]-chain[position][along])*direction>0))continue;
          const block=new Set([joint]),before=score(block,2.5);
          joint[axis]=target;
          const savedTurns=3;
          if(score(block,2.5)>before+savedTurns*12||nodes.some(node=>node!==joint&&distance(node,joint)<2))joint[axis]=initial;
        }
      }
    }
    for(const axis of ['y','x']) {
      const along=axis==='x'?'y':'x';
      for(const {start,end} of edges) {
        if(!start.name&&!end.name)continue;
        if(Math.abs(start[axis]-end[axis])>3||start[axis]===end[axis]||Math.abs(start[along]-end[along])<4)continue;
        for(const [point,fixed] of [[start,end],[end,start]]) {
          const block=new Set([point]);
          for(const member of block)for(const link of member.links)if(link[axis]===point[axis])block.add(link);
          if(block.size>6)continue;
          const original=point[axis],before=score(block);
          for(const member of block)member[axis]=fixed[axis];
          const valid=[...block].every(member=>[...member.adjacent].every(other=>bearingCos(member,other)>=0.72)&&
            nodes.every(other=>block.has(other)||distance(member,other)>=(other.name&&member.name?3:2)));
          if(valid&&score(block)<before+32)break;
          for(const member of block)member[axis]=original;
        }
      }
    }
  }

  function compressTails({nodes,edges}) {
    const lengths=edges.map(edge=>distance(edge.start,edge.end)).sort((left,right)=>left-right);
    const limit=Math.max(6,Math.ceil(lengths[Math.floor(lengths.length/2)]*2.5));
    for(const node of nodes) {
      if(!node.name||node.links.length!==1)continue;
      const joint=node.links[0],original=distance(node,joint);
      if(original<=limit+1)continue;
      const dx=node.x-joint.x,dy=node.y-joint.y;
      const remote=edges.filter(edge=>edge.start!==joint&&edge.end!==joint);
      const excluded=nodes.filter(other=>other!==node&&other!==joint);
      const origin={x:node.x,y:node.y};
      let winner=origin,best=Infinity;
      for(let span=limit;span<original;span++)for(const angle of [0,Math.PI/12,-Math.PI/12]) {
        node.x=joint.x+Math.round((dx*Math.cos(angle)-dy*Math.sin(angle))*span/original);
        node.y=joint.y+Math.round((dy*Math.cos(angle)+dx*Math.sin(angle))*span/original);
        if([...node.adjacent].some(other=>bearingCos(node,other)<0.72))continue;
        if(excluded.some(other=>distance(node,other)<(other.name?3.5:2)||gap(other,node,joint)<1.28))continue;
        if(remote.some(edge=>gap(node,edge.start,edge.end)<2.5))continue;
        const turns=Math.min(Math.abs(node.x-joint.x),Math.abs(node.y-joint.y),Math.abs(Math.abs(node.x-joint.x)-Math.abs(node.y-joint.y)));
        const score=span+Math.abs(angle)*5+turns*0.6+remote.filter(edge=>intersects(node,joint,edge.start,edge.end)).length*3;
        if(score<best){winner={x:node.x,y:node.y};best=score;}
      }
      Object.assign(node,winner);
    }
  }

  function candidates(start,end,allowElbows,orthogonal) {
    const dx=end.x-start.x,dy=end.y-start.y;
    const diagonal=Math.min(Math.abs(dx),Math.abs(dy));
    if(!diagonal)return [[start,end]];
    const corners=[[start,{x:start.x,y:end.y},end],[start,{x:end.x,y:start.y},end]];
    if(orthogonal)return corners;
    if(Math.abs(dx)===Math.abs(dy))return allowElbows?[[start,end],...corners]:[[start,end]];
    const stepX=diagonal*Math.sign(dx),stepY=diagonal*Math.sign(dy);
    const early={x:start.x+stepX,y:start.y+stepY},late={x:end.x-stepX,y:end.y-stepY};
    const options=[[start,early,end],[start,late,end],...corners];
    for (const fraction of [0.5,0.33,0.67]) {
      const midX=(late.x-start.x)*fraction,midY=(late.y-start.y)*fraction;
      options.push([start,{x:start.x+midX,y:start.y+midY},{x:early.x+midX,y:early.y+midY},end]);
    }
    return options;
  }
  function route(graph) {
    const {nodes,edges}=graph;
    function penalty(points,edge) {
      let score=4*points.length;
      for(const node of [edge.start,edge.end]) {
        for(const [left,mid,right] of node.turns) if(mid===node&&(left===edge.start||left===edge.end||right===edge.start||right===edge.end)) {
          const next=left===edge.start||left===edge.end?right:left;
          score+=turn(next,node,node===edge.start?points[1]:points.at(-2));
        }
      }
      for (let index=1;index<points.length;index++) {
        const start=points[index-1],end=points[index],length=distance(start,end);
        const diagonal=start.x!==end.x&&start.y!==end.y;
        score+=length*(diagonal?graph.diagonalWeight:1)+Math.max(0,1.6-length)*5;
        for (const node of nodes) if(node!==edge.start&&node!==edge.end) {
          score+=100*Math.max(0,1.25-gap(node,start,end))**2;
        }
        for (const other of edges) if(other!==edge && other.points) {
          for (let part=1;part<other.points.length;part++) {
            const left=other.points[part-1],right=other.points[part];
            if (intersects(start,end,left,right)) score+=35;
            for (const point of [start,end]) if(point!==left&&point!==right) score+=80*Math.max(0,1-gap(point,left,right))**2;
            for (const point of [left,right]) if(point!==start&&point!==end) score+=80*Math.max(0,1-gap(point,start,end))**2;
          }
        }
      }
      return score;
    }
    const pending=edges.filter(edge=>!edge.points);
    for (let sweep=0;sweep<3;sweep++) for (const edge of pending) {
      // A straight shared diagonal keeps its lane order and terminal approaches.
      const options=candidates(edge.start,edge.end,edge.lanes.size===1&&graph.diagonalWeight>=1.9,graph.orthogonal);
      edge.points=options.length===1?options[0]:options.map(points=>({points,score:penalty(points,edge)})).sort((left,right)=>left.score-right.score)[0].points;
    }
    roundSmallLoops(graph);
  }

  function roundSmallLoops({nodes,edges,paths}) {
    for(const path of paths) {
      if(path.nodes.length!==4||path.nodes[0]!==path.nodes[3])continue;
      const loop=path.steps.map(step=>step.edge);
      if(loop.some(edge=>edge.lanes.size!==1||edge.start.links.length!==2||edge.end.links.length!==2))continue;
      const base=loop.find(edge=>edge.start.x===edge.end.x||edge.start.y===edge.end.y);
      if(!base)continue;
      const across=base.start.x===base.end.x?'y':'x',along=across==='x'?'y':'x';
      const third=base.start.links.find(node=>node!==base.end);
      if(!third||third[along]===base.start[along])continue;
      if((third[across]-base.start[across])*(third[across]-base.end[across])>0)continue;
      const members=[base.start,base.end,third];
      const outside=nodes.filter(node=>!members.includes(node));
      const changes=[];
      for(const edge of loop) {
        if(edge===base)continue;
        const end=edge.start===third?edge.end:edge.start;
        if(end[across]===third[across])continue;
        const corner={[across]:end[across],[along]:third[along],soft:true};
        if(outside.some(node=>gap(node,end,corner)<1.5||gap(node,corner,third)<1.5)||
           edges.some(other=>!loop.includes(other)&&other.points.slice(1).some((point,index)=>
             intersects(point,other.points[index],end,corner)||intersects(point,other.points[index],corner,third)))) {
          changes.length=0;
          break;
        }
        changes.push([edge,corner]);
      }
      for(const [edge,corner] of changes)edge.points=[edge.start,corner,edge.end];
    }
  }

  const scale=52;
  function drawGrid(graph,diagonalWeight=1.9) {
    graph.diagonalWeight=diagonalWeight;
    route(graph);
    const vertices=new Set(graph.edges.flatMap(edge=>edge.points));
    for (const point of vertices) {point.x*=scale;point.y*=scale;}
    return graph;
  }
  function layout(graph) {
    align(graph);
    compressTails(graph);
    return drawGrid(graph);
  }
  function plan(graph) {
    return {
      diagonalWeight:graph.diagonalWeight,
      lines:graph.lines.map(({id,name},colorIndex)=>({id,name,colorIndex})),
      paths:graph.paths.map(({line,dir,label,nodes})=>({line,dir,label,nodes})),
      nodes:graph.nodes.map(({id,x,y,name,calls,pair})=>({id,x:x/scale,y:y/scale,name,pair,
        calls:calls&&[...calls].map(([line,directions])=>[line,[...directions]])}))
    };
  }
  function restore(data,selected,positions,routes={}) {
    const lines=data.lines.filter(line=>selected.has(line.id));
    const paths=data.paths.filter(path=>selected.has(path.line)).map(path=>({...path}));
    const used=new Set(paths.flatMap(path=>path.nodes));
    const nodes=data.nodes.filter(node=>used.has(node.id)).map(node=>{
      const calls=new Map((node.calls||[]).filter(([id])=>selected.has(id)).map(([id,dirs])=>[id,new Set(dirs)]));
      return {...node,...positions[node.id],name:calls.size?node.name:null,calls};
    });
    const graph=connect(lines,paths,nodes);
    for(const edge of graph.edges) {
      const saved=routes[edge.key];
      if(!saved)continue;
      const path=saved.from===edge.from?saved.points:saved.points.slice().reverse();
      if(distance(path[0],edge.start)||distance(path.at(-1),edge.end))continue;
      edge.points=[edge.start,...path.slice(1,-1).map(p=>({...p})),edge.end];
    }
    graph.orthogonal=data.orthogonal;
    return drawGrid(graph,data.diagonalWeight);
  }
  return {topology, layout, plan, restore, scale, gap, intersects, distance};
})();
if (typeof module === 'object') module.exports = Schematic;
