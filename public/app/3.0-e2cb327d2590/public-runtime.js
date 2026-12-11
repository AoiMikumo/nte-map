'use strict';
// This script is loaded only by the public edition, before the shared editor.
const HaitaPublic = (() => {
  const version = document.currentScript.dataset.version;
  function assert(ok, message) { if (!ok) throw Error(message); }
  function assetPath(file) {
    assert(typeof file === 'string' && /^(data|assets)\/[\w.\-\u3400-\u9fff]+$/.test(file), '版本清单中的资源路径无效');
    return file;
  }
  function checkDataset(doc, id, expected) {
    assert(doc?.datasetId === id && doc.schemaVersion === 1 && doc.dataVersion === expected,
      '数据文件与版本清单不匹配：' + id + ' ' + expected);
  }
  function publicRegions(doc, groups, rect) {
    const [x,y,w,h] = rect;
    const bounds = [...MapGeometry.pixelToWorld(x,y), ...MapGeometry.pixelToWorld(x+w,y+h)];
    const names = new Set(groups.flatMap(g => g.区.split('/').map(part => part.trim())));
    const parents = new Set(doc.regions.filter(r => r.parentId === null && names.has(r.name)).map(r => r.id));
    const areas = [];
    for (const region of doc.regions) {
      if (!parents.has(region.parentId ?? region.id)) continue;
      const outline = WorkshopRegions.crop(region.ring.map(id => doc.vertices[id]), bounds);
      if (outline.length < 3) continue;
      areas.push({id:region.id, parent:region.parentId, name:region.name, projectCode:Number(region.id.slice(0,2)), outline});
    }
    return {areas, bounds, version:doc.dataVersion};
  }
  function assemble(manifest, area, traffic, image, tiles) {
    checkDataset(area, 'haita.regions', manifest.regions.dataVersion);
    checkDataset(traffic, 'haita.transport', manifest.transport.dataVersion);
    for (const doc of [area,traffic]) {
      assert(doc.basemapVersion === undefined || doc.basemapVersion === manifest.basemap.mapVersion,
        doc.title + ' 叠加显示需要底图 ' + doc.basemapVersion + '，请检查发布包。');
    }
    const areaDependency = traffic.dependencies.find(item => item.datasetId === area.datasetId);
    assert(!areaDependency || areaDependency.dataVersion === area.dataVersion, '交通数据所需的区界版本不匹配');
    const view = EditingFormat.views(traffic), reg = view.站点ID;
    StationIds.checkSource(traffic.dataVersion, traffic.dataVersion, reg.兼容);
    assert(Array.isArray(reg.兼容.变更), '交通数据缺少兼容变更记录');
    const network = {...view.本项目路网, meta:{数据版本:traffic.dataVersion},
      stationGroups:reg.站台组, stationSnaps:view.站位吸附.吸附, stationRegistryMeta:reg};
    const rect = manifest.basemap.rect;
    return {network, transportBase:traffic, areaVersion:area.dataVersion, rect, image, tiles,
      regions:publicRegions(area, network.stationGroups, rect)};
  }
  async function loadFrom(readJson, imageSource, checkFile) {
    const manifest = await readJson('release.json');
    assert(manifest.schemaVersion === 1 && manifest.workshopVersion === version, '版本清单与工坊程序不匹配，请刷新页面或重新选择完整发布包。');
    const {rect, mapVersion, variant, maxNativeZoom, assetRoot} = manifest.basemap ?? {};
    assert(Array.isArray(rect) && rect.length === 4 && rect.every(Number.isSafeInteger) && rect[0]>=0 && rect[1]>=0 &&
      rect[2]>0 && rect[3]>0 && rect[0]+rect[2]<=MapGeometry.CONTENT && rect[1]+rect[3]<=MapGeometry.CONTENT, '底图范围无效');
    assert(typeof mapVersion === 'string' && /^\d+\.\d+$/.test(mapVersion) && variant==='public' &&
      /^assets\/basemap-\d+\.\d+-public-[0-9a-f]{12}$/.test(assetRoot) && assetRoot.startsWith('assets/basemap-'+mapVersion+'-public-') &&
      Number.isInteger(maxNativeZoom) && maxNativeZoom>=0 && maxNativeZoom<=7, '版本清单中的公开底图配置无效');
    const [area, traffic] = await Promise.all([
      readJson(assetPath(manifest.regions.file)), readJson(assetPath(manifest.transport.file))
    ]);
    const tiles = {maxNativeZoom, url:({z,x,y})=>imageSource(`${assetRoot}/${z}/${x}/${y}.webp`)};
    // A folder selection already provides the filenames. Detect an incomplete ZIP without decoding any tiles.
    if (checkFile) for (let z=0; z<=maxNativeZoom; z++) {
      const unit=256 * 2**(7-z);
      for (let x=Math.floor(rect[0]/unit); x<Math.ceil((rect[0]+rect[2])/unit); x++) {
        for (let y=Math.floor(rect[1]/unit); y<Math.ceil((rect[1]+rect[3])/unit); y++) checkFile(`${assetRoot}/${z}/${x}/${y}.webp`);
      }
    }
    return assemble(manifest,area,traffic,imageSource(assetRoot+'/export.jpg'),tiles);
  }
  async function load() {
    if (location.protocol !== 'file:') {
      return loadFrom(async file => {
        const response = await fetch(file, file === 'release.json' ? {cache:'no-cache'} : {});
        if (!response.ok) throw Error('无法读取 ' + file + '（HTTP ' + response.status + '）');
        return response.json();
      }, file => file);
    }
    // Browsers restrict fetch(file:). The folder picker grants read access to this package only.
    return new Promise(resolve => {
      const panel = document.getElementById('panel');
      const label = document.createElement('label'), picker = document.createElement('input'), status = document.createElement('p');
      label.textContent = '单机使用：选择解压后包含 index.html 的工坊文件夹';
      picker.type = 'file'; picker.setAttribute('webkitdirectory',''); picker.multiple = true;
      label.append(picker); panel.replaceChildren(label, status);
      picker.onchange = async () => {
        const files = new Map(Array.from(picker.files, f => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
        const get = name => {
          const file = files.get(name);
          assert(file, '所选文件夹缺少 ' + name);
          return file;
        };
        const urls = new Map();
        try {
          // Keep one file URL per visited tile; revisiting a view reuses the same URL.
          const localImage = name => {
            if (!urls.has(name)) urls.set(name,URL.createObjectURL(get(name)));
            return urls.get(name);
          };
          const result = await loadFrom(async name => JSON.parse(await get(name).text()),localImage,get);
          resolve(result);
        } catch (error) {
          for (const url of urls.values()) URL.revokeObjectURL(url);
          status.textContent = error.message; picker.value = '';
        }
      };
    });
  }
  function convertPrelease(value, traffic, routing) {
    if (value.数据版本 !== '1.5.4') return value;
    assert(value.格式 === '海塔地图线路工坊' && value.格式版本 === 3 && ['3.0-prelease','261210-v2.7.1'].includes(value.工坊版本),
      '请先在 3.0-prelease（数据 1.5.4）打开旧设计，再导出全量备份。');
    WorkshopProject.checkDrafts(value.线路, value.站台组);
    // The pre-release has already converted legacy IDs. The first public data baseline is 1.5.5.
    StationIds.checkSource('1.5.5', traffic.meta.数据版本, traffic.stationRegistryMeta.兼容);
    const review = new Set();
    const groups = value.站台组.map(group => ({...group, poles:group.poles.map(pole => {
      if (!pole.snap) return pole;
      const snap = routing.snapOnRoad(pole.snap.road, pole.x, pole.y, pole.snap.manualHeading);
      if (!snap) review.add(pole.id);
      else if (!pole.snap.manualHeading && ['ab','ba',null].includes(pole.snap.direction)) snap.direction = pole.snap.direction;
      return {...pole, snap};
    })}));
    const lines = value.线路.map(line => {
      assert(!line.数据版本 || line.数据版本 === '1.5.4', '备份含尚未在 1.5.4 转换的线路');
      const migrated = WorkshopProject.currentLine(line,'1.5.5','1.5.4');
      return {...migrated, 方向:migrated.方向.map(d => d.stops.some(id => review.has(id)) ? {...d,review:true} : d)};
    });
    return {...value, 数据版本:'1.5.5', 线路:lines, 站台组:groups};
  }
  function prepareBackup(input, traffic, routing, doc) {
    const value=convertPrelease(input,traffic,routing);
    const source=value.数据版本;
    if (!source || !Array.isArray(value.线路) || !Array.isArray(value.站台组) || source===doc.dataVersion) return value;
    StationIds.checkSource(source,doc.dataVersion,traffic.stationRegistryMeta.兼容);
    const changes=doc.compatibility.changes.filter(c=>StationIds.compare(c.version??c.版本,source)>0);
    const reshaped=new Set(changes.flatMap(c=>c.reshapedRoads??[]));
    if (!reshaped.size) return value;
    const groups=value.站台组.map(g=>({...g,poles:g.poles.map(p=>{
      if (!reshaped.has(p.snap?.road)) return p;
      const snap=routing.snapOnRoad(p.snap.road,p.x,p.y,p.snap.manualHeading);
      if (snap && !p.snap.manualHeading) snap.direction=p.snap.direction;
      return {...p,snap};
    })}));
    const roads=new Map(doc.roads.map(r=>[r.id,r])),customIds=new Set(groups.map(g=>g.id));
    const stationGroups=doc.stationGroups.filter(g=>!customIds.has(g.id)).concat(groups.map(g=>({
      id:g.id,poles:g.poles.map(p=>{
        const road=roads.get(p.snap?.road);
        if (!road) return {id:p.id,point:[p.x,p.y]};
        const length=HaitaSchema.measure(HaitaSchema.polyline(road)).total;
        return {id:p.id,point:[p.x,p.y],snap:{roadId:road.id,position:HaitaSchema.positionAt(p.snap.arc,length),stopDirection:p.snap.direction}};
      })
    })));
    const reader=HaitaRoutes.routeReader({...doc,stationGroups});
    const lines=value.线路.map(l=>({...l,方向:l.方向.map(d=>{
      if (!d.path?.length || !d.roads?.some(r=>reshaped.has(r.id??r))) return d;
      try {
        const route=reader.render({id:d.route,roads:d.roads,stopIds:d.stops});
        return {...d,path:route.path,走向数据版本:doc.dataVersion};
      } catch {
        return {...d,review:true};
      }
    })}));
    return {...value,线路:lines,站台组:groups};
  }
  return {version, load, prepareBackup};
})();
