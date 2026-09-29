import {Resend} from 'resend';
const key=process.env.RESEND_API_KEY;
if(!key||key==='re_xxxxxxxxx'||!key.startsWith('re_')){
 console.error('请在 .env.local 中设置 RESEND_API_KEY，并将 re_xxxxxxxxx 替换为你自己的真实 API Key。');
 process.exitCode=1;
}else{
 const email={from:process.env.RESEND_FROM_EMAIL||'onboarding@resend.dev',to:process.env.RESEND_TEST_TO||'yuxingyizhou05@outlook.com',subject:'Hello World',html:'<p>Congrats on sending your <strong>first email</strong>!</p>'};
 if(process.argv.includes('--dry-run'))console.log(JSON.stringify({dryRun:true,email},null,2));
 else{
  try {
   const resend=new Resend(key);
   const {data,error}=await resend.emails.send(email);
   if(error){console.error('发送失败：'+error.message);process.exitCode=1;}
   else console.log(JSON.stringify({sent:true,id:data?.id}));
  } catch {
   console.error('发送失败：无法连接 Resend。请检查网络连接和服务配置。');
   process.exitCode=1;
  }
 }
}
