'use strict';

// A portable drawing contains geometry and edits, not a browser session.
const MetroProject=(()=>{
  const node=typeof module==='object';
  const geometry=node?require('./schematic'):Schematic;
  const stops=node?require('./schematic-stops'):SchematicStops;
  const renderer=node?require('./schematic-svg'):SchematicSvg;
  const version=(node?require('./route-format'):RouteFormat).VERSION;
  const credit='由海塔地图工坊v'+version+'制作';
  const heading='海特洛市公交全线路图';
  const titles={mine:heading,game:heading};
  const names={mine:'四季秋公交线网示意图',game:'游戏原版公交线网示意图'};
  const versions={mine:'1.5',game:'1.0'};
  function subtitle(source,count,networkVersion=versions[source]){
    return (source==='game'?'官方':'四季秋')+'ver'+networkVersion+' · '+count+'条线路';
  }
  const stem=doc=>doc.title===heading?names[doc.source]:filename(doc.title);
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function check(ok,reason='排版文件不完整或格式有误'){if(!ok)throw Error(reason);}
  function text(value) {
    check(typeof value==='string'&&value.trim().length>0&&value.length<=60&&!/[\u0000-\u001f]/.test(value),'请输入 1 至 60 个字符的标题');
    return value.trim();
  }
  function create(source,title,plan,initial,coverage=false,dataVersion,networkVersion=versions[source]) {
    check(Object.hasOwn(titles,source),'未知的线网来源');
    return {datasetId:'haita.schematic',schemaVersion:1,workshopVersion:version,source,dataVersion,networkVersion,
      name:text(title),title:text(title),coverage:!!coverage,plan,initial};
  }
  function read(value,source,title) {
    const {plan,initial}=value||{};
    if(value?.datasetId)check(value.datasetId==='haita.schematic'&&value.schemaVersion===1,'不支持此类文件或版本');
    check(plan?.lines?.length&&plan.nodes?.length&&plan.paths?.length&&initial?.selected?.length,'请选择线网示意图排版 JSON');
    const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(id)&&!Object.hasOwn(Object.prototype,id);
    const ids=new Set(plan.lines.map(l=>l.id));
    check(ids.size===plan.lines.length&&plan.lines.every(l=>validId(l.id)&&typeof l.name==='string'));
    check(Array.isArray(initial.selected)&&initial.selected.every(id=>ids.has(id))&&new Set(initial.selected).size===initial.selected.length);
    const nodes=new Set(plan.nodes.map(n=>n.id));
    check(nodes.size===plan.nodes.length&&plan.nodes.every(n=>validId(n.id)&&(!n.pair||n.pair.every(p=>validId(p.id)))));
    check(plan.paths.every(p=>ids.has(p.line)&&p.nodes.length>1&&p.nodes.every(id=>nodes.has(id))));
    for(const p of [...plan.nodes,...Object.values(initial.positions||{}),...Object.values(initial.offsets||{}),
        ...Object.values(initial.routes||{}).flatMap(r=>r.points)])check(Number.isFinite(p.x)&&Number.isFinite(p.y));
    const key=value.source||source||(plan.lines.every(l=>l.id.startsWith('game:'))?'game':'mine');
    return create(key,title??(value.title===names[key]?heading:value.title)??titles[key],plan,initial,value.coverage,value.dataVersion,value.networkVersion);
  }
  function restore(doc) {
    const {plan,initial}=doc;
    const graph=geometry.restore(stops.apply(plan,initial.stops),new Set(initial.selected),initial.positions||{},initial.routes);
    check(graph.paths.length&&graph.nodes.length,'所选线路没有可绘制的方向');
    return graph;
  }
  // One common sheet for browser, CLI and both output formats.
  function sheet(doc) {
    const graph=restore(doc);
    const coverage=doc.coverage||stops.overflow(graph).length>0;
    const drawing=renderer.render(graph,{...doc.initial,coverage,interactive:true});
    const {wide:w,high:h}=drawing;
    check(Number.isSafeInteger(w)&&w>0&&Number.isSafeInteger(h)&&h>0,'请检查图纸坐标');
    const title=text(doc.title);
    const wide=Math.max(1280,w),left=(wide-w)/2;
    const unit=Math.max(.68,Math.min(1.4,wide/4096));
    const summary=subtitle(doc.source,graph.lines.length,doc.networkVersion);
    const font=Math.min(66*unit,Math.floor((wide-200*unit)/[...title].length));
    // Use the empty top-left corner, leaving extra space only if a moved
    // line, station or label enters the caption area.
    const [x0,y0]=drawing.svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    const captionRight=112*unit+Math.max([...title].length*font,[...summary].length*32*unit);
    const near=(x,y)=>x-x0+left<captionRight+50*unit&&y-y0<260*unit;
    const crowded=drawing.hits.some(({start,end})=>near(Math.min(start.x,end.x),Math.min(start.y,end.y)))||
      [...drawing.centers.values()].some(n=>{
        const offset=drawing.labelPositions.get(n.id);
        return near(n.x,n.y)||offset&&near(n.x+offset.x-n.name.length*16,n.y+offset.y-n.name.length*16);
      });
    const top=crowded?Math.round(208*unit):0;
    const high=h+top;
    const graphic=drawing.svg.replace('<svg ', '<svg x="'+left+'" y="'+top+'" ');
    const svg=[
      '<svg xmlns="http://www.w3.org/2000/svg" width="'+wide+'" height="'+high+'" viewBox="0 0 '+wide+' '+high+'">',
      '<title>'+escape(title)+'</title><rect width="100%" height="100%" fill="white"/>',
      graphic,
      '<g font-family="'+renderer.fontFamily+'" font-weight="500" fill="#172c38" dominant-baseline="central">',
      '<rect x="'+77*unit+'" y="'+78*unit+'" width="'+10*unit+'" height="'+156*unit+'" fill="#172c38"/>',
      '<text x="'+101*unit+'" y="'+120*unit+'" font-size="'+font+'" font-weight="500">'+escape(title)+'</text>',
      '<text x="'+101*unit+'" y="'+198*unit+'" font-size="'+32*unit+'" fill="#455962">'+escape(summary)+'</text>',
      '<text text-anchor="end" x="'+(wide-64*unit)+'" y="'+(high-36*unit)+'" font-size="'+26*unit+'" fill="#687878">'+credit+'</text></g>',
      '</svg>'
    ].join('');
    return {svg,wide,high,coverage};
  }
  async function png({svg,wide,high}) {
    if(wide>16384||high>16384||wide*high>64000000)throw Error('图片过大，请先导出 SVG');
    const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    try {
      const image=new Image();image.src=url;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=wide;canvas.height=high;
      canvas.getContext('2d').drawImage(image,0,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('生成 PNG 失败');
      return blob;
    }finally{URL.revokeObjectURL(url);}
  }
  const filename=title=>text(title).replace(/[\\/:*?"<>|]/g,'_').replace(/[ .]+$/,'')||'线网示意图';
  return {create,read,restore,sheet,png,filename,version,credit,titles,heading,subtitle,stem};
})();
if(typeof module==='object')module.exports=MetroProject;
