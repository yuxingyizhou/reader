import * as css from 'css-tree';
import {resolveReaderPath} from './archive';
export interface ReaderResources{url(path:string):Promise<string>;dispose():void;}
export async function sanitizeReaderCss(source:string,base:string,resources:ReaderResources):Promise<string>{
 try{
  const tree=css.parse(source,{parseCustomProperty:true}),remove: (()=>void)[]=[],urls:{node:css.Url;path:string|null}[]=[];
  css.walk(tree,{visit:'Atrule',enter(node,item,list){if(!['media','font-face','supports'].includes(node.name.toLowerCase())&&item&&list)remove.push(()=>list.remove(item));}});
  css.walk(tree,{visit:'Declaration',enter(node,item,list){let unsafe=node.property.startsWith('--')||/^(behavior|-moz-binding)$/i.test(node.property);css.walk(node.value,child=>{if(child.type==='Raw')unsafe=true;if(child.type==='Function'&&!['rgb','rgba','hsl','hsla','calc','min','max','clamp','linear-gradient','radial-gradient','translate','translateX','translateY','scale','rotate','format','local'].includes(child.name))unsafe=true;if(child.type==='Url')urls.push({node:child,path:resolveReaderPath(base,child.value)});});if(unsafe&&item&&list)remove.push(()=>list.remove(item));}});
  for(const {node,path} of urls)node.value=path?await resources.url(path):'';
  for(const fn of remove)fn();return css.generate(tree);
 }catch{return '';}
}
