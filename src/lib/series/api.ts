import {ApiError,apiFetch} from '../auth-client';
import type {SeriesChoice,SeriesConnection,SeriesDetail,SeriesFolder,SeriesMediaKind,SeriesPreview,SeriesProgress,SeriesSummary} from './types';

const root='/api/series';
const send=(method:string,body:unknown):RequestInit=>({method,body:JSON.stringify(body)});
export const seriesApi={
 list:(signal?:AbortSignal)=>apiFetch<{items:SeriesSummary[];canImport:boolean}>(root,{signal}),
 remove:(item:SeriesSummary,mode:'files'|'all')=>apiFetch<{ok:true}>(root+'/'+item.id,send('DELETE',{mode,version:item.version})),
 detail:(id:string,signal?:AbortSignal)=>apiFetch<SeriesDetail>(root+'/'+id,{signal}),
 browse:(connection:SeriesConnection,folder:string,signal:AbortSignal)=>
  apiFetch<{folders:SeriesFolder[];mediaCount:number}>(root+'/browse',{...send('POST',{...connection,folder}),signal}),
 preview:(connection:SeriesConnection,folder:string,signal:AbortSignal)=>
  apiFetch<SeriesPreview>(root+'/preview',{...send('POST',{...connection,folder}),signal}),
 scan:(id:string,signal:AbortSignal)=>apiFetch<SeriesPreview>(root+'/'+id+'/scan',{...send('POST',{}),signal}),
 import:(previewId:string,title:string,author:string,choices:Record<string,SeriesChoice>,signal:AbortSignal)=>
  apiFetch<{id:string}>(root+'/import',{...send('POST',{previewId,title,author,choices}),signal}),
 progress:(chapter:string,kind:SeriesMediaKind,value:SeriesProgress)=>
  apiFetch<SeriesProgress>(root+'/chapters/'+chapter+'/progress',{...send('PUT',{kind,...value}),keepalive:true})
};

const messages:Record<string,string>={
 SERIES_BAD_LOGIN:'OpenList 登录失败。请核对账号和密码。',
 SERIES_DAV_DENIED:'此账号无法读取目录。请检查 OpenList 的 WebDAV 读取权限。',
 SERIES_ORIGIN_DISABLED:'请填写允许访问的公网 HTTPS 根地址，并检查站点白名单。',
 SERIES_REDIRECT:'媒体跳转地址未获允许。请检查站点的 OpenList 媒体设置。',
 SERIES_RANGE_UNAVAILABLE:'网盘无法分段读取文件。请检查 OpenList 的媒体代理设置。',
 SERIES_BAD_LIST:'OpenList 没有返回可读的目录。',
 SERIES_DIRECTORY_TOO_LARGE:'目录内容过多，请选择更具体的课程目录。',
 SERIES_FILE_SIZE:'OpenList 缺少有效文件大小。请检查存储配置。',
 SERIES_FILE_MISSING:'原文件已找不到。请重新扫描专栏。',
 SERIES_FILE_CHANGED:'文件大小已变化。请重新扫描专栏。',
 SERIES_EMPTY:'这个目录还没有可导入的 PDF 或 MP3。',
 SERIES_CHOOSE_FILES:'请先确认有多个候选的章节。',
 SERIES_PREVIEW_EXPIRED:'预览已过期或已更新，请重新扫描。',
 SERIES_RECONNECT:'请重新连接 OpenList。',
 SERIES_UPSTREAM:'暂时无法连接 OpenList，请稍后重试。',
 SERIES_CHANGED:'专栏已变更，请刷新列表后重试。',
 REVISION_CONFLICT:'云端进度已更新。'
};
export function seriesError(error:unknown,fallback='操作失败，请重试。'){
 return error instanceof ApiError?messages[error.code]||fallback:fallback;
}
