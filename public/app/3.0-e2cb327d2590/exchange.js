function entries(title,items){
  const details=el('details');details.append(el('summary','',title+'（'+items.length+'）'),...items.map(x=>el('div','hint',x)));return details;
}
function authorEntry(optional=false,value=optional?'':project.author||''){
  const name=input(value);
  name.name='design-author';name.required=!optional;name.autocomplete='nickname';
  if(optional)name.placeholder='留空即不署名';
  const hint=el('small','muted'),node=field(optional?'二创作者（选填）':'二创作者',name);node.append(hint);
  function validate(){
    const value=name.value.trim(),why=optional&&!value?'':RouteFormat.authorError(value);
    name.setCustomValidity(why);
    hint.textContent='3–16 个等效半角字符，汉字计 2 个 · 当前 '+RouteFormat.nameLength(value);
    return value;
  }
  name.addEventListener('input',validate);validate();
  return {node,commit(){
    const value=validate();if(!name.reportValidity())return null;
    if(value&&project.author!==value){project.author=value;save();}
    return value;
  }};
}
async function exportLocalJSON(name,create,done){
  try{let value=await create();if(!PUBLIC&&value.方向){value=EditingFormat.line(value,EditingFormat.transport(sessionNetwork()),P.version);}download(value,name);done?.();}
  catch(e){toast(e.message);}
}
async function exportTransport(onlyChanges,notify){
  const stationPage=frames.get('stations')?.contentWindow;
  try{
    const current=editingTransport(stationPage?.stationExportData?.()), atRevision=revision;
    let file=current, name='交通.json';
    if(onlyChanges){
      file=await TransportChanges.create(bundle.transportBase,current);
      if(!Object.keys(file.changes).length){
        if(atRevision===revision)stationPage?.stationExported?.();
        notify('与载入底稿一致，没有需要导出的变更');return;
      }
      name='交通变更.json';
    }
    download(file,name);
    if(atRevision===revision)stationPage?.stationExported?.();
    notify('已导出'+name);
  }catch(error){notify(error.message);}
}
function exportBackup(finish=closeDialog){
  const {file,skipped}=PUBLIC?{file:P.workBackup(project,net.meta.数据版本),skipped:[]}:P.backup(project,baseIds,net.meta.数据版本);
  const count=file.线路.reduce((n,l)=>n+l.方向.length,0);
  const entry=PUBLIC?authorEntry(true,project.author||''):null;
  dialog(PUBLIC?'导出全量设计备份':'导出当前线路库',el('p','',file.线路.length+' 条线路 · '+count+' 个方向 · '+file.站台组.length+' 个自定义站组'),...(entry?[entry.node]:[]),
    PUBLIC?el('p','hint','工作备份包含未完成的方向、待核对走向和未放置站台的站组。'):el('p','hint','自用版维护的基础站点、吸附、原始坐标及路网，请在对应工作台单独导出交给 agent。'),
    ...(skipped.length?[entries('以下草稿未纳入',skipped)]:[]),box('actions dialog-actions',button('取消',finish),button('下载 JSON',()=>{
      if(entry){const author=entry.commit();if(author===null)return;if(author)file.二创作者=author;else delete file.二创作者;}
      else delete file.二创作者;
      let payload=file;
      if(!PUBLIC){
        const current=editingTransport(),groups=new Map(current.stationGroups.map(g=>[g.id,g]));
        payload={datasetId:'haita.workshop.lines',schemaVersion:1,workshopVersion:P.version,baseDataVersion:current.dataVersion,
          groups:file.站台组.map(g=>({...groups.get(g.id),...(g.原自建组号?{originalGroupId:g.原自建组号}:{})})),
          lines:file.线路.map(l=>EditingFormat.line(l,current,P.version))};
      }
      download(payload,'海塔地图-'+(PUBLIC?'全量设计':'本地线路库')+'-'+new Date().toISOString().slice(0,10)+'.json');finish();
    },'primary')));
}
function cleanupDialog(choice={groups:false,lines:false,other:false}){
  const usage=P.stationUsage(project.groups,project.lines);
  const referenced=project.groups.filter(g=>usage.has(g.id));
  const directions=project.lines.reduce((count,l)=>count+l.方向.length,0);
  const options=box(''),preview=box('split'),error=el('p','hint');
  preview.setAttribute('aria-live','polite');error.setAttribute('role','alert');
  const backup=button('先导出备份',()=>exportBackup(()=>cleanupDialog(choice)));
  backup.disabled=unreadableDesign;
  const apply=button('确认清理',commit,'danger');
  let next,writeDesign;
  for(const [key,title] of [['groups','自定义站点'],['lines','自定义线路'],['other','其他信息（作者署名、使用说明同意记录）']]){
    options.append(check(title,choice[key],on=>{choice[key]=on;refresh();}));
  }
  function refresh(){
    preview.replaceChildren();error.textContent='';apply.disabled=true;
    const all=choice.groups&&choice.lines&&choice.other;
    if(unreadableDesign&&!all){
      preview.append(el('p','','本地设计无法读取，数量未知。请同时勾选三项以清空全部本地数据。'));return;
    }
    const keep=choice.lines?[]:referenced;
    next=all?P.empty():{...project};
    if(choice.groups)next.groups=keep;
    if(choice.lines)next.lines=[];
    if(choice.other)delete next.author;
    const removedGroups=project.groups.length-next.groups.length;
    writeDesign=removedGroups>0 || project.lines.length>next.lines.length ||
      (choice.other&&Object.hasOwn(project,'author')) || (all&&storageBase!==null);
    if(unreadableDesign)preview.append(el('p','','将清空无法读取的本地设计，站组和线路数量未知。'));
    else{
      if(choice.groups){
        const retained=keep.length?'，保留 '+keep.length+' 个被线路使用的站组':'';
        preview.append(el('p','','将清理 '+removedGroups+' 个自定义站组及其站台'+retained+'。'));
        if(keep.length)preview.append(entries('查看站组及引用方向',
          keep.map(g=>g.name+'（'+g.id+'） · '+usage.get(g.id).join('、'))));
      }
      if(choice.lines)preview.append(el('p','','将清理 '+project.lines.length+' 条线路、'+directions+' 个方向，含草稿。'));
    }
    let hasAgreement=false;
    if(choice.other){
      try{hasAgreement=localStorage.getItem(AGREEMENT)!==null;}
      catch{error.textContent='无法访问浏览器存储。';return;}
      const fields=[];
      if(Object.hasOwn(project,'author'))fields.push('作者署名');
      if(hasAgreement)fields.push('使用说明同意记录');
      if(fields.length)preview.append(el('p','','将清理'+fields.join('和')+'。'));
      else if(!unreadableDesign)preview.append(el('p','','当前没有已保存的其他信息。'));
      if(hasAgreement)preview.append(el('small','muted','下次打开工坊时需重新同意使用说明。'));
    }
    preview.hidden=!choice.groups&&!choice.lines&&!choice.other;
    apply.disabled=!writeDesign&&!hasAgreement;
  }
  function commit(){
    try{persistCleanup(next,writeDesign,choice.other);}
    catch(e){error.textContent=e.name==='Error'?e.message:'浏览器存储操作失败，请重试。';return;}
    project=next;revision++;
    if(choice.groups||choice.lines)history.length=0;
    else for(const snapshot of history)delete snapshot.author;
    if(choice.lines){selectedKey='';selectedRoute='';seqIndex=-1;focused=false;if(tab==='editor')mode='';}
    if(choice.groups&&selectedGroup&&!next.groups.some(g=>g.id===selectedGroup)&&!net.stationGroups.some(g=>g.id===selectedGroup)){
      selectedGroup='';selectedPole='';if(tab==='stations')mode='';
    }
    indexStations();closeDialog();render();
    $('save-status').textContent='已清理所选本地数据';toast('已清理所选本地数据');
  }
  refresh();
  dialog('清理本地数据',options,preview,el('p','hint','清理后无法撤销。备份仅收录完整方向和完整自定义站组，未完成的草稿也会随所选类别清除。'),
    error,box('actions dialog-actions',button('取消',closeDialog),backup,apply));
}
function describe(obj){
  if(obj.poles)return obj.name+'\n'+obj.poles.map(p=>p.id+'  ('+p.x+', '+p.y+')').join('\n');
  if(obj.stops)return (obj.标签||obj.route)+'\n'+obj.stops.join(' → ')+'\n途径点 '+(obj.途径点?.length||0)+' / 走向 '+(obj.path?.length||0)+' 点'+(obj.首末班?'\n'+JSON.stringify(obj.首末班):'');
  return Object.values(obj).join(' · ');
}
async function importFiles(){
  const files=[];
  try{
    for(const f of $('files').files){let v=JSON.parse((await f.text()).replace(/^\uFEFF/,''));
      if(typeof HaitaPublic!=='undefined')v=HaitaPublic.prepareBackup(v,net,routing,bundle.transportBase);
      if((!PUBLIC || bundle.transportBase) && v.schemaVersion===1 && (v.directions||v.lines)){
        const editing=PUBLIC?{...bundle.transportBase}:editingTransport();
        StationIds.checkSource(v.baseDataVersion??v.dependencies?.[0]?.baseDataVersion,editing.dataVersion,net.stationRegistryMeta.兼容);
        const incoming=v.groups||[],replacing=new Set(incoming.map(g=>g.id));
        editing.stationGroups=editing.stationGroups.filter(g=>!replacing.has(g.id)).concat(incoming);
        const reader=HaitaRoutes.routeReader(editing);
        const groups=incoming.map(g=>({id:g.id,name:g.name,类:'D',...(g.originalGroupId?{原自建组号:g.originalGroupId}:{}),poles:g.poles.map(p=>({id:p.id,x:p.point[0],y:p.point[1],snap:p.snap?{...HaitaSchema.resolveSnap(p,reader.metrics.get(p.snap.roadId)),...(p.editing?.manualHeading?{manualHeading:p.editing.manualHeading}:{})}:null}))}));
        v={格式版本:2,工坊版本:v.workshopVersion,数据版本:editing.dataVersion,站台组:groups,线路:(v.lines||[v]).map(l=>EditingFormat.lineView({...l,baseDataVersion:editing.dataVersion},reader))};
      }files.push(P.unpack(v,f.name));}
    if(!files.length)return;
    importPreview(files);
  }catch(e){dialog('无法导入',el('p','',e.message),button('关闭',closeDialog));}
}
function importPreview(files,replace=false,decisions={}){
  let plan;
  try{
    const policy=net.stationRegistryMeta.兼容;
    for(const file of files)P.checkFile(file,net.meta.数据版本,policy);
    const unknown=files.filter(P.needsSource);
    if(unknown.some(f=>!f.assumedVersion)){
      const choices=unknown.map(file=>{
        const versions=new Set([policy.最低数据版本,...StationIds.presetVersions(net.stationGroups).values(),net.meta.数据版本]);
        versions.delete(policy.早期无版本站号);
        const input=select([['','请选择…'],[policy.早期无版本站号,'早期站号（首批预设 D 站启用前）'],...[...versions].map(v=>[v,v+' 站号'])],file.assumedVersion||'');
        input.onchange=()=>{file.assumedVersion=input.value;next.disabled=unknown.some(f=>!f.assumedVersion);};
        return field(file.name,input);
      });
      const next=button('预览导入',()=>importPreview(files,replace,decisions),'primary');next.disabled=true;
      dialog('选择旧文件使用的站号',el('p','','以下文件缺少数据版本。请核对原来的站册，选择后可预览站位和编号冲突。'),...choices,box('actions',button('取消导入',closeDialog),next));return;
    }
    plan=P.plan(project,files,{base:baseIds,baseStations:[...baseIds].map(id=>stations.get(id)),replace,decisions,publicMode:PUBLIC,routing,presets:StationIds.presetVersions(net.stationGroups),dataVersion:net.meta.数据版本,registry:net.stationRegistryMeta,roadAliases:PUBLIC?net.旧号映射?.路段:undefined});
  }
  catch(e){dialog('无法应用此导入方案',el('p','',e.message),box('actions',button('取消导入',closeDialog),...(Object.keys(decisions).length?[button('重新选择',()=>importPreview(files,replace,{}))]:[])));return;}
  const body=box('',el('p','muted',files.map(f=>f.name+'（'+(f.full?'全量格式 '+f.format:'兼容旧格式')+' · 工坊 '+f.version+' · 数据 '+(f.dataVersion||(f.assumedVersion?'手选 '+f.assumedVersion:'随线路记录'))+'）').join(' / ')));
  if(files.some(P.needsSource))body.append(button('重选旧文件站号',()=>{files.forEach(f=>delete f.assumedVersion);importPreview(files,replace,{});}));
  const options=select([['merge','合并到当前设计'],...(files.length===1&&files[0].full?[['replace','用备份替换全部当前设计']]:[])],replace?'replace':'merge');
  options.onchange=()=>importPreview(files,options.value==='replace',{});
  body.append(field('导入方式',options));
  if(replace){
    const lineKeys=new Set(plan.project.lines.map(P.lineKey)),dirKeys=new Set(plan.project.lines.flatMap(l=>l.方向.map(d=>P.lineKey(l)+'/'+d.route))),groupIds=new Set(plan.project.groups.map(g=>g.id));
    const removed=[...project.lines.filter(l=>!lineKeys.has(P.lineKey(l))).map(l=>'线路 '+l.路号),
      ...project.lines.flatMap(l=>l.方向.filter(d=>!dirKeys.has(P.lineKey(l)+'/'+d.route)).map(d=>'方向 '+l.路号+' '+d.route)),
      ...project.groups.filter(g=>!groupIds.has(g.id)).map(g=>'站组 '+g.name+' '+g.id)];
    body.append(el('p','badge','将清空当前设计（含草稿），再载入此备份。'),entries('当前独有、替换后移除的内容',removed));
  }
  body.append(el('p','','纳入 '+plan.addedGroups+' 个新增站组、'+plan.addedDirections+' 个新增方向；'+plan.same+' 条相同记录。'));
  if(plan.skipped.length)body.append(entries('跳过的内容和原因',plan.skipped));
  if(plan.nearby.length){
    body.append(el('h3','','与已有站位冲突'),el('p','hint','不同站组在同一路段同向须相距至少 30 米。两个站位都在路口节点时，只禁止占用同一节点。请选择要复用的已有站位，或跳过站位及引用它的导入方向。'));
    for(const c of plan.nearby){
      const choice=select([['','选择处理方式…'],...c.matches.map(m=>[m.id,RoadRouting.matchLabel(m)]),['skip','跳过此站位']],c.resolved?decisions[c.key]:'');
      choice.onchange=()=>{decisions[c.key]=choice.value;importPreview(files,replace,decisions);};
      body.append(field(c.name+' · '+c.source,choice));
    }
  }
  const missingAfter=P.allIds(baseIds,plan.project.groups);
  const broken=project.lines.flatMap(l=>l.方向.filter(d=>d.stops.every(id=>stations.has(id))&&d.stops.some(id=>!missingAfter.has(id))).map(d=>l.路号+' '+d.route));
  if(!replace&&broken.length)body.append(entries('采用当前选择后将缺站的已有方向',broken));
  if(plan.conflicts.length){
    body.append(el('h3','',plan.conflicts.length+' 处冲突'),button('所有冲突保留当前内容',()=>all('keep')),button('仅冲突项全部采用导入内容',()=>all('incoming')));
    function all(mode){for(const c of plan.conflicts)if(mode!=='incoming'||c.allowIncoming)decisions[c.key]=mode;importPreview(files,replace,decisions);}
    for(const c of plan.conflicts){
      const card=box('card',el('h3','',c.title));
      const preview=box('compare',box('',el('small','','当前'),el('pre','',describe(c.before))),box('',el('small','','导入'),el('pre','',describe(c.after))));
      const diff=el('details');diff.append(el('summary','','查看详细数据'),box('compare',el('pre','',JSON.stringify(c.before,null,1)),el('pre','',JSON.stringify(c.after,null,1))));
      const choice=select([['','选择处理方式…'],['keep','保留当前项'],...(c.allowIncoming?[['incoming','采用导入项']]:[]),['both','两者都保留，分配新编号']],decisions[c.key]||'');
      choice.onchange=()=>{decisions[c.key]=choice.value;importPreview(files,replace,decisions);};card.append(preview,diff,choice);body.append(card);
    }
  }
  const apply=button(replace?'确认替换全部设计':'确认合并',()=>{
    checkpoint();
    // 当前站点定义被覆盖时，已有走向继续保留，提醒核对相应方向。
    const old=stations,previous=project.groups;project=plan.project;indexStations();syncImportedStations(previous);const changed=new Set();
    for(const [id,s] of old){const n=stations.get(id);if(!n||n.x!==s.x||n.y!==s.y||!P.equal(n.snap,s.snap))changed.add(id);}
    if(!replace)reviewStops(changed);
    selectedKey='';selectedRoute='';mode='';focused=false;save();closeDialog();changeTab('overview');fitMap();toast('已导入 · 跳过 '+plan.skipped.length+' 项');
  },replace?'danger':'primary');
  apply.disabled=plan.conflicts.some(c=>!decisions[c.key])||plan.nearby.some(c=>!c.resolved);
  const scroll=$('dialog').scrollTop;
  dialog('导入设计',body,box('actions dialog-actions',button('取消导入',closeDialog),apply));$('dialog').scrollTop=scroll;
}
async function makeImages(title,create,{author,previewOptions}={}){
  const current=revision;
  dialog('正在制作图片',el('p','',title+' · 正在绘制底图与线路…'),button('取消',closeDialog));
  const marker=$('dialog-body').firstChild;
  await new Promise(resolve=>setTimeout(resolve,45));
  try{
    const result=await create();if(!$('dialog').open||marker!==$('dialog-body').firstChild)return;
    if(current!==revision)throw Error('设计已变动，请重新生成。');
    const body=box('');
    if(previewOptions)body.append(previewOptions());
    for(const [name,canvas] of result){
      const url=PUBLIC?ImageWatermark.exportPNG(canvas,author)
        :author?ImageWatermark.authorPNG(canvas,author):canvas.toDataURL('image/png');
      const im=el('img');im.src=url;im.alt=name;
      const a=el('a','download','下载 '+name+' PNG');a.href=url;a.download=name+'.png';body.append(im,a);
    }
    dialog('图片预览',body,box('actions dialog-actions',button('完成',closeDialog)));
  }catch(e){if(marker===$('dialog-body').firstChild)dialog('出图未完成',el('p','',e.message),button('关闭',closeDialog));}
}
function posterSelection(){
  const titleInput=input(WorkshopRender.networkTitle);
  titleInput.name='network-title';titleInput.placeholder=WorkshopRender.networkTitle;
  let showNames=showOverviewNames;
  const selected=new Set(project.lines.filter(l=>PUBLIC||l.scope==='公交').map(P.lineKey));
  const choices=box('scroll'),summary=el('p','muted'),skips=box(''),ids=activeIds();
  let valid=[];
  function preview(){
    const title=titleInput.value.trim()||WorkshopRender.networkTitle;
    return makeImages(title,async()=>[[title,await WorkshopRender.network(valid,stations,baseDraw,{title,showNames,rect:bundle.rect})]],
      {previewOptions:()=>check('显示站名',showNames,on=>{showNames=on;preview();})});
  }
  const make=button('生成汇总图',preview,'primary');
  function refresh(){
    const rejected=[];valid=[];
    for(const l of project.lines.filter(l=>selected.has(P.lineKey(l)))){
      const directions=l.方向.filter(d=>{const why=P.problem(l,d,ids);if(why)rejected.push(l.路号+' '+d.route+' · '+why);return !why;});
      if(directions.length)valid.push({...l,方向:directions});
      if(!l.方向.length)rejected.push(l.路号+' · 缺少方向');
    }
    summary.textContent='本次绘制 '+valid.length+' 条线路、'+valid.reduce((n,l)=>n+l.方向.length,0)+' 个方向';
    skips.replaceChildren(...(rejected.length?[entries('未纳入的草稿',rejected)]:[]));make.disabled=!valid.length;
  }
  for(const l of project.lines){const key=P.lineKey(l);choices.append(check(l.路号+(PUBLIC?'':' · '+l.scope.split('/')[0]),selected.has(key),on=>{if(on)selected.add(key);else selected.delete(key);refresh();}));}
  refresh();dialog('制作线网汇总图',field('汇总图标题',titleInput),check('显示站名',showNames,on=>{showNames=on;}),el('h3','','收录线路'),choices,summary,skips,box('actions dialog-actions',button('取消',closeDialog),make));
}
function singlePoster(l,d){
  const why=P.problem(l,d,activeIds());if(why)return toast('此方向尚不能出图 · '+why);
  const ratio=select([['18:9','18:9'],['16:9','16:9']],'18:9'),angles=[['0','正北朝上'],['90','顺时针 90°'],['-90','逆时针 90°']];
  const landscape=select(angles,'0'),portrait=select(angles,'0');let compass=false;
  const entry=authorEntry(true);
  dialog('制作方向图',entry.node,field('目标比例',ratio),box('pair',field('横版',landscape),field('竖版',portrait)),check('显示正北罗盘',false,x=>compass=x),
    box('actions dialog-actions',button('取消',closeDialog),button('生成线路图',()=>{const author=entry.commit();if(author===null)return;return makeImages(l.路号,async()=>{
      const rect=bundle.rect,result=await Poster.render({path:d.path,stops:d.stops.map(id=>stations.get(id)),title:l.路号,direction:d.标签||d.route,
        sub:'共'+d.stops.length+'站',timing:d.首末班,lineColor:l.线色,creator:PUBLIC?false:undefined,ratio:ratio.value,rotations:{横版:+landscape.value,竖版:+portrait.value},
        author,compass,baseDraw,adapt:true,bounds:rect?[rect[0],rect[1],rect[0]+rect[2],rect[1]+rect[3]]:null});
      return ['横版','竖版'].filter(k=>result[k]).map(k=>[l.路号+'-'+d.route+'-'+k,result[k]]);
    },{author});},'primary')));
}
boot();
