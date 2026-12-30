import * as T from 'three';
import {cloudShader} from './weather';
import {design} from './island';
import {tau,type Palette} from './surfaces';

export function sea(time:{value:number},centres:number[][],names:string[],scales:number[],lighting:{value:number},rain:{value:number},banks:T.Vector4[]){
 const water=new T.MeshStandardMaterial({color:'#219ab8',roughness:.48,metalness:.08,transparent:true,opacity:.92});
 const channels=centres.map(([x,z],i)=>{
  const style=design(names[i],i);
  return new T.Vector4(x,z,style===5?-1:style===4||style===3?0:(style*17+i*9+13)*.041,scales[i]);
 });
 // All charts reuse one shader program. Negative seeds skip unused slots.
 while(channels.length<6)channels.push(new T.Vector4(0,0,-1,1));
 water.onBeforeCompile=s=>{
  s.uniforms.banks={value:banks};s.uniforms.clock=time;s.uniforms.daylight=lighting;s.uniforms.rain=rain;s.uniforms.islands={value:channels};
  s.vertexShader='uniform float clock;varying vec2 seaPos;\n'+s.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   seaPos=(modelMatrix*vec4(position,1.)).xz;
   transformed.y+=.026*sin(clock*1.7+seaPos.x*2.+seaPos.y)+.014*sin(seaPos.y*3.-clock);
  `);
  s.fragmentShader=cloudShader+`uniform float clock,daylight,rain; varying vec2 seaPos;uniform vec4 islands[${channels.length}];\n`+s.fragmentShader
   .replace('#include <color_fragment>',`
    #include <color_fragment>
    float shore=100.; float stream=0.; float current=0.;
    for(int i=0;i<${channels.length};i++){
     if(islands[i].z<0.)continue;
     vec2 delta=(seaPos-islands[i].xy)/islands[i].w;
     shore=min(shore,length(delta*vec2(1.,1.31))/1.23);
     if(islands[i].z==0.||abs(delta.x)>1.2||abs(delta.y)>2.95)continue;
     float channel=(1.-smoothstep(.04,.45,abs(delta.x+.32-(.16*sin(delta.y*2.+islands[i].z)+.06*delta.y)*smoothstep(.35,1.8,abs(delta.y-.83)))))*(1.-smoothstep(2.1,2.95,abs(delta.y)));
     stream=max(stream,channel);
     current+=channel*sin(delta.y*23.+sin(delta.y*4.)-clock*6.+sin(delta.x*23.));
    }
    float foam=sin(shore*19.-clock*2.+sin(seaPos.y*4.)+sin(seaPos.x*7.));
    float eddy=sin(seaPos.x*.91+clock*.26)+cos(seaPos.y*1.4+sin(seaPos.x*.81-clock*.65));
    float wave=sin(seaPos.x*1.3+seaPos.y*2.45-clock*2.+sin(seaPos.x*3.-clock)+eddy*3.);
    float shade=shadowCloud(seaPos);
    float ripple=sin(seaPos.x*3.1-seaPos.y*5.4+clock*2.1+wave);
    diffuseColor.rgb=mix(vec3(.002,.044,.118),vec3(.007,.239,.226),1.-smoothstep(2.2,5.3,shore+.17*wave+.18*eddy));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.77,.69),.19*(1.-smoothstep(2.45,3.83,shore+.14*eddy))+.065*max(current,0.));
    float surf=1.-smoothstep(.02,.16,abs(shore-3.52-.19*eddy-.05*wave));
    diffuseColor.rgb+=.12*surf*smoothstep(.35,.95,foam)*max(0.,wave);
    diffuseColor.rgb+=.014*smoothstep(1.84,2.,wave+ripple)*(.5+.5*foam);
    diffuseColor.rgb*=(1.-shade)*(.975+.036*eddy+.015*wave);
    diffuseColor.a=mix(.81,1.,smoothstep(2.8,3.66,shore));
   `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    normal=normalize(normal+mat3(viewMatrix)*vec3(.025*wave,0.,.017*ripple+.05*current));
   `).replace('#include <opaque_fragment>',`
    float fresnel=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),4.);
    outgoingLight+=fresnel*vec3(.12,.24,.33)*daylight;
    outgoingLight*=mix(vec3(.37,.43,.62),vec3(1.),daylight);
    outgoingLight+=rain*.063*smoothstep(.85,1.,sin(56.*length(fract(seaPos*1.7)-.5)-clock*8.))*max(0.,wave);
    #include <opaque_fragment>`);
 };
 const plane=new T.PlaneGeometry(280,280,112,112);plane.rotateX(-Math.PI/2);
 const mesh=new T.Mesh(plane,water);mesh.receiveShadow=true;
 return mesh;
}

export function daylight(scene:T.Scene,m:Palette,low:boolean){
 const sun=new T.DirectionalLight(0xffedcf,3),sky=new T.HemisphereLight(0xc1ddff,0x9b7960,1.42);
 sun.castShadow=true;sun.shadow.mapSize.setScalar(low?1024:2048);
 Object.assign(sun.shadow.camera,{left:-142,right:142,top:142,bottom:-142,near:.5,far:350});
 sun.shadow.normalBias=.019;sun.shadow.bias=-.000085;
 sun.shadow.camera.updateProjectionMatrix();scene.add(sky,sun,sun.target);
 const warm=new T.Color('#ff8750'),noon=new T.Color('#fff0d5'),moon=new T.Color('#8daaff');
 return (seconds:number,overcast=0,flash=0,focus?:T.Vector3)=>{
  const angle=seconds*tau/1800,elevation=Math.cos(angle);
  const day=T.MathUtils.smoothstep(elevation,-.24,.28);
  const extent=focus?39:142;
  if(sun.shadow.camera.right!==extent){
   Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent});
   sun.shadow.camera.updateProjectionMatrix();
  }
  if(focus)sun.target.position.copy(focus);else sun.target.position.set(0,0,0);
  sun.position.set(Math.sin(angle)*57-32*elevation,18+Math.abs(elevation)*27,26).multiplyScalar(2.5).add(sun.target.position);
  sun.color.copy(warm).lerp(noon,Math.max(0,elevation)).lerp(moon,1-day);
  sun.intensity=(.94+day*(.43+1.41*Math.max(0,elevation)))*(1-.65*overcast)+flash*1.35;
  sky.intensity=flash*.85+.76+.09*day+.21*overcast;
  sky.color.set('#bedaff');
  scene.environmentIntensity=.23+.035*day;
  if(m.silk)m.silk.emissiveIntensity=.18+1.8*(1-day);
  m.window.emissiveIntensity=(1-day)*2.6+overcast*.7;
  return day;
 };
}
