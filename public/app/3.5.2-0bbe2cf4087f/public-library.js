'use strict';
const PublicLibrary=(()=>{
  const N=PublicNetworks,urls=PublicRoutes,prefKey='haita.workshop.browse.v1';
  const cache=new Map(),pending=new Map(),selection=new Map();
  const labels={mikumo:'四季秋自制 · 玩家创作',game:'游戏原版 · 海塔路网复原',mine:'我的线网 · 本机'};
  let source='mine',browse='mine',videos=new Map(),loading=false,error='',turn=0,stamp,copyUndo,retry;
  const shared=()=>tab==='stations'||tab==='roads';
  const readOnly=()=>source!=='mine';
  const sources=()=>shared()?Object.keys(N.names):[source];
  const linesFor=key=>key==='mine'?project.lines:cache.get(key)||[];
  const data=()=>readOnly()?{lines:cache.get(source)||[],groups:[]}:project;
  const viewKey=()=>source+'/'+tab;
  const prefs=()=>{try{return JSON.parse(localStorage.getItem(prefKey))||{};}catch{return {};}};
  const fileMode=()=>location.protocol==='file:';
  function link(){
    const l=focused&&readOnly()?selectedLine():null;
    return urls.path({tab,source,lineId:l?.数字ID,dir:selectedRoute,
      id:tab==='stations'&&net.stationGroups.some(g=>g.id===selectedGroup)?selectedGroup:
        tab==='roads'?PublicRoads.currentId():null});
  }
  function record(replace=false){
    if(fileMode()||loading)return;
    const target=link();
    if(target!==location.pathname+location.search)
      window.history[replace?'replaceState':'pushState'](null,'',target);
  }
  function remember(next,manual){
    const nextPrefs={...prefs(),tab:next};
    if(manual)nextPrefs.source=browse;
    try{localStorage.setItem(prefKey,JSON.stringify(nextPrefs));}catch{}
  }
  async function load(key){
    if(cache.has(key))return cache.get(key);
    if(!pending.has(key)){
      const task=bundle.loadNetwork(key).then(doc=>{
        const lines=N.read(key,doc,bundle.transportBase,routing);
        cache.set(key,lines);
        if(key==='mikumo')bundle.loadVideos().then(doc=>{
          videos=N.videos(doc,lines);
          if(source===key&&tab==='overview'&&!loading&&focused)render();
        }).catch(()=>{videos=new Map();});
        return lines;
      }).finally(()=>pending.delete(key));
      pending.set(key,task);
    }
    return pending.get(key);
  }
  function switchSource(next){
    if(source===next)return;
    selection.set(source,{selectedKey,selectedRoute,focused,selectedGroup,selectedPole});
    const saved=selection.get(next);
    selectedKey=saved?.selectedKey||'';selectedRoute=saved?.selectedRoute||'';
    focused=!!saved?.focused;selectedGroup=saved?.selectedGroup||'';selectedPole=saved?.selectedPole||'';
    mode='';seqIndex=-1;source=next;indexStations();
    PublicRoads.resetFocus();$('sidebar').scrollTop=0;
  }
  function expand(){
    if($('workspace').classList.contains('collapsed'))$('collapse').click();
  }
  // 只有最后一次导航能改变视图。用户切到编辑器时保留先前的浏览来源。
  async function go(target,{manual=false,external=false,locate=false,reset=false}={}){
    const ticket=++turn,next=target.tab;
    views.set(viewKey(),[map.getCenter(),map.getZoom()]);
    browse=target.source||browse;
    const key=next==='overview'||next==='guidance'?browse:'mine';
    const hasLine=!!(target.lineId||target.legacy);
    const changed=source!==key;
    switchSource(key);error='';
    if(external||reset||hasLine||target.id)PublicRoads.clear();
    if(!external)remember(next,manual);
    if(external||next!==tab||changed||hasLine||target.id)expand();
    loading=next!=='guidance'&&readOnly()&&!cache.has(source);
    if(loading){
      changeTab(next,true,true);
      try{await load(key);}
      catch(e){if(ticket===turn){error=e.message;retry=()=>go(target,{external,locate,reset});}}
      if(ticket!==turn)return;
      loading=false;
    }
    let warning=target.error;
    if(next==='overview'&&(external||reset||hasLine)){
      focused=false;selectedKey='';selectedRoute='';
      if(hasLine&&!error){
        const found=urls.findLine(data().lines,target);
        if(found.line){
          focused=true;selectedKey=P.lineKey(found.line);
          selectedRoute=found.direction?.route||'';
        }
        warning=found.error;
      }
    }
    if(next==='stations'&&(external||reset)){selectedGroup='';selectedPole='';}
    const frame=locate||external||reset||hasLine||!!target.id;
    if((external||reset||hasLine||target.id)&&!error)$('sidebar').scrollTop=0;
    changeTab(next,frame,true);
    if(target.id&&!error&&!PublicRoads.openTarget(next,target.id))warning='找不到目标，已打开对应目录';
    if(warning)toast(warning);
    if(!external||warning||!error&&(hasLine||shared()||location.pathname.startsWith('/network/')))record(external);
    if(shared())loadPeers();
  }
  const failed=new Set();
  function loadPeers(){
    const needed=Object.keys(N.datasets).filter(key=>!cache.has(key)&&!failed.has(key));
    for(const key of needed){
      load(key).catch(()=>failed.add(key)).finally(()=>{
        if(!shared())return;
        // 单独重画关联线路，避免打断正在进行的站台编辑或改变滚动位置。
        for(const block of $('panel').querySelectorAll('.related-networks'))block.refresh();
        PublicRoads.refreshSearch();
      });
    }
  }
  function restore(){
    const hasWork=project.lines.length||project.groups.length||Object.keys(project.presetNames||{}).length||Object.keys(project.presetTrams||{}).length;
    const url=fileMode()?new URL('/',location.href):new URL(location.href);
    return go(urls.parse(url,prefs(),hasWork),{external:true});
  }
  // 先保留首末站与换乘站的名称。仅控制标签可见性，所有站位继续响应点选。
  let labelFrame=0;
  function layoutLabels(){
    cancelAnimationFrame(labelFrame);
    if(!readOnly()||tab!=='overview'||!showOverviewNames)return;
    labelFrame=requestAnimationFrame(()=>{
      const priority=new Map(),buttons=[],occupied=[];
      for(const l of visibleLines()){
        const groups=new Set();
        for(const d of l.方向)for(const [i,id] of d.stops.entries()){
          const g=stations.get(id)?.group;
          if(!groups.has(g)){priority.set(g,(priority.get(g)||0)+1);groups.add(g);}
          if(i===0||i===d.stops.length-1)priority.set(g,(priority.get(g)||0)+3);
        }
      }
      for(const node of $('map').querySelectorAll('.overview-station-name')){
        const box=node.getBoundingClientRect();
        const group=node.firstElementChild?.dataset.group;
        buttons.push({node,box,weight:priority.get(group)||0});
      }
      const frame=$('map').getBoundingClientRect();
      for(const b of $('map-area').querySelectorAll('.map-tools,.search-field,.source-stamp,.leaflet-control'))occupied.push(b.getBoundingClientRect());
      for(const {node,box:b} of buttons.sort((a,b)=>b.weight-a.weight)){
        const hidden=b.left<frame.left||b.right>frame.right||b.top<frame.top||b.bottom>frame.bottom||
          occupied.some(r=>b.left<r.right+5&&b.right+5>r.left&&b.top<r.bottom+3&&b.bottom+3>r.top);
        node.style.visibility=hidden?'hidden':'';
        if(!hidden)occupied.push(b);
      }
    });
  }
  function start(){
    map.on('moveend zoomend resize',layoutLabels);
    stamp=el('span','source-stamp');$('map-area').append(stamp);
    const share=button('复制链接',copyLink,'share-link');share.id='copy-link';
    share.setAttribute('aria-label','复制链接');share.title='复制当前页面链接';
    const actions=$('import').parentElement;
    const outputs=box('personal-actions',$('import'),$('export'));
    actions.replaceChildren(outputs,share);
    window.addEventListener('popstate',()=>{if(!modalLocked)closeDialog();restore();});
    return restore();
  }
  const navigate=(next,locate=false)=>go({tab:next},{locate});
  const selectSource=key=>go({tab:'overview',source:key},{manual:true});
  const openStation=id=>go({tab:'stations',id});
  function openLine(l,d,origin=source){
    if(origin!=='mine')return go({tab:'overview',source:origin,lineId:l.数字ID,dir:d?.route});
    selectedKey=P.lineKey(l);selectedRoute=d?.route||'';focused=true;
    PublicRoads.clear();return go({tab:'overview',source:'mine'},{locate:true});
  }
  function mine(next='overview'){
    return go({tab:next,source:'mine'},{manual:true,reset:true});
  }
  async function copyLink(){
    if(fileMode()){toast('分享链接需要通过网站访问');return;}
    const value=new URL(link(),location.origin).href;
    const local=tab==='guidance'&&source==='mine'||tab==='editor'||tab==='overview'&&!readOnly()||
      tab==='stations'&&selectedGroup&&project.groups.some(g=>g.id===selectedGroup);
    try{await navigator.clipboard.writeText(value);toast(local?'已复制页面地址，个人设计只保存在本机':'已复制链接');}
    catch{
      const f=input(value);f.readOnly=true;
      dialog('复制链接',field(local?'仅打开本机页面，不含个人作品':'选中并复制网址',f),button('关闭',closeDialog));f.select();
    }
  }
  function before(panel){
    stamp.hidden=shared();stamp.textContent=labels[source];stamp.dataset.source=source;
    $('copy-link').disabled=loading||!!error;
    const personal=!readOnly();
    $('import').parentElement.hidden=!personal;
    $('cleanup').hidden=!personal;
    $('save-status').hidden=!personal;
    document.title=[tab==='overview'&&focused?selectedLine()?.路号:'',tab==='overview'&&focused?direction()?.标签:'',
      shared()?'':labels[source],$('tabs').querySelector('[aria-current=page]')?.textContent,'海塔地图'].filter(Boolean).join(' · ');
    if(tab==='overview'){
      const switcher=box('network-switch');
      switcher.setAttribute('aria-label','选择线网');
      for(const [key,name] of Object.entries(N.names)){
        const b=button(name,()=>selectSource(key));b.dataset.network=key;
        b.setAttribute('aria-pressed',String(key===source));switcher.append(b);
      }
      panel.append(switcher);
    }
    if(error||loading){
      panel.append(el('p','empty',error?'暂时无法打开这套线网。'+error:'正在加载'+N.names[source]+'…'));
      if(error)panel.append(button('重试',retry));
      return false;
    }
    if(personal&&!shared()&&copyUndo&&history.at(-1)===copyUndo){
      panel.append(box('copy-result',el('span','','已复制到我的线网'),button('撤销本次复制',undo,'plain')));
    }
    return true;
  }
  function related(card,selection){
    const road=Array.isArray(selection);
    const includes=road
      ?d=>!d.review&&d.roads?.some(r=>selection.includes(r.id??r))
      :d=>d.stops.some(id=>stations.get(id)?.group===selection);
    const block=box('related-networks');
    block.refresh=()=>{
      block.replaceChildren(el('h3','related-title',road?'途经线路':'经过线路'));
      for(const [key,label] of Object.entries(N.names)){
        if(key!=='mine'&&!cache.has(key)){
          if(failed.has(key)){
            block.append(button(label+'暂时无法加载 · 重试',()=>{
              failed.delete(key);block.refresh();loadPeers();
            },'plain'));
          }else block.append(el('p','muted','正在读取'+label+'…'));
          continue;
        }
        const items=linesFor(key).map(l=>({l,dirs:l.方向.filter(includes)})).filter(item=>item.dirs.length);
        if(!items.length)continue;
        const group=box('related-source',el('h4','',label+' · '+items.length+' 条'));
        group.dataset.source=key;
        for(const {l,dirs} of items){
          const swatch=el('i','swatch');swatch.style.background=l.线色;
          const name=button(l.路号,()=>openLine(l,null,key),'plain route-name');
          const row=box('related-line',swatch,name);
          for(const d of dirs){
            const b=button(d.标签||d.route,()=>openLine(l,d,key),'route-direction');
            b.title=l.路号+' · '+d.route;row.append(b);
          }
          group.append(row);
        }
        block.append(group);
      }
      if(block.childElementCount===1)block.append(el('p','hint','暂无关联线路。'));
    };
    block.refresh();card.append(block);
  }
  const stationName=id=>stations.get(id)?.name||id;
  function lineEndpoints(l){
    const stops=l.方向[0].stops;
    return stationName(stops[0])+' → '+stationName(stops.at(-1))+(l.类型==='环线'?' ↻':'');
  }
  function directionEndpoints(l,d){
    const first=stationName(d.stops[0]),last=stationName(d.stops.at(-1));
    return l.类型==='环线'?first+' → '+stationName(d.stops[1])+' → … ↻':first+' → '+last;
  }
  function publicOverview(panel){
    const lines=data().lines,l=focused&&selectedLine();
    if(l){
      const d=direction();
      panel.append(box('line-nav',button('‹ 全部线路',()=>go({tab:'overview'},{reset:true}),'plain')));
      const mark=el('i','swatch');mark.style.background=l.线色;
      panel.append(box('line-heading',mark,el('h1','',l.路号),el('small','muted','走向 '+l.走向版本)));
      for(const dir of l.方向){
        const b=button('',()=>openLine(l,dir),'dir-row'+(dir===d?' active':''));
        const text=el('span','',dir.标签||dir.route);
        text.append(el('small','sub',directionEndpoints(l,dir)));
        b.append(text,el('small','count',dir.stops.length+' 站'));b.dataset.dir=dir.route;panel.append(b);
      }
      const tools=box('actions',button('复制到我的线网',()=>preview([l],d?.route),'primary'));
      if(d)tools.append(button('显示双向',()=>openLine(l),'plain'));
      panel.append(tools);
      if(d){
        const url=source==='mikumo'&&videos.get(N.videoKey(N.datasets[source],l.sourceId,d.route,l.走向版本));
        if(url){
          const a=el('a','pov-link','在 B 站看本方向 POV ↗');
          a.href=url;a.target='_blank';a.rel='noopener noreferrer';panel.append(a);
        }
        panel.append(el('h3','related-title',d.标签+' · 沿途站点'));
        const list=el('ol','stop-sequence');
        list.style.setProperty('--line-color',l.线色);
        for(const [i,id] of d.stops.entries()){
          const p=stations.get(id),row=el('li');
          const b=button(p.name,()=>openStation(p.group),'plain');
          b.title='查看经过此站的线路';
          row.append(el('small','',String(i+1)),b,button('定位',()=>map.setView(ll(p.x,p.y),7),'plain'));list.append(row);
        }
        panel.append(list);
        const details=el('details','road-list');
        const roads=[...new Set(d.roads.map(r=>r.id??r))];
        details.append(el('summary','','经过道路 · '+roads.length+' 段'));
        for(const id of roads)details.append(button(PublicRoads.label(id)+' · '+id,()=>go({tab:'roads',id}),'road-link'));
        panel.append(details);
      }else panel.append(el('p','hint','选择一个方向查看沿途站点和经过道路。'));
      return;
    }
    const dirs=lines.flatMap(l=>l.方向);
    panel.append(el('h1','network-title','线网总览'),el('p','network-meta',lines.length+' 条线路 · '+dirs.length+' 个方向 · '+((source==='game'?'走向 ':'四季秋 ')+(bundle.networks[source].networkVersion??bundle.networks[source].dataVersion))));
    panel.append(el('p','hint network-note',source==='game'?'依据游戏站序在海塔路网上复原，行驶细节以游戏为准。':'四季秋创作的公交方案，游戏内乘车请切换到「游戏原版」。'));
    panel.append(box('rsActionsRow rsPresets',button('复制整张线网',()=>preview(lines),'primary'),button('线网示意图',()=>library.guide(source)),RouteSort.entry()),check('显示站名',showOverviewNames,on=>{showOverviewNames=on;renderMap();}));
    const list=box('network-list');
    for(const l of PublicRoads.matchingLines(RouteSort.sorted(lines))){
      const row=button('',()=>openLine(l),'network-row'),mark=el('i','swatch');
      mark.style.background=l.线色;
      const title=el('strong','',l.路号),text=box('network-name',title,el('small','sub',lineEndpoints(l)));
      row.append(mark,text,el('span','chevron','›'));row.dataset.line=String(l.数字ID);
      list.append(row);
    }
    if(!list.children.length)list.append(el('p','empty','当前线网没有匹配的线路'));
    panel.append(list);
  }

  function blank(panel){
    const options=box('blank-options');
    options.append(el('h3','','开始一份设计'),button('从空白开始',()=>lineForm(),'primary'));
    for(const key of ['mikumo','game']){
      options.append(button('基于'+(key==='game'?'游戏原版':'四季秋线网'),async()=>{
        const current=turn;
        try{const lines=await load(key);if(turn===current)preview(lines,'',key);}
        catch(e){if(turn===current)toast('读取失败 '+e.message);}
      }));
    }
    options.append(button('导入备份',()=>$('import').click()));
    panel.append(options);
  }
  function preview(lines,route='',origin=source,skip=new Set()){
    const body=box('copy-preview'),from=N.names[origin]+' · 线网版本 '+(bundle.networks[origin].networkVersion??bundle.networks[origin].dataVersion);
    const controls=box('actions dialog-actions',button('取消',closeDialog));
    const held=revision;
    body.append(el('p','',from+' · 复制后可独立修改，已有线路与站点保留。'));
    if(origin==='mikumo')body.append(el('p','hint','公开发表修改后的作品时，请说明基于四季秋的自制公交数据制作。'));
    if(Object.keys(project.presetNames||{}).length)body.append(el('p','hint','已改名的预设站将沿用你的站名。'));
    function draw(){
      const scroll=$('dialog').scrollTop;
      let plan;
      const list=box('copy-choices');
      try{
        plan=N.plan(project,lines,baseIds,net.meta.数据版本,net.stationRegistryMeta,skip);
      }catch(e){list.append(el('p','badge',e.message));}
      for(const line of lines){
        const row=plan?.records.find(r=>r.line===line);
        const title=row?.same?'已有相同线路':row?.skipped?'本次跳过':!row?'':row.id!==line.数字ID?'重号 '+line.数字ID+' → '+row.id:line.方向.length+' 个方向';
        const choice=check(line.路号,!skip.has(line.sourceId)&&!row?.same,on=>{
          if(on)skip.delete(line.sourceId);else skip.add(line.sourceId);
          draw();
        });
        choice.querySelector('input').disabled=!!row?.same;
        list.append(box('line-nav',choice,el('small','muted',title)));
      }
      const submit=button('确认复制',()=>{
        try{
          if(unreadableDesign||held!==revision)throw Error('当前设计有变化或无法读取，请先检查个人设计。');
          checkStorageBase();
          const json=storedDesign(plan.project);
          localStorage.setItem(STORE,json);
          storageBase=json;
        }catch(e){
          const note=el('p','copy-error',e.name==='QuotaExceededError'?'存储空间不足，未复制。请先导出个人设计。':e.message);
          body.querySelector('.copy-error')?.remove();body.append(note);note.scrollIntoView();return;
        }
        checkpoint();copyUndo=history.at(-1);project=plan.project;revision++;
        $('save-status').textContent='已保存到本浏览器';closeDialog();
        if(tab==='guidance'){
          GuideBridge.copied(origin,plan.records);
          mine('guidance');return;
        }
        const single=lines.length===1;
        mine(single?'editor':'overview');
        if(single){
          const line=plan.add[0];
          selectedKey=P.lineKey(line);
          selectedRoute=(line.方向.find(d=>route&&d.route.slice(-2)===route.slice(-2))||line.方向[0]).route;
          focused=true;render();fitMap();
        }
      },'primary');
      submit.disabled=!plan?.add.length;
      const total=plan?.add.length||0,dirs=plan?.add.flatMap(l=>l.方向).length||0;
      controls.replaceChildren(button('取消',closeDialog),button('先导出我的备份',()=>exportBackup(()=>preview(lines,route,origin,skip))),
        el('small','muted',total+' 条 · '+dirs+' 个方向'),submit);
      dialog('复制到我的线网',body,list,controls);$('dialog').scrollTop=scroll;
    }
    draw();
  }
  return {guide:key=>go({tab:'guidance',source:key},{manual:true}),copyGuide:async key=>preview(await load(key),'',key),start,data,readOnly,layoutLabels,openRoad:id=>go({tab:'roads',id}),before,publicOverview,openLine,openStation,navigate,mine,record,viewKey,sources,linesFor,related,blank,
    get source(){return source;},get loading(){return loading;}};
})();
