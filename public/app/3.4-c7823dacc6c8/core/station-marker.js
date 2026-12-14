'use strict';
// 尖端指向吸附处的车行方向。标记中心固定在站杆，方向未定时显示圆点。
const StationMarker=(()=>{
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
    return L.marker(latlng,{interactive,keyboard:false,bubblingMouseEvents:false,riseOnHover:interactive,
      zIndexOffset:large?800:0,icon:L.divIcon({html:glyph,className:'station-arrow',iconSize:[size,size]})});
  }

  return {create,scaleWithMap};
})();
