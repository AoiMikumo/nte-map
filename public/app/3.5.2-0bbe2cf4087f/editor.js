function lineForm(original){
  const used=new Set(project.lines.filter(l=>l.scope==='公交').map(l=>l.数字ID));
  let available=1;while(used.has(available)&&available<=999)available++;
  const number=input(original?.数字ID||Math.min(available,999),'number'),name=input(original?.路号||''),color=input(original?.线色||'#0f947b','color');
  const type=select([['普通','普通'],['环线','环线']],original?.类型||'普通');
  const scope=select([['公交','常规公交'],['班车','体系外班车'],['临时','临时线路']],original?.scope?.split('/')[0]||'公交');
  const actions=box('actions dialog-actions',button('取消',closeDialog));
  const saveButton=button(original?'保存线路信息':'创建并编辑',()=>{
    const id=Number(number.value),s=PUBLIC?'公交':scope.value==='临时'?(original?.scope?.startsWith('临时/')?original.scope:'临时/'+(original?.方向[0]?.route||P.prefix(id)+'01')):scope.value;
    const updated={...(original||{线路属性:'玩家自制',方向:[]}),数据版本:net.meta.数据版本,scope:s,数字ID:id,路号:name.value.trim(),类型:type.value,线色:color.value};
    if(!PUBLIC && s==='班车')updated.公交体系=false;
    else if(!PUBLIC && original?.公交体系===false)updated.公交体系=true;
    const why=(!updated.路号?'请填写线路名称':!Number.isInteger(id)||id<1||id>999?'线路编号须为 1–999 的整数':RouteFormat.nameError(updated.路号));
    if(why){error.textContent=why;return;}
    if(project.lines.some(l=>l!==original&&P.lineKey(l)===P.lineKey(updated))){error.textContent='此分类下线路编号已占用';return;}
    const keepDirection=original===selectedLine()?direction():null;
    checkpoint();
    if(original){Object.assign(original,updated);for(const d of original.方向)d.route=P.prefix(id)+d.route.slice(-2);}
    else{updated.方向.push({route:P.prefix(id)+'01',标签:'',stops:[],途径点:[],path:[]});project.lines.push(updated);}
    const l=original||updated;visible.add(s.startsWith('临时/')?'临时':s);save();closeDialog();choose(l,keepDirection||l.方向[0],!original);
  },'primary');
  actions.append(saveButton);
  const error=el('div','hint');error.setAttribute('role','alert');
  const nodes=[box('pair',field('线路编号',number),field('线路类型',type)),field('线路名称',name),field('线路颜色',color)];
  if(!PUBLIC)nodes.push(field('归属',scope));
  if(original){
    nodes.push(box('actions',button('添加方向',()=>directionForm(original)),button('删除整条线路',()=>{
      if(!confirm('删除 '+original.路号+' 和它的全部 '+original.方向.length+' 个方向？'))return;
      checkpoint();project.lines=project.lines.filter(l=>l!==original);selectedKey='';selectedRoute='';save();closeDialog();changeTab('overview');
    },'danger')));
  }
  dialog(original?'管理 '+original.路号:'新建线路',...nodes,error,actions);name.focus();
}
function directionForm(l,d){
  const used=new Set(l.方向.map(x=>Number(x.route.slice(-2))));
  let next=1;while(used.has(next)&&next<99)next++;
  const num=input(d?Number(d.route.slice(-2)):next,'number'),label=input(d?.标签||''),timed=!!d?.首末班;
  const first=input(d?.首末班?.首班?.padStart(5,'0')||'','time'),last=input(d?.首末班?.末班?.padStart(5,'0')||'','time');
  let useTime=timed;first.disabled=last.disabled=!timed;
  const err=el('p','hint');
  dialog(d?'方向设置':'添加方向',box('pair',field('方向编号（1–99）',num),field('方向标签',label)),
    check('记录本方向首末班',timed,on=>{useTime=on;first.disabled=last.disabled=!on;}),box('pair',field('首班',first),field('末班',last)),err,
    box('actions dialog-actions',button('取消',closeDialog),button('保存方向',()=>{
      const n=Number(num.value),route=P.prefix(l.数字ID)+String(n).padStart(2,'0');
      if(!Number.isInteger(n)||n<1||n>99||l.方向.some(x=>x!==d&&x.route===route)){err.textContent='方向编号无效或已占用';return;}
      let timing;try{if(useTime)timing=RouteFormat.timing(first.value,last.value);}catch(e){err.textContent=e.message;return;}
      checkpoint();const dest=d||{stops:[],途径点:[],path:[]};dest.route=route;dest.标签=label.value.trim();
      if(timing)dest.首末班=timing;else delete dest.首末班;
      if(!d)l.方向.push(dest);save();closeDialog();choose(l,dest,true);
    },'primary')));
}
function sequence(d){
  const list=[];for(let i=0;i<=d.stops.length;i++){for(const v of d.途径点||[])if(v.前===i)list.push({via:v});if(i<d.stops.length)list.push({id:d.stops[i]});}return list;
}
function solveDirection(d){
  if(d.stops.length<2)return {reason:'至少需要两个停靠记录'};
  const anchors=[];
  for(const item of sequence(d)){
    const snap=item.via?(PUBLIC?PublicStops.viaSnap(item.via):routing.stationSnap(item.via.x,item.via.y)||routing.project(item.via.x,item.via.y)):stations.get(item.id)?.snap;
    if(!routing.validSnap(snap))return {reason:(item.id||'途径点')+' 缺少有效的道路吸附'};
    anchors.push({...snap,stop:!item.via});
  }
  try{return routing.solve(anchors);}catch(e){return {reason:e.message};}
}
function applySequence(d,items){
  d.stops=[];d.途径点=[];
  for(const item of items){if(item.via)d.途径点.push({...item.via,前:d.stops.length});else d.stops.push(item.id);}
  const res=solveDirection(d);
  d.roads=res.roads||[];d.path=res.path?.map(p=>p.map(Math.round))||[];
  d.error=res.reason||'';delete d.走向数据版本;delete d.review;
}
function commitSequence(items){
  const d=direction(),l=selectedLine();if(!d)return;
  const ids=items.filter(x=>x.id).map(x=>x.id);
  if(l.类型!=='环线'&&new Set(ids).size!==ids.length){toast('普通线路不能重复停靠同一站台');return;}
  checkpoint();applySequence(d,items);save();render();
}
function generateReverse(line,source){
  const count=line.方向.length;
  if(count>=99)return toast('方向编号已用完');
  const route=P.freeNumber(new Set(line.方向.map(d=>d.route)),99,n=>P.prefix(line.数字ID)+String(n).padStart(2,'0'));
  function create(){
    const groups=new Map(),uncertain=new Set();
    for(const pole of stations.values()){
      if(!groups.has(pole.group))groups.set(pole.group,[]);
      groups.get(pole.group).push(pole);
    }
    function opposite(id){
      const pole=stations.get(id);
      if(!pole)return id;
      const others=groups.get(pole.group).filter(p=>p.id!==id);
      if(others.length<=1)return others[0]?.id||id;
      // At hubs, prefer an unambiguous pair on the same road.
      const pair=others.filter(p=>p.snap&&pole.snap&&p.snap.road===pole.snap.road&&p.snap.direction!==pole.snap.direction);
      if(pair.length===1)return pair[0].id;
      uncertain.add(pole.name);return id;
    }
    const items=sequence(source).reverse().map(item=>item.via?P.copy(item):{id:opposite(item.id)});
    const labels=new Map([['上行','下行'],['下行','上行'],['内环','外环'],['外环','内环'],['顺时针','逆时针'],['逆时针','顺时针']]);
    const dest={route,标签:labels.get(source.标签)||'反向'};
    applySequence(dest,items);
    checkpoint();line.方向.push(dest);save();closeDialog();choose(line,dest,true);
    const note=uncertain.size?'，请核对站台 '+[...uncertain].join('、'):'';
    toast((dest.error?'已生成反向草稿 '+route+'，'+dest.error:'已生成反向 '+route)+note);
  }
  if(count<2)return create();
  dialog('生成反向',el('p','',line.路号+' 已有 '+count+' 个方向。根据当前方向 '+source.route+' 生成第 '+(count+1)+' 个方向（'+route+'）？'),
    el('p','hint','已有方向全部保留。新方向将倒排站序和途径点、匹配对向站台并重算走向。'),
    box('actions dialog-actions',button('取消',closeDialog),button('确认生成',create,'primary')));
}
function insertItem(item){const d=direction();if(!d){toast('请先选择线路方向');return;}const list=sequence(d),i=seqIndex>=0?seqIndex+1:list.length;list.splice(i,0,item);seqIndex=i;commitSequence(list);}
function addStop(id){insertItem({id});}
function addVia(x,y){if(PUBLIC)return PublicStops.addVia(x,y);if(!routing.stationSnap(x,y)){toast('25 米内没有可用道路');return;}insertItem({via:{x,y}});}
function batchSolve(lines,one){
  const targets=lines.flatMap(l=>l.方向.filter(d=>one?d===one:d.review));
  if(!targets.length)return;
  checkpoint();const failures=[];
  for(const d of targets){const r=solveDirection(d);if(r.path){d.roads=r.roads;d.path=r.path.map(p=>p.map(Math.round));delete d.走向数据版本;delete d.review;delete d.error;}else failures.push(d.route+' · '+r.reason);}
  save();render();
  if(failures.length)dialog('重算结果',el('p','','已更新 '+(targets.length-failures.length)+' 个方向。以下方向保留原走向。'),...failures.map(s=>el('p','hint',s)),button('关闭',closeDialog));
  else toast('已重新计算 '+targets.length+' 个方向');
}
function editor(panel){
  const l=selectedLine(),d=direction();
  panel.append(head('线路设计',button('＋ 新建线路',()=>lineForm(),'primary')));
  const sel=select([['','选择要编辑的线路'],...RouteSort.sorted(project.lines).map(x=>[P.lineKey(x),x.路号+' · '+x.scope.split('/')[0]])],selectedKey);
  sel.onchange=()=>{const next=project.lines.find(x=>P.lineKey(x)===sel.value);if(next)choose(next,next.方向[0],true);};
  panel.append(field('当前线路',sel));
  if(!l&&library&&!project.lines.length){library.blank(panel);return;}
  if(!l){panel.append(el('p','empty','新建线路，或从列表中选择一条继续设计。'));return;}
  panel.append(box('actions',button('线路设置',()=>lineForm(l)),button('＋ 方向',()=>directionForm(l))));
  const pick=select(l.方向.map(x=>[x.route,x.route+'　'+(x.标签||'未命名方向')]),selectedRoute);
  pick.onchange=()=>choose(l,l.方向.find(x=>x.route===pick.value),true);
  panel.append(field('当前方向',pick));if(!d){if(l.方向.length)panel.append(button('打开方向',()=>choose(l,l.方向[0],true)));return;}
  panel.append(box('actions',button('方向设置',()=>directionForm(l,d)),button('重算走向',()=>batchSolve([l],d))));
  if(d.review)panel.append(el('p','badge','走向待核对 · 已保留原路径，可按当前资料重算'));
  const why=P.problem(l,d,activeIds());
  panel.append(box('split',el('h3','','站序与途径点'),el('small','muted',why?'草稿 · '+(d.error||why):d.stops.length+' 站 · '+d.path.length+' 个路径点')));
  panel.append(check('显示 D 类补充站',showD,setShowD));
  const addSelect=select([['','选择站台加入…'],...[...stations.values()].filter(s=>showD||s.c!=='D').map(s=>[s.id,s.name+' · '+s.id])],'');
  addSelect.onchange=()=>{if(addSelect.value)addStop(addSelect.value);};panel.append(field('从列表加站',addSelect));
  const adding=PUBLIC?PublicStops.placingVia():mode==='via';
  const list=sequence(d);
  panel.append(box('actions',button(adding?'结束放置途径点':'地图添加途径点',()=>{
    if(adding&&list[seqIndex]?.via)seqIndex=-1;
    mode=adding?'':'via';render();
  },adding?'primary':''),button('撤销',undo)));
  if(PUBLIC&&adding)panel.append(el('p','hint','点击沿路移动的菱形放置途径点。重叠处从列表选路，拖动已放置的菱形可沿路微调。'));
  list.forEach((item,i)=>{
    const text=PUBLIC&&item.via?PublicStops.viaLabel(item.via):item.via?'途径点 · '+item.via.x+', '+item.via.y:(stations.get(item.id)?.name||item.id)+' · '+item.id;
    const row=box('seq'+(i===seqIndex?' selected':''),button(i===seqIndex?'●':'○',()=>{seqIndex=seqIndex===i?-1:i;render();},'plain'),el('span','',text));
    if(PUBLIC&&item.via)PublicStops.viaControl(row,item.via,i);
    for(const [delta,t] of [[-1,'↑'],[1,'↓']]){const b=button(t,()=>{const a=sequence(d);[a[i],a[i+delta]]=[a[i+delta],a[i]];seqIndex=i+delta;commitSequence(a);});b.disabled=i+delta<0||i+delta>=list.length;b.title='移动顺序';row.append(b);}
    row.append(button('×',()=>{const a=sequence(d);a.splice(i,1);seqIndex=-1;commitSequence(a);},'danger'));panel.append(row);
  });
  panel.append(el('p','hint','选中一行后，新站或途径点插入其后。'));
  const reverse=button('生成反向',()=>generateReverse(l,d));
  reverse.disabled=!d.stops.length;
  reverse.title='保留当前方向，倒排站序和途径点，匹配对向站台后新建方向';
  panel.append(box('actions',reverse,button('制作方向图',()=>singlePoster(l,d),'primary')));
  if(!PUBLIC)panel.append(button('导出此方向 JSON',()=>{
    if(why)return toast(why);
    try{download(EditingFormat.line({...l,方向:[d]},editingTransport(),P.version),'线路_'+d.route+'.json');}
    catch(error){toast(error.message);}
  }));
  panel.append(box('danger-zone',button('删除此方向',()=>{
    if(!confirm('删除 '+l.路号+' 的 '+d.route+' 方向？'))return;checkpoint();l.方向=l.方向.filter(x=>x!==d);selectedRoute=l.方向[0]?.route||'';save();render();
  },'danger')));
}
let selectedPole='';
const stationTypes=new Map([['A','游戏站'],['B','有站无线'],['C','自定义首末站'],['D','补充站']]);
const stationTypeFilter=new Set(PUBLIC?stationTypes.keys():['A','B','C']),expandedDistricts=new Set();

