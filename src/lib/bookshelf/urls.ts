function safe(value:unknown,cover:boolean):string|null {
 if(typeof value!=='string'||value.length>2048||/[\s\x00-\x1f\x7f\\]/.test(value))return null;
 try {const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
 const host=u.hostname.toLowerCase();const jisu=['api.jisuapi.com','pic1.jisuapi.cn'].includes(host)&&/^\/isbn\/+upload\//.test(u.pathname);const allowed=cover?(jisu||host==='covers.openlibrary.org'||host==='res.weread.qq.com'||/(^|\.)qpic\.cn$/.test(host)):['weread.qq.com','goodreads.com','www.goodreads.com','openlibrary.org','www.openlibrary.org'].includes(host);
 return allowed?u.href:null;}catch{return null;}
}
export const safeCoverUrl=(v:unknown)=>safe(v,true);
export const safeSourceUrl=(v:unknown)=>safe(v,false);
