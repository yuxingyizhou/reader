// Stable order also fixes each landmark's position, independently of book counts.
export const bookCategories=['文学','历史','其它','哲学','科学技术','自然地理'] as const;
export type BookCategory=typeof bookCategories[number];

export function isBookCategory(value:unknown):value is BookCategory {
 return typeof value==='string'&&bookCategories.some(name=>name===value);
}

const legacy=new Map<string,BookCategory>([
 ['历史与传记','历史'],['哲学与宗教','哲学'],['技术与工程','科学技术'],['科技','科学技术'],
 ['科学与自然','自然地理'],['地理与旅行','自然地理'],['自然','自然地理'],['地理','自然地理'],
 ['科学','科学技术'],['技术','科学技术'],['其他','其它']
]);

// Only for existing records and snapshots. New writes must pass the allowlist.
export function storedCategory(raw?:string|null):BookCategory|null {
 const name=raw?.trim();
 if(!name||name==='未分类')return null;
 return isBookCategory(name)?name:legacy.get(name)??'其它';
}
