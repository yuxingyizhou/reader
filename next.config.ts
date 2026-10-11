import type {NextConfig} from 'next';
const config:NextConfig={output:'export',poweredByHeader:false,turbopack:{root:process.cwd()},images:{unoptimized:true}};
export default config;
