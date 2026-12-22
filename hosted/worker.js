import { instructions, hasObviousIdentifiers } from '../lib/openai.js';

const frontend = 'https://maksonfantank-eng.github.io/resumetric/';
const models = ['gpt-6-luna','gpt-6.1-terra','gpt-6.3-astra','gpt-4.1-mini'];
const json = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const error = (message,status=400) => json({error:message},status);
const bytes = value => Uint8Array.from(atob(value),char=>char.charCodeAt(0));
const base64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function encryptionKey(env) {
  return crypto.subtle.importKey('raw',bytes(env.RESUMETRIC_ENCRYPTION_KEY),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function seal(env,userId,key) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(userId)},await encryptionKey(env),encoder.encode(key));
  return {cipher:base64(cipher),iv:base64(iv)};
}
async function unseal(env,userId,row) {
  return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(row.iv),additionalData:encoder.encode(userId)},await encryptionKey(env),bytes(row.cipher)));
}
async function settings(env,userId) {
  return env.DB.prepare('SELECT cipher, iv, model FROM api_settings WHERE user_id = ?').bind(userId).first();
}
async function readJson(request,limit) {
  const reader=request.body?.getReader();
  if (!reader) throw Error('Запрос пуст.');
  let length=0; const chunks=[];
  try {
    while(true) {
      const {done,value}=await reader.read(); if(done)break;
      length+=value.byteLength; if(length>limit){await reader.cancel();throw Error('Слишком большой запрос.');}
      chunks.push(value);
    }
    const data=new Uint8Array(length); let offset=0;
    for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
    return JSON.parse(decoder.decode(data));
  } finally { reader.releaseLock(); }
}

async function openAI(key,model,input) {
  const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model,instructions,input,store:false,max_output_tokens:1000})});
  if (!response.ok) {
    const message=response.status===401||response.status===403?'OpenAI отклонил ключ или доступ к модели.':response.status===429?'OpenAI отклонил запрос из-за лимита или баланса API.':'OpenAI не смог обработать запрос.';
    throw Error(message);
  }
  const data=await response.json();
  const reply=(data.output||[]).flatMap(item=>item.content||[]).filter(item=>item.type==='output_text'&&typeof item.text==='string').map(item=>item.text).join('\n').trim();
  if(!reply)throw Error('OpenAI не вернул текст ответа.');
  return reply.slice(0,12000);
}

