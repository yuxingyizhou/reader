export type SeriesMediaKind='pdf'|'audio';
export type SeriesConnection={origin:string;username:string;password:string};
export type SeriesFolder={path:string;name:string};
export type SeriesPreviewFile={path:string;name:string;kind:SeriesMediaKind;bytes:number;stamp:string|null};
export type SeriesChoice={pdf:string|null;audio:string|null}|{split:true};
export type SeriesPreviewGroup={
 key:string;title:string;number:number|null;files:SeriesPreviewFile[];
 choice:SeriesChoice|null;
};
export type SeriesPreview={
 id:string;title:string;author:string;folder:string;groups:SeriesPreviewGroup[];
 changed:{added:number;updated:number;missing:number}|null;
};
export type SeriesProgress={position:number;complete:boolean;revision:number};
export type SeriesAsset={
 kind:SeriesMediaKind;url:string;bytes:number;available:boolean;progress:SeriesProgress;
};
export type SeriesChapter={id:string;title:string;number:number|null;pdf:SeriesAsset|null;audio:SeriesAsset|null};
export type SeriesSummary={
 id:string;title:string;author:string;chapters:number;completed:number;updatedAt:number;version:string;hasFiles:number;
};
export type SeriesDetail={id:string;title:string;author:string;chapters:SeriesChapter[]};
