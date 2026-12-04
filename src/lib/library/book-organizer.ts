import type {BookEvidence} from '../../server/cloudflare/library/book-organizer-evidence';
import type {OrganizerProvider,OrganizerTerm} from '../../server/cloudflare/library/book-organizer-provider';

export type {BookEvidence,OrganizerProvider,OrganizerTerm};
export type OrganizerSettings={provider:OrganizerProvider;baseUrl:string;model:string;configured:boolean;terms:OrganizerTerm[];revision:number};
export type OrganizerSettingsPatch=Omit<OrganizerSettings,'configured'>&{key?:string;removeKey?:boolean};
export type OrganizerProposal={token:string;current:{intro:string|null;tags:string[]};intro:string|null;tags:OrganizerTerm[];evidence:BookEvidence|null};
export type OrganizerAcceptance={intro:'skipped'|'conflict'|'saved';tags:'skipped'|'conflict'|'saved'};
