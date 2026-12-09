import type {FeedArticle} from '../../../../lib/library/rss';

export const DIGEST_ARTICLE_LIMIT=10;
const VISIBLE_SOURCES=6;
const MAX_EXTRA_SOURCES=40;
const BODY_BUDGET=18_000; // Leave room below the webhook's 20 KB limit for the signature.
const encoder=new TextEncoder();
export type DigestFeed={
 count:number;
 articles:Pick<FeedArticle,'title'|'url'|'publishedAt'>[];
 undated:number;
};
export type DigestSource={title:string;feed:DigestFeed|null};
export function articlesInWindow(items:FeedArticle[],end:number){
 const start=end-86_400_000;
 return items.filter(article=>{
  const published=article.publishedAt?Date.parse(article.publishedAt):NaN;
  return published>start&&published<=end;
 });
}
export function summarizeDigestFeed(items:FeedArticle[],end:number):DigestFeed{
 const articles=articlesInWindow(items,end);
 const newest=articles.reduce<FeedArticle|null>((latest,article)=>
  !latest||(article.publishedAt??'')>(latest.publishedAt??'')?article:latest,null);
 return {
  count:articles.length,
  articles:newest?[{title:newest.title,url:newest.url,publishedAt:newest.publishedAt}]:[],
  undated:items.filter(article=>!article.publishedAt).length,
 };
}

const plain=(content:string)=>({tag:'plain_text',content} as const);
const text=(content:string)=>({tag:'div',text:plain(content)});
const markdown=(content:string,text_size='normal',text_align='left')=>({tag:'markdown',content,text_size,text_align});
const divider={tag:'hr'};
const label=(value:string,length:number)=>value.replace(/\s+/g,' ').trim().slice(0,length);
const column=(weight:number,elements:object[])=>({tag:'column',width:'weighted',weight,vertical_align:'center',elements});
const columns=(...items:ReturnType<typeof column>[])=>({tag:'column_set',flex_mode:'none',columns:items});

