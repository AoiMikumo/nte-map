/* 全量交换格式和旧工坊迁移。导入计划只操作副本，确认后一次提交。 */
const WorkshopProject = (() => {
  const rules = typeof module === 'object' ? require('./core/route-format') : RouteFormat;
  const geometry = typeof module === 'object' ? require('./core/map-geometry') : MapGeometry;
  const idsPolicy = typeof module === 'object' ? require('./core/station-ids') : StationIds;
  const version = rules.VERSION, format = 3, agreement = typeof HaitaPublic === 'undefined' ? '2026-12-10.1' : '3.4-20261215';
  function checkedSchemes(value){
    if(value==null)return [];
    if(!Array.isArray(value))throw Error('导视方案格式无效');
    const ids=new Set();
    for(const item of value){
      if(!item||typeof item.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(item.id)||ids.has(item.id)||
          !Array.isArray(item.ids)||!item.ids.length||item.ids.some(id=>!/^bus:\d+$/.test(id))||
          typeof item.name!=='string'||typeof item.title!=='string'||typeof item.signature!=='string'||
          !item.initial||!Array.isArray(item.initial.selected)||!item.initial.selected.length||
          /[<>&]|"(__proto__|prototype|constructor)"\s*:/.test(JSON.stringify(item.initial)))throw Error('导视方案数据不完整');
      ids.add(item.id);
    }
    return value;
  }
  function mergeSchemes(target,files){
    for(const file of files)for(const scheme of file.schemes||[]){
      const list=target.schemes??=[];
      const same=list.find(s=>s.id===scheme.id);
      if(same&&equal(same,scheme))continue;
      const next=copy(scheme);
      list.push(same?{...next,id:crypto.randomUUID(),name:scheme.name+'（导入）'}:next);
    }
  }
  const empty = () => ({lines:[], groups:[]});
  const copy = value => structuredClone(value);
  const lineKey = l => JSON.stringify([l.scope || '公交', Number(l.数字ID)]);
  const prefix = id => String(id).padStart(3,'0');
  function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
    return value;
  }
  const equal = (a,b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
    p[0]>=geometry.XMIN && p[0]<=geometry.XMIN+geometry.SPAN && p[1]>=geometry.YMIN && p[1]<=geometry.YMIN+geometry.SPAN;
  function validVia(p,count) {
    if(!p||!Number.isInteger(p.前)||p.前<0||p.前>count)return false;
    if(p.roadId!=null&&(typeof p.roadId!=='string'||!p.roadId.trim()))return false;
    if(p.position===undefined)return point([p.x,p.y]);
    const pos=p.position;
    return !!p.roadId&&!!pos&&(pos.end===undefined?
      Number.isSafeInteger(pos.offsetCm)&&pos.offsetCm>=0:
      ['a','b'].includes(pos.end)&&pos.offsetCm===undefined);
  }
  function lineProblem(line) {
    if (!Number.isInteger(line.数字ID) || line.数字ID < 1 || line.数字ID > 999) return '线路编号无效';
    if (typeof line.路号 !== 'string' || !line.路号.trim()) return '缺少线路名称';
    if (!['普通','环线'].includes(line.类型)) return '线路类型无效';
    return rules.nameError(line.路号) || (!/^#[0-9a-f]{6}$/i.test(line.线色) ? '线色无效' : '');
  }
  function problem(line, d, ids) {
    const meta = lineProblem(line);
    if (meta) return meta;
    if (!d || !/^\d{5}$/.test(d.route) || !d.route.startsWith(prefix(line.数字ID)) || d.route.endsWith('00')) return '方向编号无效';
    if (!Array.isArray(d.stops) || d.stops.length < 2) return '缺少站序（至少两个停靠记录）';
    const missing = d.stops.filter(id => !ids.has(id));
    if (missing.length) return '缺少站位 ' + [...new Set(missing)].join('、');
    if (line.类型 !== '环线' && new Set(d.stops).size !== d.stops.length) return '普通线路含重复站位';
    if (d.途径点 != null && (!Array.isArray(d.途径点) || d.途径点.some(p=>!validVia(p,d.stops.length)))) return '途径点位置无效';
    if (d.首末班) { try { rules.timing(d.首末班.首班,d.首末班.末班); } catch { return '首末班时间不完整'; } }
    if (!Array.isArray(d.path) || d.path.length < 2 || !d.path.every(point) || !d.path.some(p => p[0] !== d.path[0][0] || p[1] !== d.path[0][1])) return '缺少完整走向';
    return '';
  }
  const customGroup=g=>({...g,类:'D'});
  function migrateGroup(g,roadAliases,routing,lostSnaps,legacy){
    const group=customGroup(g);
    if(Array.isArray(group.poles))group.poles=group.poles.map(p=>{
      if(!p?.snap)return p;
      if(routing){
        let snap=routing.migrateSnap(p.snap,roadAliases,p,legacy);
        if(snap&&!routing.validSnap(snap))snap=routing.snapOnRoad(snap.road,p.x,p.y,p.snap.manualHeading);
        if(!routing.validSnap(snap)&&lostSnaps){lostSnaps.add(p.id);return {...p,snap:null};}
        return {...p,snap};
      }
      if(!roadAliases||!Object.hasOwn(roadAliases,p.snap.road))return p;
      const id=roadAliases[p.snap.road];
      return {...p,snap:id===null?null:{...p.snap,road:id}};
    });
    return group;
  }
  function groupProblem(g, drafts=false) {
    if (!g || !/^B9\d{3}$/.test(g.id) || g.id === 'B9000' || typeof g.name !== 'string' || !g.name.trim()) return '自定义站组编号或名称无效';
    if (!Array.isArray(g.poles) || (!drafts && !g.poles.length) || g.poles.length > 9) return '缺少站台或超过九台';
    const ids = new Set();
    for (const p of g.poles) {
      if (!p || !new RegExp('^'+g.id+'[1-9]$').test(p.id) || ids.has(p.id) || !point([p.x,p.y])) return '站位编号、坐标或重复记录无效';
      ids.add(p.id);
    }
    return '';
  }
  const allIds = (base,groups) => new Set([...base,...groups.flatMap(g=>g.poles.map(p=>p.id))]);
  function stationUsage(groups,lines) {
    const owner=new Map(),usage=new Map();
    for(const group of groups)for(const pole of group.poles)owner.set(pole.id,group.id);
    for(const line of lines)for(const dir of line.方向){
      const visited=new Set(dir.stops.map(id=>owner.get(id)).filter(Boolean));
      for(const id of visited){
        if(!usage.has(id))usage.set(id,[]);
        usage.get(id).push(line.路号+' · '+(dir.标签?dir.标签+' ':'')+dir.route);
      }
    }
    return usage;
  }
  function migrateStops(stops, aliases = {}) {
    return stops.map(id => Object.hasOwn(aliases,id) ? aliases[id] : id);
  }
  function cleanDirection(d) {
    const {review, error, ...fields} = d;
    return fields;
  }
  function currentLine(line,dataVersion,sourceVersion=line.数据版本){
    if(!dataVersion)return line;
    const {地图版本,站点版本,...fields}=line;
    if(sourceVersion && sourceVersion!==dataVersion && Array.isArray(line.方向)){
      fields.方向=line.方向.map(d=>d?.path?.length && !d.走向数据版本 ? {...d,走向数据版本:sourceVersion} : d);
    }
    return {...fields,数据版本:dataVersion};
  }
  function backup(project, base, dataVersion) {
    const skipped = [], groups = project.groups.filter(g => {
      const why = groupProblem(g); if (why) skipped.push(g.id+' '+why); return !why;
    }).map(customGroup);
    const ids = allIds(base,groups), lines=[];
    for (const l of project.lines) {
      const dirs = l.方向.filter(d => {
        const why=problem(l,d,ids); if(why) skipped.push(l.路号+' '+d.route+' · '+why); return !why;
      }).map(cleanDirection);
      if (dirs.length) lines.push(currentLine({...l,方向:dirs},dataVersion));
      else if (!l.方向.length) skipped.push(l.路号+' · 缺少方向');
    }
    return { file:{格式:'海塔地图线路工坊',格式版本:2,工坊版本:version,...(dataVersion?{数据版本:dataVersion}:{}),...(!rules.authorError(project.author)?{二创作者:project.author.trim()}:{}),线路:lines,站台组:groups},skipped };
  }
  function checkedNames(names,presets){
    if(names===undefined)return {};
    if(!names||typeof names!=='object'||Array.isArray(names))throw Error('预设站更名格式无效');
    const result={};
    for(const [id,value] of Object.entries(names)){
      if(!presets.has(id)||typeof value!=='string'||!value.trim())throw Error('仅可更名已有预设 D 类站组 '+id);
      result[id]=value.trim();
    }
    return result;
  }
  function setPresetName(project,id,value,original){
    if(value===original){
      if(project.presetNames)delete project.presetNames[id];
      if(!Object.keys(project.presetNames||{}).length)delete project.presetNames;
    }else (project.presetNames??={})[id]=value;
  }
  function checkedTrams(values,presets,groups,lines){
    const rail=(typeof module==='object'?require('./core/tram'):TramNetwork).create(lines);
    rail.validate(groups);
    if(values===undefined)return {};
    if(!values||typeof values!=='object'||Array.isArray(values))throw Error('预设站电车关联格式无效');
    const result={};
    for(const [id,ids] of Object.entries(values)){
      if(!presets.has(id)||!idsPolicy.presetGroup(id))throw Error('仅可修改已有预设 D 类站组的电车关联 '+id);
      rail.validate([{id,tramStationIds:ids}]);
      result[id]=[...ids];
    }
    return result;
  }
  function setPresetTrams(project,group,ids){
    if(group.类!=='D'||!idsPolicy.presetGroup(group.id))throw Error('仅可修改预设 D 类站组的电车关联');
    if(equal(ids,group.tramStationIds||[])){
      if(project.presetTrams)delete project.presetTrams[group.id];
      if(!Object.keys(project.presetTrams||{}).length)delete project.presetTrams;
    }else (project.presetTrams??={})[group.id]=[...ids];
  }
  function workBackup(project,dataVersion){
    return {格式:'海塔地图线路工坊',格式版本:format,工坊版本:version,数据版本:dataVersion,
      ...(project.presetTrams?{预设站电车关联:copy(project.presetTrams)}:{}),
      ...(project.author?{二创作者:project.author}:{}),...(project.schemes?.length?{导视方案:copy(project.schemes)}:{}),...(project.presetNames?{预设站更名:copy(project.presetNames)}:{}),线路:copy(project.lines),站台组:copy(project.groups)};
  }
  function draftProblem(l,d){
    if(!d || !/^\d{5}$/.test(d.route) || !d.route.startsWith(prefix(l.数字ID)) || d.route.endsWith('00'))return '方向编号无效';
    if(!Array.isArray(d.stops)||d.stops.some(id=>typeof id!=='string'))return '站序格式无效';
    if(!Array.isArray(d.path)||!d.path.every(point))return '走向坐标无效';
    if(d.途径点!=null&&(!Array.isArray(d.途径点)||d.途径点.some(p=>!validVia(p,d.stops.length))))return '途径点格式无效';
    return '';
  }
  function checkDrafts(lines,groups){
    for(const g of groups){const why=groupProblem(g,true);if(why)throw Error(why);}
    for(const l of lines){
      if(!l||!Array.isArray(l.方向))throw Error('线路格式无效');
      const why=lineProblem(l)||l.方向.map(d=>draftProblem(l,d)).find(Boolean);
      if(why)throw Error(why);
    }
  }
  function unpack(value, name) {
    const full = value?.格式 === '海塔地图线路工坊' || value?.格式版本 != null;
    if (full && ![2,format].includes(value.格式版本)) throw Error(name+' 的格式版本 '+value.格式版本+' 暂不能转换');
    const lines = full ? value.线路 : Array.isArray(value) ? value : value?.方向 ? [value] : [];
    const groups = full ? value.站台组 : value?.站台组 ?? [];
    if (!Array.isArray(lines) || !Array.isArray(groups) || !full && !Array.isArray(value) && !value?.方向 && !value?.站台组) throw Error(name+' 不是可识别的工坊文件');
    const drafts=full && value.格式版本===format;
    if(drafts)checkDrafts(lines,groups);
    return {lines,groups,full,drafts,schemes:full?checkedSchemes(value.导视方案):[],presetNames:full?value.预设站更名:undefined,presetTrams:full?value.预设站电车关联:undefined,format:value?.格式版本,name,author:rules.authorError(value?.二创作者)?'':value.二创作者.trim(),version:value?.工坊版本 || '未标注',dataVersion:value?.数据版本};
  }
  function needsSource(file){
    return file.dataVersion==null && (file.groups.length>0 || !file.lines.length || file.lines.some(l=>l?.数据版本==null));
  }
  function checkFile(file,target,policy){
    if(file.dataVersion!=null || needsSource(file))idsPolicy.checkSource(file.dataVersion,target,policy);
    if(file.assumedVersion!=null)idsPolicy.checkSource(file.assumedVersion,target,policy);
    for(const line of file.lines)idsPolicy.checkSource(line?.数据版本??file.dataVersion,target,policy);
  }
  function freeNumber(used, max, key) {
    for (let n=1;n<=max;n++) if (!used.has(key(n))) return key(n);
    throw Error('可用编号已满');
  }
  function upgradeCachedGroups(project,presets,version,registry,target){
    idsPolicy.checkSource(version,target,registry.兼容);
    const used=new Set(project.groups.map(g=>g.id)),mapping=new Map();
    for(const g of project.groups)if(presets.has(g.id))idsPolicy.relocate(g,used,mapping);
    for(const l of project.lines){
      const source=l.数据版本??version;
      idsPolicy.checkSource(source,target,registry.兼容);
      const aliases=idsPolicy.aliasesFor(registry,source,target);
      const affected=idsPolicy.affectedStops(registry.兼容,source,target);
      for(const d of l.方向)if(Array.isArray(d.stops)){
        if(d.stops.some(id=>affected.has(id)))d.review=true;
        d.stops=d.stops.map(id=>Object.hasOwn(aliases,id)?aliases[id]:mapping.get(id)||(idsPolicy.oldReference(id,source,presets)?
          idsPolicy.personalPole(id,project.groups)||'缺旧站册/'+id:id));
      }
    }
  }
  function plan(current, files, options) {
    const {base, replace=false, decisions={}, publicMode=false, routing, presets=new Map()} = options;
    for(const file of files)checkFile(file,options.dataVersion,options.registry?.兼容);
    const project = copy(replace ? empty() : current), conflicts=[], nearby=[], skipped=[];
    const baseStations=options.baseStations||[];
    const authors=new Set(files.map(f=>f.author).filter(Boolean));
    if(!project.author&&!project.lines.length&&!project.groups.length&&authors.size===1)project.author=[...authors][0];
    let addedGroups=0, addedDirections=0, same=0;
    const reservedGroups = new Set([...base].map(id=>String(id).slice(0,-1)).concat(project.groups.map(g=>g.id),files.flatMap(f=>f.groups.map(g=>g?.id))));
    // 旧版站点与线路可分文件共同选入。每份全量备份有独立的编号映射。
    const legacyMap = new Map(), mappings = files.map(f=>f.full ? new Map() : legacyMap);
    const legacyGroups=new Map();
    for(const f of files.filter(f=>!f.full))for(const g of f.groups){
      if(groupProblem(g))continue;
      const migrated=migrateGroup(g,options.roadAliases,routing,undefined,f.dataVersion!==options.dataVersion?true:undefined);
      if(legacyGroups.has(g.id)&&!equal(legacyGroups.get(g.id),migrated))throw Error('所选旧站点文件对 '+g.id+' 有不同定义。请把每套旧设计的线路和站点一起分批导入。');
      legacyGroups.set(g.id,migrated);
    }
    function conflict(key,title,before,after,allowIncoming=true) {
      conflicts.push({key,title,before,after,allowIncoming});
      return decisions[key] || 'keep';
    }
    const originals=new Map(baseStations.map(s=>[s.group,s.originalName||s.name]));
    function applyName(id,name,key){
      const original=originals.get(id);
      const old=project.presetNames?.[id];
      if(old===name)return;
      if(old){
        conflicts.push({key,title:'预设站名 · '+id,before:{名称:old},after:{名称:name},allowIncoming:true,rename:true});
        if(decisions[key]!=='incoming')return;
      }
      setPresetName(project,id,name,original);
    }
    files.forEach((f,i)=>{
      for(const [id,name] of Object.entries(checkedNames(f.presetNames,presets)))applyName(id,name,'name/'+i+'/'+id);
      const incoming=checkedTrams(f.presetTrams,presets,f.groups,options.tramLines);
      for(const [id,ids] of Object.entries(incoming)){
        const old=project.presetTrams?.[id],key='tram/'+i+'/'+id;
        if(old&&equal(old,ids))continue;
        if(old){
          conflicts.push({key,title:'预设站电车关联 · '+id,before:{名称:old.join('、')||'无'},after:{名称:ids.join('、')||'无'},allowIncoming:true,rename:true});
          if(decisions[key]!=='incoming')continue;
        }
        const group=options.stationGroups?.find(g=>g.id===id);
        if(!group)throw Error('未找到预设站组 '+id);
        setPresetTrams(project,group,ids);
      }
    });
    project.groups=project.groups.map(customGroup);
    function renumber(g,mapping){
      const next=idsPolicy.nextCustom(reservedGroups);
      reservedGroups.add(next);
      for(const p of g.poles){const id=next+p.id.slice(-1);mapping.set(p.id,id);p.id=id;}
      g.id=next;
    }
    const lostSnaps=files.map(()=>new Set());
    files.forEach((f,fi)=>f.groups.forEach((raw,gi)=>{
      const why = groupProblem(raw,f.drafts);
      if (why) { skipped.push(f.name+' '+(raw?.id||'站组')+' · '+why); return; }
      const sameSnapshot=f.drafts && f.dataVersion===options.dataVersion;
      let g=sameSnapshot?customGroup(copy(raw)):migrateGroup(copy(raw),options.roadAliases,routing,lostSnaps[fi],f.dataVersion!==options.dataVersion?true:undefined);
      for(const p of g.poles) if(!f.drafts && routing && !lostSnaps[fi].has(p.id) && !routing.validSnap(p.snap)) p.snap=routing.project(p.x,p.y);
      if(presets.has(g.id))idsPolicy.relocate(g,reservedGroups,mappings[fi],project.groups);
      const existingPoles=[...base].filter(id=>String(id).slice(0,-1)===g.id);
      if(existingPoles.length){
        const currentGroup={编号:g.id,基础站位:existingPoles.join('、')};
        const choice=conflict('base/'+fi+'/'+gi,'基础站组 '+g.id,currentGroup,g,false);
        if(choice!=='both')return;
        renumber(g,mappings[fi]);
      }
      const i=project.groups.findIndex(x=>x.id===g.id);
      let replacing=false;
      if (i>=0) {
        const old=project.groups[i];
        if(equal(old,g)) { same++; return; }
        const choice=conflict('g/'+fi+'/'+gi,'站组 '+g.id,old,g);
        if(choice==='keep') return;
        if(choice==='incoming') replacing=true;
        else renumber(g,mappings[fi]);
      }
      if(options.baseStations && routing){
        const candidates=[...baseStations,...project.groups.flatMap(group=>
          group.poles.map(p=>({...p,name:group.name,group:group.id})))];
        g.poles=g.poles.flatMap((p,pi)=>{
          const previous=replacing && project.groups[i].poles.find(old=>old.id===p.id);
          if(previous && equal(previous.snap,p.snap))return [p];
          const matches=routing.nearbyPoles(g.id,p.snap,candidates);
          if(!matches.length)return [p];
          const source=raw.poles[pi].id,key='near/'+fi+'/'+gi+'/'+source;
          const choice=decisions[key],target=matches.find(m=>m.id===choice||presets.has(m.group)&&choice==='rename/'+m.id);
          if(target&&choice.startsWith('rename/'))applyName(target.group,g.name.trim(),'name/'+key);
          nearby.push({key,source,name:g.name,matches,resolved:!!target||choice==='skip'});
          mappings[fi].set(source,target?.id||null);
          if(target){
            if(replacing && previous)for(const line of project.lines)for(const d of line.方向){
              if(!d.stops?.includes(p.id))continue;
              d.stops=d.stops.map(id=>id===p.id?target.id:id);d.review=true;
            }
          }else if(choice==='skip')skipped.push(f.name+' '+source+' · 跳过过近站位');
          return !target&&previous?[previous]:[];
        });
      }
      if(replacing){
        if(g.poles.length || (f.drafts && !raw.poles.length))project.groups[i]=g;
        else project.groups.splice(i,1);
      }else if(g.poles.length || (f.drafts && !raw.poles.length)){project.groups.push(g);addedGroups++;}
    }));
    const ids=allIds(base,project.groups);
    files.forEach((f,fi)=>f.lines.forEach((raw,li)=>{
      if (!raw || !Array.isArray(raw.方向)) { skipped.push(f.name+' · 缺少方向'); return; }
      const recordedVersion=raw.数据版本??f.dataVersion;
      const sourceVersion=recordedVersion??f.assumedVersion;
      const aliases=options.registry ? idsPolicy.aliasesFor(options.registry,sourceVersion,options.dataVersion) : options.stationAliases||{};
      const affected=idsPolicy.affectedStops(options.registry?.兼容,sourceVersion,options.dataVersion);
      const knownIds=affected.size?new Set([...ids,...affected]):ids;
      const l=currentLine(copy(raw),options.dataVersion,sourceVersion); l.数字ID=Number(l.数字ID ?? String(l.方向[0]?.route||'').slice(0,3));
      l.scope=publicMode ? '公交' : String(l.scope || (l.公交体系===false?'班车':'公交'));
      l.类型=l.类型||'普通'; l.线色=l.线色||'#ff5a3c';
      const directions=[];
      for (const rawDir of l.方向) {
        if (!rawDir || typeof rawDir !== 'object') {skipped.push(f.name+' · 方向无效');continue;}
        const d={...rawDir}; d.route=String(d.route||'');
        if(Array.isArray(d.stops)){
          if(d.stops.some(id=>affected.has(id)||lostSnaps[fi].has(id)))d.review=true;
          const missing=[];
          d.stops=d.stops.map(id=>{
            id=String(id);
            // 已登记的旧基础站直接迁移。同文件的旧自建站可能恰好占用新预设号。
            if(Object.hasOwn(aliases,id))return aliases[id];
            if(presets.has(id.slice(0,-1))&&!idsPolicy.oldReference(id,sourceVersion,presets))return id;
            if(mappings[fi].has(id)){
              const target=mappings[fi].get(id);
              if(!target)return '已跳过/'+id;
              if(target!==id)d.review=true;
              return target;
            }
            if(!idsPolicy.oldReference(id,sourceVersion,presets))return id;
            const personal=idsPolicy.personalPole(id,project.groups);
            if(!personal && f.drafts){d.review=true;return '缺旧站册/'+id;}
            if(!personal)missing.push(id);
            return personal;
          });
          if(missing.length){skipped.push(f.name+' '+d.route+' · 请同时导入旧自建站册：'+missing.join('、'));continue;}
        }
        if(d.stops?.some(id=>String(id).startsWith('已跳过/'))){skipped.push(f.name+' '+d.route+' · 引用已跳过的站位');continue;}
        // 已撤销且无替代的站位保留原引用和路径，让用户在升级后继续编辑。
        const why=f.drafts?draftProblem(l,d):problem(l,d,knownIds);
        if(why) skipped.push(f.name+' '+d.route+' · '+why);
        else {
          if(!sourceVersion)d.review=true;
          directions.push(d);
        }
      }
      if(!directions.length && !(f.drafts && !raw.方向.length)) return;
      let dest=project.lines.find(x=>lineKey(x)===lineKey(l));
      if(!dest) { dest={...l,方向:[]};project.lines.push(dest); }
      const meta=x=>({路号:x.路号,类型:x.类型,线色:x.线色.toLowerCase()});
      if(!equal(meta(dest),meta(l))) {
        const mode=conflict('l/'+fi+'/'+li,'线路 '+l.数字ID,meta(dest),meta(l));
        if(mode==='incoming') Object.assign(dest,meta(l));
        if(mode==='both') {
          const used=new Set([...project.lines,...files.flatMap(file=>file.lines)].filter(Boolean).map(x=>Number(x.数字ID)));
          const id=freeNumber(used,999,n=>n);
          dest={...l,数字ID:id,方向:[]};project.lines.push(dest);
          for(const d of directions)d.route=prefix(id)+d.route.slice(-2);
        }
      }
      for(const [di,d] of directions.entries()){
        const invalid=f.drafts?draftProblem(dest,d):problem(dest,d,knownIds);
        if(invalid){skipped.push(f.name+' '+d.route+' · '+invalid);continue;}
        const i=dest.方向.findIndex(x=>x.route===d.route);
        if(i>=0) {
          if(equal(f.drafts?dest.方向[i]:cleanDirection(dest.方向[i]),f.drafts?d:cleanDirection(d))) {same++;continue;}
          const mode=conflict('d/'+fi+'/'+li+'/'+di,'方向 '+dest.路号+' · '+d.route,dest.方向[i],d);
          if(mode==='keep')continue;
          if(mode==='incoming'){dest.方向[i]=d;continue;}
          const reserved=new Set([...dest.方向,...directions].map(x=>x.route));
          d.route=freeNumber(reserved,99,n=>prefix(dest.数字ID)+String(n).padStart(2,'0'));
        }
        dest.方向.push(d);addedDirections++;
      }
    }));
    mergeSchemes(project,files);
    return {project,conflicts,nearby,skipped,addedGroups,addedDirections,same};
  }
  return {version,format,agreement,checkedSchemes,checkedNames,setPresetName,checkedTrams,setPresetTrams,currentLine,empty,copy,lineKey,prefix,equal,problem,groupProblem,allIds,stationUsage,customGroup,backup,workBackup,checkDrafts,unpack,needsSource,checkFile,plan,freeNumber,cleanDirection,migrateStops,migrateGroup,upgradeCachedGroups};
})();
if (typeof module === 'object') module.exports = WorkshopProject;
