const WorkshopRegions=(()=>{
  function contains(outline,{x,y}){
    let inside=false;
    for(let i=0,j=outline.length-1;i<outline.length;j=i++){
      const [ax,ay]=outline[j],[bx,by]=outline[i];
      const cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax);
      if(Math.abs(cross)<1e-6 && (x-ax)*(x-bx)<=0 && (y-ay)*(y-by)<=0)return true;
      if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
    }
    return inside;
  }
  function district(group,areas){
    if(!group.poles.length)return '待定位';
    const names=new Set();
    for(const p of group.poles){
      const matches=areas.filter(a=>a.parent==null&&!a.approximate&&contains(a.outline,p));
      if(matches.length>1)return '跨区 / 边界重叠';
      names.add(matches[0]?.name||'未划定区域');
    }
    return names.size===1?[...names][0]:'跨区 / 边界重叠';
  }
  function createLayerControl(regions,local=false){
    const maps=new Map(),enabled={raw:false,calibrated:false,towns:false};
    let calibrated=local?[]:regions.areas, selected=null;
    const pane='districtBoundaries', namesPane='districtLabels';
    function areas(key){
      if(key==='raw')return regions.areas;
      return calibrated.filter(f=>key==='towns'?f.parent!=null:f.parent==null);
    }
    function attach(leaflet,map){
      const layers={},overlays={},items=[];
      for(const [name,depth] of [[pane,350],[namesPane,610]]){
        const el=map.createPane(name);el.style.zIndex=String(depth);el.style.pointerEvents='none';
      }
      const doc=map.getPane(pane).ownerDocument;
      const ll=p=>map.unproject(MapGeometry.worldToPixel(...p),7);
      for(const [key,name] of Object.entries({...(local?{raw:'游戏原界'}:{}),calibrated:'一级区域',towns:'二级区域'})){
        layers[key]=leaflet.layerGroup();overlays[name]=layers[key];
      }
      const fill=leaflet.layerGroup().addTo(map),labels=leaflet.layerGroup().addTo(map);
      function styleSelection(){
        fill.clearLayers();
        for(const item of items){
          const active=selected?.key===item.key&&selected.id===item.face.id;
          item.button?.setAttribute('aria-pressed',String(active));
          item.line.setStyle({weight:active?4:item.weight,opacity:active?1:.78});
          if(active&&map.hasLayer(layers[item.key])){
            leaflet.polygon(item.face.outline.map(ll),{pane,interactive:false,stroke:false,
              fillColor:item.color,fillOpacity:.24,smoothFactor:0}).addTo(fill);
          }
        }
      }
      function layout(){
        labels.clearLayers();const occupied=[];
        for(const item of items){
          item.button=null;
          if(!map.hasLayer(layers[item.key]))continue;
          const row=doc.createElement('div'),b=doc.createElement('button');
          b.type='button';b.className='area-name '+({raw:'raw',calibrated:'primary',towns:'town'})[item.key];
          b.textContent=item.face.name+(item.face.approximate?'（近似）':'');
          b.dataset.region=item.face.id;b.title=({raw:'游戏原界',calibrated:'一级区',towns:'镇 / 街道'})[item.key]+' · '+b.textContent;
          b.setAttribute('aria-label',b.title);
          b.onclick=e=>{
            e.stopPropagation();
            selected=selected?.key===item.key&&selected.id===item.face.id?null:{key:item.key,id:item.face.id};
            for(const state of maps.values())state.styleSelection();
          };
          row.append(b);item.button=b;
          RegionLabels.add(leaflet,map,labels,namesPane,item.face.outline,row,occupied);
        }
        styleSelection();
      }
      function rebuild(){
        items.length=0;
        for(const [key,layer] of Object.entries(layers)){
          layer.clearLayers();
          for(const face of areas(key)){
            const segments=[],outline=face.outline,box=regions.bounds;
            for(let i=0;i<outline.length;i++){
              const a=outline[i],b=outline[(i+1)%outline.length];
              if(box&&[0,1,2,3].some(k=>a[k%2]===box[k]&&b[k%2]===box[k]))continue;
              segments.push([ll(a),ll(b)]);
            }
            const color={raw:'#96cdd7',calibrated:'#66ecd1',towns:'#efc780'}[key],weight=key==='towns'?1:2;
            const line=leaflet.polyline(segments,{pane,interactive:false,color,weight,
              dashArray:{raw:'7 5',calibrated:null,towns:'3 5'}[key],smoothFactor:0}).addTo(layer);
            items.push({key,face,line,weight,color});
          }
        }
        layout();
      }
      const control=leaflet.control.layers({},overlays,{collapsed:false,position:'bottomleft'}).addTo(map);
      control.getContainer().title='区界参考 · '+regions.version+' · 仅在工作地图显示';
      maps.set(map,{layers,styleSelection,rebuild});
      for(const [key,layer] of Object.entries(layers))if(enabled[key])layer.addTo(map);
      function toggle(e){
        const key=Object.keys(layers).find(k=>layers[k]===e.layer);if(!key)return;
        const on=e.type==='overlayadd';
        if(on!==enabled[key]){
          enabled[key]=on;if(!on&&selected?.key===key)selected=null;
          for(const [m,{layers:other}] of maps)if(m!==map){if(on)other[key].addTo(m);else m.removeLayer(other[key]);}
        }
        layout();
      }
      map.on('overlayadd overlayremove',toggle).on('zoomend resize',layout);
      doc.fonts?.addEventListener('loadingdone',layout);
      map.once('unload',()=>{maps.delete(map);doc.fonts?.removeEventListener('loadingdone',layout);});
      rebuild();
    }
    attach.showingRegions=()=>enabled.calibrated||enabled.towns;
    attach.update=next=>{
      calibrated=next;
      if(selected&&!areas(selected.key).some(f=>f.id===selected.id))selected=null;
      for(const state of maps.values())state.rebuild();
    };
    return attach;
  }
function crop(points, limits){
  for(const [axis,edge,sign] of [[0,limits[0],1],[1,limits[1],1],[0,limits[2],-1],[1,limits[3],-1]]){
    const result=[];
    for(let i=0;i<points.length;i++){
      const a=points[(i+points.length-1)%points.length],b=points[i];
      const insideA=(a[axis]-edge)*sign>=0,insideB=(b[axis]-edge)*sign>=0;
      if(insideA!==insideB){
        const t=(edge-a[axis])/(b[axis]-a[axis]),p=[...a];
        p[axis]=edge;p[1-axis]=a[1-axis]+t*(b[1-axis]-a[1-axis]);result.push(p);
      }
      if(insideB)result.push(b);
    }
    points=result;
  }
  return points;
}
  return {district,createLayerControl,crop};
})();
if(typeof module==='object')module.exports=WorkshopRegions;