const adminHtml=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Resumetric — управление</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f2;color:#253b32;font:16px/1.5 system-ui,sans-serif}header{padding:18px 24px;border-bottom:1px solid #dfe6dc;background:white;display:flex;justify-content:space-between;align-items:center}header a{color:#254c39;text-decoration:none}strong{font-size:21px}main{max-width:760px;margin:50px auto;padding:0 20px}section{background:white;border:1px solid #dfe6dc;border-radius:20px;padding:32px}h1{font-size:30px;line-height:1.2;margin:0 0 15px}p{color:#53675d}label{display:block;font-weight:600;margin:22px 0 6px}input,select{font:inherit;width:100%;border:1px solid #cbd9ce;border-radius:10px;padding:12px;background:white;color:#253b32}.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}button{font:inherit;font-weight:600;padding:11px 18px;border:1px solid #315f48;border-radius:10px;background:#315f48;color:white;cursor:pointer}button.secondary{color:#315f48;background:white}button:disabled{opacity:.55;cursor:wait}#feedback{min-height:1.5em;color:#315f48;font-weight:600}small{display:block;color:#53675d;margin-top:9px}@media(max-width:500px){main{margin:24px auto}section{padding:22px}h1{font-size:25px}}
</style></head><body><header><a href="/"><strong>resumetric</strong></a><a href="/">Открыть сайт</a></header><main><section><h1>Подключение OpenAI API</h1><p id="status" role="status">Проверяем подключение…</p><form id="settings"><label for="key">API-ключ</label><input id="key" type="password" autocomplete="off" placeholder="sk-…" maxlength="512" required><small>Ключ сохраняется на сервере в зашифрованном виде и доступен только в вашем приватном аккаунте.</small><label for="model">Модель</label><select id="model"><option value="gpt-6-luna">GPT-6 Luna</option><option value="gpt-6.1-terra" selected>GPT-6.1 Terra</option><option value="gpt-6.3-astra">GPT-6.3 Astra</option><option value="gpt-4.1-mini">GPT-4.1 mini</option></select><div class="actions"><button id="save" type="submit">Проверить и подключить</button><button type="button" class="secondary" id="remove" hidden>Отключить API</button></div><p id="feedback" role="alert"></p></form><p>Используйте только вымышленные сведения. API-запросы оплачиваются по тарифам вашего OpenAI Platform аккаунта.</p></section></main><script src="/admin.js"></script></body></html>`;
const adminJs=`const $=id=>document.getElementById(id);async function refresh(){try{const r=await fetch('/api/online/status',{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();$('status').textContent=v.configured?'API подключён. Модель '+v.model:'API пока не подключён.';$('remove').hidden=!v.configured;if(v.configured)$('model').value=v.model;}catch{$('status').textContent='Не удалось загрузить настройки.';}}$('settings').onsubmit=async e=>{e.preventDefault();$('save').disabled=true;$('remove').disabled=true;$('feedback').textContent='Проверяем ключ коротким тестовым запросом…';try{const r=await fetch('/api/online/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:$('key').value,model:$('model').value})});const v=await r.json();if(!r.ok)throw Error(v.error||'Подключение не выполнено.');$('feedback').textContent='Подключение подтверждено.';await refresh();}catch(e){$('feedback').textContent=e.message;}finally{$('key').value='';$('save').disabled=false;$('remove').disabled=false;}};$('remove').onclick=async()=>{if(!confirm('Отключить API и удалить сохранённый ключ?'))return;$('remove').disabled=true;$('save').disabled=true;try{const r=await fetch('/api/online/settings',{method:'DELETE',headers:{'Content-Type':'application/json'}});if(!r.ok)throw Error('Не удалось отключить API.');$('feedback').textContent='API отключён.';await refresh();}catch(e){$('feedback').textContent=e.message;}finally{$('remove').disabled=false;$('save').disabled=false;}};refresh();`;

async function frontendAsset(path) {
  if (path === '/' || path === '/index.html') {
    const response=await fetch(frontend,{headers:{Accept:'text/html'}});
    if(!response.ok)return error('Интерфейс Resumetric временно недоступен.',502);
    const source=await response.text();
    const html=source.replace(/<div id="publicDemoNotice"[^>]*>[^<]*<\/div>/,'<div id="publicDemoNotice" class="hidden" role="status">Приватная онлайн-версия. Используйте вымышленные сведения. Документы и профиль остаются в браузере. <a href="/admin/">Настроить OpenAI API</a></div>')
      .replace('<div class="sidebar-bottom"></div>','<div class="sidebar-bottom"><a href="/admin/" class="admin-link">Админ</a></div>');
    return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if (!/^\/build-[a-f0-9]{12}\/[a-zA-Z0-9._/-]+$/.test(path) || path.includes('//') || path.split('/').includes('..')) return error('Не найдено.',404);
  if (/\/public\/api\.js$/.test(path)) return new Response("import { apiFetch as local } from '../web/pages-entry.js'; import { createHostedApi } from '../web/hosted-api.js'; export const apiFetch = createHostedApi(local);",{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});
  const upstream=await fetch(new URL(path.slice(1),frontend),{redirect:'error'});
  const headers=new Headers({'Content-Type':upstream.headers.get('Content-Type')||'application/octet-stream','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'});
  return new Response(upstream.body,{status:upstream.status,headers});
}

export default { async fetch(request,env) {
  const url = new URL(request.url);
  // The Sites gateway enforces owner-private access and injects this identity.
  const userId=request.headers.get('oai-authenticated-user-id');
  if(!userId) return error('Войдите в свой аккаунт ChatGPT для доступа.',401);
  try {
    if(request.method==='GET' && ['/admin','/admin/'].includes(url.pathname)) return new Response(adminHtml,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET' && url.pathname==='/admin.js') return new Response(adminJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET' && url.pathname==='/api/online/status') {const row=await settings(env,userId);return json({configured:!!row,model:row?.model||null});}
    if(url.pathname.startsWith('/api/online/')) {
      if(request.headers.get('Origin')!==url.origin || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return error('Недопустимый источник запроса.',403);
      if(request.method==='POST' && url.pathname==='/api/online/settings') {
        const {key,model}=await readJson(request,4096);
        if(typeof key!=='string' || key.length>512 || !/^sk-[A-Za-z0-9_-]{16,}$/.test(key.trim()) || !models.includes(model)) return error('Проверьте ключ и модель.');
        try {await openAI(key.trim(),model,'Вымышленный тест подключения. Ответьте одним коротким предложением.');}
        catch(e){return error(e.message.startsWith('OpenAI')?e.message:'Не удалось связаться с OpenAI.',502);}
        const {cipher,iv}=await seal(env,userId,key.trim());
        await env.DB.prepare('INSERT INTO api_settings (user_id,cipher,iv,model) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET cipher=excluded.cipher,iv=excluded.iv,model=excluded.model').bind(userId,cipher,iv,model).run();
        return json({configured:true,model});
      }
      if(request.method==='DELETE' && url.pathname==='/api/online/settings') {await env.DB.prepare('DELETE FROM api_settings WHERE user_id = ?').bind(userId).run();return json({configured:false});}
      if(request.method==='POST' && url.pathname==='/api/online/chat') {
        const {text,consent}=await readJson(request,160000);
        if(!consent || typeof text!=='string'||!text.trim()||text.length>100000||hasObviousIdentifiers(text)) return error('Используйте вымышленные обезличенные данные.');
        const row=await settings(env,userId); if(!row)return error('Подключите API в админке.',503);
        let reply; try{reply=await openAI(await unseal(env,userId,row),row.model,text);}
        catch(e){return error(e.message.startsWith('OpenAI')?e.message:'Не удалось связаться с OpenAI.',502);}
        return json({reply,source:'openai'});
      }
      return error('Не найдено.',404);
    }
    if(request.method==='GET') return await frontendAsset(url.pathname);
    return error('Не найдено.',404);
  } catch {return error('Не удалось обработать запрос.',502);}
}};
