export type Actor={userId:string;sessionId:string;isAnonymous:boolean;role:'user'|'admin'};
export type RpcName=typeof import('./rpc-contracts').RPC_NAMES[number];
export type ApiRequest={method:RpcName;args:Record<string,unknown>;requestId?:string};
export type ApiResult<T>={data:T}|{error:{code:string;message:string;retryable:boolean}};
export type Statement={sql:string;params:unknown[]};
export type RoomEvent={roomId:string;event:'snapshot_changed'|'page_turn';serverNow:string};
export type Mutation<T>={scope:string;version:number;statements:Statement[];result:T;events:RoomEvent[]};
export type SessionView={user:{id:string;email:string|null;emailVerified:boolean;isAnonymous:boolean;role:'user'|'admin'};expiresAt:string}|null;
