export interface Env{
 DB:D1Database;
 AUTH_RUNTIME:DurableObjectNamespace;
 READING_COORDINATOR:DurableObjectNamespace;
 ASSETS:Fetcher;
 APP_ORIGIN:string;
 AUTH_SECRET:string;
 ADMIN_BOOTSTRAP_SECRET?:string;
 MAIL_ENABLED?:string;
 RESEND_API_KEY?:string;
 EMAIL_FROM?:string;
 WEREAD_IMPORT_ENABLED?:string;
 MUSIC_ENABLED?:string;
 MUSIC_CREDENTIAL_KEY?:string;
 NETEASE_API_BASE?:string;
 NETEASE_ACCESS_CLIENT_ID?:string;
 NETEASE_ACCESS_CLIENT_SECRET?:string;
}
