import {processCoverJobs,sweepCoverOrphans} from './book-covers/store';
import {route} from './router';
import {processOrganizerJobs} from './library/book-organizer-jobs';
import {runFeishuDaily} from './library/rss-feishu';
import {sweepReaderFiles} from './reader-files';
import type {Env} from './env';
export {AuthRuntime} from './auth-runtime';
export {ReadingCoordinator} from './coordinator';
export default {fetch:route,scheduled(event:ScheduledController,env:Env,ctx:ExecutionContext){if(event.cron==='* * * * *')ctx.waitUntil(runFeishuDaily(env));else ctx.waitUntil(Promise.allSettled([sweepReaderFiles(env),processOrganizerJobs(env),processCoverJobs(env,3).then(()=>sweepCoverOrphans(env))]));}};
