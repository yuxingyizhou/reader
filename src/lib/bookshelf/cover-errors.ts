export type CoverFailureStage='lookup'|'download'|'storage'|'registry';
export function coverFailureCode(error:unknown,stage:CoverFailureStage):string{
 const value=error&&typeof error==='object'?error as {code?:unknown;name?:unknown}:{};
 const code=typeof value.code==='string'?value.code:'';
 if(/^COVER_(HTTP_[0-9]{3}|SOURCE_INVALID|INVALID)$/.test(code)||code==='PAYLOAD_TOO_LARGE')return code;
 if(value.name==='TimeoutError'||value.name==='AbortError')return 'COVER_TIMEOUT';
 return stage==='storage'?'COVER_STORAGE_FAILED':stage==='registry'?'COVER_REGISTRY_FAILED':stage==='lookup'?'COVER_LOOKUP_FAILED':'COVER_NETWORK_FAILED';
}
export function coverErrorText(code:string|null|undefined){
 const http=code?.match(/^COVER_HTTP_([0-9]{3})$/)?.[1];
 if(http)return http==='404'?'源站图片已不存在（HTTP 404）。':http==='429'?'源站暂时限流（HTTP 429），请稍后重试。':http==='403'?'源站拒绝访问（HTTP 403）。':`源站返回 HTTP ${http}，可稍后重试。`;
 const labels:Record<string,string>={COVER_SOURCE_INVALID:'图片跳转地址暂不受支持。',COVER_INVALID:'源站返回的内容不是有效图片。',PAYLOAD_TOO_LARGE:'图片超过 2 MiB 保存上限。',COVER_TIMEOUT:'下载超时，可稍后重试。',COVER_STORAGE_FAILED:'本站图片存储暂时写入失败。',COVER_REGISTRY_FAILED:'封面保存结果暂未登记，请稍后重试。',COVER_LOOKUP_FAILED:'ISBN 封面匹配暂时失败。',COVER_NETWORK_FAILED:'连接图片源失败，可稍后重试。',COVER_NOT_FOUND:'该 ISBN 暂未匹配到封面。'};
 return code&&labels[code]||'下载未完成，重试后可查看具体原因。';
}
