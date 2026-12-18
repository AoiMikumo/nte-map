'use strict';
(()=>{
 const $=id=>document.getElementById(id),main=document.querySelector('main');
 const nav=$('signNav'),panel=$('signWorkspace'),view=$('signProof'),save=$('signDownload');
 const pub=parent.guideHost;
 const batch=pub?SignDownloads.install():null;
 const order=plateOrder(preview);
 const sources=pub?[['mikumo','四季秋自制'],['game','游戏原版'],['mine','我的线网']]:[['mine','自制线网'],['game','游戏原版']];
 const aliasesBySource=new Map();
 const opts={kind:'metro',lineId:'公交/5',stop:'B15931',slots:5,at:1,arrived:false,aliases:{}};
 const preferences=Object.fromEntries(Object.keys(SignModel.templates).map(k=>[k,{bus:k!=='sticker',train:true,time:true}]));
 let source='mine',coach=false,data,revision=0,network,sheet,filename;
 const positions=new Map();
 const poleQueries={mine:'',game:'',mikumo:''};
 const normalize=s=>s.normalize('NFKC').toLowerCase().trim();
 function poleSearch(wrap,group){
  const filter=document.createElement('input'),result=document.createElement('small');
  filter.type='search';filter.id='sign-search';filter.placeholder='搜索站名、站组或站杆 ID';
  filter.setAttribute('aria-label',filter.placeholder);
  filter.value=poleQueries[source];result.setAttribute('role','status');
  function apply(){
   poleQueries[source]=filter.value;
   const terms=normalize(filter.value).split(/\s+/);
   let count=0;
   for(const b of group.children){
    const text=normalize(b.textContent);
    b.hidden=!terms.every(term=>text.includes(term));
    if(!b.hidden)count++;
   }
   result.textContent=count?'找到 '+count+' 根站杆':'没有匹配的站杆';
   result.hidden=!filter.value.trim();
  }
  filter.oninput=()=>{apply();group.scrollTop=0};
  filter.onkeydown=e=>{
   if(e.isComposing)return;
   const first=group.querySelector('button:not([hidden])');
   if(e.key==='Enter')first?.click();
   if(e.key==='ArrowDown'){e.preventDefault();first?.focus()}
  };
  wrap.append(filter,result);apply();
 }
 function field(title,key,items,value,set){
  const wrap=document.createElement('div'),group=document.createElement('div'),heading=document.createElement('div');
  wrap.className='signField';heading.textContent=title;heading.className='signHeading';
  group.id='sign-'+key;group.setAttribute('role','group');group.setAttribute('aria-label',title);
  const few=items.length<=3&&key!=='pole',direction=key==='direction'||key.startsWith('pair');
  group.className=few?'sources':'signList'+(key==='line'?' lineGrid':'');
  if(key!=='network')wrap.append(heading);
  let selected;
  for(const [id,text,detail] of items){
   const b=document.createElement('button');
   b.type='button';b.value=String(id);b.title=detail?text+' · '+detail:text;
   b.textContent=text;b.setAttribute('aria-pressed',id===value);
   if(id===value)selected=b;
   b.onclick=()=>{
    if(id===value)return;
    if(key==='network'&&pub){pub.source(id);return}
    positions.set(key,group.scrollTop);
    if(key==='network'||key==='line'||direction)positions.clear();
    set(id);update();
    const target=[...$('sign-'+key).children].find(v=>v.getAttribute('aria-pressed')==='true');
    target?.focus({preventScroll:true});
   };
   group.append(b);
  }
  if(key==='pole')poleSearch(wrap,group);
  wrap.append(group);
  if(direction&&selected){
   const detail=document.createElement('small');detail.textContent=selected.title;wrap.append(detail);
  }
  $('signFields').append(wrap);
  group.scrollTop=positions.get(key)||0;
  if(selected&&!selected.hidden&&!few){
   const y=selected.offsetTop;
   if(y<group.scrollTop||y+selected.offsetHeight>group.scrollTop+group.clientHeight)group.scrollTop=y-group.clientHeight/2;
  }
 }
 function toggle(key,title,checked,disabled){
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.id='sign-'+key;
  input.checked=checked;input.disabled=disabled;
  input.onchange=()=>{preferences[opts.kind][key]=input.checked;preview()};
  label.append(input,title);$('signSwitches').append(label);
 }
 function aliases(model){
  const list=$('signNames');
  list.replaceChildren();
  if(model.invalid.length)$('signAliases').open=true;
  const first=new Set([...model.invalid,...model.rows.map(r=>r.l).filter(Boolean),...network.lines]);
  for(const l of first){
   const label=document.createElement('label'),input=document.createElement('input');
   input.type='text';input.value=model.num(l);input.dataset.line=l.id;
   label.classList.toggle('invalid',model.invalid.includes(l));
   input.onchange=()=>{
    if(input.value.trim())opts.aliases[l.id]=input.value.trim();else delete opts.aliases[l.id];
    preview();
   };
   input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)input.blur()};
   label.append(l.name,input);list.append(label);
  }
 }
 async function preview(){
  const key=++revision;
  save.disabled=true;sheet=null;view.replaceChildren();
  const m=SignModel.prepare(network,{...opts,...preferences[opts.kind]});
  const plate=m.kind==='plate',screen=m.kind==='lcd'||m.kind==='pids';
  const subject=plate?m.name(m.stop):m.line?.name||'';
  $('signTitle').textContent=m.title+'　'+subject+(plate&&m.stop?' · '+m.stop:'');
  $('signSize').textContent=(plate?m.rows.length+' 条 · '+m.faces+' 面　':'')+m.width+' × '+m.height+' px';
  order.render(m,opts.orders);
  save.textContent=plate&&m.faces>1?'下载 '+m.faces+' 面 ZIP':'下载 PNG';
  view.setAttribute('role',plate?'group':'img');
  view.className=m.kind;
  view.setAttribute('aria-label',$('signTitle').textContent);
  $('signSwitches').replaceChildren();
  toggle('bus','公交换乘',m.showBus,!!m.busIssues.length);
  toggle('train','电车换乘',preferences[m.kind].train,false);
  const timed=m.rows.some(r=>r.d?.service);
  toggle('time','首站发车时间',timed&&preferences[m.kind].time,!timed);
  $('signInfo').replaceChildren();
  if(data.skips?.length){
   const list=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='未收录的草稿（'+data.skips.length+'）';list.append(summary);
   for(const msg of data.skips){const p=document.createElement('p');p.textContent=msg;list.append(p)}
   $('signInfo').append(list);
  }
  for(const msg of [...m.busIssues,...(timed?[]:['该图暂无首末车数据。'])]){
   const p=document.createElement('p');p.textContent=msg;$('signInfo').append(p);
  }
  aliases(m);
  const fail=msg=>{view.className='empty';view.textContent=msg};
  if(m.errors.length)return fail(m.errors.join('\n'));
  try{
   await SignRenderer.ready();
   if(key!==revision)return;
   const rendered=Array.from({length:m.faces},(_,i)=>()=>SignRenderer.render(m,i));
   if(plate)order.show(view,rendered,download);
   else view.innerHTML=rendered[0]().markup;
   filename=[m.title,subject,...(plate?[m.stop,m.slots+'格']:screen?[m.dir.label||m.dir.id,m.arrived?'本站':'下一站',m.name(m.ids(m.dir)[m.at])]:[])].join('-').replace(/[\\/:*?"<>|]/g,'_')+'.png';
   if(pub)filename=plate?m.stop+'.png':SignBatch.filename(m);
   sheet=rendered;save.disabled=false;
  }catch(error){if(key===revision)fail(error.message)}
 }
 function update(){
  const fields=$('signFields');fields.replaceChildren();
  const rawLines=pub?data.lines.filter(l=>l.scope!=='班车'||coach):source==='game'?data.game:data.lines.filter(l=>l.scope==='公交'||coach&&l.scope==='班车');
  const key=pub?source:source==='game'?'game':'own';
  const lines=parent.RouteSort.sorted(rawLines,key);
  if(!aliasesBySource.has(source))aliasesBySource.set(source,{});
  opts.aliases=aliasesBySource.get(source);
  opts.orders=parent.RouteSort.poles(key);
  network={groups:data.groups,tramLines:data.tramLines,areas:data.areas,lines};
  const names=new Map(data.groups.flatMap(g=>g.poles.map(p=>[p,g.name])));
  field('线网','network',sources,source,v=>{source=v;opts.at=1;opts.pair=null});
  if(source===(pub?'mikumo':'mine')){
   const label=document.createElement('label'),input=document.createElement('input');
   input.id='sign-coach';input.type='checkbox';input.checked=coach;
   input.onchange=()=>{coach=input.checked;opts.pair=null;update()};
   label.append(input,'泊暮班车');fields.append(label);
  }
  if(opts.kind==='plate'){
   const all=[...new Set(lines.flatMap(l=>l.directions.flatMap(d=>d.stopIds)))].sort();
   if(!all.includes(opts.stop))opts.stop=all[0];
   field('站杆','pole',all.map(p=>[p,(names.get(p)||'未知')+' · '+p]),opts.stop,v=>opts.stop=v);
   field('站牌格数','slots',[[5,'五格'],[6,'六格']],opts.slots,v=>opts.slots=Number(v));
  }else{
   const l=lines.find(l=>l.id===opts.lineId)||lines[0];
   opts.lineId=l?.id;
   field('线路','line',lines.map(v=>[v.id,v.name]),opts.lineId,v=>{opts.lineId=v;opts.at=1;opts.pair=null});
   const dirs=l?.directions||[],d=dirs.find(r=>r.id===opts.directionId)||dirs[0];
   opts.directionId=d?.id;
   const choices=dirs.map(r=>[r.id,r.label||r.id,(names.get(r.stopIds.at(-1))||'未完成')+'（'+r.stopIds.length+' 站）']);
   if(opts.kind==='sticker'){
    if(dirs.length>2){
     if(!opts.pair?.every(id=>dirs.some(r=>r.id===id)))opts.pair=dirs.slice(0,2).map(r=>r.id);
     for(let i=0;i<2;i++)field(i?'反向':'正向','pair'+i,choices,opts.pair[i],v=>opts.pair[i]=v);
    }else opts.pair=null;
   }else{
    field('方向','direction',choices,opts.directionId,v=>{opts.directionId=v;opts.at=1});
    field('状态','phase',[[0,'站间行驶'],[1,'到站']],+opts.arrived,v=>opts.arrived=v===1);
    const list=d?.stopIds||[],start=opts.arrived?0:1;
    opts.at=Math.max(start,Math.min(opts.at,list.length-1));
    field(opts.arrived?'本站':'下一站','position',list.map((p,i)=>[i,(i+1)+' · '+(names.get(p)||p)]).slice(start),opts.at,v=>opts.at=Number(v));
   }
  }
  if(batch)batch.bind(network,()=>({...opts,...preferences[opts.kind]}),preview);
  preview();
  if(pub&&!lines.length){
   view.textContent='还没有可制图的线路。请先完成一个方向，或从其他线网复制线路。';
   const edit=document.createElement('button');edit.textContent='前往线路设计';edit.onclick=()=>pub.design();
   $('signInfo').append(edit);
  }
 }
 async function download(index,button){
  if(!sheet)return;
  const current=sheet,name=filename,original=button.textContent;
  const multi=current.length>1,zip=multi&&index==null?SignBatch.archive():null;
  button.disabled=true;
  try{
   let blob,file;
   for(const [i,page] of current.entries()){
    if(index!=null&&i!==index)continue;
    file=multi?name.slice(0,-4)+'-'+String(i+1).padStart(2,'0')+'.png':name;
    if(zip&&sheet===current)button.textContent='正在生成 '+(i+1)+' / '+current.length;
    blob=await SignRenderer.png(page(),batch?.encode);
    if(zip)await zip.append(file,blob);
   }
   const url=URL.createObjectURL(zip?zip.finish():blob);
   const a=document.createElement('a');a.download=zip?name.slice(0,-4)+'.zip':file;a.href=url;a.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch(err){if(pub)tell(err.message);else notice(err.message)}
  finally{if(sheet===current){button.disabled=false;button.textContent=original}}
 }
 save.onclick=()=>download(null,save);
 window.refreshSigns=async()=>{
  if(opts.kind==='metro')return;
  if(pub){
   const key=++revision;
   batch.reset();
   sheet=null;save.disabled=true;view.className='empty';view.textContent='正在读取线网…';
   for(const id of ['signFields','signSwitches','signInfo','signNames','signTitle','signSize'])$(id).replaceChildren();
   try{
    const incoming=await pub.signData();
    if(key!==revision||incoming.source!==pub.current)return;
    if(source!==incoming.source){opts.at=1;opts.pair=null;positions.clear()}
    source=incoming.source;data=incoming;
   }catch(err){
    if(key!==revision)return;
    field('线网','network',sources,pub.current,()=>{});
    view.textContent=err.message;
    const retry=document.createElement('button');retry.textContent='重试';retry.onclick=window.refreshSigns;
    $('signInfo').append(retry);return;
   }
  }else data=parent.WorkshopSession.signData();
  update();
 };
 const metroKey=document.onkeydown;
 for(const b of nav.querySelectorAll('button[data-kind]'))b.onclick=()=>{
  opts.kind=b.dataset.kind;
  for(const item of nav.querySelectorAll('button[data-kind]'))item.setAttribute('aria-pressed',item===b);
  panel.hidden=opts.kind==='metro';main.hidden=!panel.hidden;
  document.onkeydown=panel.hidden?metroKey:null;
  if(panel.hidden){revision++;if(pub)window.openGuide();else draw(false)}
  else{window.refreshSigns();$('signView').scrollTop=0}
 };
})();