function stationPanel(panel){
  const view=viewProject();
  panel.append(head('站点管理',button('＋ 自定义站',()=>groupForm(),'primary')));
  const all=[
    ...view.groups.map(g=>({...g,custom:true,district:WorkshopRegions.district(g,bundle.regions.areas)})),
    ...net.stationGroups.map(g=>({id:g.id,name:view.presetNames?.[g.id]||g.名称,originalName:g.名称,类:g.类,district:g.区||'未划定区域',poles:g.站位,custom:false}))
  ];
  const special=new Set((bundle.calibration?.regions||bundle.regions.areas).filter(r=>r.parent===null&&(r.uniqueCode??r.id)?.[1]==='1').map(r=>r.name));
  for(const g of all)g.section=(g.custom?special.has(g.district):g.id.startsWith('B11'))?'郊区和特殊区域':g.district;
  const g=all.find(x=>x.id===selectedGroup);
  if(g){
    const kind=g.类==='D'?(g.custom?'用户自建':'工坊预设'):stationTypes.get(g.类);
    const c=box('card',el('h3','',g.name),el('small','muted',[g.id,g.类+' 类 · '+kind,g.district].join('　')));
    if(g.custom)c.append(box('actions',button('改名',()=>groupForm(g)),button('＋ 地图放置站台',()=>{mode='pole';render();}),button('删除整组',()=>removeStation(g),'danger')));
    if(!g.custom&&g.类==='D')PublicStops.renameControl(c,g);
    PublicStops.tramControl(c,g);
    for(const p of g.poles){
      const r=box('seq pole-row',button(p.id,()=>{selectedPole=p.id;map.setView(ll(p.x,p.y),Math.max(7,map.getZoom()));render();},'plain'));
      if(g.custom)r.append(button('移动',()=>{selectedPole=p.id;mode='move';render();}),button('删除',()=>removeStation(g,p),'danger'));c.append(r);PublicStops.poleControl(c,g,p);
    }
    if(library)library.related(c,g.id);
    if(mode)c.append(button('取消放置',()=>{mode='';render();}));
    panel.append(c);
  }
  const filters=box('station-types'),count=el('small','muted'),list=box('station-districts');
  for(const [type,title] of stationTypes)filters.append(check(type+' · '+title,stationTypeFilter.has(type),on=>{
    if(type==='D'){setShowD(on);return;}
    if(on)stationTypeFilter.add(type);else {stationTypeFilter.delete(type);if(g?.类===type){selectedGroup='';selectedPole='';}}
    render();
  }));
  panel.append(filters,count,list);
  function show(){
    const query=PublicRoads.query(),byDistrict=new Map();
    const visible=all.filter(a=>stationTypeFilter.has(a.类) &&
      PublicRoads.matchesGroup(a));
    for(const a of visible){
      if(!byDistrict.has(a.section))byDistrict.set(a.section,[]);
      byDistrict.get(a.section).push(a);
    }
    count.textContent='显示 '+visible.length+' / '+all.length+' 个站组';
    list.replaceChildren();
    for(const [name,items] of [...byDistrict].sort(([a],[b])=>a.localeCompare(b,'zh-CN'))){
      const region=el('details','station-district');region.open=!!query||expandedDistricts.has(name)||g?.section===name;
      const summary=el('summary');summary.append(el('strong','',name),el('small','muted',items.length+' 组'));
      region.append(summary);
      region.ontoggle=()=>{if(!region.isConnected||query)return;if(region.open)expandedDistricts.add(name);else expandedDistricts.delete(name);};
      for(const x of items.sort((a,b)=>a.id.localeCompare(b.id))){
        const row=button('',()=>{selectedGroup=x.id;mode='';selectedPole='';$('sidebar').scrollTop=0;if(x.poles.length)map.panTo(ll(x.poles[0].x,x.poles[0].y));render();library?.record();},'dir-row');
        row.append(el('span','',x.name),el('small','muted',(x.类==='D'&&!x.custom?'D · 预设':x.类)+' · '+x.id+' · '+x.poles.length+' 台'));region.append(row);
      }
      list.append(region);
    }
    if(!visible.length)list.append(el('p','empty','没有匹配的站组，请调整搜索或类型筛选。'));
  }
  show();
}
function groupForm(g){
  const name=input(g?.name||''),err=el('p','hint');
  dialog(g?'修改站名':'新建自定义站',field('站名',name),err,box('actions dialog-actions',button('取消',closeDialog),button('保存',()=>{
    if(!name.value.trim()){err.textContent='请输入站名';return;}
    let group;
    try{group=g?project.groups.find(x=>x.id===g.id):{id:StationIds.nextCustom(new Set(project.groups.map(x=>x.id))),poles:[]};}
    catch(e){err.textContent=e.message;return;}
    checkpoint();group.name=name.value.trim();if(!g){group.类='D';project.groups.push(group);showD=true;stationTypeFilter.add('D');PublicRoads.clear();}$('sidebar').scrollTop=0;selectedGroup=group.id;mode=g?'':'pole';indexStations();save();closeDialog();render();
  },'primary')));name.focus();
}
function removeStation(g,p){
  const used=P.stationUsage([p?{...g,poles:[p]}:g],project.lines).get(g.id)||[];
  if(used.length){dialog('站台仍被线路使用',el('p','','请先在以下方向移除或替换该站台。'),...used.map(s=>el('p','',s)),button('关闭',closeDialog));return;}
  if(!confirm('删除 '+(p?.id||g.name+' 及其全部站台')+'？'))return;
  checkpoint();const target=project.groups.find(x=>x.id===g.id);
  if(p)target.poles=target.poles.filter(x=>x.id!==p.id);else{project.groups=project.groups.filter(x=>x!==target);selectedGroup='';}
  mode='';indexStations();save();render();
}
