import Markdown from 'react-markdown';
export default function MarkdownText({body}:{body:string}){
 return <div className="markdown-text"><Markdown skipHtml components={{a:({href,children})=><a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,img:({alt})=><span>{alt}</span>}}>{body}</Markdown></div>;
}
