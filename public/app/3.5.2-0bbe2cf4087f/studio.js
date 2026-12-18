'use strict';
const P=WorkshopProject, $=id=>document.getElementById(id);
const PUBLIC=typeof HaitaPublic!=='undefined' || !!window.HAITA_PACKAGE;
const STORE='haita.workshop.v2.project', AGREEMENT='haita.workshop.v2.agreement';
let bundle, net, routing, project, stations, baseIds, baseDraw, map, overlay;
let addRegionControl;
let showOverviewNames=true;
let showD=PUBLIC;
function setShowD(on){
  showD=on;
  if(on)stationTypeFilter.add('D');else stationTypeFilter.delete('D');
  for(const frame of frames.values())frame.contentWindow?.syncDVisibility?.(on);
  if(!on&&(net?.stationGroups.some(g=>g.id===selectedGroup&&g.类==='D')||project?.groups.some(g=>g.id===selectedGroup))){selectedGroup='';mode='';}
  render();
}
let tab='overview', selectedKey='', selectedRoute='', selectedGroup='', mode='', seqIndex=-1;
let visible=new Set(['公交']), focused=false, filter='', timer, storageBase=null, history=[];
let officialDirections=new Map();
let revision=0, modalLocked=false, unreadableDesign=false;
const frames=new Map(), views=new Map();
const library=typeof PublicLibrary!=='undefined'?PublicLibrary:null;
const viewProject=()=>library?library.data():project;
const readOnly=()=>!!library?.readOnly();
const selectedLine=()=>viewProject().lines.find(l=>P.lineKey(l)===selectedKey);
const direction=()=>selectedLine()?.方向.find(d=>d.route===selectedRoute);
const activeIds=()=>new Set(stations.keys());
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
function button(title,fn,cls=''){const n=el('button',cls,title);n.type='button';n.onclick=fn;return n;}
function box(cls,...children){const n=el('div',cls);n.append(...children.filter(Boolean));return n;}
function field(label,input){const n=el('label','field',label);n.append(input);return n;}
function input(value,type='text'){const n=el('input');n.type=type;n.value=value??'';return n;}
function select(options,value){const n=el('select');for(const [v,t] of options){const o=el('option','',t);o.value=v;n.append(o);}n.value=value;return n;}
function check(label,checked,onchange){const n=el('label','checkrow'),c=input('','checkbox');c.checked=checked;c.onchange=()=>onchange(c.checked);n.append(c,document.createTextNode(label));return n;}
function head(title,action){return box('section-head',el('h1','',title),action);}
function toast(message){$('toast').hidden=false;$('toast').textContent=message;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,4500);}
function dialog(title,...nodes){$('dialog-body').replaceChildren(el('h2','',title),...nodes);if(!$('dialog').open)$('dialog').showModal();}
function closeDialog(){if(!modalLocked)$('dialog').close();}
function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}
const storedDesign=value=>JSON.stringify({工坊版本:P.version,format:P.format,数据版本:net.meta.数据版本,project:value});
function checkStorageBase(){
  if(localStorage.getItem(STORE)!==storageBase)throw Error('其他页面已有更新，请先导出本页设计，再刷新重试');
}
function save(){
  revision++;
  if(!PUBLIC){$('save-status').textContent='路网草稿自动保存 · 其他编辑限本页';return;}
  try{
    if(unreadableDesign)throw Error('已保留原浏览器设计。本页修改可另行导出。');
    checkStorageBase();
    const json=storedDesign(project);
    localStorage.setItem(STORE,json);storageBase=json;unreadableDesign=false;$('save-status').textContent='已保存到本浏览器';
  }catch(e){$('save-status').textContent=e.name==='Error'?e.message:'浏览器保存失败，请导出备份';}
}
function persistCleanup(next,writeDesign,clearAgreement){
  checkStorageBase();
  const empty=!next.lines.length&&!next.groups.length&&Object.keys(next).length===2;
  const json=writeDesign&&!empty?storedDesign(next):null;
  const agreement=clearAgreement?localStorage.getItem(AGREEMENT):null;
  if(agreement!==null)localStorage.removeItem(AGREEMENT);
  try{
    if(writeDesign){
      if(json===null)localStorage.removeItem(STORE);else localStorage.setItem(STORE,json);
      storageBase=json;unreadableDesign=false;
    }
    if(clearAgreement)RouteSort.clear();
  }catch(e){
    // 设计和同意记录分键保存。设计写入失败时恢复原同意记录，允许重试。
    if(agreement!==null){
      try{localStorage.setItem(AGREEMENT,agreement);}
      catch{throw Error('设计清理失败。同意记录已清除，下次打开时需重新确认。');}
    }
    throw e;
  }
}
const previousRoutes=new WeakMap();
function checkpoint(){
  const snapshot=P.copy(project);
  previousRoutes.set(snapshot,selectedRoute);
  history.push(snapshot);if(history.length>24)history.shift();
}
function undo(){
  if(readOnly()||!history.length)return;
  project=history.pop();
  const line=selectedLine();
  if(!line){selectedKey='';selectedRoute='';focused=false;}
  else if(selectedRoute&&!direction()){
    const previous=previousRoutes.get(project);
    selectedRoute=line.方向.find(d=>d.route===previous)?.route||line.方向[0]?.route||'';
  }
  mode='';seqIndex=-1;indexStations();save();render();
}
function indexStations(){
  const view=viewProject();
  baseIds=new Set(net.stationGroups.flatMap(g=>g.站位.map(p=>String(p.id))));
  stations=new Map();
  for(const g of net.stationGroups)for(const p of g.站位)stations.set(String(p.id),{...p,id:String(p.id),originalName:g.名称,name:view.presetNames?.[g.id]||g.名称,group:g.id,snap:net.stationSnaps[p.id],c:g.类});
  for(const g of view.groups)for(const p of g.poles)stations.set(p.id,{...p,name:g.name,group:g.id,c:'D'});
}
function reviewStops(ids){for(const l of project.lines)for(const d of l.方向)if(d.path?.length&&d.stops.some(id=>ids.has(id)))d.review=true;}
window.EditingData=EditingFormat;
function editingTransport(overrides={}){return EditingFormat.transport({...net,basemapVersion:bundle.transportBase.basemapVersion,...overrides});}
function installSession(){
  const registeredRegions=bundle.calibration;
  net.namedRoads??=[];net.gameNames??=[];
  const initialRoads=P.copy({junctions:net.junctions,segments:net.segments,旧号映射:net.旧号映射,namedRoads:net.namedRoads});
  let calibrationRequested=initialRoads.segments.some(s=>s.标定==='待标定');
  let roadTask=null,restoring=false;
  const draft=RoadDraft.open({initial:initialRoads,dataVersion:net.meta.数据版本,workshopVersion:P.version,gameNames:net.gameNames,notify:toast});
  const refreshStatus=()=>frames.get('roads')?.contentWindow.refreshRoadStatus?.();
  window.addEventListener('storage',event=>{draft.storageChanged(event);refreshStatus();});
  const saved=draft.restore();
  const originalSnaps=new Map(),originalSegments=new Map(initialRoads.segments.map(s=>[s.id,s]));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const samePath=(a,b)=>a.length===b?.length&&a.every((p,i)=>p[0]===b[i][0]&&p[1]===b[i][1]);
  window.WorkshopSession={
    areaVersion:bundle.areaVersion,
    regionChanges:current=>TransportChanges.create(bundle.regionData,current),
    get showD(){return showD;},setShowD,
    addRegionControl,
    get registeredRegions(){return P.copy(registeredRegions);},
    get rawRegions(){return P.copy(bundle.regions);},
    get calibration(){return P.copy(bundle.calibration);},
    updateCalibration(model,areas){bundle.calibration=P.copy(model);addRegionControl.update(areas);},
    get network(){return net;},
    signData(){
      const groups=net.stationGroups.map(g=>({id:g.id,name:g.名称,tramStationIds:g.tramStationIds,poles:g.站位.map(p=>p.id)}));
      const lines=project.lines.filter(l=>['公交','班车'].includes(l.scope)).map(l=>({id:l.scope+'/'+l.数字ID,name:l.路号,scope:l.scope,directions:l.方向.map(d=>({
        id:d.route,label:d.标签,stopIds:[...d.stops],service:d.首末班&&{first:d.首末班.首班.padStart(5,'0'),last:d.首末班.末班.padStart(5,'0')}
      }))}));
      return P.copy({groups,lines,tramLines:net.tramLines,game:bundle.gameSigns});
    },
    get originalRoads(){return P.copy(initialRoads);},
    get calibrationRequested(){return calibrationRequested;},
    get roadTask(){return P.copy(roadTask);},
    roadLinks(){return {lines:project.lines,stations:net.stations,snaps:net.stationSnaps};},
    stationHeading(id){return routing.heading(net.stationSnaps[id]);},
    roadStatus:draft.status,
    roadExported(){draft.markExported();refreshStatus();},
    saveRoadTask(task){
      roadTask=P.copy(task);
      return draft.save(null,calibrationRequested,roadTask);
    },
    updateStations(groups,snaps,originals){
      groups=P.copy(groups);snaps=P.copy(snaps);originals=P.copy(originals);
      if(P.equal(groups,net.stationGroups)&&P.equal(snaps,net.stationSnaps)&&P.equal(originals,net.stationOriginals))return;
      const old=stations;
      net.stationGroups=groups;net.stationSnaps=snaps;net.stationOriginals=originals;
      net.stations=groups.flatMap(g=>g.站位.map(p=>({id:p.id,x:p.x,y:p.y,n:g.名称,c:g.类})));
      indexStations();const changed=new Set();
      for(const [id,s] of old){const n=stations.get(id);if(!n||s.x!==n.x||s.y!==n.y||!P.equal(s.snap,n.snap))changed.add(id);}
      for(const id of changed)originalSnaps.delete(id);
      reviewStops(changed);frames.get('roads')?.contentWindow.updateStationLayer?.(net.stations);save();
    },
    updateRoads(junctions,segments,aliases=net.旧号映射,requested=calibrationRequested,namedRoads=net.namedRoads,task=roadTask){
      draft.validate(namedRoads,segments);
      const namesChanged=!same(net.namedRoads,namedRoads);
      const networkChanged=!same(net.junctions,junctions)||!same(net.旧号映射,aliases)||!same(net.segments.map(RoadShape.pack),segments.map(RoadShape.pack));
      calibrationRequested=requested;roadTask=P.copy(task);
      if(namesChanged)net.namedRoads=P.copy(namedRoads);
      if(!networkChanged){
        if(namesChanged)save();
        return restoring?'':draft.save(namesChanged?net:null,requested,roadTask);
      }
      // 同时支持改号、撤销和恢复原稿。用共同的旧号识别同一对象，避免掉到附近的平行道路。
      function correspondence(key,rows){
        const live=new Set(rows.map(r=>r.id)),map=new Map();
        for(const old of new Set([...Object.keys(net.旧号映射[key]),...Object.keys(aliases[key])])){
          const from=Object.hasOwn(net.旧号映射[key],old)?net.旧号映射[key][old]:old;
          const to=Object.hasOwn(aliases[key],old)?aliases[key][old]:old;
          if(from&&from!==to&&!live.has(from)&&live.has(to))map.set(from,to);
        }
        return map;
      }
      const roadIds=correspondence('路段',segments),nodeIds=correspondence('路口',junctions);
      const oldSplits=net.旧号映射.拆分路段||{};
      const changed=new Set(),before=new Map(net.segments.map(s=>[s.id,s])),after=new Map(segments.map(s=>[s.id,s]));
      let topologyChanged=before.size!==after.size;
      let layerChanged=junctions.length!==net.junctions.length||junctions.some((j,i)=>{
        const prev=net.junctions[i];
        return j.id!==prev.id||j.x!==prev.x||j.y!==prev.y||j.层!==prev.层;
      });
      for(const a of before.values()){
        const b=after.get(roadIds.get(a.id)||a.id);
        if(!b||(nodeIds.get(a.a)||a.a)!==b.a||(nodeIds.get(a.b)||a.b)!==b.b||a.单向!==b.单向){topologyChanged=true;changed.add(a.id);}
        else if(!samePath(a.pts,b.pts))changed.add(a.id);
        if(a.类!==b?.类)layerChanged=true;
      }
      net.旧号映射=P.copy(aliases);net.junctions=P.copy(junctions);
      net.segments=segments.map(s=>{
        // 沿用会话内未改动的几何，避免每确认一段都深拷贝整网曲线展开点。
        const old=before.get(s.id);
        if(!old||changed.has(s.id)||!same(old.geometry,s.geometry))return P.copy(s);
        return {...s,pts:old.pts,...(old.geometry?{geometry:old.geometry}:{})};
      });
      // 分类确认、标定确认等仅更新编辑属性，站点页无需跟着重建整张路网。
      const refreshNetwork=layerChanged||changed.size||roadIds.size||topologyChanged;
      if(refreshNetwork)routing=RoadRouting.create(net,false);
      if(changed.size||roadIds.size||topologyChanged){
        const affected=new Set();
        for(const s of stations.values()){
          // 撤销删路或修形时可以精确还原原吸附。站点页手动改过的站位已单独失效。
          const original=originalSnaps.get(s.id),prior=originalSegments.get(original?.road);
          if(prior&&samePath(prior.pts,after.get(prior.id)?.pts)&&prior.单向===after.get(prior.id).单向){
            net.stationSnaps[s.id]=original;originalSnaps.delete(s.id);continue;
          }
          if(!changed.has(s.snap?.road)&&!roadIds.has(s.snap?.road))continue;
          const prev=s.snap,road=after.get(roadIds.get(prev.road)||prev.road);
          const baseline=originalSegments.get(prev.road);
          if(!original&&baseline&&samePath(baseline.pts,before.get(prev.road)?.pts))originalSnaps.set(s.id,prev);
          // 切分时在原路的所有子段上比较投影，撤销切分时也找回同一原路。
          const forward=aliases.拆分路段?.[prev.road]??aliases.拆分路段?.[road?.id];
          const merged=!road&&Object.entries(oldSplits).find(([,parts])=>parts.includes(prev.road))?.[0];
          const family=[...new Set([road?.id,...(forward||[]),roadIds.get(merged)||merged].filter(id=>after.has(id)))];
          const snap=changed.has(prev.road) ? (family.length?family.map(id=>routing.stationSnap(s.x,s.y,{...prev,road:id},id)).filter(Boolean).sort((a,b)=>a.d-b.d)[0]:routing.stationSnap(s.x,s.y)) : {...prev,road:road.id};
          if(snap)net.stationSnaps[s.id]=snap;else delete net.stationSnaps[s.id];
          if(changed.has(prev.road))affected.add(s.id);
        }
        reviewStops(affected);
        for(const l of project.lines)for(const d of l.方向){
          const id=r=>typeof r==='string'?r:r.id;
          if(d.path?.length&&(topologyChanged||d.roads?.some(r=>changed.has(id(r)))))d.review=true;
          if(roadIds.size&&d.roads)d.roads=d.roads.map(r=>{
            const next=roadIds.get(id(r));
            return next?(typeof r==='string'?next:{...r,id:next}):r;
          });
        }
        indexStations();
      }
      if(refreshNetwork){
        frames.get('stations')?.contentWindow.updateRoadLayer?.(net);
        frames.get('roads')?.contentWindow.updateStationLayer?.(net.stations);
      }
      save();
      return restoring?'':draft.save(net,calibrationRequested,roadTask);
    }
  };
  if(saved){
    restoring=true;
    try{window.WorkshopSession.updateRoads(saved.junctions,saved.segments,saved.旧号映射,saved.calibrationRequested,saved.namedRoads,saved.task);}
    finally{restoring=false;}
  }
}
let ll;
function initMap(){
  const base=MapGeometry.createMap(L,'map',{tileRoot:net.meta.底图目录,image:PUBLIC?bundle.image:null,tiles:bundle.tiles,rect:bundle.rect,addRegions:addRegionControl});
  map=base.map;ll=base.toLatLng;
  StationMarker.scaleWithMap(map);
  overlay=L.layerGroup().addTo(map);
  if(PUBLIC)PublicRoads.init(base);
  map.on('click',e=>{
    const world=base.toWorld(e.latlng);
    const [x,y]=world.map(Math.round);
    if(PUBLIC&&PublicRoads.mapClick(x,y))return;
    if(tab==='editor'&&PUBLIC&&PublicStops.placingVia())return addVia(...world);
    if(tab==='editor'&&mode==='via')addVia(x,y);
    if(tab==='stations'&&PUBLIC&&['pole','move'].includes(mode))PublicStops.place(x,y);
  });
}
function visibleLines(){return viewProject().lines.filter(l=>PUBLIC||visible.has(l.scope)||visible.has('临时')&&l.scope.startsWith('临时/'));}
function choose(l,d,edit=false){
  if(readOnly())return library.openLine(l,d);
  selectedKey=P.lineKey(l);selectedRoute=d?.route||'';seqIndex=-1;mode='';focused=true;
  if(edit)changeTab('editor',true);else { render();fitMap(); }
}
function fitMap(){
  if(PUBLIC&&tab==='roads')return PublicRoads.fit(net.segments.flatMap(s=>s.pts));
  let points=[];
  const lines=(tab==='editor'||focused)&&selectedLine() ? [selectedLine()] : visibleLines();
  if(tab!=='stations')for(const l of lines)for(const d of l.方向){
    if((tab==='editor'||focused)&&selectedRoute&&l===selectedLine()&&d.route!==selectedRoute)continue;
    for(const [x,y] of d.path||[])points.push(ll(x,y));
  }
  if(!points.length)points=[...stations.values()].filter(s=>showD||s.c!=='D').map(s=>ll(s.x,s.y));
  if(points.length){
    const bounds=L.latLngBounds(points);
    if(readOnly()&&tab==='overview'){
      const w=map.getSize().x;
      map.fitBounds(bounds,{paddingTopLeft:[w<500?24:44,64],paddingBottomRight:[w<500?35:72,54],maxZoom:6,animate:false});
    }else map.fitBounds(bounds,{padding:[32,32],maxZoom:6,...(PUBLIC?{animate:false}:{})});
  }
}
function tooltip(text){return el('span','',text);}
function renderMap(){
  overlay.clearLayers();
  const design=tab==='editor', browseStations=tab==='stations';
  const placing=browseStations&&(mode==='pole'||mode==='move');
  if(PUBLIC)PublicRoads.beginMap();
  if(!PUBLIC&&(design||browseStations))for(const s of net.segments){
    L.polyline(s.pts.map(p=>ll(...p)),{color:'#98b0ad',weight:1.5,opacity:.35,interactive:false}).addTo(overlay);
  }
  const lines=tab==='roads'?[]:design ? [selectedLine()].filter(Boolean) : browseStations ? [] : visibleLines();
  const shown=new Set();
  for(const l of lines)for(const d of l.方向){
    const match=l===selectedLine()&&(!selectedRoute||selectedRoute===d.route);
    if(design&&d!==direction())continue;
    if(!design&&focused&&!match)continue;
    if(d.path?.length)L.polyline(d.path.map(p=>ll(...p)),{color:l.线色,weight:match?5:3.5,opacity:.9,bubblingMouseEvents:false,interactive:!design})
      .bindTooltip(tooltip(l.路号+' '+(d.标签||d.route))).on('click',()=>choose(l,d)).addTo(overlay);
    for(const id of d.stops)shown.add(id);
    if(design&&PUBLIC)PublicStops.drawVias(d);
    if(design&&!PUBLIC)for(const p of d.途径点||[])L.circleMarker(ll(p.x,p.y),{radius:4,color:'#f2d453',interactive:false}).addTo(overlay);
  }
  const labelled=new Set();
  for(const s of stations.values()){
    if(!showD&&s.c==='D')continue;
    if(browseStations&&!stationTypeFilter.has(s.c))continue;
    if(!design&&!browseStations&&!shown.has(s.id)&&!(PUBLIC&&PublicRoads.onSelection(s)))continue;
    const selected=shown.has(s.id)||s.group===selectedGroup;
    const dot=PUBLIC?PublicRoads.station(s,selected,!placing&&!PublicStops.placingVia()&&tab!=='roads'):
      StationMarker.create(ll(s.x,s.y),routing.heading(s.snap),selected?'#d9f58c':s.c==='D'?'#efb1f5':'#a0cbc5',!placing&&mode!=='via').addTo(overlay);
    if(tab==='overview'){
      if(showOverviewNames&&!labelled.has(s.group)){
        const text=tooltip(s.name);text.dataset.group=s.group;
        dot.bindTooltip(new StationMarker.OverviewName().setContent(text));
        labelled.add(s.group);
      }
    }else dot.bindTooltip(tooltip(s.name+' · '+s.id));
    dot.on('click',()=>{if(design&&mode!=='via')addStop(s.id);else if(browseStations){selectedGroup=s.group;selectedPole=s.id;render();$('sidebar').scrollTop=0;library?.record();}else if(readOnly()&&tab==='overview')library.openStation(s.group);});
  }
  if(PUBLIC)PublicRoads.endMap();
  library?.layoutLabels();
  const hint=design?(PUBLIC&&PublicStops.placingVia()?'点击放置途径点 · 自动吸附最近道路':mode==='via'?'点击道路附近放置途径点':direction()?'点击站位加入站序':''):browseStations&&mode?'点击放置站台 · 25 米内自动吸附':'';
  $('map-hint').textContent=hint;$('map-hint').hidden=!hint;
}
function changeTab(next,locate=false,internal=false){
  if(library&&!internal)return library.navigate(next,locate);
  if(!library&&map&&['overview','editor','stations',...(PUBLIC?['roads']:[])].includes(tab)&&!$('workspace').hidden)views.set(tab,[map.getCenter(),map.getZoom()]);
  if(PUBLIC)PublicRoads.switchTab(next,locate);
  if(next!==tab){mode='';$('sidebar').scrollTop=0;}
  tab=next;
  const native=next==='guidance'||!PUBLIC&&['roads','operations','stations','boundaries','history'].includes(next);
  $('save-status').hidden=next==='history';
  $('workspace').hidden=native;$('modules').hidden=!native;
  for(const [key,f] of frames)f.hidden=key!==next;
  for(const b of $('tabs').children)b.setAttribute('aria-current',b.dataset.tab===next?'page':'false');
  if(native){
    if(PUBLIC&&next==='guidance')return GuideBridge.enter();
    if(!frames.has(next)){
      const f=el('iframe');f.title={roads:'路网维护',stations:'站点管理',operations:'运营资料',boundaries:'区域标定',history:'自制公交变迁历史',guidance:'导视设计'}[next];
      f.src='local/'+(next==='roads'?'draw':next)+'.html';frames.set(next,f);$('modules').append(f);
    }
    requestAnimationFrame(()=>{
      const page=frames.get(next).contentWindow;
      page.__map?.invalidateSize();
      if(next==='roads')page.refreshRoadLinks?.();
      if(next==='guidance')page.refreshSigns?.();
    });return;
  }
  render();const key=library?.viewKey()||next;
  requestAnimationFrame(()=>{if(key!==(library?.viewKey()||tab))return;if(PUBLIC&&PublicRoads.positioned())return;map.invalidateSize();const view=views.get(key);if(view&&!locate)map.setView(...view);else fitMap();});
}
function render(){
  if($('workspace').hidden)return;
  const panel=$('panel'),scroll=$('sidebar').scrollTop;panel.replaceChildren();
  if(library&&!library.before(panel)){renderMap();return;}
  if(tab==='overview'){
    if(readOnly())library.publicOverview(panel);
    else overview(panel);
  }
  if(tab==='editor')editor(panel);
  if(tab==='stations')stationPanel(panel);
  if(PUBLIC&&tab==='roads')PublicRoads.panel(panel);
  renderMap();$('sidebar').scrollTop=scroll;
}
function overview(panel){
  const lines=RouteSort.sorted(visibleLines()),dirs=lines.flatMap(l=>l.方向);
  if(library&&!lines.length){
    panel.append(el('h1','network-title','我的线网'));
    library.blank(panel);return;
  }
  panel.append(head('线网总览',button('＋ 新建线路',()=>lineForm(), 'primary')),el('p','muted',lines.length+' 条线路　/　'+dirs.length+' 个方向'));
  panel.append(box('actions rsActionsRow'+(PUBLIC?' rsFour':''),button('制作汇总图',()=>posterSelection(),'primary'),...(library?[button('线网示意图',()=>library.guide('mine'))]:[]),button('显示全网',()=>{focused=false;render();fitMap();}),RouteSort.entry()));
  panel.append(check('显示站名',showOverviewNames,on=>{showOverviewNames=on;renderMap();}));
  if(!PUBLIC)panel.append(check('显示 D 类补充站',showD,setShowD));
  if(!PUBLIC){const scope=box('pair');for(const name of ['公交','班车','临时'])scope.append(check(name,visible.has(name),on=>{if(on)visible.add(name);else visible.delete(name);focused=false;render();}));panel.append(scope);}
  const search=input(filter,'search');search.placeholder='搜索线路、方向或沿途站名';search.className='filter';if(!PUBLIC)panel.append(search);
  const list=box('');panel.append(list);
  function drawList(){
    list.replaceChildren();
    const matches=PUBLIC?PublicRoads.matchingLines(lines):lines.filter(l=>(l.路号+' '+l.数字ID+' '+l.方向.map(d=>[d.route,d.标签,...d.stops.map(id=>stations.get(id)?.name)].join(' ')).join(' ')).includes(filter.trim()));
    if(!matches.length)list.append(el('div','empty',filter?'没有匹配的线路':PUBLIC?'当前线网为空。新建线路或导入设计即可开始。':'当前线网为空。可在线路设计页新建线路。'));
    for(const l of matches){
      const sw=el('i','swatch');sw.style.background=l.线色;
      const name=button(l.路号,()=>choose(l,null),'plain');const count=el('small','muted',l.方向.length+' 方向');
      const card=box('card',box('line-head',sw,name,count,button('管理',()=>lineForm(l),'plain')));
      for(const d of l.方向){
        const why=P.problem(l,d,activeIds());
        const btn=button('',()=>choose(l,d),'dir-row'+(focused&&P.lineKey(l)===selectedKey&&selectedRoute===d.route?' active':''));
        const desc=el('span','',d.标签||d.route);
        desc.append(el('small','sub',(stations.get(d.stops[0])?.name||'—')+' → '+(stations.get(d.stops.at(-1))?.name||'—')));
        const baseline=officialDirections.get(P.lineKey(l)+'/'+d.route);
        const badge=why?'草稿':d.review?'待核对':PUBLIC?'':!baseline?'新增':baseline!==JSON.stringify([l.路号,l.类型,l.线色,P.cleanDirection(d)])?'已修改':'';
        btn.title=why||'定位此方向并显示编辑入口';btn.append(desc,el('small',badge?'badge':'count',badge||d.route));
        card.append(btn);
        if(focused&&P.lineKey(l)===selectedKey&&selectedRoute===d.route)card.append(button('编辑此方向',()=>choose(l,d,true),'plain'));
      }
      list.append(card);
    }
  }
  search.oninput=()=>{filter=search.value;drawList();};drawList();
  const pending=dirs.filter(d=>d.review);
  if(pending.length)panel.append(button('检查并重算待核对方向（'+pending.length+'）',()=>batchSolve(lines),'wide'));
}
function noticeTerms(required){
  modalLocked=required;
  const license=el('a','','查看线网示意图算法使用许可全文');
  license.href='SCHEMATIC-LICENSE.txt';
  license.target='_blank';
  license.rel='noopener';
  const text=[
    ['保存与迁移','工坊将线路、站组和未完成的设计保存在当前浏览器。更换网址、设备或浏览器时，请先导出全量备份。'+(location.protocol==='file:'?'单机版和网页版可通过导出、导入交换设计。':'')+'旧测试版设计请先在使用数据 1.5.4 的 3.0-prelease 中核对并导出全量备份。'],
    ['发布成品须署名','公开发布使用本程序制作的数据、线路图、汇总图及其他成品时，须在发布正文、作品说明或其他清晰可见处声明“本作品使用海塔地图（Haita Map）线路工坊制作。”'],
    ['复用线网示意图算法','允许商业和非商业使用，署名要求相同。公开提供使用本代码或其修改、移植版本的代码、软件、网站或服务时，须在项目说明或相关功能界面等显著位置注明“本功能的线路图生成算法基于海塔地图（Haita Map）线路工坊算法。”分发时须保留声明并附许可全文。个人自用无需对外署名。',license],
    ...(library?[['线网来源','本工坊使用海塔地图和四季秋的自制公交数据。游戏原版公交在自制路网上复原，实际行驶细节以游戏为准。修改或新增四季秋线网后公开发表作品，请说明作品基于四季秋的自制公交数据制作。']]:[]),
    ['合法使用与责任','不得利用本程序制作、传播违法违规、危害国家安全或社会公共利益、违反公序良俗、侵害他人知识产权、名誉、隐私等合法权益的内容。请遵守适用的法律法规、《异环》用户协议、二次创作规则及发布平台规范。'],
    ['玩家创作与权利归属','本工坊为玩家创作。请勿冒充官方或暗示作品获得官方授权。游戏素材、工具及用户创作部分的权利各归其权利人。用户应确保有权使用所导入的素材，并依法承担因其自定义内容和发布行为引起的侵权责任或争议。']
  ];
  const actions=box('actions dialog-actions');
  if(required){
    const enter=button('同意并进入工坊',()=>{let saved=true;try{localStorage.setItem(AGREEMENT,JSON.stringify({version:P.agreement,at:new Date().toISOString()}));}catch{saved=false;}modalLocked=false;closeDialog();start().catch(fatal);if(!saved)toast('本次已同意，浏览器未能记录同意状态');},'primary');
    enter.disabled=true;actions.append(check('我已阅读并同意以上使用说明',false,on=>enter.disabled=!on),enter);
  }else actions.append(button('关闭',closeDialog));
  dialog('海塔地图线路工坊使用说明',el('p','muted','协议版本 '+P.agreement),...text.map(([t,s,link])=>box('split',el('h3','',t),el('p','',s),link)),actions);
}
function fatal(e){
  $('panel').replaceChildren(el('p','',e.message));
  if(typeof HaitaPublic!=='undefined')$('panel').append(button('重新载入工坊',()=>location.reload()));
}
function trackLocalTabs(){
  let controller;
  function connect(){
    controller=new AbortController();
    const signal=controller.signal;
    function hold(){
      if(signal.aborted)return;
      return new Promise(done=>{
        const stream=new EventSource('/workshop-session');
        signal.addEventListener('abort',()=>{stream.close();done();},{once:true});
      });
    }
    // 同一浏览器的多个页签轮流持有连接，为地图瓦片留出 HTTP 连接。
    if(navigator.locks)navigator.locks.request('haita-local-session',{signal},hold).catch(()=>{if(!signal.aborted)hold();});
    else hold();
  }
  window.addEventListener('pagehide',()=>controller.abort());
  window.addEventListener('pageshow',e=>{if(e.persisted)connect();});
  connect();
}
async function loadLocalWorkspace(){
  if(location.protocol==='file:')throw Error('自用版请运行同目录的「启动自用版.cmd」，打开 http://127.0.0.1:8935/');
  const response=await fetch('/workspace.json');
  if(!response.ok)throw Error(await response.text());
  if(response.headers.get('X-Haita-Session')==='managed')trackLocalTabs();
  const file=await response.json(),doc=file.transport,view=EditingFormat.views(structuredClone(doc)),reg=view.站点ID,road=view.本项目路网;
  const reader=HaitaRoutes.routeReader(doc),stationGroups=reg.站台组;
  const network={...file.reference,...road,stationGroups,tramLines:reg.tramLines,stationSnaps:view.站位吸附.吸附,stationOriginals:view.站位原始坐标.站位,
    stations:stationGroups.flatMap(g=>g.站位.map(p=>({id:p.id,n:g.名称,c:g.类,x:p.x,y:p.y}))),stationRegistryMeta:{兼容:reg.兼容,站位旧号映射:{},站位迁移:[],已撤销站台组:[]}};
  return {customLineVersion:file.customLineVersion,gameSigns:file.gameSigns,transportBase:doc,network,regions:file.regions,regionData:file.regionData,areaVersion:file.regionData.dataVersion,calibration:EditingFormat.calibration(file.regionData,BoundaryModel),lines:file.collections.flatMap(c=>c.lines.map(l=>({...EditingFormat.lineView(l,reader),scope:c.scope})))};
}
async function start(){
  let upgradedCache=false;
  bundle=typeof HaitaPublic!=='undefined'?await HaitaPublic.load():PUBLIC?window.HAITA_PACKAGE:await loadLocalWorkspace();
  net={...bundle.network,segments:bundle.network.segments.map(RoadShape.expand)};
  routing=RoadRouting.create(net,PUBLIC);project={lines:bundle.lines||[],groups:[]};
  if(PUBLIC){
    try {
      storageBase=localStorage.getItem(STORE);
      if(storageBase){
        let saved=JSON.parse(storageBase);
        if(![2,P.format].includes(saved.format)||!Array.isArray(saved.project?.lines)||!Array.isArray(saved.project?.groups))throw Error('无法读取该工作缓存格式，已保留原缓存。');
        // 3.4.1 已使用当前数据，仍需与备份导入走相同的导视修复流程。
        if(typeof HaitaPublic!=='undefined' && saved.数据版本 &&
            (saved.数据版本!==net.meta.数据版本||saved.project.schemes?.length)){
          const converted=HaitaPublic.prepareBackup({
            格式:'海塔地图线路工坊',格式版本:saved.format,工坊版本:saved.工坊版本,数据版本:saved.数据版本,
            线路:saved.project.lines,站台组:saved.project.groups,导视方案:saved.project.schemes
          },net,routing,bundle.transportBase);
          saved={...saved,数据版本:converted.数据版本,project:{...saved.project,lines:converted.线路,groups:converted.站台组,...(converted.导视方案?{schemes:converted.导视方案}:{})}};
        }
        P.checkDrafts(saved.project.lines,saved.project.groups);
        project=saved.project;
        if(project.schemes)project.schemes=P.checkedSchemes(project.schemes);
        if(project.presetNames)project.presetNames=P.checkedNames(project.presetNames,StationIds.presetVersions(net.stationGroups));
        const trams=P.checkedTrams(project.presetTrams,StationIds.presetVersions(net.stationGroups),project.groups,net.tramLines);
        if(project.presetTrams)project.presetTrams=trams;
        const beforeMigration=JSON.stringify(project);
        if(typeof PublicMigration!=='undefined')for(const l of project.lines)for(const d of l.方向)PublicMigration.normalizeVias(d,routing);
        P.upgradeCachedGroups(project,StationIds.presetVersions(net.stationGroups),saved.数据版本,net.stationRegistryMeta,net.meta.数据版本);
        project.lines=project.lines.map(l=>P.currentLine(l,net.meta.数据版本,l.数据版本??saved.数据版本));
        if(saved.数据版本!==net.meta.数据版本){
          const lostSnaps=new Set();
          project.groups=project.groups.map(g=>P.migrateGroup(g,net.旧号映射?.路段,routing,lostSnaps));
          if(lostSnaps.size)reviewStops(lostSnaps);
        }
        upgradedCache=saved.工坊版本!==P.version||saved.format!==P.format||saved.数据版本!==net.meta.数据版本||beforeMigration!==JSON.stringify(project);
      }
    }
    catch(error){unreadableDesign=true;project=P.empty();toast(error.message||'浏览器设计未能读取，请从备份恢复');}
  }
  if(!PUBLIC)for(const l of project.lines)for(const d of l.方向)officialDirections.set(P.lineKey(l)+'/'+d.route,JSON.stringify([l.路号,l.类型,l.线色,P.cleanDirection(d)]));
  indexStations();baseDraw=WorkshopRender.basemap(bundle);
  addRegionControl=WorkshopRegions.createLayerControl(bundle.regions,!PUBLIC);
  if(!PUBLIC){
    installSession();
    addRegionControl.update(bundle.calibration.regions.map(f=>({...f,outline:f.ring.map(k=>bundle.calibration.nodes[k])})));
  }
  initMap();fitMap();
  const items=[['overview','线网总览'],['editor','线路设计'],['stations','站点管理']];
  items.splice(2,0,['guidance','导视设计']);
  if(PUBLIC)items.push(['roads','路网概览']);
  if(!PUBLIC)items.push(['roads','路网维护'],['boundaries','区域标定'],['operations','运营'],['history','公交变迁']);
  for(const [k,t] of items){const b=button(t,()=>changeTab(k));b.dataset.tab=k;$('tabs').append(b);}
  $('edition').textContent=PUBLIC
    ? '数据版本 '+net.meta.数据版本
    : '自用版 · 数据版本 '+net.meta.数据版本;
  $('save-status').textContent=unreadableDesign?'原浏览器设计未能载入，已保留。当前工作请导出备份。':PUBLIC?'设计保存在当前浏览器':'路网草稿自动保存 · 其他编辑限本页';
  if(upgradedCache)save();
  $('fit').onclick=()=>{
    if(library&&addRegionControl.showingRegions())return PublicRoads.fit(bundle.regions.areas.flatMap(a=>a.outline));
    fitMap();
  };
  $('collapse').onclick=()=>{const on=$('workspace').classList.toggle('collapsed');$('collapse').textContent=on?'展开面板':'收起面板';requestAnimationFrame(()=>map.invalidateSize());};
  document.addEventListener('keydown',event=>{
    if($('routeSort').open)return;
    if(event.key==='Escape' && !$('dialog').open){if(PUBLIC&&PublicRoads.escape())return;mode='';seqIndex=-1;render();}
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'&&!$('dialog').open&&!event.target.closest('input,textarea,select')&&!$('workspace').hidden){event.preventDefault();undo();}
  });
  if(PUBLIC){
    $('import').parentElement.hidden=false;
    $('import').onclick=()=>{$('files').value='';$('files').click();};$('files').onchange=importFiles;
    $('export').onclick=()=>exportBackup();
    $('cleanup').hidden=false;$('cleanup').onclick=()=>cleanupDialog();
  }else{
    $('import').parentElement.remove();$('files').remove();
  }
  $('terms').hidden=!PUBLIC;$('terms').onclick=()=>noticeTerms(false);
  if(library)await library.start();else changeTab(!PUBLIC&&location.hash==='#guidance'?'guidance':'overview');
}
function boot(){
  $('workshop-version').textContent=P.version;
  $('dialog').oncancel=e=>{if(modalLocked)e.preventDefault();};
  if(PUBLIC){
    let agreed=false;try{agreed=JSON.parse(localStorage.getItem(AGREEMENT))?.version===P.agreement;}catch{}
    if(!agreed){noticeTerms(true);return;}
  }
  start().catch(fatal);
}
