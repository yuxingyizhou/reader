import type {BookCategory} from './categories';

// Bounds the cost of one transaction, not the number of books in a file.
export const refillBatchSize=32;
export type CategoryUpdate={id:string;category:BookCategory;expectedRevision:number};
export type CategoryResult={id:string;status:'saved'|'existing'|'changed'|'missing'|'invalid'};
