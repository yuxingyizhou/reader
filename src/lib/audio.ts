let context:AudioContext|null=null;let source:AudioBufferSourceNode|null=null;let gain:GainNode|null=null;
function audioContext(){if(!context)context=new AudioContext();return context;}
export async function ambient(mode:'off'|'rain'|'white'){
 const ctx=audioContext();await ctx.resume();source?.stop();source=null;gain?.disconnect();gain=null;if(mode==='off')return;
 const buffer=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate),data=buffer.getChannelData(0);let brown=0;
 for(let i=0;i<data.length;i++){const white=Math.random()*2-1;brown=(brown+0.025*white)/1.025;data[i]=mode==='rain'?brown*4:white*0.22;}
 source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;gain=ctx.createGain();gain.gain.value=0.18;source.connect(gain);gain.connect(ctx.destination);source.start();
}
export async function turnSound(){const ctx=audioContext();if(ctx.state!=='running')return;const buffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*0.18),ctx.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*Math.sin(Math.PI*i/data.length)*0.07;const node=ctx.createBufferSource();node.buffer=buffer;node.connect(ctx.destination);node.start();}
export function closeAudio(){source?.stop();source=null;void context?.close();context=null;}
