import type {ImgHTMLAttributes} from 'react';
const names:Record<number,string>={1:'单人',2:'双人',6:'六人'};
export default function RoomPoster({capacity,garden=false,className='',...props}:{capacity:number;garden?:boolean}&Omit<ImgHTMLAttributes<HTMLImageElement>,'src'|'width'|'height'>){const kind=capacity===1?1:capacity===6?6:2;return <img src={`/images/rooms/${garden?'garden':'sunroom'}-${kind}.webp`} width={1200} height={924} alt={`${names[kind]}书房静态预览`} loading="lazy" decoding="async" {...props} className={`room-poster ${className}`}/>;}
