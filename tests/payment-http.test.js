import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('test payment validates promo, records once and remains available to a local user', async () => {
  const child=spawn(process.execPath,['server.js'],{cwd:process.cwd(),env:{...process.env,PORT:'0',HOST:'127.0.0.1',RESUMETRIC_MEMORY_DB:'1',RESUMETRIC_CHATGPT_DISABLED:'1',DEMO_ADMIN_PASSWORD:'admin',OPENAI_API_KEY:'',TELEGRAM_BOT_TOKEN:'',TELEGRAM_ALLOWED_CHAT_ID:''},stdio:['ignore','pipe','pipe']});
  try {
    const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('server timeout')),10000);child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);reject(Error(`server exited ${code}`));});});
    const post=(route,data,origin=url)=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin},body:JSON.stringify(data)});
    const userId='00000000-0000-4000-8000-000000000001';
    assert.equal((await post('/api/demo-user',{id:userId,name:'Тест',consent:true})).status,200);
    const foreign=await post('/api/payment',{userId},'https://example.test');assert.equal(foreign.status,403);
    const before=await (await post('/api/payment/status',{userId})).json();assert.equal(before.paid,false);
    const invalid=await post('/api/payment/quote',{promo:'NOPE'});assert.equal(invalid.status,400);
    const quote=await (await post('/api/payment/quote',{promo:'start25'})).json();assert.equal(quote.amount,1500);assert.equal(quote.discount,25);
    const paid=await (await post('/api/payment',{userId,promo:'START25'})).json();assert.equal(paid.amount,1500);assert.equal(paid.commission,500);assert.equal(paid.alreadyPaid,false);
    const repeat=await (await post('/api/payment',{userId,promo:''})).json();assert.equal(repeat.id,paid.id);assert.equal(repeat.alreadyPaid,true);
    const after=await (await post('/api/payment/status',{userId})).json();assert.equal(after.paid,true);
    const login=await post('/api/admin/login',{username:'admin',password:'admin'});const cookie=login.headers.get('set-cookie').split(';')[0];
    const admin=await (await fetch(url+'/api/admin/data',{headers:{cookie}})).json();assert.equal(admin.payments.length,1);assert.equal(admin.payments[0].status,'demo');
  } finally {child.kill();}
});
