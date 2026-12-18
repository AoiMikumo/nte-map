'use strict';
const SignBatch=(()=>{
 const model=typeof module==='object'?require('../core/sign-model'):SignModel;
 const number=l=>l.id.split(':').at(-1).padStart(3,'0');
 function filename(m,face=0){
  if(m.kind==='plate')return m.stop+(m.faces>1?'-'+String(face+1).padStart(2,'0'):'')+'.png';
  if(m.kind==='sticker')return number(m.line)+'.png';
  return m.dir.id+'-'+String(m.at+1).padStart(2,'0')+'-'+(m.arrived?'到站':'途中')+'.png';
 }
 function poles(net){
  const used=new Map();
  for(const l of net.lines)for(const d of l.directions)for(const p of d.stopIds){
   if(!used.has(p))used.set(p,new Set());
   used.get(p).add(l.id);
  }
  return [...used].sort(([a],[b])=>a.localeCompare(b)).map(([id,lines])=>({id,lines,area:net.areas?.[id]||'未划定区域'}));
 }
 function plan(net,options,mode,selected){
  const jobs=[],skipped=[],hidden=[],invalid=new Set(),names=new Set();
  const add=(detail,subject)=>{
   const opts={...options,...detail},m=model.prepare(net,opts);
   for(const l of m.invalid)invalid.add(l);
   if(m.errors.length){skipped.push({subject,message:m.errors.join(' ')});return false}
   if(opts.bus&&m.busIssues.length)hidden.push({subject,message:m.busIssues.join(' ')});
   for(let face=0;face<m.faces;face++){
    let file=filename(m,face);
    if(m.kind==='sticker'&&net.lines.some(l=>l!==m.line&&selected.has(l.id)&&number(l)===number(m.line)))
     file=number(m.line)+'-'+m.line.name.replace(/[\\/:*?"<>|]/g,'_')+'.png';
    if(names.has(file))throw Error('文件名重复，请核对编号 '+file);
    names.add(file);
    jobs.push({file,opts,face});
   }
   return true;
  };
  if(options.kind==='plate'){
   for(const p of poles(net)){
    if(mode==='area'&&!selected.has(p.area))continue;
    if(mode==='line'&&![...p.lines].some(id=>selected.has(id)))continue;
    add({stop:p.id},p.id);
   }
  }else for(const l of net.lines){
   if(!selected.has(l.id))continue;
   const lineId=l.id;
   if(options.kind==='sticker'){
    const pair=l.directions.length>2?(lineId===options.lineId&&options.pair||l.directions.slice(0,2).map(d=>d.id)):null;
    add({lineId,pair},l.name);
   }else for(const d of l.directions){
    // 途中按下一站编号。首站没有驶入区间，末站有途中和到站两种状态。
    const dir={lineId,directionId:d.id},label=l.name+' '+(d.label||d.id);
    if(!add({...dir,at:0,arrived:true},label))continue;
    for(let at=1;at<d.stopIds.length;at++)for(const arrived of [false,true])
      add({...dir,at,arrived},label+' 第 '+(at+1)+' 站');
   }
  }
  return {jobs,skipped,hidden,invalid:[...invalid]};
 }
 // PNG 已经压缩，ZIP 直接存储各文件。每张图写入 Blob 后释放其像素缓冲区。
 const table=Uint32Array.from({length:256},(_,i)=>{
  for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;
  return i>>>0;
 });
 function archive(){
  const chunks=[],entries=[],encoder=new TextEncoder(),now=new Date();
  const time=now.getHours()<<11|now.getMinutes()<<5|now.getSeconds()>>1;
  const date=(now.getFullYear()-1980)<<9|(now.getMonth()+1)<<5|now.getDate();
  let offset=0;
  function record(size){
   const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
   let i=0;
   return {bytes,u16(v){view.setUint16(i,v,true);i+=2},u32(v){view.setUint32(i,v,true);i+=4}};
  }
  const check=size=>{if(size>0xffffffff||entries.length>65535)throw Error('压缩包过大，请分批选择。')};
  async function append(filename,blob){
   const name=encoder.encode(filename),bytes=new Uint8Array(await blob.arrayBuffer()),n=bytes.length;
   let crc=0xffffffff;
   for(let i=0;i<n;i++)crc=table[(crc^bytes[i])&255]^(crc>>>8);
   crc=(crc^0xffffffff)>>>0;
   const header=record(30+name.length),entry=record(46+name.length);
   header.u32(0x04034b50);entry.u32(0x02014b50);entry.u16(20);
   for(const r of [header,entry]){
    r.u16(20);r.u16(0x800);r.u16(0);r.u16(time);r.u16(date);
    r.u32(crc);r.u32(n);r.u32(n);r.u16(name.length);r.u16(0);
   }
   entry.u16(0);entry.u16(0);entry.u16(0);entry.u32(0);entry.u32(offset);
   header.bytes.set(name,30);entry.bytes.set(name,46);
   chunks.push(header.bytes,blob);entries.push(entry.bytes);
   offset+=header.bytes.length+n;check(offset);
  }
  function finish(){
   const end=record(22),len=entries.reduce((v,r)=>v+r.length,0);
   check(offset+len+22);
   end.u32(0x06054b50);end.u16(0);end.u16(0);end.u16(entries.length);end.u16(entries.length);
   end.u32(len);end.u32(offset);end.u16(0);
   return new Blob([...chunks,...entries,end.bytes],{type:'application/zip'});
  }
  return {append,finish};
 }
 return {filename,plan,poles,archive};
})();
if(typeof module==='object')module.exports=SignBatch;
