import {wereadEnabled} from '@/lib/weread/config';
export const dynamic='force-dynamic';
export async function GET(){return Response.json({wereadImportEnabled:await wereadEnabled()},{headers:{'Cache-Control':'no-store'}});}
