// Shared with cards without pulling Three.js into the collection bundle.
export function amberVariant(id:string){let hash=0;for(const c of id)hash=(Math.imul(hash,31)+c.charCodeAt(0))|0;return (hash>>>0)%4;}
export const amberPoster=(id:string)=>`/images/amber/specimen-${amberVariant(id)}.webp`;
