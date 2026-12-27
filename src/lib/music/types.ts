export type MusicTrack={id:string;title:string;artists:string[];album:string;coverUrl:string|null;durationMs:number};
export type MusicPlaylist={id:string;title:string;coverUrl:string|null;trackCount:number};
export type MusicConfigurationError='MUSIC_UNCONFIGURED'|'MUSIC_CREDENTIAL_KEY_MISSING'|'MUSIC_CREDENTIAL_KEY_INVALID'|'MUSIC_API_BASE_MISSING'|'MUSIC_API_BASE_INVALID';
export type MusicConnection={binding?:string;enabled:boolean;connected:boolean;requiresLogin:boolean;configurationError?:MusicConfigurationError};
export type QrChallenge={id:string;image:string;expiresAt:string};
export type QrState={state:'waiting'|'confirming'|'connected'|'expired'};
export type Playback={level?:import('./quality').Level;requested?:import('./quality').Level;url:string;trial:boolean;expiresAt:string|null};
export type TrackPage={items:MusicTrack[];page:number;hasMore:boolean};
