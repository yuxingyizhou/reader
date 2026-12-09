import {afterEach,expect,it,vi} from 'vitest';
import {rpc,initialize,resetIdentity} from '../../src/lib/api';
import {signIn,subscribeIdentity} from '../../src/lib/auth-client';
import {shelfApi} from '../../src/lib/bookshelf/api';
import {metadataInput} from '../../src/server/cloudflare/shelf/shelf-store';
afterEach(()=>{vi.unstubAllGlobals();resetIdentity();});
it('sends only editable metadata when updating a complete shelf detail item',async()=>{
 vi.stubGlobal('fetch',async(_url:unknown,init?:RequestInit)=>{const {args}=JSON.parse(String(init?.body));const metadata=metadataInput(args.p_metadata);expect(args.p_status).toBe('read');return Response.json({data:metadata});});
 const item={title:'纸质书',author:'作者',isbn:null,coverUrl:null,intro:'新简介',sourceUrl:null,id:'entry',bookId:null,status:'want' as const,source:'manual' as const,seconds:0,addedAt:'',lastReadAt:null,amberCreatedAt:null};
 await expect(shelfApi.update(item.id,item,'read')).resolves.toMatchObject({intro:'新简介'});
});
it('uses same-origin credentials without browser bearer tokens and returns structured domain errors',async()=>{
 const fetcher=vi.fn(async(_url:unknown,init?:RequestInit)=>{expect(init?.credentials).toBe('same-origin');expect(JSON.stringify(init?.headers)).not.toContain('Bearer');return Response.json({error:{code:'ROOM_FULL',message:'房间已满',retryable:false}},{status:409});});vi.stubGlobal('fetch',fetcher);
 await expect(rpc('join_book_session',{p_room_id:'room'})).rejects.toThrow('ROOM_FULL');
});
it('discards a delayed initialization after identity changes',async()=>{
 let id='A',release!:(value:Response)=>void;
 vi.stubGlobal('fetch',async(url:unknown)=>{
  const path=String(url);
  if(path==='/api/readyz')return Response.json({status:'ready',version:5});
  if(path==='/api/session')return Response.json({user:{id,email:`${id}@example.com`,emailVerified:true,isAnonymous:false,role:'user'},expiresAt:'2099-01-01'});
  if(path==='/api/rpc')return new Promise<Response>(r=>{release=r;});
  if(path==='/api/auth/sign-in/email'){id='B';return Response.json({ok:true});}
  throw Error('Unexpected request');
 });
 const pending=initialize();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
 let notified='';const unsubscribe=subscribeIdentity(s=>{notified=s?.user.id||'';});await signIn('B@example.com','password');
 release(Response.json({data:{profile:{id:'A',nickname:'old',avatar:'fox',totalSeconds:0},soloRoomId:'room-A'}}));
 await expect(pending).rejects.toThrow('IDENTITY_CHANGED');expect(notified).toBe('B');unsubscribe();
});
