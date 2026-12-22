import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostedApi } from '../web/hosted-api.js';
import worker from '../hosted/worker.js';

const base='https://private.example';
const request=(path,method='GET',user='owner',body,origin=base)=>new Request(base+path,{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),...(method==='GET'?{}:{Origin:origin,'Content-Type':'application/json'})},...(body?{body:JSON.stringify(body)}:{})});
function memoryEnv(){
  const saved=new Map();
  const env={RESUMETRIC_ENCRYPTION_KEY:btoa(String.fromCharCode(...new Uint8Array(32).fill(71))),DB:{prepare(sql){return {bind(...args){return {first:async()=>saved.get(args[0]),run:async()=>{if(sql.startsWith('INSERT'))saved.set(args[0],{cipher:args[1],iv:args[2],model:args[3],provider:args[4],endpoint:args[5],credential_version:2});else if(sql.startsWith('DELETE'))saved.delete(args[0]);}};}};}}};
  return {saved,env};
}

test('hosted browser sends only masked interview text and restores known values locally',async()=>{
  const local=async()=>new Response(JSON.stringify({reply:'local'}));
  const calls=[];
  const transport=async(url,options)=>{
    if(url.endsWith('/status'))return new Response(JSON.stringify({configured:true}));
    const body=JSON.parse(options.body);calls.push(body);
    assert.deepEqual(Object.keys(body),['text','consent']);
    assert.ok(!body.text.includes('candidate@example.test'));
    assert.ok(!body.text.includes('Тестов Иван'));
    const token=body.text.match(/\[\[PERSON_\d+\]\]/)?.[0];
    return new Response(JSON.stringify({reply:`Ответ ${token}`,source:'deepseek'}));
  };
  const api=createHostedApi(local,transport);
  const response=await api('/api/chat',{method:'POST',body:JSON.stringify({consent:true,message:'Я Тестов Иван, candidate@example.test',profile:{name:'Тестов Иван'},mode:'start'})});
  assert.equal(response.status,200);assert.equal(calls.length,1);
  const answer=await response.json();assert.match(answer.reply,/Тестов Иван/);assert.equal(answer.source,'deepseek');
});

test('private worker checks origin, verifies and encrypts API key, then isolates settings by owner',async()=>{
  const {saved,env}=memoryEnv();
  const actualFetch=globalThis.fetch; const key='sk-fake-private-key-000000000000'; let calls=0;
  globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.headers.Authorization,`Bearer ${key}`);calls++;return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'Тестовый ответ'}]}]}));};
  try{
    assert.equal((await worker.fetch(request('/api/online/status','GET',''),env)).status,401);
    assert.equal((await worker.fetch(request('/api/online/settings','POST','owner',{key,model:'gpt-6-luna'},'https://other.example'),env)).status,403);
    const result=await worker.fetch(request('/api/online/settings','POST','owner',{key,model:'gpt-6-luna'}),env);
    assert.equal(result.status,200);assert.ok(!(await result.text()).includes(key));assert.ok(!JSON.stringify(saved.get('owner')).includes(key));
    const other=await worker.fetch(request('/api/online/status','GET','other'),env);assert.equal((await other.json()).configured,false);
    const reply=await worker.fetch(request('/api/online/chat','POST','owner',{consent:true,text:'Вымышленный проект'}),env);assert.equal(reply.status,200);assert.equal((await reply.json()).reply,'Тестовый ответ');
    assert.equal(calls,2);
    assert.equal((await worker.fetch(request('/api/online/chat','POST','owner',{consent:true,text:'test@example.com'}),env)).status,400);
    assert.equal((await worker.fetch(request('/api/online/settings','DELETE','owner'),env)).status,200);assert.ok(!saved.has('owner'));
  }finally{globalThis.fetch=actualFetch;}
});

