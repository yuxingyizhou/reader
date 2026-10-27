import {processCoverJobs,sweepCoverOrphans} from './book-covers/store';
import {route} from './router';
import {sweepReaderFiles} from './reader-files';
import type {Env} from './env';
export {AuthRuntime} from './auth-runtime';
export {ReadingCoordinator} from './coordinator';
export default {fetch:route,scheduled(_event:ScheduledController,env:Env,ctx:ExecutionContext){ctx.waitUntil(Promise.allSettled([sweepReaderFiles(env),processCoverJobs(env,3).then(()=>sweepCoverOrphans(env))]));}};
