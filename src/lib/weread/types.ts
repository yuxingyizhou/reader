import type {ShelfStatus} from '../bookshelf/types';
export type WereadTarget={entryId:string;externalId:string;title:string;status:ShelfStatus;lastReadAt:string|null;externalSeconds:number};
export type WereadProgress={externalId:string;status:ShelfStatus;lastReadAt:string|null;seconds:number;progress:number};
export type WereadSyncRow=WereadProgress&{linkOnConfirm?:boolean;entryId:string;title:string;previousStatus:ShelfStatus;previousSeconds:number;previousReadAt:string|null};
export type WereadSyncPreview={token:string;rows:WereadSyncRow[];failed:string[];expiresAt:string};
