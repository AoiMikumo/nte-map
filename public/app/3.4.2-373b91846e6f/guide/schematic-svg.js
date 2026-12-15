/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const SchematicSvg = (() => {
  const fontFamily='LXGW WenKai Mono GB, Microsoft YaHei UI, Microsoft YaHei, sans-serif';
  const geometry=typeof module==='object'?require('./schematic'):Schematic;
  const editor=typeof module==='object'?require('./schematic-edit'):SchematicEdit;
  const network=typeof module==='object'?require('./schematic-coverage'):SchematicCoverage;
  const spacing=typeof module==='object'?require('./schematic-spacing'):SchematicSpacing;
  const stops=typeof module==='object'?require('./schematic-stops'):SchematicStops;
  const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const round=value=>Math.round(value*10)/10;
  const xy=point=>round(point.x)+' '+round(point.y);
  const ink='#162b43',width=12,pitch=16;
  const colors=['#e34632','#ec9000','#caaa00','#76b721','#0aa35c','#009d9a','#219dd4','#2667d8','#6346cd','#9f43d2','#dc3ba5','#dc3668','#e57547','#7d9423','#00a9bd','#ad63a6'];
  function palette(lines) {
    return new Map(lines.map((line,index)=>[line.id,line.ink||colors[(line.colorIndex??index)%colors.length]]));
  }
  function permutations(items) {
    if(items.length<2||items.length>5) return [items];
    return items.flatMap(item=>permutations(items.filter(other=>other!==item)).map(tail=>[item,...tail]));
  }
  function laneVotes(graph) {
    const votes=new Map();
    const terminals=new Set(graph.paths.filter(path=>path.nodes[0]!==path.nodes.at(-1))
      .flatMap(path=>[path.steps[0],path.steps.at(-1)].map(step=>step.edge)));
    for(const edge of graph.edges) {
      edge.sides=new Map();
      edge.votes=[];
      for(const node of [edge.start,edge.end]) {
        const outward=unit(node===edge.end?edge.points.at(-2):edge.points[1],node);
        const ports=new Map();
        for(const port of edge.ports) {
          const other=port.other;
          if(other.start!==node&&other.end!==node)continue;
          const next=other.start===node?other.points[1]:other.points.at(-2);
          const vector=unit(node,next);
          const along=outward.x*vector.x+outward.y*vector.y;
          const side=(outward.x*vector.y-outward.y*vector.x)*(node===edge.end?1:-1);
          ports.set(port.id,{other,sign:port.sign,angle:Math.atan2(side,along),along});
        }
        edge.sides.set(node,ports);
      }
    }
    for(const origin of graph.edges) for(const [index,left] of origin.order.entries())for(const right of origin.order.slice(index+1)) {
      const key=JSON.stringify([left,right]);
      if(!votes.has(key))votes.set(key,new Set());
      const seen=votes.get(key);
      if(seen.has(origin))continue;
      const chain=new Map([[origin,1]]);
      let balance=0;
      for(const [edge,sign] of chain) {
        seen.add(edge);
        for(const ports of edge.sides.values()) {
          const first=ports.get(left),last=ports.get(right);
          if(!first||!last)continue;
          if(first.other===last.other) {
            if(!chain.has(first.other))chain.set(first.other,sign*first.sign);
          }else{
            const divergence=Math.abs(first.angle-last.angle);
            const continues=Math.max(first.along,last.along)>0.99;
            const clearExit=continues&&ports.size===2&&first.other.lanes.size===1&&last.other.lanes.size===1;
            const directTerminal=clearExit&&terminals.has(first.along>last.along?first.other:last.other);
            const weight=1+Math.max(first.other.lanes.size,last.other.lanes.size)*0.5+
              (divergence<1?1.5:0)+(continues?0.8:0)+(directTerminal?1:0);
            balance+=sign*Math.sign(last.angle-first.angle)*weight;
          }
        }
      }
      for(const [edge,sign] of chain)edge.votes.push({left,right,score:sign*balance});
    }
  }
  function centerRuns(edges) {
    const pending=new Set([...edges].sort((left,right)=>right.order.length-left.order.length));
    for(const seed of pending) {
      seed.bias=0;
      pending.delete(seed);
      const run=new Map([[seed,1]]);
      for(const [edge,direction] of run)for(const ports of edge.sides.values()) {
        for(const {other,sign,along} of ports.values()) {
          if(along<0.9999||!pending.has(other))continue;
          const shifts=[];
          for(const [id,port] of ports)if(port.other===other) {
            const current=edge.order.indexOf(id)-(edge.order.length-1)/2+edge.bias;
            const next=other.order.indexOf(id)-(other.order.length-1)/2;
            shifts.push(sign*current-next);
          }
          shifts.sort((left,right)=>left-right);
          other.bias=shifts[Math.floor(shifts.length/2)];
          run.set(other,direction*sign);
          pending.delete(other);
        }
      }
      const range=[...run].flatMap(([edge,sign])=>[sign*edge.bias-(edge.order.length-1)/2,sign*edge.bias+(edge.order.length-1)/2]);
      const mid=(Math.min(...range)+Math.max(...range))/2;
      for(const [edge,sign] of run)edge.bias-=sign*mid;
    }
  }
  function overlayOrder(base,preferred) {
    const visible=preferred.filter(id=>base.includes(id));
    let index=0;
    return base.map(id=>visible.includes(id)?visible[index++]:id);
  }
  function canonical(edge,items) {
    return edge.from<edge.to?items.slice():items.slice().reverse();
  }
  function sharedRun(origin,lines=origin.order) {
    const run=new Map([[origin,1]]);
    for(const [edge,sign] of run)for(const ports of edge.sides.values()) {
      const first=ports.get(lines[0]);
      if(!first||run.has(first.other))continue;
      if(lines.every(id=>ports.get(id)?.other===first.other))run.set(first.other,sign*first.sign);
    }
    return run;
  }
  function swapLanes(orders,origin,first,second) {
    const result={...orders};
    if(!origin.order.includes(first)||!origin.order.includes(second)||first===second)return result;
    const firstBeforeSecond=origin.order.indexOf(first)>origin.order.indexOf(second);
    for(const [edge,sign] of sharedRun(origin,[first,second])) {
      const next=orders[edge.key]?overlayOrder(edge.order,canonical(edge,orders[edge.key])):edge.order.slice();
      const left=next.indexOf(first),right=next.indexOf(second);
      const before=sign>0?firstBeforeSecond:!firstBeforeSecond;
      if((left<right)!==before)[next[left],next[right]]=[second,first];
      const visible=canonical(edge,next);
      const saved=orders[edge.key]||[];
      result[edge.key]=overlayOrder([...new Set([...saved,...visible])],visible);
    }
    return result;
  }
  function moveLane(orders,edge,from,to) {
    if(edge.bundle) {
      const items=edge.slotKeys.slice();
      items.splice(to,0,items.splice(from,1)[0]);
      return {...orders,[edge.key]:items};
    }
    const step=Math.sign(to-from);
    for(let index=from;index!==to;index+=step) {
      orders=swapLanes(orders,edge,edge.order[from],edge.order[index+step]);
    }
    return orders;
  }
  function order(graph,laneOrders) {
    for(const edge of graph.edges) {
      edge.order=[...edge.lanes.keys()];
      edge.ports=[];
    }
    for(const path of graph.paths) {
      const steps=path.steps;
      for(let index=0;index<steps.length;index++) {
        const current=steps[index], next=steps[index+1]||(path.nodes[0]===path.nodes.at(-1)?steps[0]:null);
        if(!next||next.edge===current.edge)continue;
        for(const [left,right] of [[current,next],[next,current]]) {
          left.edge.ports.push({id:path.line,other:right.edge,sign:left.forward===right.forward?1:-1});
        }
      }
    }
    laneVotes(graph);
    for(let sweep=0;sweep<5;sweep++) for(const edge of graph.edges) {
      if(edge.order.length<2)continue;
      const score=items=>edge.ports.reduce((cost,port)=>{
        const shift=items.indexOf(port.id)-(items.length-1)/2;
        const next=port.other.order;
        const target=(next.indexOf(port.id)-(next.length-1)/2)*port.sign;
        return cost+(shift-target)**2;
      },edge.votes.reduce((cost,vote)=>cost+(items.indexOf(vote.left)<items.indexOf(vote.right)?-1:1)*vote.score*30,0));
      const options=permutations(edge.order);
      if(edge.order.length>5) {
        for(let first=0;first<edge.order.length;first++)for(let second=first+1;second<edge.order.length;second++){
          const swapped=edge.order.slice();
          [swapped[first],swapped[second]]=[swapped[second],swapped[first]];
          options.push(swapped);
        }
      }
      edge.order=options.map(items=>({items,cost:score(items)})).sort((left,right)=>left.cost-right.cost)[0].items;
    }
    for(const edge of graph.edges) {
      const saved=laneOrders[edge.key];
      if(saved)edge.order=overlayOrder(edge.order,canonical(edge,saved));
    }
    centerRuns(graph.edges);
  }
  function unit(start,end) {
    const length=geometry.distance(start,end)||1;
    return {x:(end.x-start.x)/length,y:(end.y-start.y)/length};
  }
  const shift=(point,vector,along,side=0)=>({x:point.x+along*vector.x-side*vector.y,y:point.y+along*vector.y+side*vector.x});
  function segment(start,end,offset) {
    const vector=unit(start,end);
    return {start,end,offset,vector,first:shift(start,vector,0,offset),last:shift(end,vector,0,offset)};
  }
  function stationCenter(node,edges) {
    const normals=[];
    for(const edge of edges) {
      if(edge.start!==node&&edge.end!==node)continue;
      const vector=edge.start===node?unit(node,edge.points[1]):unit(edge.points.at(-2),node);
      const served=edge.order.map((id,index)=>node.calls.has(id)?index:-1).filter(index=>index>=0);
      if(!served.length)continue;
      const offset=(edge.bias+(served[0]+served.at(-1)-edge.order.length+1)/2)*pitch;
      normals.push({x:-vector.y,y:vector.x,offset});
    }
    let dx=0,dy=0;
    for(let pass=0;pass<3;pass++) {
      let adjustX=0,adjustY=0;
      for(const normal of normals) {
        const delta=normal.offset-normal.x*dx-normal.y*dy;
        adjustX+=normal.x*delta;
        adjustY+=normal.y*delta;
      }
      dx+=adjustX/(normals.length||1);
      dy+=adjustY/(normals.length||1);
    }
    return {...node,x:round(node.x+dx),y:round(node.y+dy)};
  }
  function alignSingleStop(station,segments) {
    if(station.calls.size!==1)return;
    // Ignore short station connectors. Keep the symbol on the visible runs
    // when a manual bend has been snapped a few pixels away from the anchor.
    const axes=new Map();
    for(const {line,start,end,manual,spans} of segments) {
      if(!manual||!station.calls.has(line)||geometry.distance(start,end)<=pitch)continue;
      if(!spans.some(s=>s.start.id===station.id||s.end.id===station.id))continue;
      if(geometry.gap(station,start,end)>pitch*.75)continue;
      const axis=start.x===end.x?'x':start.y===end.y?'y':null;
      if(!axis)continue;
      if(!axes.has(axis)||Math.abs(start[axis]-station[axis])<Math.abs(axes.get(axis)-station[axis]))axes.set(axis,start[axis]);
    }
    for(const [axis,value] of axes)station[axis]=round(value);
  }
  function junctionArc({a,v,b}) {
    const incoming=unit(a,v),outgoing=unit(v,b);
    const cross=incoming.x*outgoing.y-incoming.y*outgoing.x;
    const dot=incoming.x*outgoing.x+incoming.y*outgoing.y;
    // Keep each tangent inside its half of the adjoining run. This also
    // leaves clearance for nearby station symbols and neighboring turns.
    const reach=Math.min(width*2.25,geometry.distance(a,v)*0.44,geometry.distance(v,b)*0.44);
    const radius=round(reach*(1+dot)/Math.abs(cross));
    if(!radius)return '';
    return 'M'+xy(shift(v,incoming,-reach))+' A'+radius+' '+radius+' 0 0 '+(cross>0?1:0)+' '+xy(shift(v,outgoing,reach));
  }
  function stroke(parts,closed) {
    if(!parts.length)return '';
    const coords=[parts[0].first];
    for(let index=0;index<parts.length-(closed?0:1);index++) {
      const before=parts[index],after=parts[(index+1)%parts.length];
      const left=before.vector,right=after.vector;
      const det=left.x*right.y-left.y*right.x;
      if(Math.abs(det)<0.001) {
        const gapX=after.first.x-before.last.x,gapY=after.first.y-before.last.y;
        const lateral=Math.abs(left.x*gapY-left.y*gapX);
        const reverse=left.x*right.x+left.y*right.y<0;
        if(lateral>0.01) {
          const taper=part=>Math.min(22,geometry.distance(part.first,part.last)*0.42);
          coords.push(shift(before.last,left,-taper(before)),shift(after.first,right,taper(after)));
        }else if(reverse&&Math.min(geometry.distance(before.first,before.last),geometry.distance(after.first,after.last))>pitch) {
          coords.push(before.last);
        }
      }else{
        const delta=((after.first.x-before.last.x)*right.y-(after.first.y-before.last.y)*right.x)/det;
        const corner=shift(before.last,left,Math.abs(det)>0.999?delta:Math.max(-36,Math.min(36,delta)));
        if(before.end.station||before.end.name||after.start.name||after.end.name&&geometry.distance(after.first,after.last)<pitch||
          before.start.name&&geometry.distance(before.first,before.last)<pitch)corner.station=true;
        if(before.end.soft)corner.soft=true;
        if(geometry.distance(coords.at(-1),corner)>0.01)coords.push(corner);
      }
    }
    if(closed)coords[0]=coords.at(-1);
    else coords.push(parts.at(-1).last);
    if(closed)coords.push(coords[1]);
    let path='';
    for(let index=1;index<coords.length-1;index++) {
      const mid=coords[index],prev=coords[index-1],next=coords[index+1];
      const radius=Math.min(mid.soft?76:mid.station?11:28,geometry.distance(prev,mid)*0.42,geometry.distance(mid,next)*0.42);
      const entry=shift(mid,unit(mid,prev),radius),exit=shift(mid,unit(mid,next),radius);
      if(!path)path='M'+xy(closed?entry:coords[0]);
      path+=' L'+xy(entry)+' Q'+xy(mid)+' '+xy(exit);
    }
    return closed?path+' Z':(path||'M'+xy(coords[0]))+' L'+xy(coords.at(-1));
  }
  function placeLabels(nodes,segments,prior,offsets,derived) {
    const boxes=[];
    const overlaps=(left,right,pad)=>Math.abs(left.x-right.x)<(left.w+right.w)/2+pad&&Math.abs(left.y-right.y)<(left.h+right.h)/2+pad;
    for (const node of nodes) {
      function obstruction(box){
        let cost=0;
        const {w,h}=box;
        const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dy])=>({x:box.x+dx*w/2,y:box.y+dy*h/2}));
        for(const other of nodes) if(other!==node&&overlaps(box,{x:other.x,y:other.y,w:other.radius*2,h:other.radius*2},5))cost+=5000;
        for(const part of segments) {
          const {start,end,buffer}=part;
          if(Math.min(start.x,end.x)>box.x+w/2+buffer||Math.max(start.x,end.x)<box.x-w/2-buffer||
             Math.min(start.y,end.y)>box.y+h/2+buffer||Math.max(start.y,end.y)<box.y-h/2-buffer)continue;
          if(corners.some((point,index)=>geometry.gap(point,start,end)<buffer||geometry.intersects(start,end,point,corners[(index+1)%4]))||
             overlaps(box,{...start,w:0,h:0},buffer)||overlaps(box,{...end,w:0,h:0},buffer))cost+=600;
        }
        return cost;
      }
      const bold=node.calls.size>1;
      const saved=prior?.labels.get(node.id);
      const fixed=offsets[node.id];
      const options=[];
      const fixedFormat=!node.pair&&['split','compactSplit'].includes(fixed?.format)?'flat':fixed?.format;
      const formats=fixedFormat?[fixedFormat]:node.pair?['flat','split','compactSplit']:['flat','vertical'];
      if(!fixed?.format&&!node.pair&&node.name.length>=5)formats.push('compact');
      for(const format of formats) {
        const vertical=format==='vertical',split=format==='split'||format==='compactSplit';
        const compact=format.startsWith('compact'),size=compact?24:bold?29:26;
        const rows=split?node.pair.map((item,index)=>item.name+(index?'':'/')):[node.name];
        const length=Math.max(...rows.map(row=>row.length))*size, w=vertical?size:length,h=vertical?length:split?size*2.25:size;
        if(fixed?.format) {
          const box={x:node.x+fixed.x,y:node.y+fixed.y,w,h,size,vertical,rows,format};
          if(!derived||!obstruction(box)){
            options.push({...box,cost:0});
            continue;
          }
        }
        for(const margin of [10,28,50,77]) {
          const shifts=vertical?[[1,0],[-1,0]]:[[0,-1],[0,1]];
          const positions=[[1,0],[-1,0],[0,-1],[0,1],[1,-1],[-1,-1],[1,1],[-1,1]];
          if(margin<=28) for(const [side,row] of shifts) for(const fraction of [-0.35,-0.2,0.2,0.35])positions.push([side,row,fraction]);
          for(const [side,row,offset=0] of positions) {
            const pad=side&&row?0.72:1;
            const box={x:node.x+side*(w/2+node.radius*pad+margin),y:node.y+row*(h/2+node.radius*pad+margin),w,h,size,vertical,rows};
            if(vertical)box.y+=offset*h;
            else box.x+=offset*w;
            let cost=margin+(vertical?24:0)+(split?18:0)+(compact?70:0)+(side&&row?4:0)+Math.abs(offset)*26;
            if(derived&&fixedFormat)cost+=Math.min(180,Math.hypot(box.x-node.x-fixed.x,box.y-node.y-fixed.y)*2);
            else if(saved) {
              const shift=Math.hypot(box.x-node.x-saved.dx,box.y-node.y-saved.dy);
              cost+=Math.min(90,shift*1.2)+(saved.vertical!==vertical?90:0)+(saved.lines!==rows.length?80:0);
            }
            cost+=obstruction(box);
            options.push({...box,format,cost,margin});
          }
        }
      }
      options.sort((left,right)=>left.cost-right.cost);
      boxes.push({node,options,free:options.filter(option=>option.cost<600).length});
    }
    boxes.sort((left,right)=>left.free-right.free);
    for(let pass=0;pass<3;pass++) for(const item of boxes) {
      let best=Infinity;
      for(const box of item.options) {
        if(box.cost>=best)break;
        const score=box.cost+boxes.reduce((sum,other)=>sum+(other!==item&&other.box&&overlaps(box,other.box,9)?3000:0),0);
        if(score<best){best=score;item.box=box;item.score=score;}
      }
    }
    return boxes;
  }
  function badges(graph,segments,boxes,color,prior,placement,arrowPoints) {
    const occupied=boxes.map(item=>item.box);
    const result=[];
    for(const line of graph.lines) {
      const name=line.name.replace(/(\d)路$/,'$1');
      const saved=prior?.badges.get(line.id);
      const width=Math.max(54,[...name].reduce((total,char)=>total+(/^[a-z0-9]$/i.test(char)?17:24),22));
      const options=[];
      for(const part of segments.filter(part=>part.line?part.line===line.id:part.edge.lanes.has(line.id))) {
        const length=geometry.distance(part.start,part.end);
        if(length<95)continue;
        const vector=unit(part.start,part.end);
        for(const fraction of [0.5,0.33,0.67]) {
          const center=shift(part.start,vector,length*fraction);
          for(const side of [0,-1,1]) {
            if(!side&&!part.manual&&part.edge.order.length>1)continue;
            const point=shift(center,vector,0,side*(part.buffer+26+Math.abs(vector.y)*width/2));
            const radius=width/2+12;
            if(graph.nodes.some(node=>geometry.distance(node,point)<radius+(node.radius||12)))continue;
            if(occupied.some(box=>Math.abs(box.x-point.x)<(box.w+width)/2+12&&Math.abs(box.y-point.y)<box.h/2+32))continue;
            if(segments.some(other=>other!==part&&geometry.gap(point,other.start,other.end)<radius+other.buffer))continue;
            const movement=saved?Math.min(1100,geometry.distance(saved,point)*1.8):0;
            const coversArrow=arrowPoints.some(p=>Math.abs(p.x-point.x)<width/2+9&&Math.abs(p.y-point.y)<29);
            options.push({point,score:(side?0:600)+Math.min(length,450)-Math.abs(fraction-0.5)*120-part.edge.order.length*40-movement-(coversArrow?2000:0)});
          }
        }
      }
      const pick=options.sort((left,right)=>right.score-left.score)[0];
      if(!pick)continue;
      placement.badges.set(line.id,pick.point);
      occupied.push({...pick.point,w:width,h:40});
      result.push('<g data-line="'+line.id+'" transform="translate('+xy(pick.point)+')"><rect x="'+(-width/2)+'" y="-20" rx="10" width="'+width+'" height="40" fill="'+color(line.id)+'" stroke="white" stroke-width="4"/><text font-family="'+fontFamily+'" fill="white" font-size="24" font-weight="500" text-anchor="middle" dominant-baseline="central">'+escape(name)+'</text></g>');
    }
    return result;
  }
  function render(graph,{coverage=false,offsets={},clip=null,laneOrders={},shapes={},interactive=false,preview=false,reference=null}={}) {
    const excess=stops.overflow(graph);
    if(!coverage&&excess.length)throw Error('彩色图每站最多 '+stops.limit+' 条线路，超限站点为 '+excess.join('、'));
    const modified=Object.keys(shapes).length||(!coverage&&Object.keys(laneOrders).length);
    const prior=modified&&!preview?(reference||render(graph,{coverage,interactive:true}).placement):null;
    const colorsById=palette(graph.lines), color=id=>coverage?'#275773':colorsById.get(id);
    order(graph,coverage?{}:laneOrders);
    const segments=[],tracks=[],arrows=[],arrowPoints=[],symbols=[],labels=[],hits=[];
    const stations=graph.nodes.filter(node=>node.name).map(node=>coverage?{...node}:stationCenter(node,graph.edges));
    const routes=editor.sections(graph,stations);
    const byStation=new Map(graph.nodes.filter(s=>s.name).map(s=>[s.id,s]));
    const lanes=new Map();
    for(const edge of graph.edges) {
      const byLine=new Map();
      lanes.set(edge,byLine);
      for(const [rank,line] of edge.order.entries()) {
        const offset=coverage?0:(rank-(edge.order.length-1)/2+edge.bias)*pitch;
        const pieces=edge.points.slice(1).map((end,index)=>segment(edge.points[index],end,offset));
        byLine.set(line,{edge,line,pieces,spans:new Set(),directions:new Set()});
      }
    }
    // Measure the hand-drawn exits before adjusting either end of a span.
    // A short connector inside the station does not establish a new exit.
    const turns=new Map();
    for(const runs of routes.values())for(const {span,steps,forward} of runs) {
      if(!shapes[span.key]||turns.has(span))continue;
      const points=editor.shape(span,shapes[span.key],byStation);
      const changed=new Set();
      turns.set(span,changed);
      function check(station,next,{edge}) {
        if(!next||geometry.distance(station,next)<2*pitch)return;
        const old=edge.start.id===station.id?unit(edge.start,edge.points[1]):unit(edge.end,edge.points.at(-2));
        const now=unit(station,next);
        if(Math.abs(old.x*now.x+old.y*now.y)<0.001)changed.add(station.id);
      }
      check(span.start,points[1],forward?steps[0]:steps.at(-1));
      check(span.end,points.at(-2),forward?steps.at(-1):steps[0]);
    }
    function anchor(station,span,neighbor,last) {
      const step=last?neighbor?.steps.at(-1):neighbor?.steps[0];
      if(!step)return station;
      // When both arms have turned, their former shared lanes no longer
      // describe this corner. Space the visible arms from the station center.
      if(turns.get(span)?.has(station.id)&&turns.get(neighbor.span)?.has(station.id))return station;
      const {edge}=step;
      const lane=lanes.get(edge).get(span.line);
      const near=edge.from===station.id?lane.pieces[0]:lane.pieces.at(-1);
      const point=edge.from===station.id?near.first:near.last;
      if(!near.vector.y)return {...station,y:point.y};
      if(!near.vector.x)return {...station,x:point.x};
      return station;
    }
    const anchored=new Set();
    for(const [path,runs] of routes) {
      const closed=path.nodes[0]===path.nodes.at(-1);
      for(const [index,{span,forward,steps}] of runs.entries()) {
        if(!anchored.has(span)) {
          const prev=runs[index-1]||(closed?runs.at(-1):null);
          const next=runs[index+1]||(closed?runs[0]:null);
          span.start=anchor(span.start,span,forward?prev:next,forward);
          span.end=anchor(span.end,span,forward?next:prev,!forward);
          anchored.add(span);
        }
        if(shapes[span.key])continue;
        for(const step of steps) {
          const lane=lanes.get(step.edge).get(path.line);
          lane.spans.add(span);
          lane.directions.add(step.forward);
        }
      }
    }
    const chains=new Map(),manual=new Map();
    for(const [path,runs] of routes) {
      const chain=[];
      for(const {span,steps,forward} of runs) {
        if(!shapes[span.key]) {
          for(const step of steps)chain.push({lane:lanes.get(step.edge).get(path.line),forward:step.forward,span,spanForward:forward});
          continue;
        }
        if(!manual.has(span.key)) {
          const points=editor.shape(span,shapes[span.key],byStation);
          if(!forward)points.reverse();
          const pieces=points.slice(1).map((end,index)=>segment(points[index],end,0));
          manual.set(span.key,{line:span.line,edge:steps[0].edge,pieces,spans:new Set([span]),directions:span.directions,manual:true,forward});
        }
        const lane=manual.get(span.key);
        chain.push({lane,forward:lane.forward===forward,span,spanForward:forward});
      }
      chains.set(path,chain);
    }
    if(coverage){
      const editable=excess.length>0;
      const merged=network.build(chains,stations,{editable,shapes:editable&&interactive&&!preview?shapes:null});
      for(const hit of merged.hits||[]){
        const region=hit.interval;
        region.path??=stroke(region.points.slice(1).map((p,i)=>segment(region.points[i],p,0)),false);
        hits.push(hit);
      }
      for(const part of merged.segments)segments.push(part);
      const drawing=merged.paths.map(points=>{
        const closed=points[0]===points.at(-1)&&points[0].edges.length===2;
        if(closed&&geometry.gap(points[0],points.at(-2),points[1])<0.01){
          points.shift();points[points.length-1]=points[0];
        }
        return stroke(points.slice(1).map((end,i)=>segment(points[i],end,0)),closed);
      });
      for(const turn of merged.turns)drawing.push(junctionArc(turn));
      tracks.push('<path stroke="#275773" d="'+drawing.join(' ')+'"/>');
    }else{
      spacing.separate(chains,pitch,laneOrders,geometry.scale/4);
      function record(lane,ranks,individual) {
        const spans=[...lane.spans];
        for(const [index,part] of lane.pieces.entries()) {
          const hit={edge:part.bundle||lane.edge,line:lane.line,start:part.first,end:part.last,spans,manual:lane.manual,
            segment:lane.forward===false?lane.pieces.length-1-index:index,
            ranks:part.bundle?part.bundle.order.flatMap((id,index)=>id?[index]:[]):ranks,sign:part.sign};
          if(interactive)hits.push(hit);
          if(individual)segments.push({...hit,buffer:13});
        }
      }
      for(const [edge,byLine] of lanes) {
        const ranks=edge.order.flatMap((id,index)=>byLine.get(id).spans.size?[index]:[]);
        const partial=ranks.length!==edge.order.length||[...byLine.values()].some(lane=>lane.pieces.some(piece=>piece.bundle));
        for(const lane of byLine.values())if(lane.spans.size)record(lane,ranks,partial);
        if(!partial)for(let index=1;index<edge.points.length;index++) {
          const part=segment(edge.points[index-1],edge.points[index],edge.bias*pitch);
          segments.push({edge,start:part.first,end:part.last,buffer:13+pitch*(edge.order.length-1)/2});
        }
      }
      for(const lane of manual.values())record(lane,[],true);
      for(const line of graph.lines) {
        const paths=new Set(),directed=new Map(),route=[];
        for(const path of graph.paths.filter(path=>path.line===line.id)) {
          const parts=[];
          for(const {lane,forward} of chains.get(path)) {
            const pieces=forward?lane.pieces:lane.pieces.slice().reverse().map(part=>segment(part.end,part.start,-part.offset));
            parts.push(...pieces);
            if(lane.directions.size===1)directed.set(lane,pieces);
          }
          route.push(...parts);
          paths.add(stroke(parts,path.nodes[0]===path.nodes.at(-1)));
        }
        for(const pieces of directed.values()) {
          const part=spacing.oneWay(pieces,route);
          if(!part||part.length<=80)continue;
          const at=shift(part.first,part.vector,part.mid);
          arrowPoints.push(at);
          arrows.push('<path data-line="'+line.id+'" transform="translate('+xy(at)+') rotate('+Math.atan2(part.vector.y,part.vector.x)*180/Math.PI+')" d="M-6 -6 L2 0 L-6 6" stroke="white" fill="none" stroke-width="4"/>');
        }
        const linePath=' data-line="'+line.id+'" d="'+[...paths].join(' ')+'"';
        tracks.push('<path stroke="white" stroke-width="18"'+linePath+'/>'+'<path stroke="'+color(line.id)+'"'+linePath+'/>');
      }
    }
    if(preview)return {tracks:tracks.join(''),arrows:arrows.join('')};
    for(const station of stations) {
      if(modified&&!coverage)alignSingleStop(station,segments);
      const served=[...station.calls.keys()],transfer=served.length>1&&!coverage;
      const radius=transfer?Math.max(18,10+(served.length-1)*pitch/2):11;
      station.radius=station.calls.size>1?Math.max(18,10+(station.calls.size-1)*pitch/2):11;
      const border=transfer?ink:color(served[0]);
      const outline='<circle cx="'+station.x+'" cy="'+station.y+'" r="'+radius+'" fill="white" stroke="'+border+'" stroke-width="'+(transfer?5:6)+'"/>';
      const swatches=coverage?'':served.map((id,index)=>{
        const xpos=station.x+(index-(served.length-1)/2)*13;
        const calls=station.calls.get(id);
        const directions=graph.paths.filter(path=>path.line===id);
        if(calls.size===1&&directions.length>1) {
          const path=directions.find(path=>calls.has(path.dir));
          const step=path.steps[path.nodes.indexOf(station.id)];
          if(step){
            const target=step.forward?step.edge.points[1]:step.edge.points.at(-2);
            const angle=Math.atan2(target.y-station.y,target.x-station.x)*180/Math.PI;
            return '<path d="M-5 -6 L7 0 L-5 6 Z" transform="translate('+xpos+' '+station.y+') rotate('+angle+')" fill="'+color(id)+'"/>';
          }
        }
        return transfer?'<circle cx="'+xpos+'" cy="'+station.y+'" r="5.5" fill="'+color(id)+'"/>':'';
      }).join('');
      const hint=station.pair?'<title>'+station.pair.map(item=>{
        const names=graph.paths.filter(path=>item.dirs.includes(path.dir)).map(path=>{
          const line=graph.lines.find(line=>line.id===path.line);
          return escape(line.name+(path.label||path.dir));
        });
        return names.join('、')+' · '+escape(item.name);
      }).join(' / ')+'</title>':'';
      symbols.push('<g data-station="'+station.id+'" data-lines="'+served.join(' ')+'">'+hint+outline+swatches+'</g>');
    }
    const boxes=placeLabels(stations,segments,prior,offsets,coverage&&!excess.length);
    const labelPositions=new Map();
    const placement={labels:new Map(),badges:new Map()};
    for(const {node,box} of boxes) {
      placement.labels.set(node.id,{dx:box.x-node.x,dy:box.y-node.y,vertical:box.vertical,lines:box.rows.length});
      const offset=offsets[node.id];
      if(offset&&!offset.format){box.x+=offset.x;box.y+=offset.y;}
      if(interactive)labelPositions.set(node.id,{x:box.x-node.x,y:box.y-node.y,format:box.format});
      if(clip&&(box.x-box.w/2<clip[0]+5||box.y-box.h/2<clip[1]+5||box.x+box.w/2>clip[0]+clip[2]-5||box.y+box.h/2>clip[1]+clip[3]-5))continue;
      const {x,y,size,vertical,rows}=box;
      const parts=vertical?[...node.name]:rows;
      const text=parts.length===1?escape(node.name):parts.map((part,index)=>'<tspan x="0" y="'+((index-(parts.length-1)/2)*size*(vertical?1:1.25))+'">'+escape(part)+'</tspan>').join('');
      labels.push('<text data-label="'+node.id+'" data-lines="'+[...node.calls.keys()].join(' ')+'" transform="translate('+xy({x,y})+')" font-size="'+size+'" font-weight="500">'+text+'</text>');
    }
    const marks=coverage||clip?[]:badges(graph,segments,boxes,color,prior,placement,arrowPoints);
    // Hidden junctions left behind by manual rerouting do not need margins.
    const bounds=stations.map(point=>({x:point.x,y:point.y,w:120,h:120})).concat(boxes.map(item=>item.box));
    for(const part of segments)for(const point of [part.start,part.end])bounds.push({...point,w:120,h:120});
    const minX=Math.floor(Math.min(...bounds.map(box=>box.x-box.w/2)))-60,minY=Math.floor(Math.min(...bounds.map(box=>box.y-box.h/2)))-60;
    const wide=Math.ceil(Math.max(...bounds.map(box=>box.x+box.w/2)))-minX+60,high=Math.ceil(Math.max(...bounds.map(box=>box.y+box.h/2)))-minY+60;
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+wide+'" height="'+high+'" viewBox="'+[minX,minY,wide,high].join(' ')+'">'+
      '<rect x="'+minX+'" y="'+minY+'" width="'+wide+'" height="'+high+'" fill="white"/>'+
      '<g fill="none" stroke-width="'+width+'" stroke-linejoin="round" stroke-linecap="round">'+tracks.join('')+'</g>'+arrows.join('')+symbols.join('')+
      '<g text-anchor="middle" dominant-baseline="central" font-family="'+fontFamily+'" fill="'+ink+'" stroke="white" stroke-width="6" stroke-linejoin="round" paint-order="stroke">'+labels.join('')+'</g>'+marks.join('')+'</svg>';
    const result={svg,wide,high,badgeCount:marks.length,conflicts:boxes.filter(item=>item.score>=600).map(item=>item.node.name)};
    if(interactive&&coverage)result.coverageSegments=segments.map(({start,end,lines})=>({
      start:{x:start.x,y:start.y},end:{x:end.x,y:end.y},lines:[...lines]
    }));
    if(interactive)Object.assign(result,{hits,centers:new Map(stations.map(node=>[node.id,node])),labelPositions,placement:prior||placement});
    return result;
  }
  return {render,fontFamily,palette,sharedRun,swapLanes,moveLane,pitch};
})();
if(typeof module==='object')module.exports=SchematicSvg;
