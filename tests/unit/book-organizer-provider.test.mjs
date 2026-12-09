import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';

async function provider(){
 const path=new URL('../../src/server/cloudflare/library/organizer/book-organizer-provider.ts',import.meta.url);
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

test('model output is limited to one approved main category and three distinct themes',async()=>{
 const {organizerChoice}=await provider();
 const vocabulary=[{id:'category-history',kind:'category',label:'历史与传记',definition:'以历史叙事为主'},
  ...['theme-a','theme-b','theme-c','theme-d'].map(id=>({id,kind:'topic',label:id,definition:id}))];
 assert.deepEqual(organizerChoice('{"categoryId":"category-history","tagIds":["theme-a","theme-b","theme-c"]}',vocabulary),
  {categoryId:'category-history',tagIds:['theme-a','theme-b','theme-c']});
 assert.deepEqual(organizerChoice('{"categoryId":null,"tagIds":[]}',vocabulary),{categoryId:null,tagIds:[]});
 for(const value of [
  {categoryId:null,tagIds:['theme-a','theme-b','theme-c','theme-d']},
  {categoryId:'theme-a',tagIds:[]},{categoryId:null,tagIds:['category-history']},
  {categoryId:null,tagIds:['theme-a','theme-a']},{categoryId:null,tagIds:['made-up']},
  {categoryId:null,tagIds:[],intro:'made up'}
 ])assert.throws(()=>organizerChoice(JSON.stringify(value),vocabulary),/ORGANIZER_OUTPUT/);
});
