'use strict';
// 尖端指向吸附处的车行方向。标记中心固定在站杆，方向未定时显示圆点。
const StationMarker=(()=>{
  // 总览站名始终在站杆右侧。只在挂载、更新内容时让 Leaflet 测量并确定偏移，
  // 连续缩放和按钮动画共用这个偏移，避免在每个标签的位置写入之间读取布局。
  const OverviewName=L.Tooltip.extend({
    options:{permanent:true,direction:'right',className:'overview-station-name'},
    update(){
      this._nameOffset=null;
      return L.Tooltip.prototype.update.call(this);
    },
    _updatePosition(event){
      // 松手时 zoomanim 或 viewreset 会在重新避让前校准所有站名。
      if(event?.pinch&&this._container.style.visibility==='hidden')return;
      L.Tooltip.prototype._updatePosition.call(this);
    },
    _setPosition(point){
      if(this._nameOffset){
        L.DomUtil.setPosition(this._container,point.add(this._nameOffset));
        return;
      }
      L.Tooltip.prototype._setPosition.call(this,point);
      const offset=L.DomUtil.getPosition(this._container).subtract(point);
      // 地图所在页签隐藏时可能量到零高度，待显示后再缓存。
      if(offset.y!==0)this._nameOffset=offset;
    }
  });
  // 同一帧内各站杆共用视口。两次位置都在屏外才省去 DOM 写入，
  // 保证移出时图标完整离屏、移回时立即跟手，松手仍走 Leaflet 的正常定位。
  const pinchViews=new WeakMap();
  const StationArrow=L.Marker.extend({
    update(event){
      if(!event?.pinch||!this._icon||!this._map)return L.Marker.prototype.update.call(this);
      const map=this._map;
      let bounds=pinchViews.get(event);
      if(!bounds){
        const origin=map.containerPointToLayerPoint([0,0]);
        const pad=L.point(20,20); // 最大站标半径 16px，另留边缘余量。
        bounds=L.bounds(origin.subtract(pad),origin.add(map.getSize()).add(pad));
        pinchViews.set(event,bounds);
      }
      const point=map.latLngToLayerPoint(this._latlng).round();
      const previous=L.DomUtil.getPosition(this._icon);
      if(!point.equals(previous)&&(bounds.contains(point)||bounds.contains(previous)))this._setPos(point);
      return this;
    }
  });
  function scaleWithMap(map){
    const scale=()=>map.getContainer().style.setProperty('--station-scale',Math.max(.68,Math.min(1,.4+map.getZoom()*.1)));
    map.whenReady(scale);map.on('zoomend',scale);
  }
  function create(latlng,angle,color,interactive=false,large=false){
    const size=large?32:26;
    const glyph=document.createElement('div');glyph.className='station-symbol';
    glyph.innerHTML='<svg viewBox="-13 -13 26 26" aria-hidden="true" width="'+size+'" height="'+size+'">'+
      '<g fill="'+color+'" stroke="#112626" stroke-width="1.65" stroke-linejoin="round">'+
      (angle===null?'<circle r="6.5"/>':'<path transform="rotate('+(angle*180/Math.PI)+')" d="M-6.5 0 A6.5 6.5 0 0 1 1.8 -6.25 L12 0 L1.8 6.25 A6.5 6.5 0 0 1 -6.5 0Z"/>')+
      '</g><circle r="2.8" fill="#112626"/></svg>';
    return new StationArrow(latlng,{interactive,keyboard:false,bubblingMouseEvents:false,riseOnHover:interactive,
      zIndexOffset:large?800:0,icon:L.divIcon({html:glyph,className:'station-arrow',iconSize:[size,size]})});
  }

  return {create,scaleWithMap,OverviewName};
})();
