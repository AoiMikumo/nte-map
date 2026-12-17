/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const SchematicSpacing=(()=>{
  function describe(part,lane) {
    let {x,y}=part.vector;
    if(x<0||(!x&&y<0)){x=-x;y=-y;}
    const along=point=>point.x*x+point.y*y;
    const side=point=>point.y*x-point.x*y;
    const start=along(part.first),end=along(part.last);
    return {part,lane,x,y,low:Math.min(start,end),high:Math.max(start,end),level:side(part.first),side,links:[],pull:0};
  }

  function parallel(left,right,pitch) {
    const overlap=Math.min(left.high,right.high)-Math.max(left.low,right.low);
    // At a junction the untrimmed ends can project past each other by a lane on each side.
    const shortest=Math.min(left.high-left.low,right.high-right.low);
    if(overlap<pitch/2)return false;
    if(overlap>pitch*2||overlap>=shortest/2)return true;
    return ![left,right].some(({part})=>part.start?.name||part.end?.name);
  }

  // A bend snaps to the editing grid, which is coarser than the lane gap.
  // Only close this extra gap when the two spans actually serve a common stop.
  function meetAtStop(left,right) {
    for(const a of left.lane.spans)for(const b of right.lane.spans) {
      if(a.start&&b.start&&(a.start.id===b.start.id||a.start.id===b.end.id||
        a.end.id===b.start.id||a.end.id===b.end.id))return true;
    }
    return false;
  }

  function slotsFor(lines,pitch,saved) {
    if(saved) {
      const ranks=new Map(saved.flatMap((slot,index)=>slot.split('/').map(id=>[id,index])));
      lines.sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity));
    }
    // Only actual neighbors impose an ordering constraint. A through line keeps
    // one offset, while a branch can use a vacant slot on either side of it.
    const neighbors=lines.map((line,i)=>lines.flatMap((other,j)=>
      i!==j&&line.parts.some(a=>other.parts.some(b=>parallel(a,b,pitch)))?[j]:[]));
    function depths(indices) {
      const result=[];
      for(const i of indices)result[i]=1+Math.max(-1,...neighbors[i].map(j=>result[j]??-1));
      return result;
    }
    const indices=[...lines.keys()];
    const first=depths(indices),last=depths(indices.reverse());
    const width=1+Math.max(...first);
    const slots=Array.from({length:width},()=>({lines:[]}));
    for(const [i,line] of lines.entries()) {
      const rank=Math.round((first[i]+width-1-last[i])/2);
      slots[rank].lines.push(line);
    }
    return slots;
  }

  function separate(routes,pitch,orders,snap=0) {
    const records=new Map();
    for(const chains of routes.values()) {
      const route=[];
      for(const {lane,forward} of chains) {
        const parts=forward?lane.pieces:lane.pieces.slice().reverse();
        for(const part of parts) {
          if(!records.has(part))records.set(part,describe(part,lane));
          route.push({record:records.get(part),first:forward?part.first:part.last,last:forward?part.last:part.first});
        }
      }
      for(const [index,{record}] of route.entries()) {
        for(const point of [route[index-1]?.first,route[index+1]?.last]) {
          if(!point)continue;
          record.pull+=Math.max(-1,Math.min(1,(record.side(point)-record.level)/60));
        }
      }
    }
    const items=[...records.values()].filter(item=>item.high-item.low>=pitch/2);
    for(const [index,left] of items.entries())for(let next=index+1;next<items.length;next++) {
      const right=items[next];
      if(Math.abs(left.x-right.x)+Math.abs(left.y-right.y)>0.001)continue;
      const distance=Math.abs(left.level-right.level);
      if(distance>pitch+snap+0.001)continue;
      const overlap=Math.min(left.high,right.high)-Math.max(left.low,right.low);
      const same=left.lane.line===right.lane.line;
      if(same?(overlap<-pitch||distance>0.1&&overlap<-1):overlap<pitch/2)continue;
      if(distance>pitch+0.001&&(same||!(left.lane.manual||right.lane.manual)||
        !parallel(left,right,pitch)||!meetAtStop(left,right)))continue;
      if(!same&&Math.abs(distance-pitch)>0.01)left.collision=right.collision=true;
      left.links.push(right);
      right.links.push(left);
    }
    const done=new Set();
    for(const item of items) {
      if(!item.collision||done.has(item))continue;
      const group=new Set([item]);
      const lines=new Map();
      for(const piece of group) {
        done.add(piece);
        for(const neighbor of piece.links)group.add(neighbor);
        const id=piece.lane.line;
        if(!lines.has(id))lines.set(id,{id,parts:[],weight:0,center:0,pull:0});
        const line=lines.get(id),weight=piece.high-piece.low;
        line.parts.push(piece);
        line.weight+=weight;
        line.center+=piece.level*weight;
        line.pull+=piece.pull;
      }
      const list=[...lines.values()];
      for(const line of list) {
        line.center/=line.weight;
        line.preference=line.center+pitch*0.65*Math.tanh(line.pull/3);
      }
      const keys=[...new Set([...group].flatMap(item=>[...item.lane.spans].map(span=>span.key)))].sort();
      const key='bundle:'+JSON.stringify(keys);
      list.sort((left,right)=>left.preference-right.preference||left.id.localeCompare(right.id));
      const slots=slotsFor(list,pitch,orders[key]);
      const slotId=slot=>slot.lines.map(item=>item.id).sort().join('/');
      const centers=list.map(line=>line.center).sort((left,right)=>left-right);
      const center=(centers[Math.floor(list.length/2)]+centers[Math.floor((list.length-1)/2)])/2;
      for(const [rank,slot] of slots.entries())for(const line of slot.lines) {
        const target=center+(rank-(slots.length-1)/2)*pitch;
        for(const piece of line.parts) {
          const {part,x,y}=piece;
          const delta=target-piece.level;
          for(const point of [part.first,part.last]) {
            point.x-=y*delta;
            point.y+=x*delta;
          }
          const sign=part.vector.x*x+part.vector.y*y>0?1:-1;
          part.offset+=sign*delta;
          const order=slots.map(other=>other===slot?line.id:other.lines.find(item=>
            item.parts.some(neighbor=>parallel(piece,neighbor,pitch)))?.id);
          part.bundle={key,order,slotKeys:slots.map(slotId),bundle:true};
          part.sign=sign;
        }
      }
    }
  }
  // Subtract only the intervals actually traversed in the opposite direction.
  // A shared section may end halfway through a hand-drawn straight.
  function oneWay(parts,route) {
    let best=null;
    for(const part of parts) {
      const {first,last,vector}=part;
      const length=Math.hypot(last.x-first.x,last.y-first.y);
      if(length<=(best?.length||0))continue;
      const along=p=>(p.x-first.x)*vector.x+(p.y-first.y)*vector.y;
      const side=p=>(p.y-first.y)*vector.x-(p.x-first.x)*vector.y;
      const cuts=[];
      for(const other of route) {
        if(vector.x*other.vector.x+vector.y*other.vector.y>-0.9999)continue;
        if(Math.abs(side(other.first))>0.1||Math.abs(side(other.last))>0.1)continue;
        const low=Math.max(0,along(other.last)),high=Math.min(length,along(other.first));
        if(low<high)cuts.push([low,high]);
      }
      cuts.sort((a,b)=>a[0]-b[0]);
      cuts.push([length,length]);
      let cursor=0;
      for(const [low,high] of cuts) {
        if(low-cursor>(best?.length||0))best={first,vector,length:low-cursor,mid:(cursor+low)/2};
        cursor=Math.max(cursor,high);
      }
    }
    return best;
  }
  return {separate,oneWay};
})();
if(typeof module==='object')module.exports=SchematicSpacing;
