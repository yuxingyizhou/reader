import {createClient} from '@supabase/supabase-js';
export async function GET(){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)return Response.json({status:'unconfigured'},{status:503,headers:{'Cache-Control':'no-store'}});
 try{const db=createClient(url,key,{auth:{persistSession:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(5000)})}});const{error}=await db.rpc('service_ready');if(error)throw error;const books=await db.rpc('books_service_ready');if(books.error)return Response.json({status:books.error.code==='PGRST202'?'migration_required':'unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});const shelf=await db.rpc('bookshelf_service_ready');if(shelf.error||shelf.data!==true)return Response.json({status:'migration_required'},{status:503,headers:{'Cache-Control':'no-store'}});return Response.json({status:'ready',version:3},{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({status:'unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
