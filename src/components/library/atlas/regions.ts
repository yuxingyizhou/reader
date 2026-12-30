import type {PublicLibraryBook as Book} from '@/lib/library/models';

import {bookCategories,storedCategory} from '../../../lib/bookshelf/categories';

export const mapCategory=(book:Book)=>storedCategory(book.category)??'其它';

export function groupBooks(books:Book[]){
 const regions=new Map<string,Book[]>(bookCategories.map(name=>[name,[]]));
 for(const book of books)regions.get(mapCategory(book))!.push(book);
 return Array.from(regions);
}
