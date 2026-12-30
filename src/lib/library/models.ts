import type {ShelfItem} from '../bookshelf/types';
export interface LibraryDetails {rating:number|null;pages:number|null;publicationYear:number|null;completedDate:string|null;startedDate:string|null;category:string|null;tags:string[];revision:number;updatedAt:number|null}
export type LibraryDetailsPatch=Partial<Omit<LibraryDetails,'revision'|'updatedAt'>>&{expectedRevision:number};
export type LibraryBook=ShelfItem&{details:LibraryDetails};
export type ContentKind='article'|'newsletter';
export type ContentStatus='want'|'reading'|'read'|'following'|'paused';
export interface LibraryContentItem {id:string;kind:ContentKind;title:string;author:string|null;sourceUrl:string|null;description:string|null;status:ContentStatus;category:string|null;tags:string[];savedAt:number;readAt:number|null;revision:number}
export type ContentInput=Pick<LibraryContentItem,'kind'|'title'>&Partial<Pick<LibraryContentItem,'author'|'sourceUrl'|'description'|'status'|'category'|'tags'|'readAt'>>;
export interface PublicLibraryProfile {displayTitle:string;bio:string;links:string[];avatar?:string|null}
export interface LibraryProfile extends PublicLibraryProfile {revision:number}
export interface LibraryStats {readCount:number;knownReadPages:number;missingPages:number;missingCompletedDate:number;missingRating:number;averageRating:number|null;byYear:{year:number;count:number;pages:number}[];byCategory:{label:string;count:number}[];byAuthor:{label:string;count:number}[];byRating:{rating:number;count:number}[];localSeconds:number;wereadSeconds:number;fiveStarIds:string[];readingIds:string[]}
export interface LibraryOverview {books:LibraryBook[];counts:{books:number;want:number;reading:number;read:number;articles:number;newsletters:number};stats:LibraryStats;revision:number}
export type PublicField='rating'|'category'|'tags';
export interface PublicationScope {epubCovers?:boolean;articles:boolean;subscriptions:boolean;reading:boolean}
export interface PublicReadingSummary {fiveStarBookIndexes:number[];years:{year:number;count:number}[]}
export interface LibraryExhibition {id:string;title:string;books:{entryId:string;note:string}[]}
export interface PublicExhibition {id:string;title:string;books:{bookId:string;note:string}[]}
export interface PublicationSelection {scope?:PublicationScope;entryIds:string[];contentIds:string[];fields:PublicField[];includeProfile?:boolean;exhibitions?:LibraryExhibition[]}
export interface PublicLibraryBook {title:string;author:string;publicId?:string;coverUrl?:string;rating?:number|null;intro?:string|null;isbn?:string|null;pages?:number|null;publicationYear?:number|null;category?:string|null;tags?:string[]}
export interface PublicLibraryContent {kind:ContentKind;title:string;author:string|null;category?:string|null;tags?:string[]}
export interface PublicLibrary {version:1;reading?:PublicReadingSummary;exhibitions?:PublicExhibition[];publicationRevision?:number;recommendationEnabled?:boolean;profile?:PublicLibraryProfile;books:PublicLibraryBook[];content:PublicLibraryContent[]}
export interface LibraryPublication {slug:string;enabled:boolean;revision:number;snapshot:PublicLibrary;selection:PublicationSelection;publishedAt:number}

export interface JevSettings {configured:boolean;enabled:boolean;publicEnabled:boolean;model:string;dailyLimit:number;usedToday:number;encryptionReady:boolean;revision:number}
export interface JevSettingsPatch {apiKey?:string;enabled?:boolean;publicEnabled?:boolean;model?:string;dailyLimit?:number;expectedRevision:number}
export interface JevSearchResult {mode:'live';results:{entryId:string;score:number}[]}
export interface PublicJevResult {mode:'live';results:{index:number;score:number}[];publicationRevision:number}
