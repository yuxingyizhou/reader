export type ReaderKey={userId:string;bookId:string};
export type ReaderSettings={fontSize:number;lineHeight:number;theme:'paper'|'night';animation:boolean;pageMode?:'single'|'double';tabletPageMode?:'auto'|'single'|'double';margin?:'compact'|'normal'|'wide';selectionMode?:boolean;font?:'serif'|'sans';paragraphSpacing?:number;indent?:boolean};
export const defaultReaderSettings:ReaderSettings={fontSize:19,lineHeight:1.9,theme:'paper',animation:true,pageMode:'double',margin:'normal'};
export type ReaderLocation={hash:string;cfi:string;sectionHref:string;updatedAt:number;intent?:'user'|'restore';progress?:number;sectionLabel?:string};
export type ReaderFile=ReaderKey&{hash:string;name:string;size:number;blob:Blob;savedAt:number};
export type ReaderTocItem={id:string;label:string;href:string;children:ReaderTocItem[]};
export type ReaderPosition={cfi:string;sectionHref:string;sectionLabel:string;tocHref?:string;progress:number;sectionIndex?:number;sectionCount?:number;pageIndex?:number;pageCount?:number;canPrevious?:boolean;canNext?:boolean;canPreviousChapter?:boolean;canNextChapter?:boolean;canBack?:boolean;excerpt?:string};
export type ReaderSearchResult={cfi:string;sectionHref:string;sectionLabel:string;excerpt:string};
export type ReaderPositionMeta={cause:'initial'|'restore'|'reflow'|'navigate'|'turn'};
export type ReaderDocumentContext={doc:Document;frame:HTMLIFrameElement;pageElement:HTMLElement;sectionHref:string;sectionIndex:number;sectionLabel:string;cfiBase:string;pageIndex:number;pageWidth:number;pageHeight:number;layoutKey?:object};
export type ReaderBookmark=ReaderLocation&{id:string;sectionLabel:string;excerpt:string;createdAt:number};
export type ReaderErrorCode='TOO_LARGE'|'INVALID_EPUB'|'UNSUPPORTED_LAYOUT'|'DRM_UNSUPPORTED'|'UNSAFE_RESOURCE'|'STORAGE_UNAVAILABLE'|'STORAGE_FULL';
export class ReaderError extends Error{constructor(public code:ReaderErrorCode){super(code);}}
export function readerError(error:unknown){const code=error instanceof ReaderError?error.code:String(error);return ({TOO_LARGE:'这本书超过本地阅读的文件或展开大小限制。',INVALID_EPUB:'这份 EPUB 文件无法读取，请换一份完整的文件。',UNSUPPORTED_LAYOUT:'暂时支持可调整字号的 EPUB，这本固定版式书籍尚不支持。',DRM_UNSUPPORTED:'这份文件包含加密资源，暂时无法打开。',UNSAFE_RESOURCE:'书中有无法安全加载的资源。',STORAGE_UNAVAILABLE:'浏览器未允许保存文件，可以仅在本次阅读。',STORAGE_FULL:'浏览器存储空间不足，可以仅在本次阅读。'} as Record<string,string>)[code]||'书籍暂时无法打开，请重新选择 EPUB。';}
