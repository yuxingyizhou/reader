export type OrganizerProvider = 'compatible' | 'deepseek';
export type OrganizerTerm = {id: string; kind: 'category' | 'topic' | 'genre'; label: string; definition: string};
export type OrganizerField = 'intro' | 'category' | 'tags';
export type OrganizerFields = Record<OrganizerField, boolean>;
export type OrganizerEdition = {
 id: string; url: string; title: string; authors: string[]; isbns: string[];
 languages: string[]; publishers: string[]; translators: string[];
};
export type OrganizerFact = {kind: 'subject' | 'characters' | 'setting'; values: string[]; url: string};
export type OrganizerSource = {url: string; license: 'CC0' | 'public-display-permitted'; licenseUrl: string; credit: string; expiresAt?: number};
export type OrganizerAuthorization = {description: string; url: string; licenseUrl: string; credit: string; confirmed: true; validThrough?: string};
export type OrganizerSettings = {
 provider: OrganizerProvider; baseUrl: string; model: string; configured: boolean;
 terms: OrganizerTerm[]; revision: number; autoFill: boolean; autoPublish: boolean;
 pilotVerified: boolean; canPublish: boolean;
};
export type OrganizerSettingsPatch = Omit<OrganizerSettings,'configured'|'pilotVerified'|'canPublish'> & {key?: string; removeKey?: boolean};
export type PilotGroup = 'isbn' | 'identity' | 'review';
export type OrganizerPreviewInput = {
 optimize?:boolean;
 entryId: string; language?: string; editionId?: string; translator?: string; publisher?: string;
 authorization?: OrganizerAuthorization; pilotGroup?: PilotGroup; chineseTranslation?: boolean;
};
export type OrganizerProposal = {
 token: string; pilotToken?: string;
 current: {intro: string | null; introSource?: 'epub'; category: string | null; tags: string[]};
 intro: string | null; category: OrganizerTerm | null; tags: OrganizerTerm[];
 status: 'matched' | 'needs_review'; reason: string | null; introReason: string | null;
 classificationReason: string | null;
 edition: OrganizerEdition | null; candidates: (OrganizerEdition & {canConfirm?: boolean})[];
 facts: OrganizerFact[]; sources: OrganizerSource[];
};
export type OrganizerAcceptance = Record<OrganizerField,'skipped'|'conflict'|'saved'> & {auditId?: string};
export type OrganizerJob = {
 entryId: string; title: string; status: 'queued' | 'running' | 'needs_review' | 'no_evidence' | 'applied' | 'skipped' | 'failed';
 reason: string | null;
};
export type OrganizerAudit = {id: string; entryId: string; title: string; fields: OrganizerField[]; createdAt: number; undoneAt: number | null};
export type OrganizerActivity = {jobs: OrganizerJob[]; audits: OrganizerAudit[]; pending: number};
export type OrganizerPilotDecision = {token: string; decision: 'correct' | 'incorrect' | 'not_matched'};

export type OrganizerBookSummary = {id:string;title:string;author:string;isbn:string|null};
export type OrganizerBatch = {entryIds?:string[];field?:OrganizerField|'all';q?:string};
export type OrganizerPilotResult = {qualified:boolean;correct:number;incorrect:number;publicIntro:number;groups:Record<PilotGroup,number>;translations:number};
export type OrganizerReceipt = {
 evidence:{edition:OrganizerEdition;facts:OrganizerFact[];sources:OrganizerSource[];vocabularyRevision:number};
 fields:{field:OrganizerField;before_value:string;after_value:string;active:number;public_active:number}[];
};
