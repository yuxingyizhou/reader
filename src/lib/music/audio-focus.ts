export type AudioFocus='music'|'ambient'|'series'|'mute';
let focus:AudioFocus='mute';const listeners=new Set<(source:AudioFocus)=>void>();
export function currentAudioFocus(){return focus;}
export function requestAudioFocus(source:AudioFocus){focus=source;for(const f of listeners)f(source);}
export function subscribeAudioFocus(listener:(source:AudioFocus)=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
