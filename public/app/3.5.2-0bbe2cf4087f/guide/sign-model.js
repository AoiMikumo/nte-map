'use strict';
const SignModel=(()=>{
 const {nameLength:units}=typeof module==='object'?require('./route-format'):RouteFormat;
 const tram=typeof module==='object'?require('./tram'):TramNetwork;
 const templates={
  sticker:{title:'车内贴纸',width:2800,height:1128},
  lcd:{title:'LCD',width:2800,height:1200},
  pids:{title:'PIDS',width:2800,height:1112},
  plate:{title:'站牌',width:2800,height:4860}
 };
 const ids=d=>d.stopIds;
 const suffix=d=>d.label==='内环'?'内':d.label==='外环'?'外':'';
 // 按站组和停靠顺序对齐两个方向，校验和出图共用这一份站名列。
 function stickerColumns([first,second],group){
  const a=ids(first);
  let b=second?ids(second).slice().reverse():[];
  // 对齐闭环的起点，保留首尾重复停靠的两列。
  if(b.length&&group(a[0])===group(a.at(-1))&&group(b[0])===group(b.at(-1))){
   const body=b.slice(0,-1),cut=body.findIndex(p=>group(p)===group(a[0]));
   if(cut>0)b=[...body.slice(cut),...body.slice(0,cut),body[cut]];
  }
  const eq=(i,j)=>group(a[i])===group(b[j]);
  const m=a.length,n=b.length,v=Array.from({length:m+1},()=>Array(n+1).fill(0));
  for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--)v[i][j]=eq(i,j)?1+v[i+1][j+1]:Math.max(v[i+1][j],v[i][j+1]);
  let i=0,j=0,cols=[];
  while(i<m||j<n){
   if(i<m&&j<n&&eq(i,j))cols.push([a[i++],b[j++]]);
   else if(j===n||i<m&&v[i+1][j]>=v[i][j+1])cols.push([a[i++],null]);
   else cols.push([null,b[j++]]);
  }
  return cols;
 }
 function prepare({lines,groups,tramLines},{kind,lineId,directionId,pair,stop,slots=5,orders,at=1,arrived=false,aliases={},bus=true,train=true,time=true}){
  const rail=tram.create(tramLines);
  const poles=new Map(groups.flatMap(g=>g.poles.map(p=>[p,g])));
  const group=p=>poles.get(p)?.id,name=p=>poles.get(p)?.name||'';
  const num=l=>String(aliases[l.id]??l.name.replace(/路$/,'')).trim();
  const route=(l,d)=>num(l)+suffix(d);
  const railAt=p=>train&&rail.serving(poles.get(p)?.tramStationIds).join('、');
  const run=d=>time&&d.service?d.service.first+'—'+d.service.last:'';
  const dest=d=>'开往 '+name(ids(d).at(-1));
  const ring=d=>!!suffix(d)||group(ids(d)[0])===group(ids(d).at(-1));
  const line=lines.find(l=>l.id===lineId);
  const dir=line?.directions.find(d=>d.id===directionId);
  const dirs=pair?.length?pair.map(id=>line?.directions.find(d=>d.id===id)):line?.directions||[];
  const rows=[],errors=new Set(),invalid=new Set(),busIssues=new Set(),transfers=new Map();
  const sticker=kind==='sticker',plate=kind==='plate',screen=kind==='lcd'||kind==='pids';
  if(!Object.hasOwn(templates,kind))throw Error('未知图片类型');
  if(plate){
   if(![5,6].includes(slots))errors.add('站牌仅支持五格或六格。');
   for(const l of lines)for(const d of l.directions){
    // 改动沿途其他站位不改变本站的行标识。同一方向多次停靠时按出现次数区分。
    let occurrence=0;
    ids(d).forEach((s,i)=>{
     if(s!==stop||i>0&&i===ids(d).length-1&&s===ids(d)[0])return;
     rows.push({l,d,i,head:dest(d),key:JSON.stringify([l.id,d.id,occurrence++])});
    });
   }
   if(!rows.length)errors.add('该站杆没有停靠线路。');
   // 顺序归站杆所有。五格和六格沿用同一顺序，只在渲染时分页。
   const order=orders?.get(stop);
   if(order){
    const rank=new Map(order.map((key,i)=>[key,i]));
    rows.sort((a,b)=>(rank.get(a.key)??order.length)-(rank.get(b.key)??order.length));
   }
  }else if(sticker){
   if(!dirs.length||dirs.length>2||new Set(dirs).size!==dirs.length)errors.add('请选择一个方向或两个不同方向。');
   for(const d of dirs)rows.push({l:line,d});
  }else{
   rows.push({l:line,d:dir});
   if(!Number.isInteger(at)||at<(arrived?0:1)||at>=(dir?.stopIds.length??0))errors.add('请选择有效的行驶位置。');
  }
  // 仅统计可上车的方向。同一站组的不同站杆共用换乘信息。
  const boarding=new Map();
  for(const l of lines)for(const d of l.directions)for(const p of ids(d).slice(0,-1)){
   const g=group(p);
   if(!g)continue;
   if(!boarding.has(g))boarding.set(g,new Map());
   const byLine=boarding.get(g);
   if(!byLine.has(l))byLine.set(l,new Set());
   byLine.get(l).add(sticker?num(l):route(l,d));
  }
  function inspect(p,l){
   const g=group(p);
   if(!transfers.has(l))transfers.set(l,new Map());
   const map=transfers.get(l);
   if(map.has(g))return;
   const codes=new Set();
   for(const [other,labels] of boarding.get(g)||[])if(other!==l)for(const code of labels){
    codes.add(code);
    if(!code||units(code)>6){invalid.add(other);busIssues.add(other.name+' 的换乘简称须为 1–6 个半角字符。')}
   }
   map.set(g,[...codes]);
   if(codes.size>4)busIssues.add(name(p)+'有 '+codes.size+' 条可换乘公交，超过 4 条（'+[...codes].join('、')+'）。');
  }
  for(const {l,d} of rows){
   if(!l||!d){errors.add('请选择有效的线路和方向。');continue}
   const code=sticker?num(l):route(l,d),label=l.name+' '+(d.label||d.id);
   if(!num(l)||units(code)>6){invalid.add(l);errors.add(label+' 的简称须为 1–6 个半角字符。')}
   const st=ids(d);
   if(st.length<2||st.length>20)errors.add(label+' 共 '+st.length+' 站，支持 2–20 站。');
   for(const p of st){
    if(!name(p))errors.add(label+' 缺少站位或站名（'+p+'）。');
    else if(units(name(p))>16)errors.add('“'+name(p)+'”超过 16 个半角字符。');
    else if(kind!=='pids'&&[...name(p)].some(ch=>units(ch)===1))errors.add('“'+name(p)+'”含半角字符，竖排站名仅支持全角字符。');
    if(!screen||p===st[at])inspect(p,l);
   }
  }
  const columns=sticker&&!errors.size?stickerColumns(dirs,group):[];
  if(columns.length>20)errors.add('车内贴纸双向合并后共 '+columns.length+' 列，最多支持 20 列。');
  const showBus=bus&&!busIssues.size;
  const links=(p,l)=>showBus?transfers.get(l)?.get(group(p))||[]:[];
  const faces=plate&&[5,6].includes(slots)?Math.ceil(rows.length/slots):1;
  return {kind,...templates[kind],slots,stop,arrived,at,rows,faces,line,dir,dirs,ids,name,group,num,route,run,railAt,ring,dest,
   columns,links,showBus,units,errors:[...errors],busIssues:[...busIssues],invalid:[...invalid]};
 }
 return {templates,prepare};
})();
if(typeof module==='object')module.exports=SignModel;
