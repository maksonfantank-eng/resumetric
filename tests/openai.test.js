import test from 'node:test';
import assert from 'node:assert/strict';
import { getOpenAIStatus, prepareOpenAIInput, callOpenAI, OpenAIError } from '../lib/openai.js';

const fakeEnv={OPENAI_API_KEY:'sk-fake-test-key-not-real-000000000',OPENAI_MODEL:'test-model',OPENAI_SYNTHETIC_ONLY:'true'};
const data={mode:'grow',message:'Я Иван Примеров. Почта ivan@example.test и телефон +7 999 111-22-33. Как усилить опыт?',history:[{role:'user',text:'Иван работает аналитиком.'},{role:'assistant',text:'Расскажите о результате.'}],profile:{name:'Иван'},careerProfile:{fullName:'Иван Примеров',city:'Москва',contacts:'ivan@example.test',role:'Аналитик',skills:'Excel',jobs:[{title:'Аналитик',organization:'Компания Пример',details:'Работал в Компания Пример, подготовил отчёт.'}]}};

test('requires a key and explicit synthetic-data configuration',()=>{
  assert.deepEqual(getOpenAIStatus({}),{mode:'local'});
  assert.deepEqual(getOpenAIStatus({OPENAI_API_KEY:'key'}),{mode:'needs_setup'});
  assert.deepEqual(getOpenAIStatus(fakeEnv),{mode:'openai',model:'test-model'});
});
test('masks known identifying fields in text sent to provider',()=>{
  const {text}=prepareOpenAIInput(data);
  for (const raw of ['Иван','Примеров','ivan@example.test','999 111','Компания Пример','Москва']) assert.ok(!text.includes(raw),raw);
  assert.match(text,/Аналитик/);assert.match(text,/Excel/);assert.match(text,/Последние реплики/);assert.match(text,/\[\[/);
});
test('sends bounded request to Responses API and restores locally',async()=>{
  let called=false;
  const mock=async (url,options)=>{
    called=true;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,`Bearer ${fakeEnv.OPENAI_API_KEY}`);
    const body=JSON.parse(options.body);assert.equal(body.model,'test-model');assert.equal(body.store,false);assert.equal(body.max_output_tokens,600);assert.ok(!options.body.includes(fakeEnv.OPENAI_API_KEY));assert.ok(!body.input.includes('ivan@example.test'));
    const token=body.input.split('Сообщение пользователя:')[1]?.match(/\[\[PERSON_\d+\]\]/)?.[0];assert.ok(token);
    return {ok:true,json:async()=>({output:[{type:'message',content:[{type:'output_text',text:`Здравствуйте, ${token}! Какой результат вы можете подтвердить?`}]}]})};
  };
  const reply=await callOpenAI(data,fakeEnv,mock);assert.equal(called,true);assert.match(reply,/Иван/);assert.doesNotMatch(reply,/\[\[PERSON_/);
});
test('does not silently use a stub or expose provider error details',async()=>{
  await assert.rejects(callOpenAI(data,{OPENAI_API_KEY:'key'},()=>{throw Error('must not call');}),error=>error instanceof OpenAIError && error.status===503);
  await assert.rejects(callOpenAI(data,fakeEnv,async()=>({ok:false,status:429})),error=>error instanceof OpenAIError && /лимит/.test(error.message));
  await assert.rejects(callOpenAI(data,fakeEnv,async()=>{throw Error(fakeEnv.OPENAI_API_KEY);}),error=>!error.message.includes(fakeEnv.OPENAI_API_KEY));
});
