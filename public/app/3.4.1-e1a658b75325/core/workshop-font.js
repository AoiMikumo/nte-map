const WorkshopFont=(()=>{
  const fallback='"Workshop GB Local","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  const family='"LXGW WenKai Mono GB",'+fallback;
  let stylesheet;
  if(window.HAITA_PACKAGE){
    stylesheet=new Promise(resolve=>{
      const link=document.createElement('link');
      link.rel='stylesheet';link.media='print';
      link.href='https://cdn.jsdelivr.net/npm/lxgw-wenkai-gb-web@1.530.0/lxgwwenkaimonogb-regular/result.css';
      link.onload=()=>{link.media='all';resolve(true);};
      link.onerror=()=>resolve(false);
      document.head.append(link);
    });
  }
  async function forCanvas(text){
    if(!stylesheet)return family;
    let timer;
    try{
      const ready=stylesheet.then(async ok=>{
        if(!ok)return fallback;
        await document.fonts.load('16px "LXGW WenKai Mono GB"',[...new Set(text)].join(''));
        return family;
      });
      return await Promise.race([ready,new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),1800);})]);
    }catch{return fallback;}finally{clearTimeout(timer);}
  }
  return {forCanvas};
})();
