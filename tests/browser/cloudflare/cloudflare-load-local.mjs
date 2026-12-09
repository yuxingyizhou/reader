import {spawn} from 'node:child_process';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
const server=await startLocalCloudflare();try{await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/testing/cloudflare-load-test.mjs'],{stdio:'inherit',env:{...process.env,BASE_URL:server.base,LOAD_TEST_ISOLATED_PROJECT:'yes',LOAD_TEST_SECONDS:process.env.LOAD_TEST_SECONDS||'120'}});child.on('exit',code=>code===0?resolve():reject(Error('Load test failed')));});}finally{await server.stop();}
