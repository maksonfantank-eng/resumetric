import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('HTTP chat switches to OpenAI adapter without exposing the key', async () => {
  const fakeKey='sk-fake-local-test-000000000000';
  const child=spawn(process.execPath,['--import','./tests/helpers/mock-openai.mjs','server.js'],{cwd:process.cwd(),env:{...process.env,PORT:'0',HOST:'127.0.0.1',RESUMETRIC_MEMORY_DB:'1',RESUMETRIC_CHATGPT_DISABLED:'1',DEMO_ADMIN_PASSWORD:'admin',OPENAI_API_KEY:fakeKey,OPENAI_SYNTHETIC_ONLY:'true',OPENAI_MODEL:'test-model',TELEGRAM_BOT_TOKEN:'',TELEGRAM_ALLOWED_CHAT_ID:''},stdio:['ignore','pipe','pipe']});
  try {
    const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('server timeout')),10000);child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);reject(Error(`server exited ${code}`));});});
    const configResponse=await fetch(url+'/api/config');const configText=await configResponse.text();const config=JSON.parse(configText);assert.equal(config.assistant.mode,'openai');assert.ok(!configText.includes(fakeKey));
    const crossOriginConnect=await fetch(url+'/api/chatgpt/connect',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://example.test'},body:'{}'});assert.equal(crossOriginConnect.status,403);
    const anonymousStatus=await fetch(url+'/api/chatgpt/status');assert.equal(anonymousStatus.status,401);
    const anonymousConnect=await fetch(url+'/api/chatgpt/connect',{method:'POST',headers:{'Content-Type':'application/json','Origin':url},body:'{}'});assert.equal(anonymousConnect.status,401);
    const loginHeaders={'Content-Type':'application/json','Origin':url};
    const wrongLogin=await fetch(url+'/api/admin/login',{method:'POST',headers:loginHeaders,body:JSON.stringify({username:'wrong',password:'admin'})});assert.equal(wrongLogin.status,401);
    const login=await fetch(url+'/api/admin/login',{method:'POST',headers:loginHeaders,body:JSON.stringify({username:'admin',password:'admin'})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
    const dashboard=await fetch(url+'/api/admin/data',{headers:{cookie}});assert.equal(dashboard.status,200);
    const settingsUrl=url+'/api/admin/assistant';
    assert.equal((await fetch(settingsUrl)).status,401);
    const settings=await (await fetch(settingsUrl,{headers:{cookie}})).text();assert.ok(!settings.includes(fakeKey));assert.ok(JSON.parse(settings).apiConfigured);
    const switchProvider=data=>fetch(settingsUrl,{method:'POST',headers:{...loginHeaders,cookie},body:JSON.stringify(data)});
    assert.equal((await switchProvider({provider:'local'})).status,200);
    assert.equal((await (await fetch(url+'/api/config')).json()).assistant.mode,'local');
    const rejected=await switchProvider({provider:'openai',apiKey:'sk-rejected-local-test-000000000000'});assert.equal(rejected.status,502);
    assert.equal((await (await fetch(url+'/api/config')).json()).assistant.mode,'local');
    const newKey='sk-new-local-test-000000000000';
    const switched=await switchProvider({provider:'openai',apiKey:newKey,model:'test-model'});assert.equal(switched.status,200);
    const switchedText=await switched.text();assert.ok(!switchedText.includes(newKey));assert.equal(JSON.parse(switchedText).tested,true);
    assert.equal((await (await fetch(url+'/api/config')).json()).assistant.mode,'openai');
    const logout=await fetch(url+'/api/admin/logout',{method:'POST',headers:{...loginHeaders,cookie},body:'{}'});assert.equal(logout.status,200);
    const afterLogout=await fetch(url+'/api/admin/data',{headers:{cookie}});assert.equal(afterLogout.status,401);
    const foreign=await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://example.test'},body:JSON.stringify({consent:true,message:'Тест'})});assert.equal(foreign.status,403);
    const plain=await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({consent:true,message:'Тест'})});assert.equal(plain.status,415);
    const response=await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,message:'Тест: ivan@example.test, +7 999 111-22-33',mode:'start',careerProfile:{role:'Аналитик'}})});
    assert.equal(response.status,200);const payload=await response.json();assert.equal(payload.source,'openai');assert.match(payload.reply,/Тестовый ответ модели/);assert.notEqual(payload.reply,'Демо');
  } finally { child.kill(); }
});
