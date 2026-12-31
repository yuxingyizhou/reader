import * as T from 'three';

export function fitDistance(bounds:T.Box3,center:T.Vector3,camera:T.PerspectiveCamera,pitch:number,portrait:boolean){
 const tan=Math.tan(T.MathUtils.degToRad(camera.fov/2));
 const sin=Math.sin(pitch),cos=Math.cos(pitch);
 let distance=0;
 for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
  const across=portrait?z-center.z:x-center.x,depth=portrait?center.x-x:z-center.z;
  const elevation=y-center.y;
  distance=Math.max(distance,elevation*sin+depth*cos+Math.max(Math.abs(across)/camera.aspect,Math.abs(elevation*cos-depth*sin))/tan*(pitch>1?1.04:1.08));
 }
 return distance;
}

export function annotations(canvas:HTMLCanvasElement,labels:HTMLElement[],roots:T.Group[],scales:number[]){
 const nodes=Array.from(canvas.parentElement!.querySelectorAll<SVGGElement>('[data-lines]>g')).slice(0,labels.length);
 const previous=labels.map(()=>-1),point=new T.Vector3();
 const lastView=new T.Matrix4(),ship=scales.findIndex(s=>s<2);
 let lastUpdate=0;
 let lastPanel=false,lastWidth=0,lastHeight=0,lastSelected=-2,lastHover=-2;
 return (camera:T.PerspectiveCamera,w:number,h:number,selected:number,hover:number)=>{
  // Project the live vessel pivot even when the camera is stationary.
  const panel=!!canvas.parentElement?.querySelector('[aria-expanded=true]');
  const now=performance.now();
  if((ship<0||(selected>=0&&selected!==ship)||now-lastUpdate<65)&&panel===lastPanel&&w===lastWidth&&h===lastHeight&&selected===lastSelected&&hover===lastHover&&lastView.equals(camera.matrixWorldInverse))return;
  lastUpdate=now;lastPanel=panel;lastView.copy(camera.matrixWorldInverse);lastWidth=w;lastHeight=h;lastSelected=selected;lastHover=hover;
  const used=[new DOMRect(w-196,0,196,65)];
  if(panel)used.push(new DOMRect(w-232,62,232,136));
  const order=labels.map((el,i)=>({el,i,width:el.offsetWidth,height:el.offsetHeight})).sort((a,b)=>Number(b.i===selected)-Number(a.i===selected));
  for(const {el,i,width,height} of order){
   const root=roots[i],node=nodes[i];
   const depth=root.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse).z;
   const radius=scales[i]*(i===ship?7.9:3.15)*h*camera.projectionMatrix.elements[5]/(-2*depth);
   root.getWorldPosition(point);point.y=(i===ship?3:.3)*scales[i];point.project(camera);
   const x=(point.x+1)*w/2,y=(1-point.y)*h/2;
   let shown=false;
   if((selected<0||selected===i)&&point.z<1&&point.z>-1&&x>=0&&x<w&&y>=0&&y<h&&camera.position.y>2){
    const sign=i!==ship&&root.position.z< -30?-1:1,side=root.position.x<0?-1:1;
    const offsets=[[side*.45,sign],[-side*.6,sign],[side*.7,-sign],[-side*.7,-sign],[1,0],[-1,0],[0,1],[0,-1]];
    const choices=offsets.map((_,j)=>j);
    if(previous[i]>=0)choices.unshift(previous[i]);
    for(const j of choices){
     const [dx,dy]=offsets[j];
     const left=Math.round(T.MathUtils.clamp(x+dx*(radius+32)-width/2,7,w-width-7));
     const top=Math.round(T.MathUtils.clamp(y+dy*(radius*.77+40)-height/2,7,Math.max(7,h-height-62)));
     if(used.some(b=>left<b.right+6&&left+width>b.left-6&&top<b.bottom+6&&top+height>b.top-6))continue;
     const ex=left+width/2,ey=top+height/2;
     const length=Math.hypot(ex-x,ey-y);
     if(length<height&&i!==selected)continue;
     const t=Math.min(.68,radius*.56/Math.max(1,length));
     const ax=Math.round(x+(ex-x)*t),ay=Math.round(y+(ey-y)*t);
     const line=node.children[0],dot=node.children[1];
     line.setAttribute('x1',String(ax));line.setAttribute('y1',String(ay));
     line.setAttribute('x2',String(ex));line.setAttribute('y2',String(ey));
     dot.setAttribute('cx',String(ax));dot.setAttribute('cy',String(ay));
     el.style.transform='translate('+left+'px,'+top+'px)';
     previous[i]=j;shown=true;used.push(new DOMRect(left,top,width,height));break;
    }
   }
   node.style.visibility=el.style.visibility=shown?'visible':'hidden';
   el.dataset.highlight=String(i===selected||i===hover);
  }
 };
}