function sourceStatus(source:DigestSource){
 if(!source.feed)return '更新失败';
 return source.feed.count?`${source.feed.count} 篇新增`:'无新增';
}
function foldedSummary(title:string,lines:string[]){
 return {tag:'collapsible_panel',expanded:false,header:{title:plain(title),vertical_align:'center'},elements:[text(lines.join('\n'))]};
}
function detailPanel(sources:DigestSource[]){
 const listed=sources.slice(0,MAX_EXTRA_SOURCES);
 const lines=listed.map(source=>`${label(source.title,54)} · ${sourceStatus(source)}`);
 if(listed.length<sources.length)lines.push(`另有 ${sources.length-listed.length} 个来源有新增`);
 return foldedSummary(`其余 ${sources.length} 个有更新的来源`,lines);
}
function linkTitle(value:string){
 return label(value,120).replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[char]!).replace(/[\\`*_[\]~]/g,'\\$&');
}
function articleLink(article:DigestFeed['articles'][number]){
 const href=article.url.replace(/[()<>\\]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
 return markdown(`[${linkTitle(article.title)}](${href})`);
}

export function digestPayload(day:string,sources:DigestSource[],origin:string){
 const succeeded=sources.filter(source=>source.feed!==null);
 const failed=sources.filter(source=>source.feed===null);
 const total=succeeded.reduce((count,source)=>count+source.feed!.count,0);
 const undated=succeeded.reduce((count,source)=>count+source.feed!.undated,0);
 const updated=succeeded.filter(source=>source.feed!.count>0).sort((a,b)=>b.feed!.count-a.feed!.count);
 const unchanged=succeeded.length-updated.length;
 const metrics=[['订阅源',sources.length],['新增文章',total],['更新成功',succeeded.length]] as const;
 const elements:object[]=[
  columns(...metrics.map(([name,value])=>column(1,[markdown(name,'notation'),markdown(`**${value}**`,'heading-1')]))),
  divider,markdown('**订阅源更新情况**','heading'),
 ];
 const compact=sources.length>VISIBLE_SOURCES;
 const visible=compact?updated.slice(0,VISIBLE_SOURCES):[...updated,...succeeded.filter(source=>!source.feed!.count)];
 for(const source of visible)elements.push(columns(
  column(3,[text(label(source.title,60))]),
  column(1,[markdown(sourceStatus(source),'normal','right')]),
 ));
 if(compact){
  if(updated.length>visible.length)elements.push(detailPanel(updated.slice(visible.length)));
  if(unchanged)elements.push(markdown(`${unchanged} 个来源无新增`,'notation'));
 }
 if(!sources.length)elements.push(text('暂无启用的订阅源'));
 elements.push(divider,markdown('**新增文章**','heading'));
 const recent=updated.flatMap(source=>source.feed!.articles.slice(0,1).map(article=>({source,article})))
  .sort((a,b)=>(b.article.publishedAt??'').localeCompare(a.article.publishedAt??''))
  .slice(0,DIGEST_ARTICLE_LIMIT);
 const footer:object[]=[divider];
 if(failed.length){
  const names=failed.slice(0,4).map(source=>label(source.title,36)).join('、');
  footer.push(markdown(`⚠️ ${failed.length} 个订阅源更新失败`,'notation'),text(failed.length>4?`${names} 等`:names));
 }
 if(undated)footer.push(markdown(`${undated} 篇无发布日期，未计入新增`,'notation'));
 footer.push({
  tag:'button',type:'default',text:plain('打开 Reader 订阅'),
  behaviors:[{type:'open_url',default_url:new URL('/bookshelf?manageTab=newsletters',origin).href}],
 });
 const payload={msg_type:'interactive',card:{
  schema:'2.0',header:{title:plain('Reader｜每日 RSS 简报'),subtitle:plain(day),template:'green'},
  body:{elements},
 }};
 const byteSize=()=>encoder.encode(JSON.stringify(payload)).byteLength;
 const articleBudget=BODY_BUDGET-encoder.encode(JSON.stringify(footer)).byteLength-600;
 const shown=new Set<DigestSource>();
 for(const {source,article} of recent){
  elements.push(articleLink(article),text(label(source.title,60)));
  if(byteSize()>articleBudget){elements.splice(-2);break;}
  shown.add(source);
 }
 if(!total)elements.push(text('今天没有新增文章'));
 if(total>shown.size){
  const remaining=updated.map(source=>({title:source.title,count:source.feed!.count-Number(shown.has(source))}))
   .filter(source=>source.count>0);
  const title=`其余 ${total-shown.size} 篇新增文章`;
  const lines=remaining.slice(0,MAX_EXTRA_SOURCES).map(source=>`${label(source.title,54)} · ${source.count} 篇`);
  if(remaining.length>lines.length)lines.push(`另有 ${remaining.length-lines.length} 个来源，打开 Reader 查看`);
  elements.push(foldedSummary(title,lines));
  if(byteSize()+encoder.encode(JSON.stringify(footer)).byteLength+2>BODY_BUDGET){
   elements.pop();
   elements.push(foldedSummary(title,['打开 Reader 查看其余文章']));
  }
 }
 elements.push(...footer);
 return payload;
}

export function testDigestPayload(day:string,origin:string){
 const payload=digestPayload(day,[
  {title:'示例订阅源',feed:{count:3,undated:0,articles:[
   {title:'打开 Reader 查看订阅文章',url:new URL('/bookshelf?manageTab=newsletters',origin).href,publishedAt:day},
  ]}},
  {title:'示例订阅源（无更新）',feed:{count:0,undated:0,articles:[]}},
 ],origin);
 payload.card.header.title=plain('Reader｜RSS 简报测试');
 payload.card.header.subtitle=plain(`${day} · 示例数据`);
 return payload;
}
