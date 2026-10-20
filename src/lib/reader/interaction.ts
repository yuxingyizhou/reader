export type ReaderTurnSource='gesture'|'wheel'|'keyboard'|'button'|'commit';
export type ReaderInteraction=ReturnType<typeof createReaderInteraction>;
export function createReaderInteraction(){
 let selection=false,menu=false,editor=false,selectionMode=false,click=false;const pointers=new Set<number>(),listeners=new Set<()=>void>();
 const changed=()=>{for(const listener of listeners)listener();};
 return {
  setSelection(value:boolean){if(selection!==value){selection=value;changed();}},
  setMenu(value:boolean){if(menu!==value){menu=value;changed();}},
  setEditor(value:boolean){if(editor!==value){editor=value;changed();}},
  setSelectionMode(value:boolean){if(selectionMode!==value){selectionMode=value;changed();}},
  canTurn(source:ReaderTurnSource){return !menu&&!editor&&!selection&&!(selectionMode&&source==='gesture');},
  consumeDismissPointer(event:PointerEvent){
   if(event.type==='click'&&click){click=false;return true;}
   if(event.type==='pointerdown'){if(menu&&!editor&&event.button===0){pointers.add(event.pointerId);click=true;return true;}click=false;}
   if(pointers.has(event.pointerId)){if(event.type==='pointerup'||event.type==='pointercancel')pointers.delete(event.pointerId);return true;}return false;
  },
  subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
  reset(){const active=selection||menu||editor||selectionMode;selection=menu=editor=selectionMode=click=false;pointers.clear();if(active)changed();}
 };
}
