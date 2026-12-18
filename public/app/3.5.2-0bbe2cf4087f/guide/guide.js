'use strict';
const host=parent.guideHost,main=document.querySelector('main'),buttons=[...document.querySelectorAll('[data-src]')];
const labels={mikumo:'四季秋自制',game:'游戏原版',mine:'我的线网'};
const presets=new Map(),drafts=new Map();
let model,active,worker,serial=0,ready=false,locked=true,proofUrl,lastSave='',timer,version;
const narrow=()=>matchMedia('(max-width:760px)').matches;
function sidebar(on){main.classList.toggle('expanded',on);}
get('menu').onclick=()=>sidebar(true);
document.addEventListener('keydown',e=>{
  if(main.hidden)return;
  if(e.key==='Escape'&&main.classList.contains('expanded'))sidebar(false);
  if(!ready)e.stopImmediatePropagation();
},true);
document.addEventListener('pointerdown',e=>{
  if(main.hidden)return;
  if(narrow()&&main.classList.contains('expanded')&&!e.target.closest('aside')){
    sidebar(false);e.stopImmediatePropagation();e.preventDefault();
  }
},true);
function tell(message){
  clearTimeout(timer);get('message').textContent=message;get('message').hidden=false;
  timer=setTimeout(()=>get('message').hidden=true,4000);
}
function empty(title,detail='',action=null,caption='重试'){
  ready=false;get('empty').hidden=false;get('filters').hidden=true;
  get('status').textContent=title;get('detail').textContent=detail;
  get('next').hidden=!action;get('next').textContent=caption;get('next').onclick=action;
  get('bends').hidden=get('cue').hidden=true;
  if(narrow()&&!get('emptyMenu')){
    const opener=document.createElement('button');opener.id='emptyMenu';opener.textContent='选择线网';opener.onclick=()=>sidebar(true);
    get('empty').append(opener);
  }
}
function cancel(){
  serial++;
  if(worker){worker.terminate();worker=null;}
  if(gesture)endGesture();
  if(get('output').open)get('output').close();
  selecting=false;selection.clear();selectionBox=null;
}
function settings(){
  return {originalColors:get('originalColors').checked,title:get('title').value.trim()||'我的公交线网示意图',aspect:get('aspect').value,
    names:get('names').checked,legend:get('legend').checked};
}
function persist(){
  try{
    model.revision=host.persist(model.schemes,model.revision);
    get('saved').textContent='已自动保存 · 随全量备份导出';
    return true;
  }catch(e){
    get('saved').textContent='保存失败 · '+e.message;
    tell('保存失败，离开前请检查浏览器存储或其他标签页。');return false;
  }
}
function saveScheme(){
  if(!ready||locked||!active)return;
  Object.assign(active,settings(),{mono,initial:structuredClone({...layoutState(state()),selected:[...state().selected]})});
  const serialized=JSON.stringify(active);
  if(lastSave!==serialized&&persist())lastSave=serialized;
}
function menu(){
  get('manage').hidden=!model.schemes.length;
  get('schemes').replaceChildren(...model.schemes.map(s=>new Option(s.name,s.id)));
  if(active)get('schemes').value=active.id;
}
function editor(doc,scheme){
  const initial=scheme?.initial||doc.initial;
  if(!initial.selected.every(id=>doc.plan.lines.some(l=>l.id===id)))throw Error('收录线路已失效，请新建排版。');
  datasets[0]={plan:doc.plan,initial};
  sessions[0]=makeSession(datasets[0]);mono=!!scheme?.mono;
  get('names').checked=scheme?.names!==false;
  get('legend').checked=!!scheme?.legend;
  get('originalColors').checked=!!scheme?.originalColors;
  get('title').value=scheme?.title||'我的公交线网示意图';
  get('aspect').value=scheme?.aspect||'auto';
  get('choose').hidden=true;get('filters').hidden=false;
  get('empty').hidden=true;
  lastSave=scheme?JSON.stringify(scheme):'';
  ready=true;
  draw(true);sidebar(false);
}
paper.style.background=PublicSheet.paperColor;
const renderBoard=draw;
draw=function(reset){
  if(!ready)return;
  if(!locked)for(const line of datasets[0].plan.lines)line.ink=get('originalColors').checked?line.designColor:null;
  renderBoard(reset);
  PublicSheet.soften(paper.firstElementChild);
  if(locked){
    derived=true;selecting=false;selection.clear();
    paper.classList.add('derived');
    get('hint').textContent=coverage?'单色图仅表示线网覆盖，不能据此判断直达或换乘。':'点击路号高亮线路，再点一次取消。高亮不影响整图导出。';
    for(const check of get('list').querySelectorAll('input'))check.remove();
  }
  get('listTitle').textContent=(locked?'全部线路':'收录线路')+' · '+state().selected.size;
  get('all').disabled=locked;
  get('select').disabled=derived;
  get('undo').disabled=derived||!state().history.length;
  saveScheme();
};
get('originalColors').onchange=()=>draw();
for(const id of ['names','legend','title','aspect'])get(id).oninput=saveScheme;
for(const b of buttons)b.onclick=()=>{if(b.dataset.src!==model.source)host.source(b.dataset.src);};
get('copy').onclick=()=>host.copy(model.source);
async function preset(key){
  if(!presets.has(key))presets.set(key,await host.loadGuide(key));
  return structuredClone(presets.get(key));
}
function choice(ids){
  cancel();active=null;
  if(!model.lines.length){
    empty('还没有可制图的线路',model.skips.length?model.skips.join('\n'):'可从四季秋或游戏原版复制线路，也可以自己设计。',()=>host.design(),'前往线路设计');
    sidebar(false);
    return;
  }
  get('choose').hidden=false;
  get('name').value='线网方案 '+(model.schemes.length+1);
  const selected=new Set(ids||model.lines.map(l=>l.id));
  const refresh=()=>{
    const lines=model.lines.filter(l=>selected.has(l.id));
    get('count').textContent='已选 '+lines.length+' 条线路 · '+lines.reduce((n,l)=>n+l.directions.length,0)+' 个方向';
    get('generate').disabled=!lines.length;
  };
  get('choices').replaceChildren(...window.sortGuideLines(model.lines).map(l=>{
    const row=document.createElement('label'),box=document.createElement('input'),n=document.createElement('small');
    row.dataset.routeKey=l.id;box.type='checkbox';box.checked=selected.has(l.id);
    box.onchange=()=>{if(box.checked)selected.add(l.id);else selected.delete(l.id);refresh();};
    n.textContent=l.directions.length+' 个方向';row.append(box,l.name,n);return row;
  }));
  for(const [id,on] of [['checkAll',true],['checkNone',false]])get(id).onclick=()=>{
    for(const input of get('choices').querySelectorAll('input')){input.checked=on;input.onchange();}
  };
  get('excluded').hidden=!model.skips.length;
  get('skips').textContent=model.skips.join('\n');
  get('cancel').hidden=!model.schemes.length;
  get('choose').onsubmit=e=>{
    e.preventDefault();
    if(selected.size)generate(model.lines.filter(l=>selected.has(l.id)).map(l=>l.id),get('name').value.trim()||'线网方案');
  };
  refresh();empty('选择要绘制的线路','生成初稿后，可拖动站点、文字和线段调整排版。',()=>sidebar(true),'选择线路');
  get('next').hidden=!narrow();sidebar(true);
}
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
// 旧导视排版仍须通过签名校验。仅把本次迁移的编号还原到签名时的写法。
async function layoutSignature(version,lines,poles,original=id=>id){
  const roads=refs=>refs?.map(ref=>typeof ref==='string'?original(ref):{...ref,id:original(ref.id)});
  const routes=lines.map(l=>[l.id,l.directions.map(d=>[d.id,d.stopIds.map(original),roads(d.roads)])]);
  const stops=poles.map(p=>[original(p.id),original(p.group),p.x,p.y,original(p.snap?.road),p.snap?.arc]);
  return digest([version,routes,stops.sort((a,b)=>a[0].localeCompare(b[0]))]);
}
async function matchesPriorLayout(existing,lines,poles){
  const original=host.originalIds(existing.signatureVersion);
  if(!original)return false;
  return existing.signature===await layoutSignature(existing.signatureVersion,lines,poles,original);
}
function calculate(lines,poles){
  return new Promise((resolve,reject)=>{
    const task=worker=new Worker('worker.js');
    task.onmessage=({data})=>{
      task.terminate();worker=null;
      if(data.error)reject(Error(data.error));else resolve(data.drawing);
    };
    task.onerror=e=>{task.terminate();worker=null;reject(Error(e.message||'自动排版失败'));};
    task.postMessage({lines,poles,traffic:host.traffic()});
  });
}
async function generate(ids,name,existing=null,template=null){
  cancel();const ticket=serial;
  sidebar(false);active=existing;menu();
  get('choose').hidden=true;
  empty('正在排版…',ids.length+' 条线路 · 正在整理共线区间和站名',()=>choice(ids),'取消');
  try{
    const lines=ids.map(id=>model.lines.find(l=>l.id===id));
    if(lines.some(l=>!l))throw Error('部分线路已删除或没有完整方向。');
    const used=new Set(lines.flatMap(l=>l.directions.flatMap(d=>d.stopIds)));
    const poles=model.poles.filter(p=>used.has(p.id));
    const signature=await layoutSignature(model.version,lines,poles);
    const matches=!existing||signature===existing.signature||await matchesPriorLayout(existing,lines,poles);
    if(ticket!==serial)return;
    if(!matches)throw Error('线路、站位或数据版本已变化。原排版仍会保留。');
    let doc,byId=new Map(lines.map(l=>[l.id,l]));
    if(template&&['mikumo','game'].includes(template.source)){
      const original=await preset(template.source);
      if(ticket!==serial)return;
      if(original.plan.lines.length===ids.length&&original.plan.lines.every(l=>byId.has(template.map[l.id]))){
        doc=original;byId=new Map(doc.plan.lines.map(l=>[l.id,byId.get(template.map[l.id])]));
      }else template=null;
    }else template=null;
    if(!doc){
      if(!drafts.has(signature)){
        const fresh=await calculate(lines,poles);
        if(ticket!==serial)return;
        if(drafts.size>=6)drafts.delete(drafts.keys().next().value);
        drafts.set(signature,fresh);
      }
      doc=structuredClone(drafts.get(signature));
    }
    const names=new Map(poles.map(p=>[p.group,p.name]));
    for(const line of doc.plan.lines){
      const l=byId.get(line.id);
      line.name=l.name;
      if(/^#[0-9a-f]{6}$/i.test(l.color))line.designColor=l.color;
    }
    for(const n of doc.plan.nodes){
      if(n.pair){
        for(const item of n.pair)item.name=names.get(item.id)||item.name;
        n.name=n.pair.map(i=>i.name).join('/');
      }else if(n.name)n.name=names.get(n.id)||n.name;
    }
    if(existing){
      MetroProject.read({plan:doc.plan,initial:existing.initial,source:'mine'});
      existing.signature=signature;
      delete existing.signatureVersion;
      sessionStorage.setItem('guide.last',existing.id);
    }else{
      active={id:crypto.randomUUID(),name,signature,ids,template,title:'我的公交线网示意图',initial:doc.initial};
      model.schemes.push(active);menu();
      sessionStorage.setItem('guide.last',active.id);
    }
    editor(doc,active);
  }catch(e){
    if(ticket!==serial)return;
    if(!existing&&active){model.schemes=model.schemes.filter(s=>s!==active);active=null;menu();}
    empty(existing?'这份排版需要核对':'暂时无法排版',e.message,()=>choice(ids),'重新选线');
  }
}
function openScheme(s){return generate(s.ids,s.name,s,s.template);}
get('schemes').onchange=()=>openScheme(model.schemes.find(s=>s.id===get('schemes').value));
get('create').onclick=()=>choice();
get('cancel').onclick=()=>openScheme(model.schemes.find(s=>s.id===sessionStorage.getItem('guide.last'))||model.schemes[0]);
get('rename').onclick=()=>{
  if(!active)return;
  const value=prompt('方案名称',active.name)?.trim();
  if(value){active.name=value.slice(0,32);menu();persist();}
};
get('duplicate').onclick=()=>{
  if(!active||!ready)return;
  const next=structuredClone(active);next.id=crypto.randomUUID();next.name+=' · 副本';
  model.schemes.push(next);persist();openScheme(next);
};
get('remove').onclick=()=>{
  if(!active||!confirm('删除排版「'+active.name+'」？线路和站点将保留。'))return;
  model.schemes=model.schemes.filter(s=>s!==active);
  if(!persist())return;
  active=null;menu();
  if(model.schemes.length)openScheme(model.schemes[0]);else choice();
};
window.updateAuthor=(value,revision)=>{if(model){model.author=value;model.revision=revision;}};
window.openGuide=async()=>{
  cancel();const ticket=serial;
  if(main.hidden)return window.refreshSigns();
  model=host.snapshot();const key=model.source;
  active=null;locked=key!=='mine';
  document.body.classList.toggle('locked',locked);
  for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.src===key);
  get('personal').hidden=locked;get('preset').hidden=!locked;
  get('choose').hidden=true;get('saved').textContent='';
  if(!locked){
    get('saved').textContent=model.schemes.length?'保存在本浏览器 · 随全量备份导出':'';
    menu();
    if(model.copy?.ids.length)return generate(model.copy.ids,labels[model.copy.source]+' · 副本',null,model.copy);
    const scheme=model.schemes.find(s=>s.id===sessionStorage.getItem('guide.last'))||model.schemes.at(-1);
    if(scheme)return openScheme(scheme);
    return choice();
  }
  empty('正在加载示意图…');
  try{
    const doc=await preset(key);
    if(ticket!==serial)return;
    version=doc.networkVersion;
    get('heading').textContent='线网示意图';
    get('intro').textContent=labels[key]+' '+version+' · 整网预览。复制后可选线和调整排版。';
    editor(doc,null);
  }catch(e){empty('无法加载示意图',e.message,openGuide);}
};
get('download').onclick=()=>{
  if(!ready)return;
  try{
    const personal=!locked;
    const settingsForMap=personal?settings():{title:'海特洛市公交全线路图',aspect:'auto',names:true,legend:false};
    const author=personal?model.author:'';
    const sheet=PublicSheet.create(picture,graph,{...settingsForMap,author,coverage,source:labels[model.source]+(personal?'':' '+version)});
    const stem=MetroProject.filename((personal?settingsForMap.title:labels[model.source]+'公交线网示意图')+(coverage?'覆盖图':''));
    get('size').textContent=sheet.wide+' × '+sheet.high+' px';
    get('proof').src=proofUrl=URL.createObjectURL(new Blob([sheet.svg],{type:'image/svg+xml'}));
    get('svg').onclick=()=>download(stem+'.svg',sheet.svg,'image/svg+xml');
    get('png').onclick=async()=>{
      get('png').disabled=true;
      try{
        const link=document.createElement('a');link.download=stem+'.png';
        link.href=await PublicSheet.png(sheet,author);link.click();
      }catch(e){get('size').textContent=e.message;}finally{get('png').disabled=false;}
    };
    get('output').showModal();
  }catch(e){tell(e.message);}
};
get('output').onclose=()=>{if(!get('output').open){URL.revokeObjectURL(proofUrl);get('proof').removeAttribute('src');}};
document.querySelector('[data-close]').onclick=()=>get('output').close();
openGuide();
