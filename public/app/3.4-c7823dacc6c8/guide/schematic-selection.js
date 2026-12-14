/*!
 * 海塔地图（Haita Map）线路工坊 · 线网示意图算法使用许可 第 1 版
 * 允许商业和非商业使用、修改、移植及再分发。个人自用无需对外署名。
 * 公开提供使用本代码或其衍生版本的代码、软件、网站或服务时须显著注明
 * 「本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。」
 * 修改、重构、移植和打包须保留本声明，分发时附许可全文。
 * https://nte-map.pages.dev/SCHEMATIC-LICENSE.txt
 */
'use strict';

const SchematicSelection=(()=>{
  const geometry=typeof module==='object'?require('./schematic'):Schematic;
  const editor=typeof module==='object'?require('./schematic-edit'):SchematicEdit;
  const {scale}=geometry;

  function rectangle(a,b) {
    return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
  }
  function contains(box,p) {
    return p.x>=box.x&&p.x<=box.x+box.width&&p.y>=box.y&&p.y<=box.y+box.height;
  }
  function select(nodes,box,centers) {
    const ids=new Set();
    for(const node of nodes)if(contains(box,centers.get(node.id)||node))ids.add(node.id);
    return ids;
  }
  // Keep the original path on either side of the boundary and stretch one
  // parallel straight. If that would reverse it, let the router reconnect it.
  function shiftRoute(edge,ids,delta) {
    const from=ids.has(edge.from),to=ids.has(edge.to);
    let split=edge.points.length;
    if(from!==to) {
      let longest=0;
      for(let i=1;i<edge.points.length;i++) {
        const a=edge.points[i-1],b=edge.points[i];
        const dx=b.x-a.x,dy=b.y-a.y;
        if(Math.abs(dx*delta.y-dy*delta.x)>0.01)continue;
        const length=Math.hypot(dx,dy);
        if(!length)continue;
        const change=(to?1:-1)*(dx*delta.x+dy*delta.y)/length;
        if(length>longest&&length+change>=scale/2){longest=length;split=i;}
      }
      if(!longest)return null;
    }
    const points=edge.points.map((p,i)=>{
      const shift=i<split?from:to;
      return {x:(p.x+(shift?delta.x:0))/scale,y:(p.y+(shift?delta.y:0))/scale,soft:p.soft};
    });
    return {from:edge.from,points};
  }
  function move(graph,session,ids,delta) {
    if(!delta.x&&!delta.y)return null;
    const {nodes,edges}=graph;
    const positions={...session.positions},shapes={...session.shapes};
    const occupied=new Set(nodes.filter(n=>n.name&&!ids.has(n.id)).map(n=>n.x+','+n.y));
    for(const node of nodes)if(ids.has(node.id)) {
      const x=node.x+delta.x,y=node.y+delta.y;
      if(node.name&&occupied.has(x+','+y))return null;
      positions[node.id]={x:x/scale,y:y/scale};
    }
    for(const [key,style] of Object.entries(shapes)) {
      const path=JSON.parse(key);
      if(ids.has(path[1])&&ids.has(path.at(-1)))shapes[key]=editor.translate(style,delta);
    }
    const routes={...session.routes};
    for(const edge of edges) {
      const path=shiftRoute(edge,ids,delta);
      if(path)routes[edge.key]=path;
      else delete routes[edge.key];
    }
    return {positions,shapes,routes};
  }
  return {rectangle,contains,select,move};
})();
if(typeof module==='object')module.exports=SchematicSelection;
