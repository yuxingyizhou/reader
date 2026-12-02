'use client';
import type {ReaderSettings} from '@/lib/reader/types';
export default function ReaderToolbar({settings,onChange,onSetDefault,tablet=false,mobile=false}:{settings:ReaderSettings;tablet?:boolean;mobile?:boolean;onSetDefault?:()=>void;onChange:(settings:ReaderSettings)=>void}){
 const preset=(name:string)=>{if(name==='novel')onChange({...settings,fontSize:20,lineHeight:1.9,font:'serif',pageMode:'double',tabletPageMode:'auto',margin:'normal',paragraphSpacing:1,indent:true});if(name==='technical')onChange({...settings,fontSize:18,lineHeight:1.8,font:'sans',pageMode:'single',tabletPageMode:'single',margin:'normal',paragraphSpacing:.7,indent:false,animation:false});if(name==='wide')onChange({...settings,fontSize:20,lineHeight:1.8,font:'serif',pageMode:'double',tabletPageMode:'double',margin:'compact',paragraphSpacing:.7,indent:false});};
 return <div className="reader-settings" aria-label="阅读设置">
  <div className="reader-basic-settings">
   <label>字号
    <select aria-label="阅读字号" value={settings.fontSize} onChange={event=>onChange({...settings,fontSize:Number(event.target.value)})}>
     {[16,18,19,20,22,24,28].map(n=><option key={n} value={n}>{n}</option>)}
    </select>
   </label>
   <label>纸色
    <select aria-label="阅读纸色" value={settings.theme} onChange={event=>onChange({...settings,theme:event.target.value as ReaderSettings['theme']})}>
     <option value="paper">暖白</option><option value="night">夜读</option>
    </select>
   </label>
   {mobile?<label className="reader-mobile-layout"><span>页面布局</span><strong>手机单页</strong><small>保留完整纸页与仿真翻页</small></label>:<label>页面布局
    <select aria-label="页面布局" value={tablet?(settings.tabletPageMode||'auto'):(settings.pageMode||'double')} onChange={event=>onChange(tablet?{...settings,tabletPageMode:event.target.value as ReaderSettings['tabletPageMode']}:{...settings,pageMode:event.target.value as ReaderSettings['pageMode']})}>
     {tablet&&<option value="auto">随屏幕方向</option>}<option value="double">双页</option><option value="single">单页</option>
    </select>
   </label>}
  </div>
  <details className="reader-advanced-settings">
   <summary>高级排版</summary>
   <div className="reader-advanced-grid">
    <div className="reader-layout-presets" role="group" aria-label="排版预设">
     <button type="button" onClick={()=>preset('novel')}>小说</button>
     <button type="button" onClick={()=>preset('technical')}>技术书</button>
     <button type="button" onClick={()=>preset('wide')}>宽屏</button>
    </div>
    <label>字体
     <select aria-label="正文字体" value={settings.font||'serif'} onChange={event=>onChange({...settings,font:event.target.value as ReaderSettings['font']})}>
      <option value="serif">宋体 / 衬线</option><option value="sans">无衬线</option>
     </select>
    </label>
    <label>行距
     <select aria-label="阅读行距" value={settings.lineHeight} onChange={event=>onChange({...settings,lineHeight:Number(event.target.value)})}>
      {[1.6,1.8,1.9,2,2.2].map(n=><option key={n} value={n}>{n}</option>)}
     </select>
    </label>
    <label>段落间距
     <select aria-label="段落间距" value={settings.paragraphSpacing??1} onChange={event=>onChange({...settings,paragraphSpacing:Number(event.target.value)})}>
      {[.5,.7,1,1.5,2].map(n=><option key={n} value={n}>{n} em</option>)}
     </select>
    </label>
    <label>页边距
     <select aria-label="页边距" value={settings.margin||'normal'} onChange={event=>onChange({...settings,margin:event.target.value as ReaderSettings['margin']})}>
      <option value="compact">紧凑</option><option value="normal">舒适</option><option value="wide">宽松</option>
     </select>
    </label>
    <div className="reader-setting-toggles">
     <label className="reader-animation"><input type="checkbox" checked={Boolean(settings.indent)} onChange={event=>onChange({...settings,indent:event.target.checked})}/><span>首行缩进</span></label>
     <label className="reader-animation"><input type="checkbox" checked={settings.animation} onChange={event=>onChange({...settings,animation:event.target.checked})}/>
      <span>仿真翻页<span className="reader-motion-hint">{settings.animation?'卷页动画已开启':'关闭时直接换页'}</span></span>
     </label>
     <label className="reader-animation"><input type="checkbox" checked={Boolean(settings.selectionMode)} onChange={event=>onChange({...settings,selectionMode:event.target.checked})}/>
      <span>选字模式<span className="reader-motion-hint">页边也可选字，用按钮翻页</span></span>
     </label>
    </div>
    {onSetDefault&&<button type="button" className="text-button" onClick={onSetDefault}>将当前排版设为默认</button>}
   </div>
  </details>
 </div>;
}
