import type {LibraryDetails} from '../../../lib/library/models';
import {record,keys,integer,date,bookCategory,tags} from './validation';
export type ImportDetails=Partial<Omit<LibraryDetails,'revision'|'updatedAt'>>;
export function validateImportDetails(input:unknown):ImportDetails {const v=record(input);keys(v,['rating','pages','publicationYear','completedDate','startedDate','category','tags']);const next:ImportDetails={};
 if('rating'in v)next.rating=integer(v.rating,1,5);if('pages'in v)next.pages=integer(v.pages,1,1000000);if('publicationYear'in v)next.publicationYear=integer(v.publicationYear,1,9999);if('completedDate'in v)next.completedDate=date(v.completedDate);if('startedDate'in v)next.startedDate=date(v.startedDate);if('category'in v)next.category=bookCategory(v.category);if('tags'in v)next.tags=tags(v.tags);return next;}
