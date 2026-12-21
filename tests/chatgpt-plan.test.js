import test from 'node:test';
import assert from 'node:assert/strict';
import { callChatGPTPlan, windowsEncryption, startPlanSignIn } from '../lib/chatgpt-plan.js';

test('switching ChatGPT account starts a separate registration', async () => {
  let received;
  const fake={signIn:async options=>{received=options;return {sharing:true};}};
  startPlanSignIn({newProfile:true},fake);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(received,{newProfile:true});
});

test('ChatGPT plan requires explicit consent and sends only bounded synthetic input', async () => {
  let submitted;
  const fake={getSession:async()=>({status:'connected',sharing:true}),listModels:async()=>[{slug:'test-model'}],streamResponse:async request=>{submitted=request;return {text:'Готово'};}};
  const data={message:'Ищу должность аналитика',mode:'start',profile:{name:'Тестовый Кандидат'},careerProfile:{role:'Аналитик',fullName:'Тестовый Кандидат'}};
  await assert.rejects(callChatGPTPlan(data,{},fake),/тестирования/);
  await assert.rejects(callChatGPTPlan(data,{OPENAI_SYNTHETIC_ONLY:'true'},{...fake,getSession:async()=>({status:'connected',sharing:false})}),/разрешите/);
  assert.equal(await callChatGPTPlan(data,{OPENAI_SYNTHETIC_ONLY:'true'},fake),'Готово');
  assert.equal(submitted.model,'test-model'); assert.ok(!submitted.input.includes('Тестовый Кандидат'));
  assert.match(submitted.instructions,/Не придумывай факты/);
});

test('Windows DPAPI encrypts and decrypts synthetic credentials', {skip:process.platform!=='win32'}, async () => {
  const original='synthetic-credential-for-testing';
  const encrypted=await windowsEncryption.encrypt(original);
  assert.equal(encrypted.includes(Buffer.from(original)),false);
  assert.equal(await windowsEncryption.decrypt(encrypted),original);
});
