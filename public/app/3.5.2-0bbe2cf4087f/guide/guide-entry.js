'use strict';
(()=>{
 const host=parent.RouteSort;
 function source(){
  if(parent.guideHost)return parent.guideHost.current;
  const pick=document.getElementById('signWorkspace').hidden?
   document.querySelector('[data-source][aria-pressed=true]')?.dataset.source:
   document.querySelector('#sign-network [aria-pressed=true]')?.value;
  return pick==='game'?'game':'own';
 }
 window.sortGuideLines=lines=>host.sorted(lines,source());
 const b=document.createElement('button');b.id='guideSortEntry';
 b.innerHTML=host.icon+'<span>线路排序</span>';b.type='button';b.title='线路排序';b.setAttribute('aria-label','线路排序');
 b.onclick=()=>host.open(source());document.getElementById('signNav').append(b);
 window.applyRouteSort=()=>{
  if(!document.getElementById('signWorkspace').hidden)return window.refreshSigns();
  const list=document.getElementById('list');
  if(list)for(const row of window.sortGuideLines([...list.children].map(node=>({id:node.dataset.line,node}))))list.append(row.node);
  const choices=document.getElementById('choices');
  if(choices)for(const row of window.sortGuideLines([...choices.children].map(node=>({id:node.dataset.routeKey,node}))))choices.append(row.node);
 };
})();