test('all provider protocols use their own authentication and preserve the previous setting on rejection',async()=>{
  const {saved,env}=memoryEnv();
  const key='test-credential-abcdef123456';
  const cases=[
    ['deepseek','deepseek-flash','', 'https://api.deepseek.com/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['anthropic','claude-sonnet-4-6','', 'https://api.anthropic.com/v1/messages','x-api-key',key,'anthropic'],
    ['gemini','gemini-3.8-flash','', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent','x-goog-api-key',key,'gemini'],
    ['openrouter','anthropic/claude-sonnet-4.6','', 'https://openrouter.ai/api/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['groq','openai/gpt-oss-20b','', 'https://api.groq.com/openai/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['mistral','mistral-small-latest','', 'https://api.mistral.ai/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['grok','grok-model','', 'https://api.x.ai/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['yandex','gpt://folder123/yandexgpt-5.1','', 'https://ai.api.cloud.yandex.net/v1/chat/completions','Authorization',`Api-Key ${key}`,'chat'],
    ['qwen','qwen-plus','https://api.example.com/compatible-mode/v1','https://api.example.com/compatible-mode/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['custom-chat','vendor/model-v1','https://api.example.com/v1','https://api.example.com/v1/chat/completions','Authorization',`Bearer ${key}`,'chat'],
    ['custom-responses','vendor/model-v1','https://api.example.com/v1/responses','https://api.example.com/v1/responses','Authorization',`Bearer ${key}`,'responses'],
    ['custom-anthropic','vendor/model-v1','https://api.example.com/v1','https://api.example.com/v1/messages','x-api-key',key,'anthropic'],
  ];
  const actualFetch=globalThis.fetch;let current;let rejected=false;let calls=0;
  globalThis.fetch=async(url,options)=>{
    calls++;
    assert.equal(url,current[3]);assert.equal(options.headers[current[4]],current[5]);assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);const protocol=current[6];
    if(current[0]==='yandex')assert.equal(options.headers['OpenAI-Project'],'folder123');
    if(rejected)return new Response('{}',{status:401});
    let response;
    if(protocol==='chat'){assert.equal(body.model,current[1]);assert.equal(body.messages[0].role,'system');response={choices:[{message:{content:'Ответ'}}]};}
    if(protocol==='anthropic'){assert.equal(body.model,current[1]);assert.ok(body.system);response={content:[{type:'text',text:'Ответ'}]};}
    if(protocol==='gemini'){assert.ok(body.systemInstruction.parts[0].text);response={candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Ответ'}]}}]};}
    if(protocol==='responses'){assert.equal(body.store,false);response={output:[{content:[{type:'output_text',text:'Ответ'}]}]};}
    return new Response(JSON.stringify(response));
  };
  try{
    for(current of cases){
      const [provider,model,endpoint]=current;
      const response=await worker.fetch(request('/api/online/settings','POST','owner',{provider,model,endpoint,key}),env);
      assert.equal(response.status,200,provider);assert.ok(!(await response.text()).includes(key));
      const chat=await worker.fetch(request('/api/online/chat','POST','owner',{consent:true,text:'Вымышленный проект'}),env);
      assert.equal(chat.status,200,provider);assert.deepEqual(await chat.json(),{reply:'Ответ',source:provider});
    }
    const prior=saved.get('owner');
    rejected=true;current=cases[0];
    assert.equal((await worker.fetch(request('/api/online/settings','POST','owner',{provider:'deepseek',model:'deepseek-flash',key}),env)).status,502);
    assert.equal(saved.get('owner'),prior);
    const before=calls;
    for(const endpoint of ['http://api.example.com/v1','https://127.0.0.1/v1','https://foo.internal/v1','https://api.example.com/v1?key=secret']){
      assert.equal((await worker.fetch(request('/api/online/settings','POST','owner',{provider:'custom-chat',model:'model',endpoint,key}),env)).status,400);
    }
    assert.equal(calls,before);
  }finally{globalThis.fetch=actualFetch;}
});

test('previously encrypted OpenAI credentials remain usable after the schema migration',async()=>{
  const {saved,env}=memoryEnv();const key='sk-existing-test-key-1234567';
  const raw=Uint8Array.from(atob(env.RESUMETRIC_ENCRYPTION_KEY),c=>c.charCodeAt(0));const cryptoKey=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
  const iv=new Uint8Array(12);const encoder=new TextEncoder();
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('owner')},cryptoKey,encoder.encode(key));
  const row={provider:'openai',endpoint:'',model:'gpt-6-luna',credential_version:1,iv:btoa(String.fromCharCode(...iv)),cipher:btoa(String.fromCharCode(...new Uint8Array(cipher)))};
  saved.set('owner',row);
  const actualFetch=globalThis.fetch;let calls=0;
  globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.headers.Authorization,`Bearer ${key}`);return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'Ответ'}]}]}));};
  try{
    assert.equal((await worker.fetch(request('/api/online/chat','POST','owner',{consent:true,text:'Вымышленный проект'}),env)).status,200);
    row.provider='deepseek';assert.equal((await worker.fetch(request('/api/online/chat','POST','owner',{consent:true,text:'Вымышленный проект'}),env)).status,502);assert.equal(calls,1);
  }finally{globalThis.fetch=actualFetch;}
});
