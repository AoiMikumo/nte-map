const get=id=>document.getElementById(id);
const paper=get('paper');
const saved=JSON.parse(get('snapshot').textContent);
function makeSession({plan,initial},snapshot) {
  const edits=structuredClone(snapshot||initial||{});
  return {positions:{},routes:{},offsets:{},laneOrders:{},shapes:{},...edits,selected:new Set(edits.selected||plan.lines.map(line=>line.id)),history:[],focus:null};
}
const sessions=datasets.map((dataset,index)=>makeSession(dataset,saved.sessions?.[index]));
let current=saved.current||0,mono=saved.coverage||false,coverage,graph,picture,view,original,gesture,plan;
let derived=false,previewFrame=0,selecting=false,selection=new Set(),selectionBox;
const group=SchematicSelection;
const state=()=>sessions[current];
const data=()=>plan;
if(get('source')){
  for(const [index,dataset] of datasets.entries())get('source').add(new Option(dataset.name+' · '+dataset.plan.lines.length+' 条',index));
  get('source').value=current;
  get('source').onchange=()=>{current=Number(get('source').value);draw(true);};
}
function highlight() {
  const focus=coverage?null:state().focus;
  for(const mark of paper.querySelectorAll('[data-line],[data-lines]')) {
    const lines=(mark.dataset.line||mark.dataset.lines).split(' ');
    mark.style.opacity=focus&&!lines.includes(focus)?'0.09':'';
  }
  for(const row of get('list').children)row.classList.toggle('active',row.dataset.line===focus);
}
function showView() {
  paper.firstElementChild.setAttribute('viewBox',view.join(' '));
  get('ratio').textContent=Math.round(original[2]/view[2]*100)+'%';
}
function fit() {
  view=original.slice();
  showView();
}
function draw(reset=false) {
  if(reset)selection.clear();
  get('bends').hidden=true;
  const session=state();
  plan=SchematicStops.apply(datasets[current].plan,session.stops);
  const colors=SchematicSvg.palette(data().lines);
  graph=Schematic.restore(data(),session.selected,session.positions,session.routes);
  const excess=SchematicStops.overflow(graph);
  get('color').disabled=excess.length>0;
  coverage=mono||excess.length>0;
  derived=coverage&&!excess.length;
  if(derived){selecting=false;selection.clear();}
  paper.classList.toggle('derived',derived);
  get('select').disabled=derived;
  if(get('restore'))get('restore').disabled=derived;
  const scope=JSON.stringify([coverage,[...session.selected].sort(),session.positions,session.stops]);
  const reference=session.scope===scope?session.reference:null;
  picture=SchematicSvg.render(graph,{coverage,offsets:session.offsets,laneOrders:session.laneOrders,shapes:session.shapes,interactive:true,reference});
  session.reference=picture.placement;
  session.scope=scope;
  hideCue();
  paper.innerHTML=picture.svg;
  original=paper.firstElementChild.getAttribute('viewBox').split(' ').map(Number);
  if(reset)fit();else showView();
  get('list').replaceChildren();
  for(const line of window.sortGuideLines(data().lines)) {
    const row=document.createElement('div'),check=document.createElement('input'),button=document.createElement('button');
    row.className='entry';row.dataset.line=line.id;
    check.type='checkbox';check.checked=session.selected.has(line.id);
    check.setAttribute('aria-label','收录'+line.name);
    check.disabled=check.checked&&session.selected.size===1;
    check.onchange=()=>{
      if(check.checked)session.selected.add(line.id);else session.selected.delete(line.id);
      session.focus=null;draw(true);
    };
    const swatch=document.createElement('i'),count=document.createElement('small');
    swatch.style.background=coverage?'#275773':colors.get(line.id);
    count.textContent=data().nodes.reduce((total,node)=>total+(node.calls?.some(([id])=>id===line.id)?node.pair?.length||1:0),0)+' 站';
    button.append(swatch,line.name,count);
    button.disabled=coverage||!check.checked;
    button.onclick=()=>{session.focus=session.focus===line.id?null:line.id;highlight();};
    row.append(check,button);get('list').append(row);
  }
  get('color').setAttribute('aria-pressed',!coverage);
  get('mono').setAttribute('aria-pressed',coverage);
  get('hint').textContent=coverage?'仅表示公交覆盖，不能据此判断直达或换乘。':'站内彩点表示停靠线路，三角形表示单向停靠。沿线白箭头表示单向行驶。';
  const lineHelp=get('lineHelp');
  if(lineHelp)lineHelp.textContent=coverage?'共线段一起移动，拖分岔后的一支只改这一支。':'拖到邻线换序，拉远改走向。';
  get('hint').removeAttribute('title');
  if(excess.length){
    const names=excess.slice(0,3).join('、')+(excess.length>3?'等 '+excess.length+' 站':'');
    get('hint').textContent=names+' 超过彩色图每站 '+SchematicStops.limit+' 条的上限，已切换为单色覆盖图。拖动共线段时，经过的线路会一起移动。';
    get('hint').title=excess.join('、');
  }
  if(derived)get('hint').textContent+=' 由彩色排版生成，切回「彩色线路」即可调整。';
  if(get('undo'))get('undo').disabled=derived||!session.history.length;
  const stations=graph.nodes.filter(node=>node.name);
  const groupCount=stations.reduce((total,node)=>total+(node.pair?.length||1),0);
  if(groupCount>stations.length)get('hint').textContent+=' 斜杠分隔对向站名，悬停站符查看方向。';
  get('info').dataset.stats=[session.selected.size+' 条线路',graph.paths.length+' 个方向',groupCount+' 个站组',stations.length+' 个站符',picture.wide+' × '+picture.high, picture.conflicts.length?'自动排版待核对 · '+picture.conflicts.join('、'):''].filter(Boolean).join('　 /　 ');
  highlight();
  showSelection();
}
function point(event) {
  return new DOMPoint(event.clientX,event.clientY).matrixTransform(paper.firstElementChild.getScreenCTM().inverse());
}
function zoom(factor,center={x:view[0]+view[2]/2,y:view[1]+view[3]/2}) {
  get('bends').hidden=true;
  if(original[2]/view[2]/factor>9||original[2]/view[2]/factor<0.45)return;
  view=[center.x+(view[0]-center.x)*factor,center.y+(view[1]-center.y)*factor,view[2]*factor,view[3]*factor];
  showView();
}
let hoverPath;
function showInterval(hit) {
  const path=hit?.coverage&&!gesture?hit.interval.path:null;
  if(hoverPath&&hoverPath.getAttribute('d')===path)return;
  hoverPath?.remove();
  hoverPath=null;
  if(!path)return;
  hoverPath=document.createElementNS('http://www.w3.org/2000/svg','path');
  hoverPath.setAttribute('d',path);
  hoverPath.setAttribute('stroke','#009c83');
  hoverPath.setAttribute('pointer-events','none');
  paper.firstElementChild.querySelector('g').append(hoverPath);
}
function hideCue() {
  showInterval(null);
  get('cue').hidden=true;
  paper.removeAttribute('data-grip');
}
function lineInfo(id) {
  const line=graph.lines.find(line=>line.id===id);
  return {name:line.name,color:SchematicSvg.palette(graph.lines).get(id)};
}
function cue(hit,position,note) {
  showInterval(hit);
  const info=hit.coverage?{name:hit.lines.length>1?hit.lines.length+' 条线路共线':lineInfo(hit.lines[0]).name,color:'#275773'}:
    hit.line?lineInfo(hit.line):hit,tag=get('cue');
  const cursor=new DOMPoint(position.x,position.y).matrixTransform(paper.firstElementChild.getScreenCTM());
  const bounds=paper.parentElement.getBoundingClientRect();
  tag.textContent=info.name+(note?' · '+note:'');
  tag.style.setProperty('--route',info.color);
  tag.hidden=false;
  tag.style.left=Math.max(4,Math.min(bounds.width-tag.offsetWidth-4,cursor.x-bounds.left+12))+'px';
  tag.style.top=Math.max(paper.offsetTop+4,cursor.y-bounds.top-(gesture?64:46))+'px';
  paper.dataset.grip='';
}
function pick(event,pos) {
  if(derived||event.target.closest('[data-label],[data-station]'))return null;
  const scale=paper.firstElementChild.getScreenCTM().a;
  const reach=event.pointerType==='touch'?12:6;
  const focus=coverage?null:state().focus;
  const preferred=event.target.closest('[data-line]')?.dataset.line;
  return SchematicEdit.hitTest(picture.hits,pos,Math.max(reach/scale,8),preferred,focus);
}
const bends={auto:'自由',square:'直角',fold:'回折'};
const dragHint=()=>coverage?'拖动线段改走向 · 拖动中用滚轮或空格换走法':'拖到邻线换序 · 拖动中用滚轮或空格换走法';
function lineChange(pos,{hit,origin,scale,mode}=gesture) {
  if(hit.coverage){
    const update=SchematicCoverage.drag(hit,pos,origin,scale,mode,state().shapes);
    if(!update||hit.owners.every(({key})=>JSON.stringify(update.shapes[key])===JSON.stringify(state().shapes[key])))return null;
    return {edits:{shapes:update.shapes},note:bends[mode||SchematicEdit.bend(update.style)],location:pos};
  }
  const change=SchematicEdit.drag(hit,pos,origin,scale,SchematicSvg.pitch,mode,state().shapes);
  if(!change)return null;
  if(change.kind==='order') {
    const {from,to}=change;
    const laneOrders=SchematicSvg.moveLane(state().laneOrders,hit.edge,from,to);
    const other=lineInfo(hit.edge.order[to]).name;
    return {edits:{laneOrders},note:'与'+other+'换序',location:pos};
  }
  const {span,style}=change;
  if(JSON.stringify(state().shapes[span.key])===JSON.stringify(style))return null;
  const shapes=SchematicEdit.change(state().shapes,span,style);
  return {edits:{shapes},note:bends[mode||SchematicEdit.bend(style)]+' · '+span.start.name+' — '+span.end.name,location:pos};
}
function cycleBend(step) {
  const keys=Object.keys(bends);
  const current=gesture.mode||SchematicEdit.bendAt(gesture.hit,state().shapes);
  gesture.mode=keys[(keys.indexOf(current)+step+keys.length)%keys.length];
  gesture.pos??=gesture.origin;
  cancelAnimationFrame(previewFrame);
  previewLine();
}
function showBends(event,action) {
  const menu=get('bends'),bounds=paper.parentElement.getBoundingClientRect();
  menu.hidden=false;
  menu.style.left=Math.max(4,Math.min(bounds.width-menu.offsetWidth-4,event.clientX-bounds.left-menu.offsetWidth/2))+'px';
  const top=event.clientY-bounds.top;
  menu.style.top=(top-menu.offsetHeight-16<paper.offsetTop?top+16:top-menu.offsetHeight-16)+'px';
  for(const button of menu.children)button.onclick=()=>{
    const update=lineChange(action.origin,{...action,mode:button.dataset.bend});
    menu.hidden=true;
    if(update){commit(update.edits);draw();}
  };
}
function previewLine() {
  previewFrame=0;
  if(!gesture?.hit)return;
  const {hit,pos}=gesture;
  const update=lineChange(pos);
  cue(hit,update?.location||pos,update?.note||bends[gesture.mode]||dragHint());
  const signature=JSON.stringify(update?.edits||null);
  if(signature===gesture.signature)return;
  gesture.signature=signature;
  if(!gesture.snapshot)gesture.snapshot=structuredClone(graph);
  const session=state();
  const preview=SchematicSvg.render(gesture.snapshot,{coverage,preview:true,shapes:session.shapes,laneOrders:session.laneOrders,...update?.edits});
  paintTracks(preview,update?.edits.shapes?hit.line:null);
  gesture.rendered=true;
}
function paintTracks(preview,hideLine) {
  const svg=paper.firstElementChild,tracks=svg.querySelector('g');
  tracks.innerHTML=preview.tracks;
  for(const arrow of svg.querySelectorAll(':scope > path[data-line]'))arrow.remove();
  tracks.insertAdjacentHTML('afterend',preview.arrows);
  for(const badge of svg.querySelectorAll(':scope > g[data-line]')) {
    badge.style.visibility=gesture.moving||badge.dataset.line===hideLine?'hidden':'';
  }
  highlight();
}
function showSelection(box=null,delta={x:0,y:0},blocked=false) {
  paper.classList.toggle('selecting',selecting);
  get('select').setAttribute('aria-pressed',selecting||selection.size>0);
  const svg=paper.firstElementChild;
  svg.querySelector('[data-selection]')?.remove();
  const points=[...picture.centers.values()].filter(p=>selection.has(p.id));
  const note=blocked?'目标位置已有站点':points.length?'已选 '+points.length+' 站 · 拖框内或按方向键移动 · Esc 取消':
    selecting||box?'拖框选站 · Esc 取消':derived?'单色预览 · 请在彩色线路中调整':dragHint();
  get('tips').textContent=note;
  const info=get('info');
  info.textContent=box||selecting||points.length?note:info.dataset.stats;
  selectionBox=null;
  if(!box&&points.length) {
    const low=axis=>Math.min(...points.map(p=>p[axis]-p.radius))-20;
    const high=axis=>Math.max(...points.map(p=>p[axis]+p.radius))+20;
    box=selectionBox=group.rectangle({x:low('x'),y:low('y')},{x:high('x'),y:high('y')});
  }
  if(!box)return;
  const layer=document.createElementNS(svg.namespaceURI,'g');
  layer.dataset.selection='';
  layer.setAttribute('transform','translate('+delta.x+' '+delta.y+')');
  const area=document.createElementNS(svg.namespaceURI,'rect');
  for(const [key,value] of Object.entries(box))area.setAttribute(key,value);
  area.setAttribute('class','selection selected-area'+(blocked?' blocked':''));
  area.setAttribute('stroke-dasharray','6 4');
  layer.append(area);
  for(const p of points) {
    const ring=document.createElementNS(svg.namespaceURI,'circle');
    ring.setAttribute('cx',p.x);ring.setAttribute('cy',p.y);ring.setAttribute('r',p.radius+9);
    ring.setAttribute('class','selection');ring.setAttribute('pointer-events','none');
    layer.append(ring);
  }
  svg.append(layer);
}
function clearSelection() {
  selecting=false;selection.clear();showSelection();
}
function selectTo(pos) {
  const box=group.rectangle(gesture.origin,pos);
  selection=group.select(graph.nodes,box,picture.centers);
  showSelection(box);
}
function commit(edits) {
  if(!edits)return;
  remember();
  Object.assign(state(),edits);
}
function moveSelection(delta) {
  const update=group.move(graph,state(),selection,delta);
  if(!update)return false;
  const offsets={...state().offsets};
  for(const id of selection)if(picture.labelPositions.has(id))offsets[id]=picture.labelPositions.get(id);
  commit({...update,offsets});
  return true;
}
function displacement(pos) {
  const step=axis=>Math.round((pos[axis]-gesture.origin[axis])/Schematic.scale)*Schematic.scale;
  return {x:step('x'),y:step('y')};
}
function previewMove(pos) {
  let delta=displacement(pos);
  if(gesture.delta?.x===delta.x&&gesture.delta.y===delta.y)return;
  gesture.delta=delta;
  const update=group.move(graph,state(),selection,delta);
  const blocked=!update&&!!(delta.x||delta.y);
  if(blocked)delta={x:0,y:0};
  const draft=update?Schematic.restore(data(),state().selected,update.positions,update.routes):structuredClone(graph);
  const preview=SchematicSvg.render(draft,{...state(),...update,coverage,preview:true});
  paintTracks(preview);
  for(const mark of paper.querySelectorAll('[data-label],[data-station]')) {
    if(selection.has(mark.dataset.label||mark.dataset.station))mark.style.translate=delta.x+'px '+delta.y+'px';
  }
  showSelection(null,delta,blocked);
}
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('#bends'))get('bends').hidden=true;
});
get('select').onclick=()=>{
  selecting=!selecting&&!selection.size;selection.clear();hideCue();showSelection();
};
function endGesture() {
  cancelAnimationFrame(previewFrame);previewFrame=0;
  if(gesture&&paper.hasPointerCapture(gesture.pointer))paper.releasePointerCapture(gesture.pointer);
  gesture=null;
  paper.querySelector('[data-drop]')?.removeAttribute('data-drop');
  paper.removeAttribute('data-pulling');
  hideCue();
}
function cancelGesture() {
  if(!gesture)return;
  endGesture();
  draw();
}
paper.onwheel=event=>{
  event.preventDefault();
  if(gesture?.hit&&event.deltaY) {
    if(!gesture.wheel||event.timeStamp-gesture.wheel>=95)cycleBend(event.deltaY<0?-1:1);
    gesture.wheel=event.timeStamp;
    return;
  }
  if(!gesture){hideCue();zoom(event.deltaY<0?0.84:1/0.84,point(event));}
};
paper.onpointerleave=()=>{if(!gesture)hideCue();};
function stationAt(pos,except) {
  let best=null,gap=Infinity;
  for(const station of picture.centers.values()) {
    if(station.id===except)continue;
    const distance=Schematic.distance(station,pos);
    if(distance<gap&&distance<=station.radius+6){best=station;gap=distance;}
  }
  return best;
}
function stationDrop(id,pos) {
  const station=picture.centers.get(id);
  const center={x:station.x+pos.x-gesture.origin.x,y:station.y+pos.y-gesture.origin.y};
  return stationAt(pos,id)||stationAt(center,id);
}
function previewStation(id,pos) {
  const target=stationDrop(id,pos);
  if(gesture.target===target)return;
  gesture.target=target;
  paper.querySelector('[data-drop]')?.removeAttribute('data-drop');
  if(!target){hideCue();return;}
  const error=SchematicStops.reason(data(),id,target.id);
  const mark=paper.querySelector('[data-station="'+CSS.escape(target.id)+'"]');
  mark.dataset.drop=error?'no':'yes';
  cue({name:error||'松手合并',color:error?'#ef8555':'#22bb91'},target,error?'':target.name);
}
paper.ondblclick=event=>{
  if(derived||gesture||selecting||selection.size)return;
  // Pointer capture can retarget the double click to the paper.
  const label=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-label]')?.dataset.label;
  if(label){
    const previous=picture.labelPositions.get(label),node=picture.centers.get(label);
    if(!node||!previous)return;
    const vertical=previous.format!=='vertical';
    const next={...previous,format:vertical?'vertical':'flat'};
    // Keep the edge facing the station in place when the text grows toward it.
    const size=node.calls.size>1?29:26;
    const axis=vertical?'y':'x',cross=vertical?'x':'y';
    const clearance=node.radius+size/2+8;
    if(Math.abs(next[cross])<clearance){
      next[axis]=(Math.sign(next[axis])||1)*Math.max(Math.abs(next[axis]),clearance+(node.name.length-1)*size/2);
    }
    remember();state().offsets[label]=next;draw();return;
  }
  const station=stationAt(point(event));
  if(!station?.pair)return;
  const update=SchematicStops.split(graph,state(),station.id);
  if(!update){get('info').textContent='附近没有空位，请先移动合并站。';return;}
  commit(update);draw();
};
paper.onpointerdown=event=>{
  if(event.button!==0||gesture)return;
  const origin=point(event);
  paper.setPointerCapture(event.pointerId);
  if(derived){
    gesture={origin,pointer:event.pointerId};
    return;
  }
  const moving=!event.shiftKey&&selectionBox&&group.contains(selectionBox,origin);
  if(moving||selecting||event.shiftKey) {
    gesture={origin,moving:!!moving,boxing:!moving,pointer:event.pointerId};
    hideCue();
    if(!moving)selectTo(origin);
    return;
  }
  const mark=event.target.closest('[data-label],[data-station]');
  const hit=pick(event,origin);
  showInterval(null);
  if(selection.size)clearSelection();
  gesture={mark,hit,origin,scale:paper.firstElementChild.getScreenCTM().a,transform:mark?.getAttribute('transform')||'',pointer:event.pointerId};
  if(hit) {
    paper.dataset.pulling='';
    cue(hit,origin,dragHint());
  }
};
paper.onpointermove=event=>{
  if(!gesture) {
    if(derived||event.pointerType!=='mouse')return;
    const pos=point(event);
    const hit=selecting||event.shiftKey||(selectionBox&&group.contains(selectionBox,pos))?null:pick(event,pos);
    const station=picture.centers.get(event.target.closest('[data-station]')?.dataset.station);
    if(event.target.closest('[data-label]'))cue({name:'双击切换横竖排',color:'#22bb91'},pos);
    else if(station?.pair)cue({name:'双击拆分对向站',color:'#22bb91'},pos);
    else if(hit)cue(hit,pos,'');
    else hideCue();
    return;
  }
  if(gesture.pointer!==event.pointerId)return;
  const pos=point(event),dx=pos.x-gesture.origin.x,dy=pos.y-gesture.origin.y;
  if(gesture.boxing)selectTo(pos);
  else if(gesture.moving)previewMove(pos);
  else if(gesture.hit) {
    gesture.pos=pos;
    if(!previewFrame)previewFrame=requestAnimationFrame(previewLine);
  }else if(gesture.mark) {
    gesture.mark.setAttribute('transform','translate('+dx+' '+dy+') '+gesture.transform);
    const id=gesture.mark.dataset.station;
    if(id)previewStation(id,pos);
  }
  else {view[0]-=dx;view[1]-=dy;showView();}
};
function layoutState({positions,routes,offsets,laneOrders,shapes,stops}) {
  return {positions,routes,offsets,laneOrders,shapes,stops};
}
function remember(){
  const session=state();
  session.history.push(structuredClone(layoutState(session)));
  if(session.history.length>60)session.history.shift();
}
paper.onpointerup=event=>{
  if(gesture?.pointer!==event.pointerId)return;
  const {mark,origin,hit,transform}=gesture;
  if(gesture.boxing) {
    selectTo(point(event));
    selecting=false;
    if(![...selection].some(id=>picture.centers.has(id)))selection.clear();
    endGesture();showSelection();return;
  }
  if(gesture.moving) {
    moveSelection(displacement(point(event)));
    endGesture();draw();return;
  }
  if(hit) {
    const pos=point(event),action=gesture;
    const update=lineChange(pos);
    const {rendered}=action;
    endGesture();
    commit(update?.edits);
    if(rendered||update)draw();
    if(!action.mode&&Schematic.distance(pos,origin)*action.scale<3)showBends(event,action);
    return;
  }
  if(!mark){endGesture();return;}
  const pos=point(event),dx=pos.x-origin.x,dy=pos.y-origin.y;
  const {station,label}=mark.dataset,session=state();
  const drop=station&&stationDrop(station,pos);
  const click=Math.hypot(dx,dy)*gesture.scale<3;
  endGesture();
  if(click){mark.setAttribute('transform',transform);return;}
  if(label) {
    const previous=picture.labelPositions.get(label);
    if(Math.abs(dx)+Math.abs(dy)>1) {
      remember();session.offsets[label]={...previous,x:previous.x+dx,y:previous.y+dy};
    }
  }else if(drop) {
    const update=SchematicStops.merge(data(),session,station,drop.id);
    if(!update) {
      draw();get('info').textContent=SchematicStops.reason(data(),station,drop.id);
      return;
    }
    commit(update);
  }else {
    const node=graph.nodes.find(item=>item.id===station),scale=Schematic.scale;
    const target={x:Math.round((node.x+dx)/scale),y:Math.round((node.y+dy)/scale)};
    if(!data().nodes.some(other=>{const at=session.positions[other.id]||other;return at.x===target.x&&at.y===target.y;})) {
      remember();session.positions[station]=target;
    }
  }
  draw();
};
paper.onpointercancel=cancelGesture;
get('all').onclick=()=>{state().selected=new Set(data().lines.map(line=>line.id));state().focus=null;draw(true);};
function setCoverage(value){
  if(gesture)endGesture();
  mono=value;draw();
}
get('color').onclick=()=>setCoverage(false);
get('mono').onclick=()=>setCoverage(true);
get('plus').onclick=()=>zoom(0.8);
get('minus').onclick=()=>zoom(1.25);
get('fit').onclick=fit;
function undo(){
  if(derived)return;
  const session=state(),previous=session.history.pop();
  if(!previous)return;
  const {mode,...layout}=previous;
  Object.assign(session,layout);
  if(mode!==undefined)mono=mode;
  draw(mode!==undefined);
}
if(get('undo'))get('undo').onclick=undo;
document.onkeydown=event=>{
  if(event.target.closest?.('input:not([type=checkbox]),textarea,select')||document.querySelector('dialog[open]'))return;
  if(event.key==='Escape') {
    get('bends').hidden=true;
    cancelGesture();clearSelection();return;
  }
  if(gesture?.hit&&event.key===' ') {
    event.preventDefault();
    if(!event.repeat)cycleBend(event.shiftKey?-1:1);
    return;
  }
  if(gesture)return;
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();undo();return;}
  const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
  if(!direction||!selection.size)return;
  event.preventDefault();
  const [x,y]=direction.map(n=>n*Schematic.scale);
  if(!moveSelection({x,y})){showSelection(null,{x:0,y:0},true);return;}
  draw();
};
function download(name,body,type) {
  const link=document.createElement('a');
  link.download=name;
  link.href=URL.createObjectURL(new Blob([body],{type:type+';charset=utf-8'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
