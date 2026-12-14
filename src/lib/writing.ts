// PostgreSQL char_length counts Unicode code points, including a full emoji.
export const textLength=(text:string)=>Array.from(text).length;
