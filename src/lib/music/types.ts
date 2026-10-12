export type MusicTrack={id:string;title:string;artists:string[];album:string;coverUrl:string|null;durationMs:number};
export type MusicPlaylist={id:string;title:string;coverUrl:string|null;trackCount:number};
export type MusicConnection={enabled:boolean;connected:boolean;requiresLogin:boolean};
export type QrChallenge={id:string;image:string;expiresAt:string};
export type QrState={state:'waiting'|'confirming'|'connected'|'expired'};
export type Playback={url:string;trial:boolean;expiresAt:string|null};
export type TrackPage={items:MusicTrack[];page:number;hasMore:boolean};
