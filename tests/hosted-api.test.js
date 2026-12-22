import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostedApi } from '../web/hosted-api.js';
import worker from '../hosted/worker.js';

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
    return new Response(JSON.stringify({reply:`Ответ ${token}`}));
  };
  const api=createHostedApi(local,transport);
  const response=await api('/api/chat',{method:'POST',body:JSON.stringify({consent:true,message:'Я Тестов Иван, candidate@example.test',profile:{name:'Тестов Иван'},mode:'start'})});
  assert.equal(response.status,200);assert.equal(calls.length,1);
  assert.match((await response.json()).reply,/Тестов Иван/);
});

test('private worker checks origin, verifies and encrypts API key, then isolates settings by owner',async()=>{
  const saved=new Map();
  const env={RESUMETRIC_ENCRYPTION_KEY:btoa(String.fromCharCode(...new Uint8Array(32).fill(71))),DB:{prepare(sql){return {bind(...args){return {first:async()=>saved.get(args[0]),run:async()=>{if(sql.startsWith('INSERT'))saved.set(args[0],{cipher:args[1],iv:args[2],model:args[3]});else if(sql.startsWith('DELETE'))saved.delete(args[0]);}};}};}}};
  const base='https://private.example';
  const request=(path,method='GET',user='owner',body,origin=base)=>new Request(base+path,{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),...(method==='GET'?{}:{Origin:origin,'Content-Type':'application/json'})},...(body?{body:JSON.stringify(body)}:{})});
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
