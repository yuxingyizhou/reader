import {cpSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const source=require.resolve('pdfjs-dist/package.json').replace(/package\.json$/,'');
const version=JSON.parse(readFileSync(join(source,'package.json'),'utf8')).version;
const target=join('public','vendor','pdfjs',version);
mkdirSync(target,{recursive:true});
for(const name of ['pdf.worker.min.mjs','pdf.renderer.min.mjs'])cpSync(join(source,'build',name),join(target,name));
for(const directory of ['cmaps','standard_fonts','wasm','iccs'])cpSync(join(source,directory),join(target,directory),{recursive:true});
cpSync(join(source,'LICENSE'),join(target,'LICENSE'));
