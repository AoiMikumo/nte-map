'use strict';
window.RouteSort=(()=>{
 const storage='haita.workshop.route-order.v1.',cache=new Map();
 const doc=document,by=id=>doc.getElementById(id),make=(tag,cls='',s='')=>{const n=doc.createElement(tag);n.className=cls;n.textContent=s;return n};
 const names={mikumo:'四季秋自制',game:'游戏原版',mine:'我的线网',own:'自制线网'};
 const source=()=>library?.source||'own';
 // 同一线路在编辑器与导视中的编号格式不同。804 公交和 804 班车各有独立位置。
 function code(l){
  if(l.sourceId)return l.sourceId;
  if(l.id)return l.id.replace(/^公交\//,'bus:').replace(/^班车\//,'coach:');
  const family=l.scope==='班车'?'coach':l.scope?.startsWith('临时/')?l.scope:'bus';
  return family+':'+l.数字ID;
 }
 const num=l=>Number(code(l).split(':').at(-1));
 const defaultSort=lines=>lines.slice().sort((a,b)=>num(a)-num(b));
 const isList=a=>Array.isArray(a)&&a.every(v=>typeof v==='string');
 function preference(key){
  if(cache.has(key))return cache.get(key);
  const pref={mode:'id',custom:[],poles:new Map()};
  if(PUBLIC)try{
   const saved=JSON.parse(localStorage.getItem(storage+key));
   if(isList(saved?.custom))pref.custom=saved.custom;
   if(saved?.mode==='custom')pref.mode='custom';
   for(const [stop,order] of Object.entries(saved?.poles||{}))if(isList(order))pref.poles.set(stop,order);
  }catch{ /* 浏览器不允许读取或偏好损坏时使用默认值。 */ }
  cache.set(key,pref);
  return pref;
 }
 function persist(key){
  if(!PUBLIC)return;
  const {mode,custom,poles}=preference(key);
  try{localStorage.setItem(storage+key,JSON.stringify({mode,custom,poles:Object.fromEntries(poles)}))}
  catch{toast('本页已应用排序，浏览器未能保存偏好。')}
 }
 function savePoleOrder(map){
  for(const [key,pref] of cache)if(pref.poles===map){persist(key);return}
 }
 const storageKeys=['mikumo','game','mine'].map(k=>storage+k);
 function clear(){
  for(const name of storageKeys)localStorage.removeItem(name);
  cache.clear();
 }
 function sorted(lines,key=source()){
  const pref=preference(key),base=defaultSort(lines);
  if(pref.mode!=='custom')return base;
  const rank=new Map(pref.custom.map((id,i)=>[id,i]));
  return base.sort((a,b)=>(rank.get(code(a))??Infinity)-(rank.get(code(b))??Infinity));
 }
 const icon='<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.45" aria-hidden="true"><path d="M4.5 13V2m-3 3 3-3 3 3m4-2v11m-3-3 3 3 3-3"/></svg>';
 function entry(){
  const b=make('button','routeSortEntry');
  b.innerHTML=icon+'线路排序';b.type='button';b.onclick=()=>open(source());
  return b;
 }
 const dialog=make('dialog');dialog.id='routeSort';dialog.setAttribute('aria-labelledby','routeSortTitle');
 dialog.innerHTML=`
 <div class="rsTop"><h2 id="routeSortTitle">线路排序</h2><small id="rsName"></small><button id="rsClose" aria-label="关闭">×</button></div>
 <div class="rsControls">
  <div id="rsMode" role="group" aria-label="排序方式"><button value="id">按线路 ID</button><button value="custom">自定义</button></div>
  <div class="rsSearch"><input id="rsFind" type="search" placeholder="定位线路名或 ID" aria-label="定位线路名或 ID"><span id="rsMatch"></span><button id="rsNext" hidden>下一条</button></div>
  <div class="rsHint">拖动排序，或点序号指定位置。<button id="rsUndo">撤销</button></div>
 </div>
 <div id="rsList"></div>
 <div class="rsBottom">
 <p>线路列表、公交换乘、站牌和图例会跟随排序。<br>单独调整过的站牌保留原顺序。</p>
 <div class="rsActions"><button id="rsReset">恢复默认</button><button id="rsCancel">取消</button><button id="rsApply" class="primary">确定</button></div></div>`;
 doc.body.append(dialog);
 const list=by('rsList'),input=by('rsFind');
 let key,base,rows,undo,draft,hits,hit,drag,frame;
 const mode=by('rsMode');
 async function open(which){
  if(dialog.open)return;
  let lines;
  try{
   if(which==='own'||which==='mine')lines=project.lines.filter(l=>!l.scope?.startsWith('临时/'));
   else if(!PUBLIC)lines=bundle.gameSigns;
   else lines=(await GuideBridge.signData()).lines;
   if(PUBLIC&&source()!==which)return;
  }catch(err){toast(err.message);return}
  key=which;base=defaultSort(lines);
  const pref=preference(key),available=new Set(base.map(code));
  draft={mode:pref.mode,custom:[...new Set([...pref.custom.filter(k=>available.has(k)),...available])]};
  undo=[];input.value='';hit=0;
  by('rsName').textContent=names[which]+' · '+lines.length+' 条'+(base.some(l=>code(l).startsWith('coach:'))?'（含班车）':'');
  by('rsApply').disabled=!base.length;
  paint();dialog.showModal();list.scrollTop=0;
  by('rsClose').blur();
 }
 function remember(){undo.push(structuredClone(draft));if(undo.length>50)undo.shift()}
 function reveal(i){
  const n=list.children[i];if(!n)return;
  const a=n.getBoundingClientRect(),b=list.getBoundingClientRect();
  if(a.top<b.top||a.bottom>b.bottom)list.scrollTop+=a.top-b.top-b.height/2+a.height/2;
 }
 function locate(next=false){
  const norm=s=>s.normalize('NFKC').toLowerCase().trim(),term=norm(input.value);
  hits=term?rows.flatMap((l,i)=>norm((l.路号||l.name)+' '+String(num(l)).padStart(3,'0')).includes(term)?[i]:[]):[];
  hit=next&&hits.length?(hit+1)%hits.length:0;
  by('rsNext').hidden=hits.length<2;
  by('rsMatch').textContent=!term?'':hits.length?(hit+1)+' / '+hits.length:'未找到';
  [...list.children].forEach((r,i)=>r.classList.toggle('match',i===hits[hit]));
  if(hits.length)reveal(hits[hit]);
 }
 function move(from,to){
  if(from===to||to<0||to>=rows.length||!Number.isInteger(to))return;
  remember();const order=rows.map(code);
  order.splice(to,0,...order.splice(from,1));
  draft={mode:'custom',custom:order};input.value='';paint();
  const row=list.children[to];row.classList.add('changed');reveal(to);
  row.querySelector('.grip').focus({preventScroll:true});
 }
 function place(rank,i){
  const edit=make('input','rsPlace');edit.type='text';edit.inputMode='numeric';edit.value=i+1;
  edit.setAttribute('aria-label','输入目标位置，按回车确认');
  rank.replaceWith(edit);edit.focus();edit.select();
  edit.onkeydown=e=>{
   if(e.key==='Escape'){e.stopPropagation();e.preventDefault();edit.replaceWith(rank)}
   if(e.key==='Enter'){
    e.preventDefault();const v=Number(edit.value);
    if(!Number.isInteger(v)||v<1||v>rows.length){edit.setCustomValidity('请输入 1 至 '+rows.length+' 的整数');edit.reportValidity();return}
    edit.replaceWith(rank);move(i,v-1);
   }
  };
  edit.oninput=()=>edit.setCustomValidity('');
  edit.onblur=()=>{if(edit.isConnected)edit.replaceWith(rank)};
 }
 function row(l,i){
  const r=make('div','rsRow'),grip=make('button','grip'),rank=make('button','rank',i+1);
  const name=l.路号||l.name,s=make('i','rsColor');
  s.style.backgroundColor=l.线色||l.color||'#799c93';r.dataset.index=i;r.dataset.key=code(l);
  grip.title='拖动 '+name+'，也可按上下方向键';grip.setAttribute('aria-label',grip.title);
  rank.title='点此输入目标位置，按回车确认';rank.onclick=()=>place(rank,i);
  grip.onkeydown=e=>{
   const to={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:rows.length-1}[e.key];
   if(to!=null){e.preventDefault();move(i,to)}
  };
  const title=make('b','',name);title.title=name;
  r.append(grip,rank,s,title,make('small','','ID '+String(num(l)).padStart(3,'0')));
  for(const d of [-1,1]){
   const b=make('button','step '+(d<0?'up':'down'));
   b.title=(d<0?'上移':'下移')+name;b.setAttribute('aria-label',b.title);
   b.disabled=i+d<0||i+d>=rows.length;b.onclick=()=>move(i,i+d);r.append(b);
  }
  return r;
 }
 function paint(){
  const index=new Map(base.map(l=>[code(l),l]));
  rows=draft.mode==='id'?base:draft.custom.map(k=>index.get(k));
  for(const b of mode.children)b.setAttribute('aria-pressed',String(b.value===draft.mode));
  by('rsUndo').disabled=!undo.length;
  by('rsReset').disabled=draft.mode==='id'&&base.every((l,i)=>code(l)===draft.custom[i]);
  const y=list.scrollTop;list.replaceChildren(...rows.map(row));list.scrollTop=y;
  if(!rows.length)list.append(make('p','rsEmpty','当前线网还没有线路。'));
  locate();
 }
 function aim(){
  if(!drag?.ghost)return;
  const {x,y,dx,dy,ghost,from}=drag;
  ghost.style.left=x-dx+'px';ghost.style.top=y-dy+'px';
  const bounds=list.getBoundingClientRect(),delta=y<bounds.top+24?-8:y>bounds.bottom-24?8:0;
  if(delta)list.scrollTop+=delta;
  const first=list.firstElementChild.getBoundingClientRect();
  const to=Math.min(rows.length-1,Math.max(0,Math.floor((y-first.top)/first.height)));
  list.children[drag.to].classList.remove('before','after');drag.to=to;
  if(to!==from)list.children[to].classList.add(to>from?'after':'before');
  ghost.querySelector('.rank').textContent=to+1;
  if(delta)frame=requestAnimationFrame(aim);
 }
 function release(apply=false){
  if(!drag)return;
  const {id,from,to,ghost}=drag;drag=null;cancelAnimationFrame(frame);
  if(list.hasPointerCapture(id))list.releasePointerCapture(id);
  ghost?.remove();
  list.children[from]?.classList.remove('moving');list.children[to]?.classList.remove('before','after');
  if(apply&&ghost)move(from,to);
 }
 list.onpointerdown=e=>{
  const r=e.target.closest('.rsRow');
  if(!r||drag||e.button||!e.isPrimary||e.target.closest('.rank,.step,input'))return;
  if(e.pointerType==='touch'&&!e.target.closest('.grip'))return;
  const from=Number(r.dataset.index),a=r.getBoundingClientRect();
  drag={id:e.pointerId,from,to:from,sx:e.clientX,sy:e.clientY,dx:e.clientX-a.x,dy:e.clientY-a.y};
  list.setPointerCapture(e.pointerId);
 };
 list.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  drag.x=e.clientX;drag.y=e.clientY;
  if(!drag.ghost){
   if(Math.hypot(drag.x-drag.sx,drag.y-drag.sy)<5)return;
   const r=list.children[drag.from],ghost=r.cloneNode(true);
   ghost.classList.add('rsGhost');ghost.inert=true;ghost.style.width=r.offsetWidth+'px';
   dialog.append(ghost);drag.ghost=ghost;r.classList.add('moving');
  }
  cancelAnimationFrame(frame);aim();
 };
 list.onpointerup=e=>{if(e.pointerId===drag?.id)release(true)};
 list.onlostpointercapture=list.onpointercancel=e=>{if(e.pointerId===drag?.id)release()};
 window.addEventListener('blur',()=>release());
 dialog.oncancel=e=>{if(drag){e.preventDefault();release()}};
 dialog.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.closest('input')){
   e.preventDefault();by('rsUndo').click();
  }
 };
 dialog.onclose=()=>release();
 mode.onclick=e=>{
  const value=e.target.closest('button')?.value;
  if(value&&value!==draft.mode){remember();draft.mode=value;paint()}
 };
 input.oninput=()=>locate();input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)locate(true)};
 by('rsNext').onclick=()=>locate(true);
 by('rsUndo').onclick=()=>{if(undo.length){draft=undo.pop();paint()}};
 by('rsReset').onclick=()=>{remember();draft={mode:'id',custom:base.map(code)};input.value='';paint()};
 by('rsClose').onclick=by('rsCancel').onclick=()=>dialog.close();
 by('rsApply').onclick=()=>{
  Object.assign(preference(key),draft);
  persist(key);
  dialog.close();
  if(tab==='overview')render();
  const guide=frames.get('guidance')?.contentWindow;
  guide?.applyRouteSort?.();
 };
 return {open,entry,sorted,icon,poles:key=>preference(key).poles,savePoleOrder,storageKeys,clear};
})();
