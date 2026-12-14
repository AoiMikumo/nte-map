/* 世界坐标为厘米。每个命令以终点结尾，圆弧另含过点，二次及三次贝塞尔另含一或两个控制点。 */
'use strict';
const LabGeometry = (() => {
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const end = command => command.slice(-2);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const round = p => p.map(Math.round);
  function project(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const point = [a[0] + t * dx, a[1] + t * dy];
    return { t, point, distance: distance(p, point) };
  }
  function arc(a, command) {
    if (command.length !== 4) return null;
    const m = command.slice(0, 2), b = end(command);
    const u = m[0] - a[0], v = m[1] - a[1], x = b[0] - a[0], y = b[1] - a[1];
    const determinant = 2 * (u * y - v * x);
    if (Math.abs(determinant) < 1e-8) return null;
    const center = [a[0] + ((u*u + v*v)*y - (x*x + y*y)*v) / determinant,
      a[1] + (u*(x*x + y*y) - x*(u*u + v*v)) / determinant];
    const angle = p => Math.atan2(p[1] - center[1], p[0] - center[0]);
    const turn = 2 * Math.PI, positive = n => (n % turn + turn) % turn;
    const start = angle(a), ccw = positive(angle(b) - start);
    const sweep = positive(angle(m) - start) <= ccw ? ccw : ccw - turn;
    return { center, radius: distance(center, a), start, sweep };
  }
  function pointAt(a, cmd, t, circle = arc(a, cmd)) {
    if (t === 0) return a.slice();
    if (t === 1) return end(cmd);
    if(cmd.length===3)return mix(mix(a,cmd[0],t),mix(cmd[0],end(cmd),t),t);
    if (cmd.length===6) {
      const u=1-t, b0=u**3, b1=3*u*u*t, b2=3*u*t*t, b3=t**3;
      return [0,1].map(i=>b0*a[i]+b1*cmd[i]+b2*cmd[i+2]+b3*cmd[i+4]);
    }
    if (!circle) return mix(a, end(cmd), t);
    const { center, radius, start, sweep } = circle, angle = start + t * sweep;
    return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
  }
  function straightening(commands, index) {
    const cmd=commands[index];
    if(!index || cmd?.length!==3)return null;
    const chord=end(cmd), geometry=commands.slice();
    geometry[index]=chord;
    // 全部坐标均为 JSON 数字，紧凑编码的每个字符恰占一个字节。
    return {geometry, savedBytes:JSON.stringify(cmd).length-JSON.stringify(chord).length,
      sagitta:quadraticHeight(end(commands[index-1]),cmd[0],chord)};
  }
  // 二次段用 [[控制点 x,y],终点 x,y]，旧圆弧仍是四个连续数字。
  function quadraticHeight(a,q,b){
    // 控制点投影在弦内时，曲线对弦的最大偏移在 t=1/2，正好是控制点距离的一半。
    const hit=project(q,a,b);
    if(hit.t>0&&hit.t<1)return hit.distance/2;
    // 投影越过端点时，最近点可能落在 A 或 B。到 A 的平方距离为
    // |ut+vt²|²，内部极值满足 2(v·v)t²+3(u·v)t+u·u=0；对 B 反向求解。
    const ts=[.5],v=a.map((x,i)=>x+b[i]-2*q[i]),dot=(x,y)=>x[0]*y[0]+x[1]*y[1];
    const aa=2*dot(v,v);
    if(aa>0)for(const [origin,reverse] of [[a,false],[b,true]]){
      const u=origin.map((x,i)=>2*(q[i]-x)),bb=3*dot(u,v),cc=dot(u,u),d=bb*bb-4*aa*cc;
      if(d<0)continue;
      for(const root of [(-bb-Math.sqrt(d))/(2*aa),(-bb+Math.sqrt(d))/(2*aa)]){
        if(root>0&&root<1)ts.push(reverse?1-root:root);
      }
    }
    return Math.max(...ts.map(t=>project(pointAt(a,[q,...b],t),a,b).distance));
  }
  function bendQuadratic(a,b,p,wasStraight){
    const q=round(p);
    if(!q.every(Number.isFinite)||distance(a,b)<1)return null;
    const snapped=quadraticHeight(a,q,b)<=(wasStraight?50:30);
    return {command:snapped?b.slice():[q,...b],fraction:project(q,a,b).t,snapped};
  }
  function pullQuadratic(a,cmd,t,p){
    const weight=2*t*(1-t);
    if(weight<.08)return null;
    const grab=pointAt(a,cmd,t);
    return cmd[0].map((v,i)=>v+(p[i]-grab[i])/weight);
  }
  function cubicPoints(a,cmd) {
    const b=end(cmd);
    return cmd.length===3?[a,mix(a,cmd[0],2/3),mix(b,cmd[0],2/3),b]:[a,cmd.slice(0,2),cmd.slice(2,4),b];
  }
  function subdivide(points,t) {
    const [a,c1,c2,b]=points;
    const ac=mix(a,c1,t), cc=mix(c1,c2,t), cb=mix(c2,b,t);
    const left=mix(ac,cc,t), right=mix(cc,cb,t), knot=mix(left,right,t);
    return [[a,ac,left,knot],[knot,right,cb,b]];
  }
  // 同参数的弦也可写成三次 Bézier。两条控制多边形之差在内侧两点
  // 的权重和至多为 3/4，故此界也适用于共线回折和速度不均的曲线。
  function chordError([a,c1,c2,b]) {
    return .75*Math.max(distance(c1,mix(a,b,1/3)),distance(c2,mix(a,b,2/3)));
  }
  // 世界厘米内展开。绘图不依赖当前视窗缩放。
  function pieces(commands) {
    return commands.slice(1).map((cmd, index) => {
      const a = end(commands[index]), circle = arc(a, cmd);
      if(cmd.length===6||cmd.length===3){
        const points=[a], stack=[cubicPoints(a,cmd)];
        while(stack.length){
          const part=stack.pop();
          if(chordError(part)<=5)points.push(part[3]);
          else {const [left,right]=subdivide(part,.5);stack.push(right,left);}
        }
        return points;
      }
      if (!circle) return [a, end(cmd)];
      const step = 4 * Math.asin(Math.sqrt(Math.min(1, 5 / (2 * circle.radius))));
      const count = Math.max(2, Math.ceil(Math.abs(circle.sweep) / step));
      return Array.from({length:count + 1}, (_, i) => pointAt(a, cmd, i / count, circle));
    });
  }
  function flatten(commands) {
    if (!commands.length) return [];
    return [end(commands[0]), ...pieces(commands).flatMap(part => part.slice(1))];
  }
  function nearest(commands, p) {
    let best = { distance: Infinity };
    function consider(point,index,fraction){
      const d=distance(point,p);
      if(d<best.distance)best={point,distance:d,index,fraction,t:fraction};
    }
    for(let index=1;index<commands.length;index++){
      const a=end(commands[index-1]),cmd=commands[index],b=end(cmd);
      if(cmd.length===6||cmd.length===3){
        // 每个候选区间都带原曲线参数。弦最近距离减去同步误差，是可剪枝的下界。
        const stack=[{points:cubicPoints(a,cmd),lo:0,hi:1}];
        while(stack.length){
          const {points,lo,hi}=stack.pop(), hit=project(p,points[0],points[3]), error=chordError(points);
          if(hit.distance-error>=best.distance)continue;
          const t=lo+(hi-lo)*hit.t;
          consider(pointAt(a,cmd,t),index,t);
          if(error>.025){
            const [left,right]=subdivide(points,.5), mid=(lo+hi)/2;
            const first={points:left,lo,hi:mid},second={points:right,lo:mid,hi};
            if(hit.t<=.5)stack.push(second,first);else stack.push(first,second);
          }
        }
        continue;
      }
      const circle=arc(a,cmd);
      if(!circle){
        const hit=project(p,a,b);consider(hit.point,index,hit.t);continue;
      }
      consider(a,index,0);consider(b,index,1);
      const dx=p[0]-circle.center[0], dy=p[1]-circle.center[1];
      if(dx || dy){
        const theta=(Math.atan2(dy,dx)-circle.start)*Math.sign(circle.sweep), turn=2*Math.PI;
        const t=((theta%turn+turn)%turn)/Math.abs(circle.sweep);
        if(t<1)consider(pointAt(a,cmd,t,circle),index,t);
      }
    }
    return best;
  }
  function splitCommand(a,cmd,t){
    if(!(t>0 && t<1))return null;
    if(cmd.length===4)throw Error('请先将历史圆弧载入为贝塞尔曲线');
    const b=end(cmd),knot=round(pointAt(a,cmd,t));
    if(distance(knot,a)<1 || distance(knot,b)<1)return null;
    if(cmd.length===3)return [[round(mix(a,cmd[0],t)),...knot],[round(mix(cmd[0],b,t)),...b]];
    if(cmd.length===6)return subdivide(cubicPoints(a,cmd),t).map(part=>part.slice(1).flatMap(round));
    return [knot,b];
  }
  function split(commands, index, fraction) {
    if (fraction < 0.025 || fraction > 0.975) return null;
    const replacement=splitCommand(end(commands[index-1]),commands[index],fraction);
    if(!replacement)return null;
    const result = commands.slice();
    result.splice(index, 1, ...replacement);
    return result;
  }
  function cubicize(commands,index){
    if(!Number.isInteger(index)||index<=0||index>=commands.length)return null;
    const a=end(commands[index-1]), cmd=commands[index], b=end(cmd);
    if(cmd.length===6)return commands.slice();
    const circle=arc(a,cmd), replacement=[];
    if(cmd.length===3){
      replacement.push(cubicPoints(a,cmd).slice(1).flatMap(round));
    }else if(!circle){
      replacement.push([...round(mix(a,b,1/3)),...round(mix(a,b,2/3)),...b]);
    }else{
      // 端点与中点落圆、两端相切的经典圆弧三次近似。设 A 是三次项系数，
      // |B(t)-O|²-R² = |A|² t²(1-t)²(t-1/2)²，径向误差至多 |A|²/(864R)。
      let count=Math.max(1,Math.ceil(Math.abs(circle.sweep)/(Math.PI/2)));
      for(;;count*=2){
        replacement.length=0;
        const step=circle.sweep/count, handle=4/3*circle.radius*Math.tan(step/4);
        for(let k=0;k<count;k++){
          const start=pointAt(a,cmd,k/count,circle), finish=pointAt(a,cmd,(k+1)/count,circle);
          const angle=circle.start+k*step, next=angle+step;
          const c1=[start[0]-handle*Math.sin(angle),start[1]+handle*Math.cos(angle)];
          const c2=[finish[0]+handle*Math.sin(next),finish[1]-handle*Math.cos(next)];
          const coeff=finish.map((v,i)=>v-start[i]+3*(c1[i]-c2[i]));
          if((coeff[0]**2+coeff[1]**2)/(864*circle.radius)>4)break;
          replacement.push([...round(c1),...round(c2),...round(finish)]);
        }
        // 余下至少 1 厘米覆盖控制点取整，凸组合的取整误差不超过 √0.5 厘米。
        if(replacement.length===count)break;
      }
    }
    const result=commands.slice();result.splice(index,1,...replacement);return result;
  }
  function pullCubic(a,cmd,t,p){
    if(cmd.length!==6 || !(t>=.05 && t<=.95) || !p.every(Number.isFinite))return null;
    const q=pointAt(a,cmd,t), u=1-t, w1=3*u*u*t, w2=3*u*t*t, sum=w1*w1+w2*w2;
    // 固定两端，按两只手柄在 t 处的权重分配最小平方位移。
    const shifted=(offset,weight)=>q.map((v,i)=>Math.round(cmd[offset+i]+(p[i]-v)*weight/sum));
    return [...shifted(0,w1),...shifted(2,w2),...end(cmd)];
  }
  function simplify(points, tolerance) {
    if (points.length <= 2) return points.slice();
    const kept = new Set([0, points.length-1]), stack = [[0, points.length-1]];
    while (stack.length) {
      const [a,b] = stack.pop();
      let worst = tolerance, index = -1;
      for (let i = a+1; i < b; i++) {
        const d = project(points[i], points[a], points[b]).distance;
        if (d > worst) { worst = d; index = i; }
      }
      if (index >= 0) { kept.add(index); stack.push([a,index], [index,b]); }
    }
    return points.filter((_, i) => kept.has(i));
  }
  // 老试验文件允许四数圆弧；载入后统一使用直线、二次或三次贝塞尔。
  function asBeziers(commands){
    if(!commands.some(c=>c.length===4))return commands;
    const result=[commands[0]];
    for(let i=1;i<commands.length;i++){
      const cmd=commands[i],a=end(commands[i-1]);
      if(cmd.length!==4)result.push(cmd);
      else if(arc(a,cmd))result.push(...cubicize([a,cmd],1).slice(1));
      else result.push(end(cmd));
    }
    return result;
  }
  // 用累计笔迹长度作参数，最小二乘解单控制点。逐小段比较两个控制多边形，
  // 凸包界同时约束采样点之间的误差，包含急弯及折返。
  function fitQuadratic(points,first,last,tolerance){
    const a=points[first],b=points[last],along=[0];
    for(let i=first+1;i<=last;i++)along.push(along.at(-1)+distance(points[i-1],points[i]));
    const total=along.at(-1);if(!total)return null;
    const q=[0,0];let weight=0;
    for(let i=1;i<along.length-1;i++){
      const t=along[i]/total,u=1-t,w=2*u*t;
      weight+=w*w;
      for(let k=0;k<2;k++)q[k]+=w*(points[first+i][k]-u*u*a[k]-t*t*b[k]);
    }
    if(!weight)return null;
    const control=round(q.map(v=>v/weight)),cmd=[control,...b];
    for(let i=1;i<along.length;i++){
      const lo=along[i-1]/total,hi=along[i]/total,p=pointAt(a,cmd,lo);
      const mid=p.map((v,k)=>v+(hi-lo)*((1-lo)*(control[k]-a[k])+lo*(b[k]-control[k])));
      const start=points[first+i-1],finish=points[first+i],middle=mix(start,finish,.5);
      const diff=(x,y)=>x.map((v,k)=>v-y[k]);
      const stack=[[diff(p,start),diff(mid,middle),diff(pointAt(a,cmd,hi),finish),0]];
      while(stack.length){
        const [l,m,r,depth]=stack.pop();
        if(Math.hypot(...l)>tolerance||Math.hypot(...r)>tolerance)return null;
        if(Math.hypot(...m)<=tolerance)continue;
        if(depth===8)return null;
        const lm=mix(l,m,.5),mr=mix(m,r,.5),center=mix(lm,mr,.5);
        stack.push([l,lm,center,depth+1],[center,mr,r,depth+1]);
      }
    }
    return cmd;
  }
  function fitStroke(points,tolerance,algorithm) {
    const lines=simplify(points,tolerance);
    if(algorithm!=='mixed' || lines.length<3)return lines;
    const commands=[points[0]], stack=[[0,points.length-1]];
    while(stack.length){
      const [first,last]=stack.pop(), a=points[first], b=points[last];
      let worst=0, pivot=first;
      for(let i=first+1;i<last;i++){
        const error=project(points[i],a,b).distance;
        if(error>worst){worst=error;pivot=i;}
      }
      if(worst<=tolerance){commands.push(b);continue;}
      const fitted=fitQuadratic(points,first,last,tolerance);
      if(fitted)commands.push(fitted);
      else stack.push([pivot,last],[first,pivot]);
    }
    return JSON.stringify(commands).length<JSON.stringify(lines).length ? commands : lines;
  }
  const length = points => points.slice(1).reduce((n, p, i) => n + distance(p, points[i]), 0);
  function directedDeviation(from, to) {
    let maxSquared = 0;
    const edges = to.slice(1).map((b,i) => {
      const [x,y]=to[i], dx=b[0]-x, dy=b[1]-y;
      return {x,y,dx,dy,square:dx*dx+dy*dy};
    });
    for (let i = 1; i < from.length; i++) {
      const a = from[i-1], b = from[i], count = Math.max(1, Math.ceil(distance(a,b)/50));
      for (let k = i === 1 ? 0 : 1; k <= count; k++) {
        const p = mix(a,b,k/count);
        let nearest = Infinity;
        for(const edge of edges){
          const x=p[0]-edge.x, y=p[1]-edge.y, t=Math.max(0,Math.min(1,(x*edge.dx+y*edge.dy)/(edge.square||1)));
          nearest=Math.min(nearest,(x-t*edge.dx)**2+(y-t*edge.dy)**2);
        }
        maxSquared = Math.max(maxSquared,nearest);
      }
    }
    return Math.sqrt(maxSquared);
  }
  function metrics(commands, reference) {
    if (commands.length < 2) return null;
    const points = flatten(commands);
    return { points:commands.reduce((count,cmd) => count + (cmd.length===3?2:cmd.length/2), 0),
      bytes:new TextEncoder().encode(JSON.stringify(commands)).length,
      metres:length(points)/100,
      deviation:Math.max(directedDeviation(points,reference), directedDeviation(reference,points))/100 };
  }
  function validCommand(cmd,i,version=2){
    if(!Array.isArray(cmd))return false;
    if(i>0&&version===2&&cmd.length===3)return Array.isArray(cmd[0])&&cmd[0].length===2&&[...cmd[0],...end(cmd)].every(Number.isSafeInteger);
    return (cmd.length===2||i>0&&(cmd.length===4||version===2&&cmd.length===6))&&cmd.every(Number.isSafeInteger);
  }
  const needsV2=cmd=>cmd.length===3||cmd.length===6;
  return {distance,end,mix,round,project,arc,pointAt,asBeziers,bendQuadratic,pullQuadratic,straightening,pieces,flatten,nearest,split,splitCommand,cubicize,pullCubic,simplify,fitStroke,length,metrics,validCommand,needsV2};
})();
if (typeof module === 'object' && module.exports) module.exports = LabGeometry;
