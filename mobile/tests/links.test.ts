import {test} from 'node:test';
import assert from 'node:assert/strict';
import {kinCode} from '../src/utils/kin';
import {directoryPath,memorialPath} from '../src/navigation/links';
import {MobileApi} from '../src/api/client';
test('existing website QR and native dev links resolve to same person',()=>{for(const link of ['https://vspomin.ai/app/m/319#chat','https://vspomin.ai/m/319','vspomin:///m/319','vspomin://m/319','/app/m/319'])assert.equal(memorialPath(link),'/m/319');});
test('untrusted and malformed deep links cannot rewrite app routes',()=>{for(const link of ['https://evil.example/m/319','https://vspomin.ai.evil.example/m/319','https://user:pw@vspomin.ai/m/319','//evil.example/m/319','/m/0','/m/9007199254740992','/m/abc'])assert.equal(memorialPath(link),null);});
test('shared URLs and QR follow the configured web app',()=>{
 const previous=process.env.EXPO_PUBLIC_WEB_URL;
 const api=new MobileApi('https://api.example/api/v1',{get:async()=>null,set:async()=>{},clear:async()=>{}});
 try {
   delete process.env.EXPO_PUBLIC_WEB_URL;
   assert.equal(api.publicPageUrl(319),'https://vspomin.ai/app/m/319');
   process.env.EXPO_PUBLIC_WEB_URL='http://127.0.0.1:5188/test/app/';
   assert.equal(api.websiteUrl('/memorials/319'),'http://127.0.0.1:5188/test/app/memorials/319');
   assert.equal(memorialPath(api.publicPageUrl(319)),'/m/319');
   assert.equal(memorialPath('http://127.0.0.1:5187/test/app/m/319'),null);
   assert.equal(kinCode(api.websiteUrl('/kin#VSP-1234-AAAA-BBBB-CCCC')),'VSP-1234-AAAA-BBBB-CCCC');
   assert.equal(directoryPath(' #319 '),'/m/319');
   assert.equal(directoryPath('319'),'/m/319');
   assert.equal(directoryPath('000'),null);
 } finally {
   if(previous===undefined)delete process.env.EXPO_PUBLIC_WEB_URL;else process.env.EXPO_PUBLIC_WEB_URL=previous;
 }
});
test('production-root configuration keeps invitation links inside the deployed SPA',()=>{const previous=process.env.EXPO_PUBLIC_WEB_URL;try{process.env.EXPO_PUBLIC_WEB_URL='https://vspomin.ai';const api=new MobileApi('https://api.example/api/v1',{get:async()=>null,set:async()=>{},clear:async()=>{}});assert.equal(api.websiteUrl('/contribute/invite'),'https://vspomin.ai/app/contribute/invite');}finally{if(previous===undefined)delete process.env.EXPO_PUBLIC_WEB_URL;else process.env.EXPO_PUBLIC_WEB_URL=previous;}});
