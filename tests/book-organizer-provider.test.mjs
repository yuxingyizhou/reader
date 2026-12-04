import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';

async function provider(){
 const path=new URL('../src/server/cloudflare/library/book-organizer-provider.ts',import.meta.url);
 assert(existsSync(path),'Chat Completions adapter is required');
 return import(path);
}

test('DeepSeek and a reviewed compatible host use Chat Completions with a fixed test prompt',async()=>{
 const {organizerEndpoint,organizerChat,connectionPrompt}=await provider();
 for(const [kind,base,expected] of [
  ['deepseek',undefined,'https://api.deepseek.com/chat/completions'],
  ['compatible','https://api.example.org/v1/','https://api.example.org/v1/chat/completions']
 ]){
  const endpoint=organizerEndpoint(kind,base,'api.example.org');
  assert.equal(endpoint,expected);
  const reply=await organizerChat(endpoint,'fake-test-key','test-model',connectionPrompt,async(url,init)=>{
   assert.equal(url,expected);
   assert.equal(init.redirect,'manual');
   assert.equal(init.headers.Authorization,'Bearer fake-test-key');
   assert.deepEqual(JSON.parse(init.body).messages,connectionPrompt);
   return Response.json({choices:[{message:{content:'OK'}}]});
  });
  assert.equal(reply,'OK');
 }
});

test('compatible endpoints must be HTTPS, exact-host allowlisted and free of embedded credentials',async()=>{
 const {organizerEndpoint}=await provider();
 for(const bad of ['http://api.example.org','https://api.example.org:444/v1','https://name:pass@api.example.org',
  'https://api.example.org/v1?secret=1','https://api.example.org.invalid/v1','https://127.0.0.1','https://localhost']){
  assert.throws(()=>organizerEndpoint('compatible',bad,'api.example.org,localhost,127.0.0.1'),/ORGANIZER_ENDPOINT/);
 }
});

test('model suggestions can only choose reviewed stable IDs and an existing excerpt',async()=>{
 const {organizerChoice}=await provider();
 const evidence='This edition describes an English-language history of the city.';
 const vocabulary=[{id:'topic-history',kind:'topic',label:'历史',definition:'以历史叙事为主'}];
 assert.deepEqual(organizerChoice('{"useExcerpt":true,"tagIds":["topic-history","topic-history"]}',evidence,vocabulary),
  {intro:evidence,tagIds:['topic-history']});
 assert.deepEqual(organizerChoice('{"useExcerpt":false,"tagIds":[]}',null,vocabulary),{intro:null,tagIds:[]});
 for(const bad of ['{"intro":"made up","useExcerpt":true,"tagIds":[]}', '{"useExcerpt":true,"tagIds":["unknown"]}']){
  assert.throws(()=>organizerChoice(bad,evidence,vocabulary),/ORGANIZER_OUTPUT/);
 }
 assert.throws(()=>organizerChoice('{"useExcerpt":true,"tagIds":[]}',null,vocabulary),/ORGANIZER_OUTPUT/);
});
