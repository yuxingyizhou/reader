// Fail before migrations/publication if the private shared-library bucket is absent.
export function verifyReaderStorage(config,run){
 const binding=config.r2_buckets?.find(item=>item.binding==='READER_FILES');
 if(!binding?.bucket_name)throw Error('Configure READER_FILES as a private R2 bucket before deploying the shared library.');
 const result=run(['r2','bucket','info',binding.bucket_name,'--json']);
 if(result.status!==0)throw Error(`Cannot verify R2 bucket ${binding.bucket_name}. Enable R2, create this private bucket, and grant the build token R2 access before redeploying. No migration or Worker publication was attempted.`);
 let info;try{info=JSON.parse(result.stdout);}catch{throw Error('R2 bucket verification did not return valid JSON.');}
 if(info.name!==binding.bucket_name)throw Error('R2 returned an unexpected bucket; deployment stopped.');
}
