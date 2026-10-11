export function roomChannel(roomId:string,onChange:()=>void,onPageTurn:()=>void,onStatus:(status:string)=>void){
 let stopped=false,socket:WebSocket|null=null,timer:ReturnType<typeof setTimeout>|undefined,attempt=0;
 const connect=()=>{
  if(stopped)return;const url=new URL(`/api/ws/rooms/${encodeURIComponent(roomId)}`,location.origin);url.protocol=location.protocol==='https:'?'wss:':'ws:';
  try{const saved=JSON.parse(sessionStorage.getItem('active-reading-room')||'null');if(saved?.id===roomId&&saved.invite)url.searchParams.set('invite',saved.invite);}catch{/* Ignore invalid saved navigation. */}
  socket=new WebSocket(url);
  socket.onopen=()=>{if(stopped)return;attempt=0;onStatus('SUBSCRIBED');onChange();};
  socket.onmessage=e=>{try{const value=JSON.parse(String(e.data));if(value.event==='snapshot_changed')onChange();if(value.event==='page_turn')onPageTurn();}catch{/* Invalid messages carry no state. */}};
  socket.onerror=()=>onStatus('CHANNEL_ERROR');
  socket.onclose=()=>{onStatus('CLOSED');if(!stopped){timer=setTimeout(connect,Math.min(30000,1000*2**attempt++));}};
 };connect();return {close:()=>{stopped=true;clearTimeout(timer);socket?.close();}};
}
