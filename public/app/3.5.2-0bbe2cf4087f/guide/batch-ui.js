'use strict';
const SignDownloads=(()=>{
 function encoder(author){
  let worker;
  if(location.protocol!=='file:'&&window.Worker&&window.OffscreenCanvas&&window.createImageBitmap){
   try{worker=new Worker('sign-worker.js')}catch{}
  }
  function close(){worker?.terminate();worker=null}
  async function encode(canvas){
   if(!worker)return parent.guideHost.signPNG(canvas,author);
   const bitmap=await createImageBitmap(canvas);
   return new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.blob);
    worker.onerror=()=>{close();parent.guideHost.signPNG(canvas,author).then(resolve,reject)};
    worker.postMessage({bitmap,author},[bitmap]);
   });
  }
  return {close,encode};
 }
 async function encode(canvas){
  const task=encoder(parent.guideHost.signAuthor);
  try{return await task.encode(canvas)}finally{task.close()}
 }
 function install(){
  const $=id=>document.getElementById(id);
  const button=document.createElement('button');
  button.id='signBatch';button.textContent='批量下载';button.disabled=true;
  $('signDownload').before(button);
  const dlg=document.createElement('dialog');dlg.id='signBatchDialog';
  dlg.setAttribute('aria-labelledby','batchTitle');
  dlg.innerHTML='<div class="dialog-top"><b id="batchTitle"></b><span class="grow"></span><button id="batchClose">关闭</button></div>'+
   '<div class="batch-body"><div id="batchModes" class="sources"></div><p id="batchHint"></p>'+
   '<div id="batchActions" class="row"><b id="batchCount" class="grow"></b><button id="batchAll">全选</button><button id="batchNone">清空</button></div>'+
   '<div id="batchOptions"></div><div id="batchIssues"></div><div id="batchProgress" hidden><progress></progress><p role="status"></p></div></div>'+
   '<div class="dialog-bottom"><span id="batchSummary" class="grow" aria-live="polite"></span><button id="batchStart" class="primary">下载</button></div>';
  document.body.append(dlg);
  let network,settings,preview,options,plan,mode,choices,running=false,cancelled=false;
  const selected=new Set();
  function reset(){
   button.disabled=true;
   if(dlg.open){cancelled=true;dlg.close()}
  }
  function bind(net,getOptions,refresh){
   network=net;settings=getOptions;preview=refresh;
   button.disabled=!net.lines.length||running;
  }
  function paint(){
   const all=mode==='all';
   $('batchOptions').replaceChildren();$('batchOptions').hidden=all;$('batchActions').hidden=all;
   for(const [id,text] of choices){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.value=id;box.checked=selected.has(id);
    box.onchange=()=>{if(box.checked)selected.add(id);else selected.delete(id);count()};
    label.append(box,document.createTextNode(text));$('batchOptions').append(label);
   }
   count();
  }
  function selectMode(next){
   mode=next;selected.clear();
   for(const b of $('batchModes').children)b.setAttribute('aria-pressed',b.value===mode);
   const plate=options.kind==='plate';
   choices=mode==='all'?[]:mode==='line'?network.lines.map(l=>[l.id,l.name]):
    [...new Set(SignBatch.poles(network).map(p=>p.area))].sort((a,b)=>a.localeCompare(b,'zh-CN')).map(v=>[v,v]);
   const hint=plate?'每面 '+options.slots+' 格，按当前顺序导出所有面。'+(mode==='line'?'收录所选线路停靠的全部站杆，保留同杆其他线路，重复站杆只收录一次。':
    mode==='area'?'按站杆所在地选择一级区域，郊区和特殊区域合并。':'收录当前线网所有有线路停靠的站杆。'):
    options.kind==='sticker'?'每条线路一张。多于两个方向时，当前线路沿用预览配对，其他线路取前两个方向。':
    '包含所选线路全部方向。首站仅到站，其余各站均有途中和到站两张图，途中按下一站编号。';
   $('batchHint').textContent=hint;
   paint();
  }
  function count(){
   $('batchCount').textContent='已选 '+selected.size+' / '+choices.length+(mode==='area'?' 个区域':' 条线路');
   plan=SignBatch.plan(network,options,mode,selected);
   const issues=$('batchIssues');issues.replaceChildren();
   const {jobs,skipped,hidden,invalid}=plan;
   if(invalid.length){
    const note=document.createElement('p');note.textContent='调整超长简称后可重新计算，最多 6 个半角字符。';issues.append(note);
    for(const l of invalid){
     const label=document.createElement('label'),input=document.createElement('input');
     label.textContent=l.name;input.value=options.aliases[l.id]??l.name.replace(/路$/,'');
     input.onchange=()=>{if(input.value.trim())options.aliases[l.id]=input.value.trim();else delete options.aliases[l.id];preview();count()};
     label.append(input);issues.append(label);
    }
   }
   for(const [rows,title] of [[skipped,'超限跳过'],[hidden,'隐藏公交换乘']]){
    if(!rows.length)continue;
    const details=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=title+' · '+rows.length+' 项';details.append(summary);
    const groups=new Map();
    for(const r of rows){if(!groups.has(r.message))groups.set(r.message,new Set());groups.get(r.message).add(r.subject)}
    for(const [message,items] of groups){
     const p=document.createElement('p');p.textContent=[...items].join('、')+'　'+message;details.append(p);
    }
    issues.append(details);
   }
   $('batchSummary').textContent='可下载 '+jobs.length+' 张'+(jobs.length>1?' · ZIP':'');
   $('batchStart').disabled=!jobs.length;
   $('batchStart').textContent=jobs.length>1?'下载 ZIP':'下载 PNG';
  }
  button.onclick=()=>{
   options=settings();const plate=options.kind==='plate';
   $('batchTitle').textContent='批量下载 · '+SignModel.templates[options.kind].title;
   $('batchModes').replaceChildren();$('batchModes').hidden=!plate;
   if(plate)for(const [id,text] of [['area','按一级区域'],['line','按关联线路'],['all','全部站牌']]){
    const b=document.createElement('button');b.textContent=text;b.value=id;b.onclick=()=>selectMode(id);$('batchModes').append(b);
   }
   selectMode(plate?'area':'line');dlg.showModal();
  };
  $('batchAll').onclick=()=>{for(const [id] of choices)selected.add(id);paint()};
  $('batchNone').onclick=()=>{selected.clear();paint()};
  function stop(){
   if(running){cancelled=true;$('batchClose').textContent='正在取消…';return}
   dlg.close();
  }
  $('batchClose').onclick=stop;
  dlg.oncancel=e=>{e.preventDefault();stop()};
  $('batchStart').onclick=async()=>{
   const jobs=plan.jobs,net=network,title=SignModel.templates[options.kind].title;
   if(!jobs.length||running)return;
   const progress=$('batchProgress'),bar=progress.querySelector('progress'),status=progress.querySelector('p');
   const task=encoder(parent.guideHost.signAuthor);
   cancelled=false;running=true;
   const zip=jobs.length>1?SignBatch.archive():null;
   $('batchStart').disabled=true;$('batchClose').textContent='取消生成';
   dlg.classList.add('working');bar.max=jobs.length;bar.value=0;progress.hidden=false;
   let current;
   try{
    await SignRenderer.ready();
    let blob;
    for(const [i,job] of jobs.entries()){
     if(cancelled)break;
     current=job.file;status.textContent='正在生成 '+(i+1)+' / '+jobs.length+'　'+current;
     const sheet=SignRenderer.render(SignModel.prepare(net,job.opts),job.face);
     blob=await SignRenderer.png(sheet,task.encode);
     if(cancelled)break;
     if(zip)await zip.append(current,blob);
     bar.value=i+1;
    }
    if(cancelled){$('batchSummary').textContent='已取消生成';return}
    const a=document.createElement('a'),url=URL.createObjectURL(zip?zip.finish():blob);
    a.href=url;a.download=zip?title+'-'+jobs.length+'张.zip':current;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);dlg.close();
   }catch(e){$('batchSummary').textContent=(current||'')+' '+e.message}
   finally{
    task.close();running=false;button.disabled=!network.lines.length;
    $('batchClose').textContent='关闭';$('batchStart').disabled=false;progress.hidden=true;dlg.classList.remove('working');
   }
  };
  return {bind,reset,encode};
 }
 return {install};
})();
