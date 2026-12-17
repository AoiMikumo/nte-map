'use strict';
const PublicRoutes=(()=>{
  const tabs={overview:'network',editor:'editor',stations:'stations',roads:'roads',guidance:'guidance'};
  // 兼容上轮试用地址和本机偏好。新地址始终使用数字编号。
  const alias=key=>key==='sijiqiu'||key==='shikiaki'?'mikumo':key;
  const known=key=>['mikumo','game','mine'].includes(key);
  function parse(url,prefs={},hasWork=false){
    const parts=url.pathname.split('/').filter(Boolean),saved=alias(prefs.source);
    const fallback=known(saved)?saved:hasWork?'mine':'mikumo';
    const home={tab:'overview',source:fallback};
    if(!parts.length)return {...home,tab:Object.hasOwn(tabs,prefs.tab)?prefs.tab:'overview'};
    const tab=Object.keys(tabs).find(k=>tabs[k]===parts[0]);
    if(!tab)return {...home,error:'找不到此页面，已返回线网总览'};
    if(tab==='guidance')return {tab,source:known(parts[1])?parts[1]:fallback};
    if(tab==='editor')return {tab,source:fallback};
    if(tab==='overview'){
      const source=alias(parts[1])||fallback;
      if(!known(source))return {...home,error:'找不到这套线网'};
      if(parts.length>3||source==='mine'&&parts[2])return {tab,source,error:'无法通过链接打开个人线路或未知页面'};
      if(!parts[2])return {tab,source};
      const token=parts[2],dir=url.searchParams.get('dir')||'';
      if(/^\d{1,3}$/.test(token)&&Number(token)>0)return {tab,source,lineId:Number(token),dir};
      if(source==='game')return {tab,source,legacy:token,dir};
      return {tab,source,error:'线路未收录或已停用，已返回本线网'};
    }
    const old=url.searchParams.get('network');
    if((old&&!known(alias(old)))||parts.length>2)return {tab,source:fallback,error:'无效的页面链接'};
    try{return {tab,source:fallback,id:parts[1]&&decodeURIComponent(parts[1])};}
    catch{return {tab,source:fallback,error:'无效的地址编码'};}
  }
  function findLine(lines,{lineId,legacy,dir}){
    const line=lines.find(l=>lineId?l.数字ID===lineId:legacy&&l.slug===legacy);
    if(!line)return {error:'线路未收录或已停用，已返回本线网'};
    if(!dir)return {line};
    const route=/^\d{1,2}$/.test(dir)?String(line.数字ID).padStart(3,'0')+dir.padStart(2,'0'):dir;
    const direction=line.方向.find(d=>d.route===route);
    return direction?{line,direction}:{line,error:'此方向已失效，正在显示整条线路'};
  }
  function path({tab,source,lineId,dir,id}){
    if(tab==='overview'){
      const detail=source!=='mine'&&lineId;
      return '/network/'+source+(detail?'/'+lineId+(dir?'?dir='+Number(String(dir).slice(-2)):''):'');
    }
    if(tab==='guidance')return '/guidance/'+source;
    if(tab==='editor')return '/editor';
    return '/'+tabs[tab]+(id?'/'+encodeURIComponent(id):'');
  }
  return {parse,path,findLine};
})();
if(typeof module==='object')module.exports=PublicRoutes;
