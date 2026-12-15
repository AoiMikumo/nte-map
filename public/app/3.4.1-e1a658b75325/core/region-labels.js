// 在地图像素坐标中排版，按标签的实际宽高检查凹多边形和已占用位置。
const RegionLabels=(()=>{
  function clearance(points,x,y,rx,ry){
    let nearest=Infinity;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const ax=(points[j].x-x)/rx,ay=(points[j].y-y)/ry;
      const bx=(points[i].x-x)/rx,by=(points[i].y-y)/ry,dx=bx-ax,dy=by-ay;
      nearest=Math.min(nearest,Math.max(Math.abs(ax),Math.abs(ay)));
      // max(|x|,|y|) 沿直线分段线性，最小值在端点或两条对角线上。
      for(const sign of [-1,1]){
        const t=(sign*ay-ax)/(dx-sign*dy);
        if(t>0&&t<1)nearest=Math.min(nearest,Math.max(Math.abs(ax+t*dx),Math.abs(ay+t*dy)));
      }
    }
    return nearest;
  }
  function place(points,width,height,occupied){
    const ys=[...new Set(points.map(p=>p.y))].sort((a,b)=>a-b);
    const lo=ys[0],hi=ys.at(-1),rows=ys.slice(1).map((y,i)=>(y+ys[i])/2);
    for(let i=1;i<18;i++)rows.push(lo+(hi-lo)*i/18);
    const rx=width/2+1.5,ry=height/2+1.5;
    let best=null,score=-Infinity;
    for(const y of rows){
      const xs=[];
      for(let i=0,j=points.length-1;i<points.length;j=i++){
        const a=points[j],b=points[i];
        if((a.y>y)!==(b.y>y))xs.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
      }
      xs.sort((a,b)=>a-b);
      for(let i=1;i<xs.length;i+=2){
        const left=xs[i-1],right=xs[i];
        if(right<=left)continue;
        for(const t of [.5,.375,.625,.25,.75,.125,.875]){
          const x=left+(right-left)*t;
          const interior=clearance(points,x,y,rx,ry);
          if(interior<=0)continue;
          let space=interior;
          for(const box of occupied){
            space=Math.min(space,Math.max((Math.abs(box.x-x)-box.w/2-2)/rx,(Math.abs(box.y-y)-box.h/2-2)/ry));
          }
          if(space>score){score=space;best={x,y,space};}
        }
      }
    }
    return best;
  }
  function add(leaflet,map,layer,pane,outline,row,occupied){
    const zoom=map.getZoom();
    if(!Number.isFinite(zoom))return;
    const ref=map.getPane(pane);
    row.classList.add('area-name-row');
    ref.append(row);
    const fullWidth=row.offsetWidth,fullHeight=row.offsetHeight;
    row.remove();
    const points=outline.map(p=>map.project(map.unproject(MapGeometry.worldToPixel(...p),7),zoom));
    let pos=place(points,fullWidth,fullHeight,occupied),w=fullWidth,h=fullHeight;
    if(!pos||pos.space<1){
      row.classList.add('compact');
      w=h=9;
      pos=place(points,w,h,occupied);
      if(!pos)return;
    }
    occupied.push({x:pos.x,y:pos.y,w,h});
    leaflet.DomEvent.disableClickPropagation(row);
    const icon=leaflet.divIcon({html:row,className:'area-name-anchor',iconSize:[0,0],iconAnchor:[0,0]});
    return leaflet.marker(map.unproject([pos.x,pos.y],zoom),{icon,pane,keyboard:false,interactive:false}).addTo(layer);
  }
  return {add,place};
})();
if(typeof module==='object')module.exports=RegionLabels;
