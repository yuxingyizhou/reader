import type {CategoryUpdate,CategoryResult} from '../bookshelf/refill-contract';
import {clientId} from '../client-id';
import type {LibraryOverview,LibraryDetails,LibraryDetailsPatch,LibraryContentItem,ContentInput,ContentKind,LibraryProfile,PublicationSelection,PublicLibrary,LibraryPublication,PublicationScope,JevSettings,JevSettingsPatch,JevSearchResult} from './models';
import type {OrganizerSettings,OrganizerSettingsPatch,OrganizerProposal,OrganizerAcceptance,OrganizerPreviewInput,OrganizerFields,OrganizerField,OrganizerActivity,OrganizerBookSummary,OrganizerBatch,OrganizerPilotDecision,OrganizerPilotResult,OrganizerReceipt} from './book-organizer';
import {RSS_BODY_LIMIT,RSS_CACHE_CLEAR_BATCH,type RssCacheClearResult} from './rss';
import type {FeedArticle,RssArticleDetail,RssFeedCursor,RssFeedPage,RssMark,RssSettings,SavedRssArticle,RssFeishuSettings,RssFeishuPatch,RssImportPreview,RssImportResult,RssDeleteSelection,RssDeletePreview,RssDeleteResult} from './rss';
export class LibraryApiError extends Error{
 constructor(code:string,public providerCode?:number|null,public providerStatus?:number){super(code);}
}
async function request<T>(path:string,method='GET',data?:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch('/api/library/'+path,{method,credentials:'same-origin',cache:'no-store',headers:data?{'content-type':'application/json'}:undefined,body:data?JSON.stringify(data):undefined,signal});const value=await r.json() as {error?:{code?:string;providerCode?:number|null;providerStatus?:number}};if(!r.ok)throw new LibraryApiError(value.error?.code||'SERVICE_UNAVAILABLE',value.error?.providerCode,value.error?.providerStatus);return value as T;}
import type {WereadAnnualReport,LocalAnnualReadingReport} from '../weread/annual';
export const libraryApi={
 noteTargets:()=>request<import('./models').NoteTarget[]>('notes'),
 notes:(entry:string,input?:unknown,signal?:AbortSignal)=>request<import('./models').NotePage>('notes?entry='+encodeURIComponent(entry),input?'POST':'GET',input,signal),
 notebooks:(apiKey:string,signal:AbortSignal)=>request<{books:string[]}>('notes','POST',{mode:'notebooks',apiKey},signal),
 rssOpmlPreview:(opml:string,keepGroups:boolean,signal?:AbortSignal)=>request<RssImportPreview>('rss/opml/preview','POST',{opml,keepGroups},signal),
 rssOpmlImport:(opml:string,keepGroups:boolean)=>request<RssImportResult>('rss/opml','POST',{opml,keepGroups}),
 rssGroups:(signal?:AbortSignal)=>request<{name:string;count:number}[]>('rss/groups','GET',undefined,signal),
 previewRssDelete:(selection:RssDeleteSelection)=>request<RssDeletePreview>('rss/delete/preview','POST',{selection}),
 confirmRssDelete:(selection:RssDeleteSelection,token:string,keep:boolean,requestId:string)=>request<RssDeleteResult>('rss/delete','POST',{selection,token,keep,requestId}),
 rssFeishu:(signal?:AbortSignal)=>request<RssFeishuSettings>('rss/feishu','GET',undefined,signal),
 saveRssFeishu:(patch:RssFeishuPatch)=>request<RssFeishuSettings>('rss/feishu','PATCH',patch),
 testRssFeishu:()=>request<{ok:true}>('rss/feishu/test','POST',{}),
 rss:(url:string,signal?:AbortSignal,options:{refresh?:boolean;before?:RssFeedCursor;cacheOnly?:boolean}={})=>
  request<RssFeedPage>('rss','POST',{url,summaries:true,...options},signal),
 async clearRssCache(ids:string[]){
  const result:RssCacheClearResult={cleared:0,failed:0};
  for(let index=0;index<ids.length;index+=RSS_CACHE_CLEAR_BATCH){
   const batch=await request<RssCacheClearResult>('rss/cache/clear','POST',{ids:ids.slice(index,index+RSS_CACHE_CLEAR_BATCH)});
   result.cleared+=batch.cleared;
   result.failed+=batch.failed;
  }
  return result;
 },
 rssSettings:(signal?:AbortSignal)=>request<RssSettings>('rss/settings','GET',undefined,signal),
 saveRssSettings:(days:number|null)=>request<RssSettings>('rss/settings','PATCH',{days}),
 rssMarks:(sourceId:string,ids:string[],signal?:AbortSignal)=>request<{items:RssMark[]}>(`rss/sources/${encodeURIComponent(sourceId)}`,'POST',{ids},signal),
 rssMark:(sourceId:string,article:FeedArticle,patch:{read?:boolean;starred?:boolean;opened?:true})=>request<RssMark>(`rss/sources/${encodeURIComponent(sourceId)}`,'PATCH',{article:article.content&&article.content.value.length>RSS_BODY_LIMIT?{...article,content:{...article.content,value:article.content.value.slice(0,RSS_BODY_LIMIT),truncated:true}}:article,...patch}),
 rssSaved:(mode:'starred'|'recent',page=1,signal?:AbortSignal,query='')=>request<{items:SavedRssArticle[];more:boolean}>(`rss/saved?mode=${mode}&page=${page}&q=${encodeURIComponent(query)}`,'GET',undefined,signal),
 rssArticle:(sourceId:string,id:string,signal?:AbortSignal)=>request<RssArticleDetail>(`rss/sources/${encodeURIComponent(sourceId)}?${new URLSearchParams({article:id})}`,'GET',undefined,signal),
 annualSnapshot:(year:number,signal?:AbortSignal)=>request<{report:WereadAnnualReport|null;snapshotRevision:number}>(`weread/annual?year=${year}`,'GET',undefined,signal),
 saveAnnual:(apiKey:string,year:number,expectedRevision:number,signal?:AbortSignal)=>request<{report:WereadAnnualReport|null;snapshotRevision:number}>('weread/annual','POST',{apiKey,year,expectedRevision},signal),
 deleteAnnual:(year:number,expectedRevision:number,signal?:AbortSignal)=>request<{report:null;snapshotRevision:number}>('weread/annual','DELETE',{year,expectedRevision},signal),
 localAnnual:(year:number,signal?:AbortSignal)=>request<LocalAnnualReadingReport>(`reading/annual?year=${year}`,'GET',undefined,signal),
 overview:(signal?:AbortSignal)=>request<LibraryOverview>('overview','GET',undefined,signal),
 details:(id:string)=>request<LibraryDetails>(`entries/${encodeURIComponent(id)}/details`),
 refillCategories:(rows:CategoryUpdate[])=>request<CategoryResult[]>('category-refill','POST',{rows}),
 updateDetails:(id:string,patch:LibraryDetailsPatch)=>request<LibraryDetails>(`entries/${encodeURIComponent(id)}/details`,'PATCH',patch),
 content:(kind:ContentKind,page=1,query='',category='',limit=24)=>request<{items:LibraryContentItem[];total:number;page:number;pages:number}>(`content?${new URLSearchParams({kind,page:String(page),query,category,limit:String(limit)})}`),
 async rssSubscriptions(signal:AbortSignal,query='',category=''){
  const items=new Map<string,LibraryContentItem>();
  for(let page=1;;page++){
   const params=new URLSearchParams({kind:'newsletter',page:String(page),query,category});
   const result=await request<{items:LibraryContentItem[];page:number;pages:number}>('content?'+params,'GET',undefined,signal);
   for(const item of result.items)items.set(item.id,item);
   if(result.page>=result.pages)return [...items.values()];
  }
 },
 createContent:(input:ContentInput,requestId=clientId())=>request<LibraryContentItem>('content','POST',{...input,requestId}),
 updateContent:(id:string,patch:Partial<ContentInput>&{expectedRevision:number})=>request<LibraryContentItem>(`content/${encodeURIComponent(id)}`,'PATCH',patch),
 deleteContent:(id:string,expectedRevision:number)=>request<{ok:true}>(`content/${encodeURIComponent(id)}`,'DELETE',{expectedRevision}),
 profile:()=>request<LibraryProfile>('profile'),
 updateProfile:(input:Omit<LibraryProfile,'revision'>&{expectedRevision:number})=>request<LibraryProfile>('profile','PATCH',input),
 ownerPreview:()=>request<PublicLibrary>('publications/preview','POST',{ownerPreview:true}),
 previewPublication:(selection:PublicationSelection)=>request<PublicLibrary>('publications/preview','POST',selection),
 publication:()=>request<LibraryPublication|null>('publications'),
 publishScope:(enabled:boolean,scope:PublicationScope,expectedRevision:number)=>request<LibraryPublication>('publications','POST',{enabled,scope,expectedRevision,confirmed:enabled}),
 publishExhibitions:(exhibitions:import('./models').LibraryExhibition[],expectedRevision:number)=>request<LibraryPublication>('publications/exhibitions','PATCH',{exhibitions,expectedRevision}),
 publish:(selection:PublicationSelection,expectedRevision:number)=>request<LibraryPublication>('publications','POST',{...selection,expectedRevision,confirmed:true}),
 revoke:(expectedRevision:number)=>request<{ok:true}>('publications','DELETE',{expectedRevision}),
 probeJev:()=>request<JevSearchResult>('search','POST',{probe:true}),
 jev:()=>request<JevSettings>('jev'),
 updateJev:(patch:JevSettingsPatch)=>request<JevSettings>('jev','PATCH',patch),
 deleteJev:(expectedRevision:number)=>request<JevSettings>('jev','DELETE',{expectedRevision}),
 setSharing:(enabled:boolean,expectedRevision:number)=>request<LibraryPublication>('publications','PATCH',{enabled,expectedRevision,confirmed:enabled}),
 organizerSettings:(signal?:AbortSignal)=>request<OrganizerSettings>('organizer/settings','GET',undefined,signal),
 updateOrganizer:(patch:OrganizerSettingsPatch)=>request<OrganizerSettings>('organizer/settings','PATCH',patch),
 testOrganizer:()=>request<{ok:true}>('organizer/test','POST',{}),
 generateBookProposal:(input:OrganizerPreviewInput)=>request<OrganizerProposal>('organizer/generate','POST',input),
 applyBookProposal:(token:string,fields:OrganizerFields)=>request<OrganizerAcceptance>('organizer/apply','POST',{token,...fields}),
 organizerActivity:(signal?:AbortSignal)=>request<OrganizerActivity>('organizer/activity','GET',undefined,signal),
 organizerReceipt:(id:string)=>request<OrganizerReceipt>('organizer/receipt?id='+encodeURIComponent(id)),
 organizerBooks:(q:string,page:number,signal?:AbortSignal)=>request<{rows:OrganizerBookSummary[];total:number}>(
  'organizer/books?'+new URLSearchParams({q,page:String(page)}),'GET',undefined,signal),
 organizerBatchPreview:(input:OrganizerBatch,signal?:AbortSignal)=>request<{total:number;cacheOnly:boolean;examples:OrganizerBookSummary[]}>('organizer/batch-preview','POST',input,signal),
 organizerEnqueue:(input:OrganizerBatch)=>request<{total:number;cacheOnly:boolean}>('organizer/queue','POST',input),
 organizerWithdraw:(id:string,url:string)=>request<{withdrawn:boolean}>('organizer/withdraw','POST',{id,url}),
 organizerUndo:(id:string)=>request<{restored:number;publicRestored:number}>('organizer/undo','POST',{id}),
 organizerLocks:(entryId:string)=>request<{locked:OrganizerField[]}>('organizer/locks?entryId='+encodeURIComponent(entryId)),
 updateOrganizerLocks:(entryId:string,locked:OrganizerField[])=>request<{locked:OrganizerField[]}>('organizer/locks','POST',{entryId,locked}),
 organizerPilot:(samples:OrganizerPilotDecision[])=>request<OrganizerPilotResult>('organizer/pilot','POST',{samples}),
 capabilities:()=>request<{semanticSearch:{enabled:boolean;mode:'live'|'unconfigured'}}>('capabilities'),
 search:(query:string,signal?:AbortSignal)=>request<JevSearchResult>('search','POST',{query},signal),
 export:()=>request<{version:1;books:LibraryOverview['books'];content:LibraryContentItem[];profile:LibraryProfile}>('export'),
};
