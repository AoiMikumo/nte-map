'use strict';
// 路网只读视图。搜索、候选预览与图层选择都独立于可撤销的线路设计。
const PublicRoads=(()=>{
  const types={road:'道路',bridge:'桥梁',tunnel:'隧道',interchange:'立交'};
  const layers={overview:false,editor:true,stations:true,roads:true};
  let names,byId,byRoad,nodes,base,previewLayer,focusLayer,search,results,searchBar,toggle;
  let focus=null,picker=null,visibleStations=[],frame=0,hoverTip,active=-1,movingSource;
  const query=()=>search.value.trim().toLowerCase();
  const matches=(...fields)=>fields.some(f=>String(f??'').toLowerCase().includes(query()));
  const segment=id=>byId.get(id);
  const roadNames=id=>byRoad.get(id)||[];
  const label=id=>roadNames(id).map(n=>n.name).join(' · ')||id;
  const length=ids=>ids.reduce((sum,id)=>sum+segment(id).metres,0);
  const fmt=n=>n>=1000?(n/1000).toFixed(2)+' km':Math.round(n)+' m';
  const path=id=>segment(id).pts.map(p=>ll(...p));
  const points=ids=>ids.flatMap(id=>segment(id)?.pts||[]);
  const level=id=>{
    const s=segment(id),a=nodes.get(s.a).层||'地面',b=nodes.get(s.b).层||'地面';
    if(roadNames(id).some(n=>n.kind==='tunnel'))return '隧道';
    if(roadNames(id).some(n=>n.kind==='bridge'))return '桥梁';
    if(a!==b)return [a,b].includes('桥')?'上下桥匝道':'地面与地下连接';
    return a==='桥'?'高架':a;
  };
  const meta=id=>level(id)+' · '+(segment(id).单向?'单向':'双向');
  const selectedIds=()=>focus?.roadIds||[];
  function fit(coords,zoom=7){
    if(!coords.length)return;
    const size=map.getSize();
    map.fitBounds(L.latLngBounds(coords.map(p=>ll(...p))),{
      paddingTopLeft:[34,Math.min(size.y*.26,78)],paddingBottomRight:[34,38],maxZoom:zoom,animate:false});
  }
  const named=n=>({type:'road',title:n.name,desc:types[n.kind]+' · '+fmt(length(n.roadIds)),roadIds:n.roadIds,n});
  const single=id=>({type:'road',title:label(id),desc:(roadNames(id).length?id+' · ':'')+meta(id),roadIds:[id],id});
  function info(n){
    const detail=button('ⓘ',e=>{e.stopPropagation();dialog(n.name,el('p','',n.note),button('关闭',closeDialog));},'note-mark');
    detail.title=n.note;detail.setAttribute('aria-label',n.name+'的备注');return detail;
  }
  function show(item,locate=true,notify=true){
    if(item.type==='line'&&tab!=='editor'){
      const l=library.linesFor(item.source).find(l=>P.lineKey(l)===item.key);
      if(l)return library.openLine(l,l.方向.find(d=>d.route===item.route),item.source);
    }
    if(readOnly()&&tab==='overview'&&item.type==='station')return library.openStation(item.group);
    if(readOnly()&&tab==='overview'&&item.type==='road')return library.openRoad(item.id||item.n.name);
    focus=item;closePicker();hideResults();
    if(item.type==='station'&&item.c==='D'){showD=true;stationTypeFilter.add('D');}
    if(item.type==='station'&&tab==='stations'){
      selectedGroup=item.group;selectedPole=item.pole||'';mode='';
      stationTypeFilter.add(item.c);if(item.c==='D')showD=true;
    }
    render();$('sidebar').scrollTop=0;
    if(locate)fit(item.roadIds?points(item.roadIds):item.coords||[]);
    if(notify&&(tab==='roads'||tab==='stations'))library?.record();
  }
  function resetFocus(){
    focus=null;hideResults();results.replaceChildren();closePicker();focusLayer?.clearLayers();
  }
  function clear(){search.value='';resetFocus();}
  function currentId(){return focus?.type==='road'?focus.id||focus.n?.name:null;}
  function openTarget(next,id){
    if(next==='roads'){
      const n=names.find(n=>n.name===id);
      if(!n&&!byId.has(id))return false;
      show(n?named(n):single(id),true,false);return true;
    }
    const g=groups().find(g=>g.id===id&&g.originalName);
    if(!g)return false;
    show({type:'station',group:g.id,c:g.类,coords:g.poles.map(p=>[p.x,p.y])},true,false);
    return true;
  }
  function hideResults(){
    results.hidden=true;active=-1;search.setAttribute('aria-expanded','false');
  }
  function lineHit(l,key){
    return PublicSearch.lineHit(l,query(),id=>{
      const p=stations.get(id);
      if(key==='mine'||!p?.originalName)return p;
      return {name:p.originalName};
    });
  }
  function matchingLines(lines){
    if(!query())return lines;
    return lines.map(l=>({l,hit:lineHit(l,library.source)})).filter(row=>row.hit)
      .sort((a,b)=>PublicSearch.compare(a.hit,b.hit)).map(row=>row.l);
  }
  function matchesGroup(g){return matches(g.name,g.originalName,g.id,...g.poles.map(p=>p.id));}
  function groups(){
    const view=viewProject();
    return [...net.stationGroups.map(g=>({id:g.id,name:view.presetNames?.[g.id]||g.名称,originalName:g.名称,
      district:g.区,类:g.类,poles:g.站位})),...view.groups.map(g=>({...g,district:WorkshopRegions.district(g,bundle.regions.areas)}))];
  }
  function searchItems(){
    const items=[],q=query();
    const xy=/^(-?\d+(?:\.\d+)?)[,，\s]+(-?\d+(?:\.\d+)?)$/.exec(q);
    if(xy){
      const x=Number(xy[1]),y=Number(xy[2]),[px,py]=MapGeometry.worldToPixel(x,y),[l,t,w,h]=bundle.rect;
      if(px>=l&&px<=l+w&&py>=t&&py<=t+h)items.push({type:'point',title:x+', '+y,desc:'定位地图',coords:[[x,y]]});
    }
    for(const g of groups()){
      if(!matchesGroup(g))continue;
      const pole=g.poles.find(p=>p.id.toLowerCase()===q);
      const alias=g.originalName&&g.originalName!==g.name?' · 原名 '+g.originalName:'';
      items.push({type:'station',title:g.name,group:g.id,c:g.类,pole:pole?.id,original:g.originalName,poles:g.poles.map(p=>p.id),
        desc:g.类+' · '+(pole?.id||g.id)+alias,coords:(pole?[pole]:g.poles).map(p=>[p.x,p.y])});
    }
    for(const n of names)if(matches(n.name))items.push(named(n));
    for(const id of byId.keys())if(matches(id))items.push(single(id));
    for(const a of bundle.regions.areas)if(matches(a.name,a.id))items.push({type:'region',title:a.name,id:a.id,
      desc:(a.parent?'二级区域':'一级区域')+' · '+a.id,coords:a.outline});
    for(const item of items)item.rank=PublicSearch.rank(item,q);
    const sources=library.sources();
    for(const key of sources)for(const l of library.linesFor(key)){
      const hit=lineHit(l,key);
      if(!hit)continue;
      const {rank,quality,d,desc}=hit;
      items.push({type:'line',rank,quality,title:l.路号,source:key,
        desc:(sources.length>1?PublicNetworks.names[key]+' · ':'')+desc,
        coords:d?.path||l.方向.flatMap(dir=>dir.path||[]),key:P.lineKey(l),route:d?.route});
    }
    return items.sort(PublicSearch.compare);
  }
  function suggestions(){
    if(!query()){hideResults();return;}
    active=-1;results.replaceChildren();
    const items=searchItems(),kind={road:'道路',line:'线路',station:'站点',region:'区域',point:'坐标'};
    let related=false;
    for(const item of items){
      if(item.rank>=3&&!related){results.append(el('div','related-results','相关公交线路'));related=true;}
      const row=button('',()=>show(item),'search-row');
      row.dataset.rank=String(item.rank);
      if(item.source)row.dataset.source=item.source;
      row.append(el('small','result-kind',kind[item.type]),el('strong','',item.title),el('small','muted',item.desc));
      if(item.n?.note)row.title=item.n.note;
      results.append(row);
    }
    if(!items.length)results.append(el('div','muted search-empty','没有找到匹配的线路、站点、道路或区域'));
    results.hidden=false;search.setAttribute('aria-expanded','true');
  }
  function initSearch(){
    search=input('','search');search.id='global-search';search.placeholder='查线路、站点、道路或区域';
    search.setAttribute('aria-label','全局搜索');search.autocomplete='off';
    const icon=el('span','search-lens');icon.setAttribute('aria-hidden','true');
    const reset=button('×',()=>{clear();render();search.focus();},'search-reset');
    reset.setAttribute('aria-label','清除搜索与地图定位');reset.title='清除搜索与定位';
    results=box('search-results');results.hidden=true;results.id='search-results';
    search.setAttribute('aria-controls',results.id);
    searchBar=box('map-search',box('search-field',icon,search,reset),results);
    $('map-area').append(searchBar);
    search.oninput=()=>{focus=null;closePicker();suggestions();render();};
    search.onfocus=search.onclick=suggestions;
    search.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){
        e.stopPropagation();if(results.hidden){clear();render();search.blur();}else hideResults();return;
      }
      if(!['Enter','ArrowDown','ArrowUp'].includes(e.key))return;
      e.preventDefault();if(results.hidden)suggestions();
      const rows=[...results.querySelectorAll('button')];if(!rows.length)return;
      if(e.key==='Enter'){rows[Math.max(0,active)].click();search.blur();return;}
      active=active<0?(e.key==='ArrowDown'?0:rows.length-1):(active+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length;
      rows.forEach((r,i)=>r.classList.toggle('current',i===active));rows[active].scrollIntoView({block:'nearest'});
    };
    document.addEventListener('pointerdown',e=>{if(!searchBar.contains(e.target))hideResults();});
    searchBar.onfocusout=e=>{if(e.relatedTarget&&!searchBar.contains(e.relatedTarget))hideResults();};
  }
  function closePicker(){
    if(!picker)return;
    const {node,scroll,center,zoom,timer,hint,hidden}=picker;
    clearTimeout(timer);picker=null;previewLayer.clearLayers();node.remove();
    map.getContainer().classList.remove('selecting-road');
    $('panel').hidden=false;$('sidebar').scrollTop=scroll;
    $('map-hint').textContent=hint;$('map-hint').hidden=hidden;
    if(center)map.setView(center,zoom,{animate:false,reset:true});
  }
  function frameRoad(id){
    const pts=path(id),{x:w,y:h}=map.getSize();
    if(pts.every(v=>{
      const p=map.latLngToContainerPoint(v);
      return p.x>=42&&p.x<=w-48&&p.y>=68&&p.y<=h-60;
    }))return;
    map.fitBounds(L.latLngBounds(pts),{paddingTopLeft:[45,Math.min(78,h*.27)],
      paddingBottomRight:[52,Math.min(70,h*.24)],maxZoom:map.getZoom(),animate:false});
  }
  // 缩略图和主图同向，保留曲线形状与落点在段内的位置。
  function thumbnail(s){
    const pts=segment(s.road).pts,xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
    const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
    const k=Math.min(42/w,32/h),at=([u,v])=>[27+(u-x-w/2)*k,22+(v-y-h/2)*k];
    const [cx,cy]=at([s.x,s.y]);
    const icon=el('div','road-thumb');
    icon.innerHTML='<svg viewBox="0 0 54 44" aria-hidden="true"><polyline points="'+pts.map(p=>at(p).join(',')).join(' ')+
      '" fill="none" stroke="#25736b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'+
      '<path transform="translate('+cx+' '+cy+')" d="M0 -5L5 0 0 5 -5 0Z" stroke="#004942" stroke-width="1.8" fill="white"/></svg>';
    return icon;
  }
  function ends(id){
    const r=segment(id);
    for(const [letter,node] of [['A',nodes.get(r.a)],['B',nodes.get(r.b)]]){
      const text=letter+' · '+(node.层==='桥'?'桥上':node.层||'地面');
      L.marker(ll(node.x,node.y),{interactive:false,keyboard:false,icon:L.divIcon({
        className:'choice-end',html:el('span','',text),iconSize:[66,22]})}).addTo(previewLayer);
    }
  }
  function chooseRoad(rows,current,describe,over,accept,kind='browse'){
    closePicker();hideResults();hideHover();
    const via=kind==='via',touch=matchMedia('(hover:none)').matches&&navigator.maxTouchPoints>0;
    const side=$('sidebar'),node=box('road-choices',head(via?'选择途径路段':'选择道路',button('取消',closePicker,'plain')),
      el('p','hint',(via?'以吸附点为中心，25 米内有 '+rows.length+' 段路。':kind==='station'?'距离从站台位置量至道路。':'')+
        (touch?'点一下预览，再点同一项选定。':'悬停预览整段，单击选定。')));
    const hint=$('map-hint');
    picker={node,scroll:side.scrollTop,center:map.getCenter(),zoom:map.getZoom(),hint:hint.textContent,hidden:hint.hidden};
    map.getContainer().classList.add('selecting-road');
    hint.hidden=true;$('panel').hidden=true;side.append(node);side.scrollTop=0;
    if($('workspace').classList.contains('collapsed'))$('collapse').click();
    let tapped;
    function highlight(s,row,auto=true){
      if(!picker)return;
      clearTimeout(picker.timer);
      node.querySelector('.previewing')?.classList.remove('previewing');
      row.classList.add('previewing');over(s);ends(s.road);
      if(auto)picker.timer=setTimeout(()=>frameRoad(s.road),350);
    }
    for(const s of rows){
      const id=s.road,isCurrent=id===current;
      const title=el('strong','',label(id)),one=segment(id).单向;
      const detail=level(id)+' · '+(one?'单向 '+(one==='ab'?'A 至 B':'B 至 A'):'双向');
      const desc=el('small','muted',(roadNames(id).length?id+' · ':'')+detail);
      const row=button('',e=>{
        if(touch&&e.detail&&tapped!==s){highlight(s,row,false);frameRoad(id);tapped=s;return;}
        closePicker();accept(s);
      },'candidate'+(isCurrent?' active':''));
      row.dataset.road=id;
      row.append(thumbnail(s),box('choice-text',title,desc),box('choice-distance',el('small','',describe(s))));
      if(isCurrent)row.lastChild.append(el('small','current-tag',via?'落点':'已吸附'));
      row.onpointerenter=e=>{if(e.pointerType!=='touch')highlight(s,row);};
      row.onfocus=()=>{if(row.matches(':focus-visible'))highlight(s,row);};
      row.onpointerleave=row.onblur=()=>clearTimeout(picker?.timer);
      node.append(row);
      if(s===rows[0])highlight(s,row,false);
    }
  }
  function stroke(ids,layer,color='#ffd65d',weight=5){
    for(const id of ids){
      if(!segment(id))continue;
      const pts=path(id);
      L.polyline(pts,{color:'#132535',opacity:.72,weight:weight+3,interactive:false}).addTo(layer);
      L.polyline(pts,{color,opacity:.98,weight,interactive:false}).addTo(layer);
    }
  }
  function stationIcon(p,snap,...style){
    return StationMarker.create(ll(p.x,p.y),routing.heading(snap),...style);
  }
  function diamond(s,draggable=false,selected=false){
    return L.marker(ll(s.x,s.y),{draggable,autoPan:true,interactive:draggable,keyboard:false,
      zIndexOffset:selected?1600:1000,icon:L.divIcon({className:'via-diamond'+(selected?' chosen':''),
        html:el('i'),iconSize:[26,26]})});
  }
  function preview(s,p,stop){
    previewLayer.clearLayers();
    stroke([s.road],previewLayer,stop?'#ffe477':'#69f3d6',stop?4:3.5);
    if(!stop){diamond(s,false,true).addTo(previewLayer);return;}
    L.polyline([ll(p.x,p.y),ll(s.x,s.y)],{weight:2,color:'white',dashArray:'3 3',interactive:false}).addTo(previewLayer);
    L.circleMarker(ll(s.x,s.y),{radius:4,fillOpacity:1,fillColor:'#ffd963',color:'#122629',weight:1.5,interactive:false}).addTo(previewLayer);
    stationIcon(p,s,'#f2b5f8',false,true).addTo(previewLayer);
  }
  function station(s,selected,interactive){
    visibleStations.push(s);
    const color=selected?'#d9f58c':s.c==='D'?'#efb1f5':'#a0cbc5';
    const marker=stationIcon(s,s.snap,color,interactive,tab==='stations'&&s.id===selectedPole&&selected).addTo(overlay);
    if(mode==='move'&&s.id===selectedPole)movingSource=marker;
    return marker;
  }
  function onSelection(s){
    return focus?.type==='station'&&s.group===focus.group&&(!focus.pole||focus.pole===s.id)
      ||tab==='roads'&&selectedIds().includes(s.snap?.road);
  }
  function paintLabels(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(!map._loaded)return;
      RoadLabels.render({map,w2ll:ll,junctions:[],segments:net.segments,namedRoads:names,
        selectedIds:selectedIds(),stations:visibleStations,showNames:layers[tab]});
      const pane=map.getPane('roadLabels');
      if(!pane)return;
      for(const node of pane.querySelectorAll('.rl-name')){
        const n=names.find(n=>n.id===node.dataset.label);
        if(!n?.note||mode)continue;
        node.classList.add('has-note');node.title=n.note;
        node.onclick=e=>{e.stopPropagation();dialog(n.name,el('p','',n.note),button('关闭',closeDialog));};
      }
    });
  }
  function beginMap(){
    closePicker();hideHover();previewLayer.clearLayers();focusLayer.clearLayers();visibleStations=[];movingSource=null;
    toggle.checked=layers[tab];
    const full=tab==='roads';
    if(tab!=='overview'||layers[tab]){
      for(const s of net.segments){
        const elevated=level(s.id)==='高架',ramp=level(s.id)==='上下桥匝道';
        L.polyline(path(s.id),{color:full?(ramp?'#ffc17b':elevated?'#87cfff':'#8bdfca'):'#b9ded4',
          opacity:full?(focus?.roadIds?.length ? .46 : .78):.34,weight:full?2.6:1.5,interactive:false}).addTo(overlay);
      }
    }
    if(selectedIds().length)stroke(selectedIds(),overlay);
  }
  function endMap(){
    if(focus?.type==='station'){
      const found=visibleStations.filter(onSelection);
      for(const p of found)L.circleMarker(ll(p.x,p.y),{radius:10,weight:2,color:'#ffd95a',fill:false,interactive:false}).addTo(focusLayer);
    }else if(focus?.type==='point'&&!mode){
      L.circleMarker(ll(...focus.coords[0]),{radius:11,color:'#ffe261',weight:2,fill:false,interactive:false}).addTo(focusLayer);
    }else if(focus?.type==='region'){
      L.polygon(focus.coords.map(p=>ll(...p)),{color:'#ffe18b',fillOpacity:.13,weight:2,interactive:false}).addTo(focusLayer);
    }else if(focus?.type==='line'){
      const l=library.linesFor(focus.source).find(l=>P.lineKey(l)===focus.key);
      for(const d of l?.方向||[])if((!focus.route||d.route===focus.route)&&d.path?.length)
        L.polyline(d.path.map(p=>ll(...p)),{color:'#ffdb6c',weight:4,dashArray:'8 6',interactive:false}).addTo(focusLayer);
    }
    searchBar.classList.toggle('has-value',!!focus||!!search.value);
    paintLabels();
  }
  function hideHover(){if(hoverTip){hoverTip.remove();hoverTip=null;}}
  function hits(x,y){
    const radius=8*MapGeometry.SPAN/MapGeometry.CONTENT/map.getZoomScale(map.getZoom(),7);
    return routing.candidates(x,y,Math.min(3000,radius)).sort((a,b)=>a.d-b.d);
  }
  function hover(e){
    if(picker||PublicStops.draggingVia()||map.dragging?.moving()||$('dialog').open)return;
    const world=base.toWorld(e.latlng);
    if(PublicStops.placingVia()){
      const s=routing.nearestVia(...world);
      if(s)preview(s,null,false);else previewLayer.clearLayers();
      $('map-hint').textContent=s?label(s.road)+' · '+level(s.road)+' · 点击放置途径点':'请移到道路 25 米内';
      return;
    }
    const [x,y]=world.map(Math.round);
    if(mode==='pole'||mode==='move'){
      const opts=routing.candidates(x,y),prev=mode==='move'?stations.get(selectedPole)?.snap?.road:null;
      const s=opts.find(v=>v.road===prev)||opts[0];
      movingSource?.getElement()?.classList.toggle('moving-source',!!s);
      if(s)preview(s,{x,y},true);else previewLayer.clearLayers();
      $('map-hint').textContent=s?label(s.road)+' · '+level(s.road)+' · '+(s.d/100).toFixed(1)+' m'+
        (opts.length>1?' · 可选 '+opts.length+' 段':''):'25 米内没有可吸附道路';
      return;
    }
    if(tab==='overview'&&!layers[tab])return;
    const options=hits(x,y),s=options[0];
    if(!s||visibleStations.some(p=>Math.hypot(p.x-x,p.y-y)<9*MapGeometry.SPAN/MapGeometry.CONTENT/map.getZoomScale(map.getZoom(),7)))return hideHover();
    const txt=label(s.road)+' · '+meta(s.road)+(options.length>1?' · 附近 '+options.length+' 段':'');
    if(!hoverTip)hoverTip=L.tooltip({direction:'top',offset:[0,-11],className:'road-hint'});
    hoverTip.setLatLng(e.latlng).setContent(tooltip(txt));if(!map.hasLayer(hoverTip))hoverTip.addTo(map);
  }
  function mapClick(x,y){
    if(picker)return true;
    if(tab!=='roads')return false;
    const rows=hits(x,y);
    if(!rows.length){focus=null;render();library?.record();return true;}
    const select=s=>show(single(s.road),false);
    if(rows.length===1)select(rows[0]);
    else chooseRoad(rows,null,s=>(s.d/100).toFixed(1)+' m',s=>{
      previewLayer.clearLayers();stroke([s.road],previewLayer);
    },select);
    return true;
  }
  function switchTab(next,locate){
    closePicker();hideResults();hideHover();
    if(locate)focus=null;
    if(focus?.type==='station'&&next==='stations'){
      selectedGroup=focus.group;selectedPole=focus.pole||'';
      stationTypeFilter.add(focus.c);if(focus.c==='D')showD=true;
    }
  }
  function escape(){
    if(picker){closePicker();return true;}
    if(!results.hidden){hideResults();return true;}
    return false;
  }
  function init(mapInfo){
    base=mapInfo;
    byId=new Map(net.segments.map(s=>[s.id,{...s,metres:HaitaSchema.measure(s.pts).total/100}]));
    nodes=new Map(net.junctions.map(n=>[n.id,n]));
    names=(net.namedRoads||[]).map(n=>({...n,id:n.name})).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
    byRoad=new Map();
    for(const n of names)for(const id of n.roadIds){
      if(!byRoad.has(id))byRoad.set(id,[]);
      byRoad.get(id).push(n);
    }
    previewLayer=L.layerGroup().addTo(map);focusLayer=L.layerGroup().addTo(map);
    initSearch();
    const toggleLabel=check('道路名称',false,on=>{
      layers[tab]=on;
      try{localStorage.setItem('haita.roadLabels',JSON.stringify(layers));}catch{}
      renderMap();
    });
    try{
      const saved=JSON.parse(localStorage.getItem('haita.roadLabels'));
      for(const key of Object.keys(layers))if(typeof saved?.[key]==='boolean')layers[key]=saved[key];
    }catch{}
    toggle=toggleLabel.querySelector('input');toggle.id='road-name-toggle';
    const controls=$('map').querySelector('.leaflet-control-layers-list');
    controls.append(toggleLabel);
    controls.closest('.leaflet-control-layers').title='工作地图参考图层 · 不进入导出图片';
    map.on('moveend zoomend resize',paintLabels).on('movestart',hideHover);
    map.on('mousemove',hover).on('mouseout',()=>{
      hideHover();movingSource?.getElement()?.classList.remove('moving-source');
      if(!picker)previewLayer.clearLayers();
    });
  }
  function row(title,sub,go,n){
    const b=button('',go,'road-link');
    b.append(el('span','',title),el('small','muted',sub));
    const wrap=box('road-row',b);
    if(n?.note){wrap.append(info(n));b.title=n.note;}
    return wrap;
  }
  function list(title,children,open=false){
    const part=el('details','road-list');part.open=open;
    const summary=el('summary');summary.append(el('strong','',title),el('small','muted',children.length+' 项'));
    part.append(summary,...children);return part;
  }
  function roadRow(n){
    return row(n.name,fmt(length(n.roadIds)),()=>show(named(n)),n);
  }
  function overview(panel){
    const legend=box('road-key');
    for(const title of ['地面','高架','连接匝道'])legend.append(el('span','',title));
    panel.append(legend,el('p','hint','选中地图上的路段，或在上方搜索路名和编号。'));
    const visible=names.filter(n=>matches(n.name,...n.roadIds));
    const anonymous=net.segments.filter(s=>!roadNames(s.id).length&&matches(s.id));
    if(query()&&!visible.length&&!anonymous.length)panel.append(el('p','empty','没有匹配的道路，清除搜索可查看全部。'));
    const sections=[['桥梁与隧道',n=>n.kind!=='road'],['道路',n=>n.kind==='road']];
    for(const [title,filter] of sections){
      const rows=visible.filter(filter).map(roadRow);if(rows.length)panel.append(list(title,rows,true));
    }
    if(anonymous.length)panel.append(list('未命名路段',anonymous.map(s=>row(s.id,meta(s.id),()=>show(single(s.id)))),!!query()));
  }
  function detail(panel){
    const {n,id,roadIds:ids}=focus;
    const title=el('h2','',focus.title),titleRow=box('road-title',title);
    if(n?.note)titleRow.append(info(n));
    const way=ids.every(k=>segment(k).单向)?'单向':ids.some(k=>segment(k).单向)?'含单向路段':'双向';
    const heading=n?types[n.kind]+' · '+(n.source==='game'?'游戏原名':'工坊命名')+' · '+ids.length+' 段 · '+way:
      (roadNames(id).length?id+' · ':'')+meta(id);
    const card=box('road-card',titleRow,el('small','muted',heading+' · '+fmt(length(ids))));
    if(n?.note)card.append(el('p','hint',n.note));
    if(id)for(const owner of roadNames(id))card.append(row('查看整条 · '+owner.name,types[owner.kind],()=>show(named(owner)),owner));
    card.append(button('定位所选',()=>fit(points(ids)),'plain'));
    panel.append(card);
    if(n)panel.append(list('成员路段',ids.map(id=>{
      const s=segment(id),node=row(id,meta(id)+' · '+fmt(s.metres),()=>show(single(id)));
      node.onmouseenter=()=>{previewLayer.clearLayers();stroke([id],previewLayer,'#fff',4);};
      node.onmouseleave=()=>previewLayer.clearLayers();return node;
    }),ids.length<=5));
    const ends=new Set(ids.flatMap(id=>[segment(id).a,segment(id).b]));
    const others=names.filter(o=>o!==n&&o.roadIds.some(id=>!ids.includes(id)&&(ends.has(segment(id).a)||ends.has(segment(id).b)))&&!(id&&o.roadIds.includes(id)));
    if(others.length)panel.append(list('相接道路',others.map(roadRow)));
    const poles=[...stations.values()].filter(s=>ids.includes(s.snap?.road));
    if(poles.length)panel.append(list('沿线站台',poles.map(p=>row(p.name,p.id,()=>{
      if(p.c==='D')showD=true;
      if(library&&baseIds.has(p.id))return library.openStation(p.group);
      renderMap();map.setView(ll(p.x,p.y),7);L.circleMarker(ll(p.x,p.y),{radius:10,color:'#ffe672',interactive:false}).addTo(focusLayer);
    })),poles.length<=4));
    library?.related(panel,ids);
  }
  function panel(panel){
    const showing=!!selectedIds().length;
    panel.append(head('路网概览',showing?button('返回目录',()=>{focus=null;render();$('sidebar').scrollTop=0;library?.record();},'plain'):
      el('small','muted',names.length+' 个名称 · '+byId.size+' 段')));
    if(showing)detail(panel);else overview(panel);
  }
  return {init,query,clear,resetFocus,refreshSearch:()=>{if(!results.hidden)suggestions();},openTarget,currentId,show,panel,segment,label,meta,fit,preview,station,diamond,toWorld:latlng=>base.toWorld(latlng),
    hidePreview:()=>{if(!picker)previewLayer.clearLayers();hideHover();},choosing:()=>!!picker,chooseRoad,matchingLines,matchesGroup,
    switchTab,positioned:()=>!!focus,beginMap,endMap,onSelection,mapClick,escape};
})();
