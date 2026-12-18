'use strict';
// 线路数据及限制由 SignModel 处理。预览和 PNG 复用相同的自包含 SVG。
const SignRenderer=(()=>{
const escapeXML=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const units=RouteFormat.nameLength;
let embedded,loading;
async function loadFont(){
 const response=await fetch(new URL('../assets/DINish-Bold.woff2',document.baseURI));
 if(!response.ok)throw Error('DINish Bold 字体加载失败。');
 const data=new Uint8Array(await response.arrayBuffer());
 const url='data:font/woff2;base64,'+btoa(String.fromCharCode(...data));
 document.fonts.add(await new FontFace('DINish','url('+url+')',{weight:'700'}).load());
 embedded='<style>@font-face{font-family:DINish;font-weight:700;src:url('+url+') format("woff2")}</style>';
}
function ready(){return loading??=loadFont()}
const W=1400,N='#005881',R='#cb321e',ink='#111e24',teal='#006751',white='#fff',pale='#f1f6f4',grey='#58666b';
const bold="DINish, Noto Sans SC, Microsoft YaHei, PingFang SC, sans-serif",hei=bold,f=bold;
const probe=document.createElement('canvas').getContext('2d');
function widthOf(text,font,weight){
 probe.font=weight+' 100px '+font;
 return probe.measureText(text).width/100;
}
function svg(h,body,bg=white){return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 '+h+'" width="1400" height="'+h+'" style="height:auto;font-variant-numeric:tabular-nums" font-family="'+f+'">'+embedded+rect(0,0,W,h,bg)+body+'</svg>'}
function rect(x,y,w,h,c,r=0){return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>'}
function circ(x,y,r,fill,stroke='none',width=0){return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'}
function path(d,c,stroke='none',w=0){return '<path d="'+d+'" fill="'+c+'" stroke="'+stroke+'" stroke-width="'+w+'"/>'}
function txt(x,y,t,size,c=ink,weight=700,anchor='middle',font=f,max=1500){
 size=Math.min(size,max/Math.max(.01,widthOf(t,font,weight)));
 return '<text x="'+x+'" y="'+(y+size*.354)+'" text-anchor="'+anchor+'" font-family="'+font+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+c+'">'+escapeXML(t)+'</text>';
}
function chevron(x,y,c,r=1,dir=1){return '<g transform="translate('+x+' '+y+') scale('+dir*r+' '+r+')">'+path('M-11 -11H1L13 0 1 11H-11L1 0Z',c)+'</g>'}
function icon(x,y,c,scale=1,isTrain=false){
 // 车体同宽，电车的受电弓和公交后视镜各自留出空间，统一车灯和轮轨高度。
 const frame=isTrain
  ? '<rect x="-12" y="-10.5" width="24" height="21.5" rx="4"/><path d="M0 -10.5L-5.5 -15H5.5L0 -10.5M-7 11L-11 15M7 11L11 15"/>'
  : '<rect x="-12" y="-15" width="24" height="26" rx="4"/><path d="M-8 11V15M8 11V15M-14 -6V0M14 -6V0"/>';
 return '<g transform="translate('+x+' '+y+') scale('+scale+')"><g fill="none" stroke="'+c+'" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">'+frame+
 '<path d="M-12 2H12M-5 -6H5"/></g>'+circ(-7,6.5,1.7,c)+circ(7,6.5,1.7,c)+'</g>';
}
function grid(n,a,b){return i=>a+(b-a)*i/(n-1)}
function railLine(n,x,y,c,rev=false,skip=()=>false,thick=10){
 let o=rect(x(0),y-thick/2,x(n-1)-x(0),thick,c);
 for(let i=0;i<n;i++){
  if(!skip(i))o+=circ(x(i),y,Math.min(10,(x(1)-x(0))*.22),white,c,4);
  if(i<n-1)o+=chevron((x(i)+x(i+1))/2,y,c,Math.min(1.13,(x(i+1)-x(i)-15)/24),rev?-1:1);
 }
 return o;
}

const glyphs=new Map();
function metric(ch){
 if(!glyphs.has(ch)){
  const em=240;
  probe.font='700 '+em+'px '+bold;
  probe.textAlign='center';
  const m=probe.measureText(ch),l=m.actualBoundingBoxLeft,r=m.actualBoundingBoxRight,a=m.actualBoundingBoxAscent,b=m.actualBoundingBoxDescent;
  glyphs.set(ch,{dx:(r-l)/2/em,dy:(b-a)/2/em+.354,w:Math.max(1,l+r)/em,h:Math.max(1,a+b)/em});
 }
 return glyphs.get(ch);
}
function number(x,y,label,fs,c,limit,anchor='middle'){
 // 同一数字列共用字号、基线和字格。组合路号中的汉字按墨迹高度配平。
 const ref=metric('4');
 const digitWidth=Math.max(...[...'0123456789'].map(n=>metric(n).w));
 const cells=Array.from(label.trim(),ch=>{
  if(ch==='\u0001'||ch===' ')return {gap:true,dot:ch!==' ',width:.395};
  const han=units(ch)===2,digit=/[0-9]/.test(ch);
  const box=metric(ch);
  const scale=han?Math.min(1,1.01*ref.h/box.h):1;
  const width=digit?digitWidth:box.w*scale;
  return {ch,width,scale,dx:box.dx*scale,dy:digit?ref.dy:box.dy*scale};
 });
 const gap=.078,total=cells.reduce((sum,a)=>sum+a.width,0)+gap*(cells.length-1);
 const size=Math.min(fs,limit/total);
 let pen=anchor==='start'?x:x-size*total/2,out='';
 for(const cell of cells){
  const mid=pen+size*cell.width/2;
  if(cell.gap){if(cell.dot)out+=circ(mid,y,Math.max(1,size*.063),c)}
  else out+=txt(mid-size*cell.dx,y-size*cell.dy,cell.ch,size*cell.scale,c,700,'middle',bold);
  pen+=size*(cell.width+gap);
 }
 return '<g aria-label="'+escapeXML(label.replaceAll('\u0001','·'))+'">'+out+'</g>';
}
function vertical(x,y,name,size,c,height){
 const rows=[...name];
 const step=Math.min(size+2,(height-14)/Math.max(1,rows.length-1));
 return rows.map((part,i)=>txt(x,y+i*step,part,Math.min(size,step-1),c,700,'middle',bold,size+1)).join('');
}
function transferList(x,y,numbers,max,c,room){
 if(!numbers.length)return '';
 // 在同一行能放下时优先并排，换乘多且路号长时按列内可用高度分行。
 const len=numbers.length;
 let best=null;
 for(let cols=1;cols<=len;cols++){
  const list=[];
  for(let i=0;i<len;i+=cols)list.push(numbers.slice(i,i+cols).join('\u0001'));
  if(list.length>4)continue;
  const step=Math.min(25,room/Math.max(1,list.length-1));
  const fs=Math.min(21,step*1.06,max/Math.max(...list.map(v=>widthOf(v.replaceAll('\u0001','·'),bold,700))));
  if(!best||fs>=best.fs)best={list,step,fs};
 }
 // 每行独立按字面收缩，避免最宽一行带着相邻的短路号一起缩小。
 return best.list.map((label,j)=>number(x,y+j*best.step,label,Math.min(21,best.step*1.06),c,max)).join('');
}

function render(model,face=0){
 if(model.errors.length)throw Error(model.errors.join(' '));
 if(!embedded)throw Error('请先加载字体。');
 const {at,arrived,stop,slots,rows,showBus,name,ids,num,route,railAt,run,ring,dest,links}=model;
 const line=()=>model.line,dirs=()=>model.dirs,dir=()=>model.dir;
function classic(){
 const cols=model.columns,l=line(),x=grid(cols.length,269,1330);
 const h=564,step=x(1)-x(0);
 const transfers=cols.map(([p,q])=>links(p||q,l));
 let o=rect(0,0,W,7,N)+rect(0,h-7,W,7,R)+rect(212,7,2,h-14,'#b7bfc0');
 for(const [k,d] of dirs().entries()){
  const y=k?h-48:45,c=k?R:N,y2=k?h-97:97;
  if(!k)o+=number(105,h/2,num(l),165,N,172);
  const direction=ring(d)?(d.label==='内环'||d.label==='外环'?d.label:'环行'):dest(d);
  o+=txt(k?1360:248,y,direction,39,c,800,k?'end':'start',hei,630);
  if(run(d))o+=txt(k?248:1360,y,'首站发车　'+run(d),28,c,600,k?'start':'end',bold);
  o+=railLine(cols.length,x,y2,c,k,i=>!cols[i][k],6);
 }
 cols.forEach(([p,q],i)=>{
  const s=p||q,xx=x(i),color=!p?R:dirs().length===2&&!q?'#005fac':ink;
  o+=vertical(xx,140,name(s),28,color,showBus?202:275);
  if(railAt(s))o+=icon(xx+Math.min(32,step*.5),143,teal,.8,true);
  if(transfers[i].length){
   const separate=!transfers[i-1]?.length&&!transfers[i+1]?.length;
   const width=Math.min((separate?2:1)*step-5,99);
   o+=transferList(xx,368,transfers[i],width,N,70);
  }
 });
 return svg(h,o);
}

// 车内屏只标行驶阶段，不插入虚构的发车、到达或预计行驶时间。
const blue='#004ee7',aqua='#00c9df',amber='#ffdc19',orange='#d93500',purple='#6b2bcb',busGreen='#007c4e',lcdInk='#082050';
function header(){
 const d=dir(),l=line(),time=run(d);
 let o=rect(0,0,W,121,'#eff7ff');
 o+=path('M0 0H273L223 121H0Z',blue)+path('M286 0H304L254 121H236Z',aqua);
 o+=number(114,61,route(l,d),91,white,192);
 o+=txt(314,61,dest(d),49,lcdInk,750,'start',hei,time?551:1020);
 if(time){
  const [first,last]=time.split('—');
  o+=path('M945 0H1400V121H895Z',amber);
  o+=txt(990,61,'首站',26,lcdInk,700)+rect(1039,24,2,73,'#be9200');
  for(const [i,t] of [first,last].entries()){
   const x=1119+i*178;
   o+=txt(x,31,i?'末车':'首车',22,lcdInk,600)+txt(x,79,t,46,lcdInk,700,'middle',bold);
  }
 }
 return o+rect(0,121,W,5,blue);
}
function changes(s,l,x,y,max){
 const r=railAt(s),b=links(s,l);
 let o='';
 if(r)o+=icon(x+19,y,purple,1.2,true)+txt(x+59,y,'换乘电车',29,purple,700,'start')+txt(x+216,y,r,34,lcdInk,700,'start',hei,max-216);
 if(b.length){
  const yy=y+(r?65:0);
  o+=icon(x+19,yy,busGreen,1.2)+txt(x+59,yy,'换乘公交',29,busGreen,700,'start')+number(x+216,yy,b.join('\u0001'),39,lcdInk,max-216,'start');
 }
 return o;
}
function phase(){
 const last=at===ids(dir()).length-1;
 return arrived?(last?'已到终点站':'本站'):(last?'下一站 · 终点站':'下一站');
}
function focusScreen(){
 const d=dir(),st=ids(d),l=line(),s=st[at],onward=st.slice(at+1,at+4);
 const mainWidth=onward.length?910:1400;
 const accent=arrived?orange:blue,band=arrived?amber:aqua;
 let o=header();
 const hasBus=links(s,l).length>0,rail=railAt(s);
 const transfer=changes(s,l,55,rail&&hasBus?430:457,mainWidth-90);
 const dy=transfer?0:59;
 o+=rect(48,167+dy,12,50,accent)+txt(80,190+dy,phase(),42,accent,800,'start',hei);
 o+=txt(42,297+dy,name(s),103,arrived?orange:lcdInk,800,'start',hei,mainWidth-90);
 if(transfer)o+=rect(49,382,mainWidth-100,3,'#cadeee')+transfer;
 if(onward.length){
  o+=rect(910,126,490,430,arrived?'#fff7d5':'#e3f7ff');
  o+=rect(910,126,490,82,band)+txt(964,165,arrived?'接下来停靠':'随后停靠',32,lcdInk,700,'start');
  const x=972,y0=276,step=103;
  const continued=at+onward.length<st.length-1;
  const endY=continued?556:y0+(onward.length-1)*step;
  o+=rect(x-4,208,8,endY-208,accent);
  onward.forEach((p,i)=>{
   const y=y0+i*step;
   o+=circ(x,y,12,white,accent,6)+txt(x+38,y,name(p),37,lcdInk,700,'start',hei,298);
   if(railAt(p))o+=icon(1346,y,purple,1.05,true);
  });
 }
 if(!arrived&&at>0)o+=txt(mainWidth-53,191+dy,'上一站　'+name(st[at-1]),26,grey,500,'end',f,450);
 return svg(556,o);
}
function allScreen(){
 const d=dir(),st=ids(d),l=line(),s=st[at],x=grid(st.length,66,1334);
 const y=265,past='#a2afc1',accent=arrived?orange:blue;
 let o=header()+rect(0,126,W,109,arrived?'#fff7cf':'#e2f7ff');
 o+=txt(43,181,phase(),33,accent,700,'start')+txt(phase().length>4?326:177,177,name(s),54,accent,800,'start',hei,490);
 const rail=railAt(s),bus=links(s,l);
 if(rail){
  const routes=rail.split('、'),split=bus.length&&routes.length>1;
  const rows=split?[routes.slice(0,Math.ceil(routes.length/2)),routes.slice(Math.ceil(routes.length/2))]:[routes];
  o+=icon(856,181,purple,1.08,true);
  rows.forEach((r,j)=>{o+=txt(887,split?159+j*42:181,r.join('、'),29,purple,700,'start',hei,bus.length?181:470)});
 }
 if(bus.length){
  const start=rail?1100:875;
  const split=rail&&bus.length>1&&widthOf(bus.join('·'),bold,700)*29>1325-start;
  const rows=split?[bus.slice(0,Math.ceil(bus.length/2)),bus.slice(Math.ceil(bus.length/2))]:[bus];
  o+=icon(start,181,busGreen,1.08);
  rows.forEach((codes,j)=>{o+=number(start+36,split?160+j*41:181,codes.join('\u0001'),37,busGreen,1325-start,'start')});
 }
 o+=rect(x(0),y-6,x(at)-x(0),12,past)+rect(x(at),y-6,x(st.length-1)-x(at),12,blue);
 st.forEach((p,i)=>{
  const c=i===at?orange:i<at?past:blue,xx=x(i);
  o+=circ(xx,y,12,i===at?amber:white,c,6);
  if(i<st.length-1)o+=chevron((xx+x(i+1))/2,y,i<at?past:blue,1.1);
  o+=vertical(xx,316,name(p),31,i===at?orange:i<at?grey:lcdInk,228);
  if(railAt(p))o+=icon(xx,571,purple,.86,true);
 });
 return svg(600,o);
}
function plate(){
 const c='#005681',top=192,height=2430,h=(height-top-42)/slots;
 // 整面共用一副边框，站名与外框等宽居中。内衬和竖分栏连贯，空格仍保留横隔。
 const bottom=height-42;
 let o=rect(0,0,W,height,'#123449',54)+rect(5,5,W-10,height-10,'#6d8998',50)
  +rect(9,9,W-18,height-18,'#c6d5d9',47)+rect(13,13,W-26,height-26,c,43)
  +rect(25,25,W-50,height-50,'#e5f2f6',33)+rect(28,28,W-56,height-56,c,30);
 o+=txt(700,103,/^[\u3400-\u9fff]+$/.test(name(stop))?[...name(stop)].join(' '):name(stop),91,white,750,'middle',hei,1160);
 o+=rect(37,top-5,1326,bottom-top+10,'#003750',11)+rect(41,top,1318,bottom-top,white,7);
 o+=rect(42,top+1,262,bottom-top-2,'#eef5f8')+rect(303,top,2,bottom-top,'#91b4c5');
 if(!Number.isInteger(face)||face<0||face>=model.faces)throw Error('站牌面号无效');
 for(let j=0;j<slots;j++){
  const edge=top+j*h,y=edge+(h-366)/2;
  if(j)o+=rect(42,edge-1.5,1316,3,'#558ca8');
  const row=rows[face*slots+j];
  if(!row)continue;
  const {l,d,i,head}=row,st=ids(d),x=grid(st.length,390,1293),service=run(d);
  o+=number(172,y+(service?77:118),route(l,d),118,c,228);
  o+=txt(172,y+(service?165:216),head,31,ink,750,'middle',hei,243);
  if(service){
   const [first,last]=service.split('—');
   o+=rect(66,y+204,213,1,'#9fb4bf');
   o+=txt(172,y+232,'首站发车时间',22,grey,500);
   for(const [k,time] of [first,last].entries()){
    const ty=y+277+k*45;
    o+=txt(80,ty,k?'末车':'首车',24,ink,600,'start')+txt(259,ty,time,34,ink,650,'end',bold);
   }
  }
  const track=y+(showBus?56:84);
  o+=rect(x(0)-53,track-4,x(st.length-1)-x(0)+76,8,c);
  o+=path('M1344 '+track+'l-30 -13v26Z',c);
  st.forEach((s,k)=>{
   const xx=x(k),here=k===i;
   o+=circ(xx,track,10,white,here?R:c,5);
   o+=vertical(xx,track+43,name(s),27,here?R:ink,showBus?188:235);
   if(railAt(s))o+=icon(xx,track-33,teal,.81,true);
   if(showBus)o+=transferList(xx,y+305,links(s,l),Math.min(95,x(1)-x(0)-6),here?R:c,49);
  });
  if(showBus){
   o+=rect(320,y+291,1024,1,'#b4c8d3');
   o+=txt(329,y+312,'换',18,c,600)+txt(329,y+335,'乘',18,c,600);
  }
 }
 return svg(height,o,'none');
}

 const markup=({sticker:classic,lcd:allScreen,pids:focusScreen,plate})[model.kind]();
 return {markup,width:model.width,height:model.height};
}
async function png(sheet,encode){
 const img=new Image();
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(sheet.markup);
 await img.decode();
 const canvas=document.createElement('canvas');
 canvas.width=sheet.width;canvas.height=sheet.height;
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
 if(encode)return encode(canvas);
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG 导出失败。')),'image/png'));
}
return {ready,render,png};
})();
