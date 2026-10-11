import {build} from 'esbuild';
await build({entryPoints:['tests/cloudflare/worker.ts'],bundle:true,outfile:'artifacts/cloudflare-test-worker.mjs',format:'esm',platform:'neutral',external:['cloudflare:workers'],target:'es2022'});
