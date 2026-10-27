import {safeCoverUrl} from '../../../lib/bookshelf/urls';

function secureUrl(value:string){
 if(value.length>4096||/[\s\x00-\x1f\x7f\\]/.test(value))return null;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port?url:null;}catch{return null;}
}
function family(host:string){return host==='covers.openlibrary.org'?'openlibrary':host==='res.weread.qq.com'||/(^|\.)qpic\.cn$/.test(host)?'weread':['pic1.jisuapi.cn','api.jisuapi.com'].includes(host)?'jisu':null;}
function archiveImage(url:URL):string|null{
 const direct=url.pathname.match(/^\/download\/([sml]_covers_[0-9]{4})\/(\1_[0-9]{2}\.zip)\/([0-9]{10}-[SML]\.jpg)$/);
 if(direct)return `${direct[1]}/${direct[2]}/${direct[3]}`;
 if(url.pathname!=='/view_archive.php'||[...url.searchParams.keys()].some(k=>!['archive','file'].includes(k))||url.searchParams.getAll('archive').length!==1||url.searchParams.getAll('file').length!==1)return null;
 const archive=url.searchParams.get('archive')?.match(/^\/[0-9]{1,3}\/items\/([sml]_covers_[0-9]{4})\/(\1_[0-9]{2}\.zip)$/),file=url.searchParams.get('file')||'';
 return archive&&/^[0-9]{10}-[SML]\.jpg$/.test(file)?`${archive[1]}/${archive[2]}/${file}`:null;
}
const archiveHost=(host:string)=>host==='archive.org'||/^ia[0-9]{5,8}\.[a-z]{2}\.archive\.org$/.test(host);

// CDN hosts are accepted only as verified redirects from the corresponding provider,
// never as user-supplied initial sources or across provider boundaries.
export function coverRedirect(source:string,previous:string,target:string):string|null{
 const seed=secureUrl(source),from=secureUrl(previous),next=secureUrl(target);if(!seed||!from||!next)return null;
 const provider=family(seed.hostname);
 if(provider&&provider===family(next.hostname)&&safeCoverUrl(next.href))return next.href;
 if(provider==='weread'&&seed.hostname==='res.weread.qq.com'){
  const asset=seed.pathname.match(/^\/wrepub\/(CB_[A-Za-z0-9_-]+)_parsecover$/)?.[1];
  if(asset&&/^wrco-[0-9]{1,8}\.[a-z0-9-]{1,20}\.gfp\.tencent-cloud\.com$/.test(next.hostname)&&next.pathname===`/${asset}/parsecover`)return next.href;
 }
 if(provider==='openlibrary'&&archiveHost(next.hostname)){
  const destination=archiveImage(next);if(!destination)return null;
  if(from.hostname==='covers.openlibrary.org'&&next.hostname==='archive.org'&&next.pathname.startsWith('/download/')){
   const id=seed.pathname.match(/^\/b\/id\/([0-9]+)-([SML])\.jpg$/);
   if(id&&!destination.endsWith(`/${id[1].padStart(10,'0')}-${id[2]}.jpg`))return null;
   return next.href;
  }
  if(archiveHost(from.hostname)&&archiveImage(from)===destination)return next.href;
 }
 return null;
}
