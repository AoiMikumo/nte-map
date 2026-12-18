'use strict';
const PublicSheet=(()=>{
  const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const paperColor='#EDEDED';
  function soften(svg){
    svg.querySelector(':scope > rect')?.setAttribute('fill',paperColor);
    svg.querySelector('g[paint-order="stroke"]')?.setAttribute('stroke',paperColor);
  }
  function create(picture,graph,{title,source,author,aspect,names,legend,coverage}){
    const lines=graph.lines,colors=SchematicSvg.palette(lines);
    const w=Math.max(1600,picture.wide),unit=Math.max(.8,Math.min(1.5,w/3200));
    const pad=Math.round(62*unit);
    const scaleH=Math.max(picture.high/2060,aspect==='tall'?w/1800:aspect==='square'?w/2500:unit);
    const bar=Math.round(150*scaleH),foot=Math.round(100*scaleH);
    const show=legend&&!coverage;
    const col=Math.max(1,Math.floor((w-2*pad)/(unit*Math.max(270,110+32*Math.max(...lines.map(l=>l.name.length))))));
    const key=show?Math.ceil(lines.length/col)*55*unit+30*unit:0;
    const h=Math.ceil(picture.high+bar+foot+key);
    const ratio=({wide:16/9,square:1,tall:3/4})[aspect]||w/h;
    const wide=Math.max(w,Math.ceil(h*ratio)),high=Math.max(h,Math.ceil(w/ratio));
    const scale=Math.max(1,1500/Math.min(wide,high),Math.sqrt(5200000/(wide*high)));
    const pixelsX=Math.ceil(wide*scale),pixelsY=Math.ceil(high*scale);
    const x=(wide-picture.wide)/2,y=bar+(high-h)/2;
    // Give the public watermark two textured margins without tinting the diagram.
    const step=Math.max(10,Math.round(Math.min(wide,high)/122));
    const band='<defs><pattern id="weave" width="'+step+'" height="'+step+'" patternUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="#153932"/><path d="M0 '+step+' L'+step+' 0 M-'+step+' '+step+' L'+step+' -'+step+' M0 '+2*step+' L'+2*step+' 0" stroke="#31554e" stroke-width="'+(step*.25)+'"/></pattern></defs>';
    const graphic=new DOMParser().parseFromString(picture.svg,'image/svg+xml').documentElement;
    if(graphic.localName!=='svg')throw Error('图面内容有误，请检查站名和路号。');
    soften(graphic);
    if(!names)for(const mark of graphic.querySelectorAll('[data-label]'))mark.remove();
    graphic.setAttribute('x',x);graphic.setAttribute('y',y);
    const body=new XMLSerializer().serializeToString(graphic);
    const stats=source+'  ·  '+lines.length+' 条线路  /  '+graph.paths.length+' 个方向';
    const size=Math.min(52*unit,(wide-3*pad-stats.length*28*unit)/[...title].length);
    const caption=coverage?'单色覆盖图 · 仅表示线网覆盖，不能据此判断直达或换乘':'线网示意图 · 站间距离非实际比例';
    const credit=(author?author+'  ·  ':'')+MetroProject.credit;
    const tags=show?window.sortGuideLines(lines).map((line,i)=>{
      const px=pad+i%col*((wide-2*pad)/col),py=high-foot-key+(40+55*Math.floor(i/col))*unit;
      return '<g transform="translate('+px+' '+py+')"><rect y="-6" width="44" height="12" rx="6" fill="'+colors.get(line.id)+'"/><text x="62">'+escape(line.name)+'</text></g>';
    }).join(''):'';
    const svg=[
      '<svg xmlns="http://www.w3.org/2000/svg" width="'+pixelsX+'" height="'+pixelsY+'" viewBox="0 0 '+wide+' '+high+'">',
      '<title>'+escape(title)+'</title><desc>本作品使用海塔地图（Haita Map）线路工坊制作。</desc>',
      '<rect width="100%" height="100%" fill="'+paperColor+'"/>',body,band,
      '<g font-family="'+SchematicSvg.fontFamily+'" font-weight="500" dominant-baseline="central">',
      '<rect width="'+wide+'" height="'+bar+'" fill="url(#weave)"/>',
      '<text x="'+pad+'" y="'+bar/2+'" font-size="'+size+'" fill="white">'+escape(title)+'</text>',
      '<text x="'+(wide-pad)+'" y="'+bar/2+'" font-size="'+28*unit+'" fill="#e5f3e9" text-anchor="end">'+escape(stats)+'</text>',
      '<g font-size="'+30*unit+'" fill="#18372f">'+tags+'</g>',
      '<rect y="'+(high-foot)+'" width="'+wide+'" height="'+foot+'" fill="url(#weave)"/>',
      '<g fill="#eef8f6" font-size="'+24*unit+'"><text x="'+pad+'" y="'+(high-foot/2)+'">'+caption+'</text>',
      '<text x="'+(wide-pad)+'" y="'+(high-foot/2)+'" text-anchor="end">'+escape(credit)+'</text></g></g></svg>'
    ].join('');
    return {svg,wide:pixelsX,high:pixelsY};
  }
  async function png(sheet,author){
    const blob=await MetroProject.png(sheet);
    const img=await createImageBitmap(blob),canvas=document.createElement('canvas');
    canvas.width=img.width;canvas.height=img.height;
    canvas.getContext('2d').drawImage(img,0,0);img.close();
    return parent.guideHost.bitmap(canvas,author);
  }
  return {create,png,soften,paperColor};
})();
