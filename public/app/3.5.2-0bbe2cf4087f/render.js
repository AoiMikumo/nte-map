const WorkshopRender = (() => {
  const pixel = ([x,y]) => MapGeometry.worldToPixel(x,y);
  function image(url) {
    return new Promise((resolve,reject)=>{
      const im=new Image(); im.onload=()=>resolve(im); im.onerror=()=>reject(Error('读取底图失败 '+(url.startsWith('data:')?'':url))); im.src=url;
    });
  }
  function basemap(bundle) {
    let embedded;
    return async (ctx,{cx,cy,cw,ch,ow,oh})=>{
      const scale=ow/cw;
      ctx.fillStyle='#10171c';ctx.fillRect(0,0,ow,oh);
      if(bundle.image) {
        embedded ||= image(bundle.image);
        const im=await embedded, [x,y,w,h]=bundle.rect;
        ctx.drawImage(im,(x-cx)*scale,(y-cy)*oh/ch,w*scale,h*oh/ch);return;
      }
      const z=cw*ch>26e6 ? 6 : 7, unit=z===7?256:512;
      const jobs=[];
      const max=Math.ceil(MapGeometry.CONTENT/unit)-1;
      for(let y=Math.max(0,Math.floor(cy/unit));y<=Math.min(max,Math.floor((cy+ch)/unit));y++){
        for(let x=Math.max(0,Math.floor(cx/unit));x<=Math.min(max,Math.floor((cx+cw)/unit));x++){
          jobs.push({x,y});
        }
      }
      let index=0;
      async function drawTiles(){
        while(index<jobs.length){
          const {x,y}=jobs[index++];
          const im=await image(bundle.network.meta.底图目录+'/tiles/'+z+'/'+x+'/'+y+'.png');
          ctx.drawImage(im,(x*unit-cx)*scale,(y*unit-cy)*oh/ch,unit*scale,unit*oh/ch);
        }
      }
      await Promise.all(Array.from({length:8},drawTiles));
    };
  }
  const localCards=typeof mapCards==='function'?mapCards:null;
  const networkTitle=localCards?'海特洛市公交全线路图':'自制线路汇总图';
  function platformDot(ctx,x,y,r,colors){
    function disk(radius,fill){
      ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);ctx.fillStyle=fill;ctx.fill();
    }
    disk(r+2.5,'rgba(10,10,14,.85)');
    if(colors.length===1){disk(r,colors[0]);return;}
    for(const [i,color] of colors.entries()){
      const a=-Math.PI/2+i*2*Math.PI/colors.length;
      ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,r,a,a+2*Math.PI/colors.length);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
      ctx.strokeStyle='#0c0e12';ctx.lineWidth=1;ctx.stroke();
    }
  }
  async function network(lines,stations,baseDraw,{title=networkTitle,showNames,rect,networkVersion}){
    const stops=new Map(),paths=[];
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    function include(p){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);}
    for(const [index,line] of lines.entries())for(const d of line.方向){
      const points=d.path.map(pixel);points.forEach(include);paths.push({index,points});
      for(const id of d.stops){
        if(!stops.has(id)){const s=stations.get(id),xy=pixel([s.x,s.y]);include(xy);stops.set(id,{...s,xy,lines:new Set()});}
        stops.get(id).lines.add(index);
      }
    }
    if(!paths.length)throw Error('请至少选择一个完整方向');
    const counts=localCards?'四季秋ver'+networkVersion+' · '+lines.length+'条线路':lines.length+' 条线路  /  '+paths.length+' 个方向';
    const font=await WorkshopFont.forCanvas([title,counts,'线路图例',...lines.map(l=>l.路号),
      ...(showNames?[...stops.values()].map(s=>s.name):[])].join(''));
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const span=Math.max(300,x1-x0,y1-y0),box=rect||[0,0,MapGeometry.CONTENT,MapGeometry.CONTENT];
    const cw=Math.min(box[2],Math.max(span*.5,x1-x0)*1.26),ch=Math.min(box[3],Math.max(span*.5,y1-y0)*1.26);
    const cx=Math.max(box[0],Math.min(box[0]+box[2]-cw,(x0+x1-cw)/2));
    const cy=Math.max(box[1],Math.min(box[1]+box[3]-ch,(y0+y1-ch)/2));
    const long=rect?3000:4096,scale=long/4096,projection=4096/Math.max(cw,ch);
    const w=Math.round(cw*projection),h=Math.round(ch*projection);
    const px=p=>[(p[0]-cx)*projection,(p[1]-cy)*projection];
    const poles=[...stops.values()].map(s=>{const [x,y]=px(s.xy);return {x,y,group:s.group,name:s.name,lines:s.lines,colors:[...s.lines].map(i=>lines[i].线色)};});
    for(const group of StationLabelLayout.groupStations(poles)){
      if(group.indices.length!==2)continue;
      const [a,b]=group.indices.map(i=>poles[i]),dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const spacing=new Set([...a.lines,...b.lines]).size>1?22:17;
      if(len>=spacing)continue;
      const offset=(spacing-len)/2,ux=len?dx/len:1,uy=len?dy/len:0;
      a.x-=ux*offset;a.y-=uy*offset;b.x+=ux*offset;b.y+=uy*offset;
    }
    // 自用版把标题和图例置于地图内，公开版保留上下横栏。
    const ui=long/3000,ow=Math.round(w*scale),oh=Math.round(h*scale),pad=36*ui;
    const titleFont='bold '+46*ui+'px '+font,statFont=26*ui+'px '+font,legendFont=24*ui+'px '+font;
    ctx.font=statFont;
    const titleWidth=ow-3*pad-ctx.measureText(counts).width;
    ctx.font=titleFont;
    const titleRows=[];let row='';
    for(const ch of title){
      if(row&&ctx.measureText(row+ch).width>titleWidth){titleRows.push(row);row='';}
      row+=ch;
    }
    titleRows.push(row);
    const headerH=localCards?0:Math.round((106+(titleRows.length-1)*54)*ui);
    ctx.font=legendFont;
    const itemWidth=Math.max(320*ui,...lines.map(l=>ctx.measureText(l.路号).width+64*ui));
    const cols=Math.max(1,Math.floor((ow-2*pad)/itemWidth)),rows=Math.ceil(lines.length/cols);
    const colWidth=(ow-2*pad)/cols,footerH=localCards?0:Math.round((58+50*rows)*ui);
    canvas.width=ow;canvas.height=headerH+oh+footerH;
    const cards=localCards?.(ctx,RouteSort.sorted(lines),font,title,counts,platformDot);
    ctx.save();ctx.translate(0,headerH);
    ctx.beginPath();ctx.rect(0,0,ow,oh);ctx.clip();
    await baseDraw(ctx,{cx,cy,cw,ch,ow,oh});
    ctx.scale(scale,scale);ctx.lineJoin='round';ctx.lineCap='round';ctx.textBaseline='top';
    const projected=paths.map(p=>p.points.map(px));
    const strokes=projected.map(points=>{
      const path=new Path2D();path.moveTo(...points[0]);for(const pt of points.slice(1))path.lineTo(...pt);return path;
    });
    ctx.strokeStyle='white';ctx.lineWidth=4;
    for(const path of strokes)ctx.stroke(path);
    ctx.lineWidth=2.25;
    strokes.forEach((path,i)=>{ctx.strokeStyle=lines[paths[i].index].线色;ctx.stroke(path);});
    let labels=[];
    if(showNames){
      ctx.font=(cards?'500 ':'')+'28px '+font;
      labels=StationLabelLayout.layout({width:w,height:h,obstacles:cards?.obstacles||[],paths:projected,stations:poles,
        fontSize:28,padding:64,dotRadius:9.5,border:3,lineWidth:4,measure:s=>ctx.measureText(s).width,profile:'browser'}).labels;
      ctx.strokeStyle='rgba(255,255,255,.45)';ctx.lineWidth=2;
      for(const label of labels)for(const [ax,ay,bx,by] of label.leaders){
        ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();
      }
    }
    for(const s of poles)platformDot(ctx,s.x,s.y,s.colors.length>1?9.5:7,s.colors);
    ctx.lineWidth=6;ctx.strokeStyle='#09090deb';ctx.fillStyle='white';
    for(const label of labels){ctx.strokeText(label.name,label.textX,label.textY);ctx.fillText(label.name,label.textX,label.textY);}
    ctx.restore();
    if(cards){cards.paint();return canvas;}
    const footerY=headerH+oh;
    ctx.fillStyle='#152721';ctx.fillRect(0,0,ow,headerH);ctx.fillRect(0,footerY,ow,footerH);
    ctx.textBaseline='middle';ctx.font=titleFont;ctx.fillStyle='#f3f6ed';
    titleRows.forEach((line,i)=>ctx.fillText(line,pad,(53+54*i)*ui));
    ctx.font=statFont;ctx.textAlign='right';ctx.fillText(counts,ow-pad,53*ui);
    ctx.textAlign='left';ctx.font=legendFont;ctx.fillStyle='#c7d6ce';ctx.fillText('线路图例',pad,footerY+29*ui);
    RouteSort.sorted(lines).forEach((line,i)=>{
      const x=pad+i%cols*colWidth,y=footerY+(68+Math.floor(i/cols)*50)*ui;
      ctx.fillStyle=line.线色;ctx.fillRect(x,y-5*ui,30*ui,10*ui);
      ctx.fillStyle='#f3f6ed';ctx.fillText(line.路号,x+40*ui,y);
    });
    return canvas;
  }
  return {basemap,network,networkTitle};
})();
