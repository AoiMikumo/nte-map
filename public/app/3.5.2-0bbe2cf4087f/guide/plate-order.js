'use strict';
function plateOrder(refresh){
 const $=id=>document.getElementById(id),panel=$('plateOrder'),box=$('orderRows'),zoom=$('plateZoom');
 const history=new WeakMap();
 let model,active,scope,drag,frame,buttons=[],focusIndex=-1;
 let anchor=0,start=0,columns=1,paint,observer;
 const make=(tag,cls,text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node};
 function commit(next,focus=-1){
  if(active.length>=40)active.shift();
  active.push(scope.get(model.stop));
  if(next)scope.set(model.stop,next);else scope.delete(model.stop);
  parent.RouteSort.savePoleOrder(scope);
  focusIndex=focus;
  refresh();
 }
 const position=i=>'第 '+(1+Math.floor(i/model.slots))+' 面第 '+(1+i%model.slots)+' 格';
 function highlight(i){
  const view=$('signProof');
  view.querySelector('.orderMark')?.remove();
  if(i<0)return;
  const p=view.querySelectorAll('.platePicture')[Math.floor(i/model.slots)-start];
  if(!p)return;
  const mark=make('span','orderMark');
  mark.style.top=(192+2196*(i%model.slots)/model.slots)/2430*100+'%';
  mark.style.height=2196/model.slots/2430*100+'%';
  p.append(mark);
 }
 function move(from,to,keyboard=false){
  if(to===from||to<0||to>=model.rows.length)return;
  const keys=model.rows.map(r=>r.key);
  keys.splice(to,0,...keys.splice(from,1));
  const row=model.rows[from];
  $('orderStatus').textContent=model.route(row.l,row.d)+' 已移到'+position(to);
  anchor=to;
  commit(keys,keyboard?to:-1);
 }
 $('orderUndo').onclick=()=>{
  if(!active.length)return;
  const prev=active.pop();
  if(prev)scope.set(model.stop,prev);else scope.delete(model.stop);
  parent.RouteSort.savePoleOrder(scope);
  refresh();
 };
 $('orderReset').onclick=()=>commit(null);
 function render(m,map){
  stopDrag(false);
  observer?.disconnect();paint=null;
  panel.hidden=m.kind!=='plate'||!m.rows.length;
  if(panel.hidden)return;
  if(model?.stop!==m.stop||scope!==map){anchor=0;box.scrollTop=0;$('signView').scrollTop=0}
  model=m;scope=map;
  if(!history.has(scope))history.set(scope,new Map());
  const h=history.get(scope);
  if(!h.has(m.stop))h.set(m.stop,[]);
  active=h.get(m.stop);
  $('orderUndo').disabled=!active.length;
  $('orderReset').disabled=!scope.has(m.stop);
  $('orderReset').textContent='恢复跟随';
  $('orderHelp').textContent=(scope.has(m.stop)?'本站独立排序':'跟随全网顺序')+' · 拖动仅调整本站';
  const scroll=box.scrollTop;
  box.replaceChildren();buttons=[];
  let page;
  for(const [i,r] of m.rows.entries()){
   if(i%m.slots===0){
    const header=make('button','orderFace','第 '+(i/m.slots+1)+' 面');
    header.title='预览这一面';
    header.onclick=()=>{anchor=i;paint?.()};
    header.append(make('span','',Math.min(m.slots,m.rows.length-i)+' / '+m.slots));
    page=make('div','orderPage');box.append(header,page);
   }
   const row=make('div','orderRow'),grip=make('button','orderGrip'),num=make('b','',m.route(r.l,r.d)),dest=make('span','orderDest',r.head);
   const title=num.textContent+' '+r.head;
   row.dataset.index=i;dest.title=r.head;
   row.onpointerenter=()=>{if(!drag)highlight(i)};
   row.onpointerleave=()=>{if(!drag)highlight(-1)};
   row.onclick=e=>{if(!e.target.closest('.orderStep')){anchor=i;paint?.();highlight(i)}};
   grip.title='拖动排序，或按上下方向键';
   grip.setAttribute('aria-label',position(i)+' '+title+'，使用方向键排序');
   grip.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();move(i,i+(e.key==='ArrowUp'?-1:1),true);
   };
   row.append(grip,num,dest);
   for(const delta of [-1,1]){
    const b=make('button','orderStep '+(delta<0?'up':'down'));
    b.title=(delta<0?'上移':'下移')+' '+title;b.setAttribute('aria-label',b.title);
    b.disabled=i+delta<0||i+delta>=m.rows.length;
    b.onclick=()=>move(i,i+delta,true);row.append(b);
   }
   buttons.push(row);page.append(row);
  }
  box.scrollTop=scroll;
  if(focusIndex>=0){
   buttons[focusIndex]?.firstElementChild.focus({preventScroll:true});
   buttons[focusIndex]?.scrollIntoView({block:'nearest'});focusIndex=-1;
  }
 }
 function target(){
  if(!drag?.ghost)return;
  const {x,y,ghost,from}=drag;
  ghost.style.left=(x-drag.dx)+'px';ghost.style.top=(y-drag.dy)+'px';
  const bounds=box.getBoundingClientRect();
  const speed=y<bounds.top+28?-9:y>bounds.bottom-28?9:0;
  if(speed)box.scrollTop+=speed;
  let nearest=0,distance=Infinity;
  for(const [i,b] of buttons.entries()){
   const r=b.getBoundingClientRect(),d=Math.abs(y-r.top-r.height/2);
   if(d<distance){nearest=i;distance=d}
  }
  if(drag.to!==nearest){
   buttons[drag.to].classList.remove('before','after');
   drag.to=nearest;
   highlight(nearest);
   if(from!==nearest)buttons[nearest].classList.add(from<nearest?'after':'before');
  }
  if(speed)frame=requestAnimationFrame(target);
 }
 function stopDrag(apply){
  if(!drag)return;
  const {id,from,to,ghost}=drag;drag=null;
  cancelAnimationFrame(frame);
  if(box.hasPointerCapture(id))box.releasePointerCapture(id);
  ghost?.remove();
  highlight(-1);
  buttons[from].classList.remove('moving');
  buttons[to].classList.remove('before','after');
  if(apply&&ghost)move(from,to);
  if(apply&&!ghost){anchor=from;paint?.();highlight(from)}
 }
 box.onpointerdown=e=>{
  const row=e.target.closest('.orderRow');
  if(!row||!e.isPrimary||e.button!==0||e.target.closest('.orderStep')||drag)return;
  if(e.pointerType==='touch'&&!e.target.closest('.orderGrip'))return;
  const i=Number(row.dataset.index),rect=row.getBoundingClientRect();
  drag={id:e.pointerId,from:i,to:i,sx:e.clientX,sy:e.clientY,dx:e.clientX-rect.left,dy:e.clientY-rect.top};
  box.setPointerCapture(e.pointerId);
 };
 box.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  drag.x=e.clientX;drag.y=e.clientY;
  if(!drag.ghost){
   if(Math.hypot(drag.sx-drag.x,drag.sy-drag.y)<5)return;
   const source=buttons[drag.from],ghost=source.cloneNode(true);
   ghost.classList.add('orderGhost');ghost.style.width=source.offsetWidth+'px';
   ghost.inert=true;document.body.append(ghost);drag.ghost=ghost;
   source.classList.add('moving');
  }
  cancelAnimationFrame(frame);target();
 };
 box.onpointerup=e=>{if(drag?.id===e.pointerId)stopDrag(true)};
 box.onpointercancel=box.onlostpointercapture=e=>{if(drag?.id===e.pointerId)stopDrag(false)};
 document.addEventListener('keydown',e=>{if(e.key==='Escape')stopDrag(false)});
 window.addEventListener('blur',()=>stopDrag(false));
 zoom.querySelector('button').onclick=()=>zoom.close();
 zoom.onclose=()=>zoom.querySelector('.zoomBody').replaceChildren();
 function show(view,sheets,save){
  const m=model;
  const bar=make('div','faceNav'),back=make('button','','上一页'),next=make('button','','下一页');
  const title=make('b',''),jump=make('input',''),go=make('label','faceJump','跳至');
  jump.type='number';jump.min=1;jump.max=m.faces;jump.setAttribute('aria-label','跳至第几面');
  go.append(jump,'面');bar.append(back,title,next,go);
  const pages=make('div','platePages');
  view.replaceChildren(bar,pages);
  function openFace(face){
   if(!Number.isInteger(face)||face<0||face>=m.faces){jump.value=start+1;return}
   anchor=face*m.slots;
   paint();
   const row=buttons[anchor],rect=row.getBoundingClientRect(),bounds=box.getBoundingClientRect();
   if(rect.top<bounds.top||rect.bottom>bounds.bottom)box.scrollTop+=rect.top-bounds.top-36;
  }
  back.onclick=()=>openFace(start-columns);next.onclick=()=>openFace(start+columns);
  jump.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();jump.blur()}};
  jump.onchange=()=>openFace(jump.valueAsNumber-1);
  jump.onfocus=()=>jump.select();
  const headings=[...box.querySelectorAll('.orderFace')];
  function add(i){
   const s=sheets[i]();
   const page=make('div','platePage'),head=make('div','plateHead'),label='第 '+(i+1)+' 面';
   const picture=make('button','platePicture'),detail=make('button','link','放大');
   picture.innerHTML=s.markup;
   picture.setAttribute('aria-label','放大'+label);
   detail.onclick=picture.onclick=()=>{
    zoom.querySelector('b').textContent=m.name(m.stop)+'　'+label;
    zoom.querySelector('.zoomBody').innerHTML=s.markup;zoom.showModal();zoom.querySelector('.zoomBody').scrollTop=0;
   };
   head.append(make('strong','',label),make('span','grow'),detail);
   if(m.faces>1){
    const single=make('button','link','下载 PNG');
    single.onclick=()=>save(i,single);
    head.append(single);
   }
   page.append(head,picture);pages.append(page);
  }
  let last='';
  paint=()=>{
   columns=Math.min(m.faces,Math.max(1,Math.floor((view.clientWidth+18)/338)));
   anchor=Math.min(anchor,m.rows.length-1);
   start=Math.floor(anchor/m.slots/columns)*columns;
   const end=Math.min(m.faces,start+columns),state=start+'/'+columns;
   if(state===last)return;
   last=state;
   bar.hidden=columns===m.faces;back.disabled=start===0;next.disabled=end===m.faces;
   title.textContent='第 '+(start+1)+(end>start+1?'–'+end:'')+' 面 / 共 '+m.faces+' 面';
   jump.value=start+1;
   headings.forEach((h,i)=>h.classList.toggle('inView',!bar.hidden&&i>=start&&i<end));
   pages.style.setProperty('--faces',columns);pages.replaceChildren();
   for(let i=start;i<end;i++)add(i);
   $('signView').scrollTop=0;
  };
  paint();
  observer=new ResizeObserver(paint);observer.observe(view);
 }
 return {render,show};
}
