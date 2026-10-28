import type {LibraryOverview,LibraryDetails,LibraryDetailsPatch,LibraryContentItem,ContentInput,ContentKind,LibraryProfile,PublicationSelection,PublicLibrary,LibraryPublication,JevSettings,JevSettingsPatch,JevSearchResult} from './models';
async function request<T>(path:string,method='GET',data?:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch('/api/library/'+path,{method,credentials:'same-origin',cache:'no-store',headers:data?{'content-type':'application/json'}:undefined,body:data?JSON.stringify(data):undefined,signal});const value=await r.json() as {error?:{code?:string}};if(!r.ok)throw Error(value.error?.code||'SERVICE_UNAVAILABLE');return value as T;}
import type {WereadAnnualReport,LocalAnnualReadingReport} from '../weread/annual';
export const libraryApi={
 annualSnapshot:(year:number,signal?:AbortSignal)=>request<{report:WereadAnnualReport|null;snapshotRevision:number}>(`weread/annual?year=${year}`,'GET',undefined,signal),
 saveAnnual:(apiKey:string,year:number,expectedRevision:number,signal?:AbortSignal)=>request<{report:WereadAnnualReport|null;snapshotRevision:number}>('weread/annual','POST',{apiKey,year,expectedRevision},signal),
 deleteAnnual:(year:number,expectedRevision:number,signal?:AbortSignal)=>request<{report:null;snapshotRevision:number}>('weread/annual','DELETE',{year,expectedRevision},signal),
 localAnnual:(year:number,signal?:AbortSignal)=>request<LocalAnnualReadingReport>(`reading/annual?year=${year}`,'GET',undefined,signal),
 overview:(signal?:AbortSignal)=>request<LibraryOverview>('overview','GET',undefined,signal),
 details:(id:string)=>request<LibraryDetails>(`entries/${encodeURIComponent(id)}/details`),
 updateDetails:(id:string,patch:LibraryDetailsPatch)=>request<LibraryDetails>(`entries/${encodeURIComponent(id)}/details`,'PATCH',patch),
 content:(kind:ContentKind,page=1,query='',category='')=>request<{items:LibraryContentItem[];total:number;page:number;pages:number}>(`content?${new URLSearchParams({kind,page:String(page),query,category})}`),
 createContent:(input:ContentInput,requestId=crypto.randomUUID())=>request<LibraryContentItem>('content','POST',{...input,requestId}),
 updateContent:(id:string,patch:Partial<ContentInput>&{expectedRevision:number})=>request<LibraryContentItem>(`content/${encodeURIComponent(id)}`,'PATCH',patch),
 deleteContent:(id:string,expectedRevision:number)=>request<{ok:true}>(`content/${encodeURIComponent(id)}`,'DELETE',{expectedRevision}),
 profile:()=>request<LibraryProfile>('profile'),
 updateProfile:(input:Omit<LibraryProfile,'revision'>&{expectedRevision:number})=>request<LibraryProfile>('profile','PATCH',input),
 previewPublication:(selection:PublicationSelection)=>request<PublicLibrary>('publications/preview','POST',selection),
 publication:()=>request<LibraryPublication|null>('publications'),
 publish:(selection:PublicationSelection,expectedRevision:number)=>request<LibraryPublication>('publications','POST',{...selection,expectedRevision,confirmed:true}),
 revoke:(expectedRevision:number)=>request<{ok:true}>('publications','DELETE',{expectedRevision}),
 jev:()=>request<JevSettings>('jev'),
 updateJev:(patch:JevSettingsPatch)=>request<JevSettings>('jev','PATCH',patch),
 deleteJev:(expectedRevision:number)=>request<JevSettings>('jev','DELETE',{expectedRevision}),
 setSharing:(enabled:boolean,expectedRevision:number)=>request<LibraryPublication>('publications','PATCH',{enabled,expectedRevision,confirmed:enabled}),
 capabilities:()=>request<{semanticSearch:{enabled:boolean;mode:'live'|'unconfigured'}}>('capabilities'),
 search:(query:string,signal?:AbortSignal)=>request<JevSearchResult>('search','POST',{query},signal),
 export:()=>request<{version:1;books:LibraryOverview['books'];content:LibraryContentItem[];profile:LibraryProfile}>('export'),
};
