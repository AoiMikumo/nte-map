'use strict';
// 公开版的自建站和途径点共用选路器，预设站位始终引用基础站册。
const PublicStops=(()=>{
  function tramControl(card,g){
    const base=g.custom?project.groups.find(x=>x.id===g.id):net.stationGroups.find(x=>x.id===g.id);
    const editable=base.类==='D'&&(g.custom||StationIds.presetGroup(base.id));
    const ids=(!g.custom&&editable?project.presetTrams?.[base.id]:undefined)??base.tramStationIds??[];
    if(!editable&&!ids.length)return;
    const rail=TramNetwork.create(net.tramLines);
    const row=box('actions group-trams',el('span','',ids.length?'电车站 · '+ids.join('、'):'未关联电车站'));
    if(editable)row.append(button('关联电车站',()=>{
      const list=box('tram-options');
      const checks=rail.stations.map(id=>{
        const label=check(id+'站',ids.includes(id),()=>{});
        const input=label.querySelector('input');input.value=id;list.append(label);return input;
      });
      const commit=()=>{
        const next=checks.filter(c=>c.checked).map(c=>c.value);
        if(P.equal(next,ids)){closeDialog();return;}
        checkpoint();
        if(g.custom)rail.setStations(base,next,{publicMode:true});
        else P.setPresetTrams(project,base,next);
        save();closeDialog();render();
      };
      dialog('关联电车站 · '+g.name,el('p','muted','可多选。所有站台共用关联，仅在我的线网生效。'),list,
        box('actions dialog-actions',button('取消',closeDialog),button('保存',commit,'primary')));
    }));
    card.append(row);
  }
  function renameControl(card,g){
    const actions=box('actions');
    function commit(value){
      if(value===g.name)return;
      checkpoint();P.setPresetName(project,g.id,value,g.originalName);
      indexStations();save();render();
    }
    actions.append(button('更名',()=>{
      const name=input(g.name),error=el('p','hint');
      const apply=button('保存',()=>{
        if(!name.value.trim()){error.textContent='请输入站名';return;}
        closeDialog();commit(name.value.trim());
      },'primary');
      name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)apply.click();};
      dialog('修改预设站名',field('站名',name),el('p','hint','原名「'+g.originalName+'」 · 同组 '+g.poles.length+' 个站台与引用线路同步显示。'),error,
        box('actions dialog-actions',button('取消',closeDialog),apply));name.select();
    }));
    if(g.name!==g.originalName)actions.append(button('恢复原名',()=>commit(g.originalName),'plain'),el('small','muted','原名 '+g.originalName));
    card.append(actions);
  }
  const distance=s=>s.d<1?'不足 0.01 m':Number((s.d/100).toFixed(2))+' m';
  function pick(p,choices,current,station,accept){
    const rows=[...choices].sort((a,b)=>Number(b.road===current)-Number(a.road===current)||a.d-b.d);
    PublicRoads.chooseRoad(rows,current,s=>distance(s)+(station&&invalid(s)?' · '+invalid(s):''),s=>PublicRoads.preview(s,p,station),accept,station?'station':'via');
  }
  function invalid(s){
    if(!s.direction)return '位于中心线';
    const road=PublicRoads.segment(s.road);
    return road.单向&&road.单向!==s.direction?'单行道逆向':'';
  }
  function poleControl(card,g,p){
    const snap=stations.get(p.id)?.snap;
    const line=box('snap-summary',el('small','muted',snap?PublicRoads.label(snap.road)+' · '+distance(snap):'未吸附'));
    if(p.id===selectedPole)line.classList.add('selected-snap');
    if(g.custom){
      const options=routing.candidates(p.x,p.y);
      if(options.some(s=>s.road!==snap?.road)){
        line.append(button('更换道路',()=>{
          map.setView(ll(p.x,p.y),Math.max(map.getZoom(),7),{animate:false});
          pick(p,options,snap?.road,true,s=>{if(s.road!==snap?.road)place(p.x,p.y,s,p.id);});
        },'plain'));
      }
    }
    card.append(line);
  }
  function reschedule(id){
    let failed=0;
    for(const l of project.lines)for(const d of l.方向){
      if(!d.stops.includes(id)||d.stops.length<2)continue;
      const res=solveDirection(d);
      if(!res.path){d.review=true;d.error=res.reason;failed++;continue;}
      d.roads=res.roads;d.path=res.path.map(p=>p.map(Math.round));
      delete d.走向数据版本;delete d.review;delete d.error;
    }
    if(failed)toast(failed+' 个方向无法重算，已保留原路径，请核对站序和停靠方向');
  }
  function place(x,y,chosen,existingId){
    const g=project.groups.find(g=>g.id===selectedGroup);if(!g)return;
    const [px,py]=MapGeometry.worldToPixel(x,y),[a,b,w,h]=bundle.rect;
    if(px<a||py<b||px>a+w||py>b+h)return toast('请选择公开底图覆盖范围内的位置');
    const moving=existingId||(mode==='move'?selectedPole:'');
    if(!moving&&g.poles.length>=9)return toast('每组最多九个站台');
    const p=moving?g.poles.find(p=>p.id===moving):{id:P.freeNumber(new Set(g.poles.map(p=>p.id)),9,n=>g.id+n)};
    if(!p)return;
    const options=routing.candidates(x,y);
    if(!options.length)return toast('25 米内没有可吸附的道路，请靠近道路重新选点');
    const snap=chosen||options.find(s=>s.road===p.snap?.road)||options[0];
    const retry=()=>{closeDialog();mode=moving?'move':'pole';selectedPole=moving;render();};
    const buttons=[button('重新选点',retry)];
    if(options.length>1)buttons.push(button('更换道路',()=>{
      closeDialog();pick({x,y},options,snap.road,true,s=>place(x,y,s,moving));
    }));
    if(invalid(snap)){
      dialog('请调整停靠位置',el('p','',PublicRoads.label(snap.road)+' · '+invalid(snap)+'。请把站台放在行车方向的右侧。'),
        box('actions dialog-actions',button('取消',closeDialog),...buttons));return;
    }
    const matches=routing.nearbyPoles(g.id,snap,stations.values());
    if(matches.length){
      const choices=select(matches.map(m=>[m.id,RoadRouting.matchLabel(m)]),matches[0].id);
      function use(rename){
        const target=stations.get(choices.value),original=net.stationGroups.find(n=>n.id===target.group&&n.类==='D');
        const remove=!moving&&!g.poles.length;
        if(remove||rename){
          checkpoint();
          if(remove)project.groups=project.groups.filter(n=>n!==g);
          if(rename&&original)P.setPresetName(project,original.id,g.name,original.名称);
          indexStations();save();
        }
        selectedGroup=target.group;selectedPole=target.id;mode='';
        stationTypeFilter.add(target.c);if(target.c==='D')showD=true;
        closeDialog();map.setView(ll(target.x,target.y),7,{animate:false});render();$('sidebar').scrollTop=0;
      }
      const rename=button('使用并更名',()=>use(true),'primary'),detail=el('p','hint');
      choices.onchange=()=>{
        const target=stations.get(choices.value);
        rename.hidden=target.name===g.name||!net.stationGroups.some(n=>n.id===target.group&&n.类==='D');
        detail.textContent=rename.hidden?'':'更名将把预设站组「'+target.name+'」改为「'+g.name+'」，同步到全组站台与线路。';
      };
      choices.onchange();
      dialog('与已有站位冲突',el('p','',PublicRoads.label(snap.road)+' · 不同站组在同一路段同向须相距至少 30 米。两个站台都在路口时不能占用同一节点。'),
        choices,detail,box('actions dialog-actions',...buttons,button('使用已有站位',()=>use(false)),rename));return;
    }
    checkpoint();Object.assign(p,{x,y,snap});if(!moving)g.poles.push(p);
    selectedPole=p.id;mode='';indexStations();if(moving)reschedule(p.id);save();render();
    $('sidebar').scrollTop=0;
  }
  let dragging=false;
  function placingVia(){return mode==='via'||mode==='replace-via';}
  function viaSnap(v){
    if(!v.position)v=PublicMigration.resolveVia(v,direction()?.roads,routing);
    return routing.viaAt(v.roadId,v.position);
  }
  function scrollVia(){
    $('panel').querySelector('.seq.selected')?.scrollIntoView({block:'nearest'});
  }
  function updateVia(i,s,keepPlacing=false){
    const d=direction(),items=sequence(d),old=items[i]?.via;
    if(!old)return;
    const via=PublicMigration.viaRecord(s,routing,old.前);
    seqIndex=i;mode=keepPlacing?'via':'';
    if(P.equal(via,old)){render();return;}
    items[i]={via};commitSequence(items);scrollVia();
  }
  function addVia(x,y){
    const landing=routing.nearestVia(x,y);
    if(!landing)return toast('请在距离道路 25 米以内的位置落笔');
    const options=routing.candidates(landing.x,landing.y).map(s=>s.road===landing.road?{...landing,d:0}:s);
    const apply=s=>{
      if(mode==='replace-via'){updateVia(seqIndex,s);return;}
      insertItem({via:PublicMigration.viaRecord(s,routing)});scrollVia();
    };
    if(options.length===1)apply(landing);
    else pick(landing,options,landing.road,false,apply);
  }
  function viaLabel(v){
    return '途径点 · '+(v.roadId?PublicRoads.label(v.roadId):'待选路');
  }
  const metres=cm=>Number((cm/100).toFixed(2))+' m';
  function showVia(i,s){
    seqIndex=i;mode='';render();scrollVia();
    map.setView(ll(s.x,s.y),Math.max(7,map.getZoom()),{animate:false});
  }
  function viaControl(row,v,i){
    const s=viaSnap(v);
    row.classList.add('via-row');
    const title=row.querySelector('span');
    if(!s){
      row.append(button('重新选点',()=>{seqIndex=i;mode='replace-via';render();},'plain via-change'));
      return;
    }
    title.replaceWith(button(title.textContent,()=>showVia(i,s),'plain via-title'));
    if(seqIndex!==i||placingVia())return;
    const options=routing.candidates(s.x,s.y),road=PublicRoads.segment(s.road);
    const details=box('via-details'),info=box('snap-summary',el('small','muted',
      (PublicRoads.label(s.road)===s.road?'':s.road+' · ')+PublicRoads.meta(s.road)+' · '+metres(routing.roadLength(s.road))));
    if(options.length>1)info.append(button('更换道路',()=>{
      pick(s,options,s.road,false,t=>{if(t.road!==s.road)updateVia(i,t);});
    },'plain via-change'));
    const length=routing.roadLength(s.road),limit=Math.round(length);
    const value=input((s.arc/100).toFixed(2),'number'),slider=input(null,'range');
    Object.assign(value,{min:'0',max:(limit/100).toFixed(2),step:'0.01'});
    Object.assign(slider,{min:'0',max:String(limit),step:'1',value:String(Math.round(s.arc))});
    slider.setAttribute('aria-label','沿路移动途径点');
    const meter=box('via-meter',field('距 '+road.a,value),el('small','muted','米'));
    const ends=box('snap-summary',button('A · '+road.a,()=>apply(0),'plain'),
      button('B · '+road.b,()=>apply(limit),'plain'));
    const at=arc=>routing.viaAt(s.road,arc>=limit?{end:'b'}:{offsetCm:Math.max(0,arc)});
    function apply(arc){
      const next=at(arc);updateVia(i,next);
      map.panInside(ll(next.x,next.y),{padding:[55,75],animate:false});
    }
    value.onkeydown=e=>{if(e.key==='Enter')value.blur();};
    value.onchange=()=>{
      if(!Number.isFinite(value.valueAsNumber)||!value.checkValidity()){
        value.value=(s.arc/100).toFixed(2);toast('请输入 0 至 '+metres(limit)+' 之间的里程');return;
      }
      apply(Math.round(value.valueAsNumber*100));
    };
    slider.oninput=()=>{
      const next=at(+slider.value);value.value=(+slider.value/100).toFixed(2);
      const marker=viaMarkers.get(i);
      marker?.setLatLng(ll(next.x,next.y));
      map.panInside(ll(next.x,next.y),{padding:[55,75],animate:false});
    };
    slider.onchange=()=>apply(+slider.value);
    details.append(info,meter,slider,ends);
    row.append(details);
  }
  const viaMarkers=new Map();
  function drawVias(d){
    viaMarkers.clear();
    sequence(d).forEach((item,i)=>{
      if(!item.via)return;
      const snap=viaSnap(item.via);if(!snap)return;
      const draggable=mode!=='replace-via',selected=seqIndex===i;
      if(selected&&!placingVia())L.polyline(PublicRoads.segment(snap.road).pts.map(p=>ll(...p)),
        {color:'#72f4dc',weight:3,interactive:false,opacity:.8}).addTo(overlay);
      const marker=PublicRoads.diamond(snap,draggable,selected).addTo(overlay);
      viaMarkers.set(i,marker);
      if(!draggable)return;
      let next;
      marker.on('click',()=>{if(!PublicRoads.choosing())showVia(i,snap);});
      marker.on('mouseover',()=>PublicRoads.hidePreview());
      marker.on('dragstart',()=>{dragging=true;next=snap;PublicRoads.hidePreview();$('map-hint').hidden=false;});
      marker.on('drag',()=>{
        next=routing.snapOnRoad(snap.road,...PublicRoads.toWorld(marker.getLatLng()));
        marker.setLatLng(ll(next.x,next.y));
        $('map-hint').textContent=PublicRoads.label(snap.road)+' · 距 A 端 '+metres(next.arc);
        if(selected){
          const row=$('panel').querySelector('.via-row.selected');
          if(row?.querySelector('.via-meter')){
            row.querySelector('input[type=number]').value=(next.arc/100).toFixed(2);
            row.querySelector('input[type=range]').value=Math.round(next.arc);
          }
        }
      });
      marker.on('dragend',()=>{dragging=false;updateVia(i,next,mode==='via');});
    });
  }
  return {place,poleControl,renameControl,tramControl,viaLabel,viaControl,viaSnap,drawVias,placingVia,draggingVia:()=>dragging,addVia};
})();
