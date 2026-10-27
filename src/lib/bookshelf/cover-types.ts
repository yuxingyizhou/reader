export type CoverState='queued'|'saving'|'ready'|'failed'|'deleted'|'missing';
export type CoverStats={total:number;queued:number;saving:number;ready:number;failed:number;deleted:number;missing:number};
export type AdminCover={id:string;title:string;author:string;owner:string;state:CoverState;errorCode?:string|null;bytes:number;savedAt:number|null;imageUrl:string|null};
export type CoverPage={items:AdminCover[];total:number;page:number;pages:number;stats:CoverStats};
