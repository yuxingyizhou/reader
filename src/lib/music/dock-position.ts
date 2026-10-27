export type DockRatio={x:number;y:number};
export type DockBounds={width:number;height:number;dockWidth:number;dockHeight:number};
function axis(view:number,size:number){const gap=view>=size+24?12:0;return {gap,span:Math.max(0,view-size-gap*2)};}
const clamp=(value:number)=>Math.max(0,Math.min(1,value));
export function dockPoint(position:DockRatio,bounds:DockBounds){const x=axis(bounds.width,bounds.dockWidth),y=axis(bounds.height,bounds.dockHeight);return {x:x.gap+clamp(position.x)*x.span,y:y.gap+clamp(position.y)*y.span};}
export function dockRatio(left:number,top:number,bounds:DockBounds):DockRatio{const x=axis(bounds.width,bounds.dockWidth),y=axis(bounds.height,bounds.dockHeight);return {x:x.span?clamp((left-x.gap)/x.span):0,y:y.span?clamp((top-y.gap)/y.span):0};}
export function readDockPosition(value:string|null):DockRatio|null{try{const p=JSON.parse(value||'null');return p&&typeof p.x==='number'&&typeof p.y==='number'&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1?{x:p.x,y:p.y}:null;}catch{return null;}}
