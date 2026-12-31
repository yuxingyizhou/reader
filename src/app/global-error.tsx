'use client';
import Failure from './shelf-public/error';
export default function GlobalError(props:Parameters<typeof Failure>[0]){
 return <html lang="zh-CN"><body style={{margin:0}}><Failure {...props}/></body></html>;
}
