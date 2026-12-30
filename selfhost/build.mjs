import {build} from 'esbuild'
import {resolve} from 'node:path'
await build({entryPoints:['selfhost/server.mjs','selfhost/check.mjs','selfhost/sample.mjs'],outdir:'selfhost/dist',
 bundle:true,platform:'node',format:'esm',target:'node24',external:['sharp','mysql2/*','ws','undici','ipaddr.js'],
 alias:{'cloudflare:workers':resolve('selfhost/runtime.mjs')},
 banner:{js:"import {createRequire as makeRequire} from 'node:module';const require=makeRequire(import.meta.url)"}})
