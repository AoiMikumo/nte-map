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
  function publicRegions(doc,rect) {
    const [x,y,w,h]=rect;
    const bounds=[...MapGeometry.pixelToWorld(x,y), ...MapGeometry.pixelToWorld(x+w,y+h)];
    const areas=doc.regions.map(region=>{
      const outline=region.ring.map(id=>doc.vertices[id]);
      assert(outline.length>=3&&outline.every(p=>p&&p[0]>=bounds[0]&&p[0]<=bounds[2]&&p[1]>=bounds[1]&&p[1]<=bounds[3]),
        region.name+' 的区界与公开底图不匹配');
      return {id:region.id,parent:region.parentId,name:region.name,outline};
    });
    return {areas,bounds,version:doc.dataVersion};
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
      stationGroups:reg.站台组, tramLines:reg.tramLines, stationSnaps:view.站位吸附.吸附, stationRegistryMeta:reg};
    const rect = manifest.basemap.rect;
    return {network, transportBase:traffic, areaVersion:area.dataVersion, rect, image, tiles,
      regions:publicRegions(area,rect)};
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
    const result=assemble(manifest,area,traffic,imageSource(assetRoot+'/export.jpg'),tiles);
    result.networks=manifest.networks;
    result.loadNetwork=async source=>{
      const entry=manifest.networks[source],doc=await readJson(assetPath(entry.file));
      checkDataset(doc,PublicNetworks.datasets[source],entry.dataVersion);
      return doc;
    };
    result.loadGuide=async source=>{
      const entry=manifest.networks[source],doc=await readJson(assetPath(entry.guideFile));
      assert(doc.networkVersion===(entry.networkVersion??entry.dataVersion)&&Array.isArray(doc.plan?.lines)&&doc.initial,
        '导视预设与线网版本不匹配，请刷新页面或重新选择完整发布包。');
      return doc;
    };
    result.loadVideos=()=>readJson('mikumo-pov.json');
    return result;
  }
  async function load() {
    if (location.protocol !== 'file:') {
      return loadFrom(async file => {
        const response = await fetch('/'+file, ['release.json','mikumo-pov.json'].includes(file) ? {cache:'no-cache'} : {});
        if (!response.ok) throw Error('无法读取 ' + file + '（HTTP ' + response.status + '）');
        assert(!response.headers.get('content-type')?.includes('text/html'),'缺少数据文件 '+file);
        return response.json();
      }, file => '/'+file);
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
  function convertPrelease(value, traffic) {
    if (value.数据版本 !== '1.5.4') return value;
    assert(value.格式 === '海塔地图线路工坊' && value.格式版本 === 3 && ['3.0-prelease','261210-v2.7.1'].includes(value.工坊版本),
      '请先在 3.0-prelease（数据 1.5.4）打开旧设计，再导出全量备份。');
    WorkshopProject.checkDrafts(value.线路, value.站台组);
    // The pre-release has already converted legacy IDs. The first public data baseline is 1.5.5.
    StationIds.checkSource('1.5.5', traffic.meta.数据版本, traffic.stationRegistryMeta.兼容);
    // 保留旧吸附坐标供下方按拆分前的位置匹配子段。
    const lines = value.线路.map(line => {
      assert(!line.数据版本 || line.数据版本 === '1.5.4', '备份含尚未在 1.5.4 转换的线路');
      return WorkshopProject.currentLine(line,'1.5.5','1.5.4');
    });
    return {...value, 数据版本:'1.5.5', 线路:lines};
  }
  function prepareBackup(input, traffic, routing, doc) {
    if(Array.isArray(input))return input.map(line=>prepareBackup(line,traffic,routing,doc));
    const value=convertPrelease(input,traffic);
    const source=value.数据版本;
    if (!source || source===doc.dataVersion) return value.导视方案?.length
      ?{...value,导视方案:PublicMigration.normalizeSchemes(value.导视方案)}:value;
    StationIds.checkSource(source,doc.dataVersion,traffic.stationRegistryMeta.兼容);
    const changes=PublicMigration.changesSince(doc,source);
    if(value.方向){
      const single={线路:[value],站台组:[]};
      return PublicMigration.migrate(single,doc,routing,changes).线路[0];
    }
    if(!Array.isArray(value.线路)||!Array.isArray(value.站台组))return PublicMigration.remap(value,changes);
    return PublicMigration.migrate(value,doc,routing,changes);
  }
  return {version, load, prepareBackup};
})();
