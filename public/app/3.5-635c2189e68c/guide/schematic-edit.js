/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const SchematicEdit=(()=>{
  const geometry=typeof module==='object'?require('./schematic'):Schematic;

  function sections(graph,stations) {
    const stops=new Map(stations.map(station=>[station.id,station]));
    const unique=new Map(),paths=new Map();
    for(const path of graph.paths) {
      const runs=[];
      let first=0;
      for(let last=1;last<path.nodes.length;last++) {
        const stop=stops.get(path.nodes[last]);
        if(!stop?.split&&!stop?.calls.get(path.line)?.has(path.dir))continue;
        const ids=path.nodes.slice(first,last+1);
        const forward=ids[0]<ids.at(-1);
        if(!forward)ids.reverse();
        const key=JSON.stringify([path.line,...ids]);
        if(!unique.has(key)) {
          const start=stops.get(ids[0]),end=stops.get(ids.at(-1));
          unique.set(key,{key,line:path.line,start,end,directions:new Set()});
        }
        const span=unique.get(key);
        span.directions.add(forward);
        runs.push({span,forward,steps:path.steps.slice(first,last)});
        first=last;
      }
      paths.set(path,runs);
    }
    return paths;
  }

  function simplify(points,trimReturns=false) {
    const clean=[];
    for(const point of points) {
      while(clean.length>1) {
        const a=clean.at(-2),b=clean.at(-1);
        if(geometry.gap(b,a,point)<0.01||
          trimReturns&&(geometry.gap(point,a,b)<0.01||geometry.gap(a,b,point)<0.01))clean.pop();
        else break;
      }
      if(!clean.length||geometry.distance(clean.at(-1),point)>=0.01)clean.push(point);
    }
    return clean;
  }

  const cross=axis=>axis==='x'?'y':'x';
  const snap=value=>Math.round(value/(geometry.scale/4))*(geometry.scale/4);
  const levelAxis=(style,index)=>index%2?cross(style.axis):style.axis;

  // Each level is a draggable straight run, measured perpendicular to the run.
  function elbows(start,end,style) {
    const turns=[];
    let previous=start;
    for(const [index,value] of style.levels.entries()) {
      const axis=levelAxis(style,index),along=cross(axis);
      previous={[axis]:value,[along]:previous[along]};
      turns.push(previous);
    }
    const axis=levelAxis(style,style.levels.length-1),along=cross(axis);
    turns.push({[axis]:previous[axis],[along]:end[along]});
    return turns;
  }

  // Moving a side of a U keeps its crossbar. Add a short approach
  // at the fixed stop and keep the other sides independently movable.
  function shiftArm(points,point,hit) {
    const axis=Math.abs(hit.start.x-hit.end.x)>Math.abs(hit.start.y-hit.end.y)?'y':'x';
    const segment=Math.min(hit.segment??0,points.length-2);
    const first=Math.min(1,segment),last=Math.max(points.length-3,segment);
    const levels=[];
    for(let i=first;i<=last;i++) {
      const coord=(i-segment)%2?cross(axis):axis;
      levels.push(i===segment?snap(point[axis]):points[i][coord]);
    }
    return {kind:'orthogonal',axis:(segment-first)%2?cross(axis):axis,levels};
  }

  function orthogonal(span,point,fold,previous,hit) {
    const {start,end}=span;
    const count=fold?3:1;
    if(previous?.kind==='orthogonal'&&(previous.levels.length===3)===fold) {
      if(!fold)return shiftArm(shape(span,previous),point,hit);
      const index=Math.max(0,Math.min(count-1,hit.segment-1));
      const axis=levelAxis(previous,index);
      const levels=previous.levels.slice();
      levels[index]=snap(point[axis]);
      return {...previous,levels};
    }
    if(!fold) {
      const options=['x','y'].map(axis=>({kind:'orthogonal',axis,levels:[snap(point[axis])]}));
      const cost=style=>{
        const [a,b]=elbows(start,end,style);
        return geometry.gap(point,a,b)+0.04*(geometry.distance(start,a)+geometry.distance(b,end));
      };
      return cost(options[0])<cost(options[1])?options[0]:options[1];
    }
    // The pointer sets the middle bar. Rotate for endpoints on the same row.
    const axis=Math.abs(end.y-start.y)<geometry.scale/2?'y':'x',along=cross(axis);
    const sign=Math.sign(end[along]-start[along])||1;
    const extent=geometry.scale;
    const wide=Math.abs(end[axis]-start[axis])>=extent;
    const side=Math.sign(point[axis]-start[axis])||sign;
    const first=wide?end[axis]:start[axis]+side*extent;
    const last=wide?start[axis]:end[axis]-side*extent;
    const middle=Math.abs(point[along]-start[along])<extent/4||Math.abs(point[along]-end[along])<extent/4
      ?(start[along]+end[along])/2:snap(point[along]);
    return {kind:'orthogonal',axis,levels:[first,middle,last]};
  }

  function shape(span,style,stations) {
    const {start,end}=span;
    // A stop-to-stop run can cross several independently edited forks.
    // Keep the joins internal and resolve pass-through stops at draw time.
    if(style.kind==='sections') {
      // Resolve the path on the same grid used to edit it. A coloured
      // platform offset would make a retraced straight look like a hairpin.
      const points=[stations?.get(start.id)||start];
      const target=stations?.get(end.id)||end;
      for(const part of style.parts) {
        const next=part.end?(stations?.get(part.end.station)||part.end):target;
        points.push(...shape({start:points.at(-1),end:next},part.style).slice(1));
      }
      // Neighbouring edits can now meet before the old fork. Remove the
      // retraced approach even if this layout is reopened in colour.
      const clean=simplify(points,true);
      clean[0]=start;
      clean[clean.length-1]=end;
      return clean;
    }
    const dx=end.x-start.x,dy=end.y-start.y;
    const diagonal=Math.min(Math.abs(dx),Math.abs(dy));
    const stepX=Math.sign(dx)*diagonal,stepY=Math.sign(dy)*diagonal;
    let turns;
    switch(style.kind) {
      case 'via':turns=style.points;break;
      case 'orthogonal':turns=elbows(start,end,style);break;
      case 'across':turns=[{x:end.x,y:start.y}];break;
      case 'down':turns=[{x:start.x,y:end.y}];break;
      case 'early':turns=[{x:start.x+stepX,y:start.y+stepY}];break;
      case 'late':turns=[{x:end.x-stepX,y:end.y-stepY}];break;
      default:{
        const axis=style.kind,along=axis==='x'?'y':'x';
        const target=style.level;
        const sign=Math.sign(end[along]-start[along]);
        const left=Math.abs(target-start[axis]),right=Math.abs(target-end[axis]);
        const slant=left+right<=Math.abs(end[along]-start[along]);
        turns=[{[axis]:target,[along]:start[along]+(slant?left*sign:0)},
          {[axis]:target,[along]:end[along]-(slant?right*sign:0)}];
      }
    }
    return simplify([start,...turns,end]);
  }

  function choose(span,point,hit) {
    const {start,end}=span;
    // At a new fork one side of a flat bend may become a shorter interval.
    // Keep the straight under the pointer during small corrections instead
    // of letting the cost of an extra bend flip the entire diagonal.
    if(hit.interval?.points.length>2)for(const axis of ['x','y']) {
      if(hit.start[axis]!==hit.end[axis]||Math.abs(point[axis]-hit.start[axis])>geometry.scale)continue;
      const style={kind:axis,level:snap(point[axis])},path=shape(span,style);
      if(path.some((p,i)=>i&&p[axis]===style.level&&path[i-1][axis]===style.level&&
        geometry.gap(point,path[i-1],p)<=geometry.scale/4))return {style,cost:0};
    }
    const reach=Math.min(geometry.scale,Math.abs(end.x-start.x)*0.46,Math.abs(end.y-start.y)*0.46);
    if(reach>0)for(const kind of ['across','down']) {
      const [corner]=shape(span,{kind}).slice(1,-1);
      if(corner&&Math.abs(corner.x-point.x)<=reach&&Math.abs(corner.y-point.y)<=reach)return {style:{kind},cost:0};
    }
    const styles=['early','late','across','down'].map(kind=>({kind}));
    for(const axis of ['x','y'])styles.push({kind:axis,level:snap(point[axis])});
    let best=null;
    for(const style of styles) {
      const path=shape(span,style);
      if(path.length<2)continue;
      let gap=Infinity,length=0;
      for(let index=1;index<path.length;index++) {
        gap=Math.min(gap,geometry.gap(point,path[index-1],path[index]));
        length+=geometry.distance(path[index-1],path[index]);
      }
      const rightAngle=style.kind==='across'||style.kind==='down';
      const aligned=Math.min(Math.abs(start.x-end.x),Math.abs(start.y-end.y))<1;
      const cost=gap+Math.max(0,path.length-3)*(aligned?6:32)+(rightAngle?5:0)+
        (length-geometry.distance(start,end))*0.045;
      if(!best||cost<best.cost)best={style,cost};
    }
    return best;
  }

  function change(shapes,span,style) {
    const result={...shapes};
    if(style)result[span.key]=style;
    else delete result[span.key];
    return result;
  }

  function hitTest(hits,point,radius,preferred,focus) {
    let nearest=null,best=Infinity;
    for(const hit of hits) {
      if(focus&&hit.line!==focus)continue;
      const distance=geometry.gap(point,hit.start,hit.end);
      if(distance>radius)continue;
      const score=distance-(hit.line===preferred?radius:0);
      if(score<best){best=score;nearest=hit;}
    }
    return nearest;
  }

  function bend(style) {
    if(style?.kind!=='orthogonal')return 'auto';
    return style.levels.length===3?'fold':'square';
  }
  function bendAt(hit,shapes) {
    return bend(hit.coverage?hit.previous:shapes[hit.spans[0].key]);
  }
  function reshape(span,point,mode,previous,hit) {
    const kind=mode||bend(previous);
    // Free routing also draws a square U when the offsets are too long
    // for diagonals. Grabbing its sides should feel identical.
    if(!mode&&kind==='auto'&&(hit.segment===0||hit.segment===2)) {
      const points=hit.interval?.points||(previous&&shape(span,previous));
      if(points?.length===4&&points.every((p,i)=>!i||p.x===points[i-1].x||p.y===points[i-1].y))
        return {style:shiftArm(points,point,hit),cost:0};
    }
    if(kind==='auto')return choose(span,point,hit);
    return {style:orthogonal(span,point,kind==='fold',previous,hit),cost:0};
  }
  function drag(hit,point,origin,scale,pitch,mode=null,shapes={}) {
    const dx=point.x-origin.x,dy=point.y-origin.y;
    if(!mode&&Math.hypot(dx,dy)*scale<3)return null;
    const {edge,line,start,end}=hit;
    if(!mode&&(!hit.manual||edge.bundle)&&hit.ranks.length>1) {
      const length=geometry.distance(start,end)||1;
      const across=(dy*(end.x-start.x)-dx*(end.y-start.y))*(hit.sign||1)/length;
      const from=edge.order.indexOf(line);
      const to=hit.ranks.reduce((best,rank)=>Math.abs(across-(rank-from)*pitch)<Math.abs(across-(best-from)*pitch)?rank:best,from);
      if(Math.abs(across-(to-from)*pitch)<=Math.max(pitch*0.82,7/scale)) {
        if(to===from)return null;
        return {kind:'order',from,to};
      }
    }
    let best;
    for(const span of hit.spans) {
      const candidate=reshape(span,point,mode,shapes[span.key],hit);
      if(!candidate)continue;
      if(candidate.style.kind==='orthogonal')return {kind:'shape',span,style:candidate.style};
      if(!best||candidate.cost<best.cost)best={...candidate,span};
    }
    return best?{kind:'shape',span:best.span,style:best.style}:null;
  }
  function translate(style,delta) {
    const shift=p=>({...p,x:p.x+delta.x,y:p.y+delta.y});
    if(style.kind==='sections')return {...style,parts:style.parts.map(({end,style})=>({
      end:end&&shift(end),style:translate(style,delta)
    }))};
    if(style.kind==='via')return {...style,points:style.points.map(shift)};
    if(style.kind==='orthogonal') {
      return {...style,levels:style.levels.map((value,i)=>value+delta[levelAxis(style,i)])};
    }
    if(style.kind==='x'||style.kind==='y')return {...style,level:style.level+delta[style.kind]};
    return style;
  }
  return {sections,shape,change,hitTest,drag,translate,bend,bendAt,reshape,simplify};
})();
if(typeof module==='object')module.exports=SchematicEdit;
