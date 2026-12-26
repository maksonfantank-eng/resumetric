import { instructions, hasObviousIdentifiers } from '../lib/openai.js';

const frontend = 'https://maksonfantank-eng.github.io/resumetric/';
const providers = {
  openai:{label:'OpenAI',protocol:'responses',url:'https://api.openai.com/v1/responses',models:['gpt-6.1-terra','gpt-6-luna','gpt-6.3-astra','gpt-4.1-mini']},
  deepseek:{label:'DeepSeek',protocol:'chat',url:'https://api.deepseek.com/chat/completions',models:['deepseek-flash','deepseek-v4-pro']},
  anthropic:{label:'Anthropic / Claude',protocol:'anthropic',url:'https://api.anthropic.com/v1/messages',models:['claude-sonnet-4-6','claude-haiku-4-5']},
  gemini:{label:'Google Gemini',protocol:'gemini',url:'https://generativelanguage.googleapis.com/v1beta/models/',models:['gemini-3.8-flash','gemini-2.5-flash']},
  openrouter:{label:'OpenRouter',protocol:'chat',url:'https://openrouter.ai/api/v1/chat/completions',models:['openrouter/auto','openrouter/free']},
  groq:{label:'Groq',protocol:'chat',url:'https://api.groq.com/openai/v1/chat/completions',models:['openai/gpt-oss-20b','openai/gpt-oss-120b']},
  mistral:{label:'Mistral',protocol:'chat',url:'https://api.mistral.ai/v1/chat/completions',models:['mistral-small-latest','mistral-large-latest']},
  grok:{label:'xAI / Grok',protocol:'chat',url:'https://api.x.ai/v1/chat/completions',models:[]},
  yandex:{label:'Yandex AI Studio',protocol:'chat',url:'https://ai.api.cloud.yandex.net/v1/chat/completions',models:[],modelHint:'gpt://идентификатор-каталога/yandexgpt-5.1'},
  qwen:{label:'Qwen / Alibaba Cloud',protocol:'chat',models:['qwen-plus'],endpointHint:'https://ваш-workspace.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'},
  'custom-chat':{label:'Другой API (Chat Completions)',protocol:'chat',models:[]},
  'custom-responses':{label:'Другой API (Responses)',protocol:'responses',models:[]},
  'custom-anthropic':{label:'Другой API (Anthropic Messages)',protocol:'anthropic',models:[]}
};
const json = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const error = (message,status=400) => json({error:message},status);
const bytes = value => Uint8Array.from(atob(value),char=>char.charCodeAt(0));
const base64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function encryptionKey(env) {
  return crypto.subtle.importKey('raw',bytes(env.RESUMETRIC_ENCRYPTION_KEY),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
function associatedData(userId,configuration) {
  return encoder.encode(JSON.stringify([userId,configuration.provider,configuration.endpoint,configuration.model]));
}
async function seal(env,userId,key,configuration) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:associatedData(userId,configuration)},await encryptionKey(env),encoder.encode(key));
  return {cipher:base64(cipher),iv:base64(iv)};
}
async function unseal(env,userId,row) {
  // Previously saved OpenAI credentials used the owner ID as AAD. They may
  // only be sent to the original, fixed OpenAI endpoint.
  if(row.credential_version===1 && (row.provider!=='openai'||row.endpoint!=='')) throw Error('Invalid legacy provider');
  const aad=row.credential_version===1?encoder.encode(userId):associatedData(userId,row);
  return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(row.iv),additionalData:aad},await encryptionKey(env),bytes(row.cipher)));
}
async function settings(env,userId) {
  return env.DB.prepare('SELECT cipher, iv, model, provider, endpoint, credential_version FROM api_settings WHERE user_id = ?').bind(userId).first();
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

function customEndpoint(value,protocol) {
  const url=new URL(value);
  const host=url.hostname.toLowerCase();
  // Cloud-hosted APIs must be public HTTPS endpoints; reject literal IPs,
  // nonstandard ports, loopback and local/internal names, and URL credentials.
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(host)||/(?:^|\.)(?:localhost|local|internal|lan|home|onion|invalid|test)$/.test(host)) throw Error('Некорректный адрес API. Укажите публичный HTTPS-адрес.');
  const suffix=protocol==='chat'?'/chat/completions':protocol==='responses'?'/responses':'/messages';
  const root=url.pathname.replace(/\/+$/,'');
  url.pathname=root.endsWith(suffix)?root:root+suffix;
  return url.href;
}
function configuration(provider='openai',model,endpoint='') {
  if(typeof provider!=='string'||!Object.hasOwn(providers,provider)||typeof model!=='string'||!/^[-A-Za-z0-9._:/@+~]{1,200}$/.test(model.trim()))throw Error('Выберите провайдера и укажите точное название модели.');
  const preset=providers[provider];
  const normalizedModel=preset.protocol==='gemini'?model.trim().replace(/^models\//,''):model.trim();
  if(preset.protocol==='gemini'&&!/^[A-Za-z0-9._-]+$/.test(normalizedModel))throw Error('Проверьте название модели Gemini.');
  if(provider==='yandex'&&!/^gpt:\/\/[A-Za-z0-9_-]+\/[A-Za-z0-9._/-]+$/.test(normalizedModel))throw Error('В Yandex AI Studio укажите полный URI модели gpt://идентификатор-каталога/модель.');
  if(!preset.url&&(typeof endpoint!=='string'||endpoint.length>2000))throw Error('Укажите HTTPS-адрес API.');
  let endpointValue='';
  if(!preset.url){try{endpointValue=customEndpoint(endpoint,preset.protocol);}catch{throw Error('Проверьте публичный HTTPS-адрес API.');}}
  return {provider,model:normalizedModel,endpoint:endpointValue};
}
async function callProvider(key,config,input) {
  const preset=providers[config.provider];
  const endpoint=preset.url||config.endpoint;
  const model=config.model;
  const headers={'Content-Type':'application/json'};
  let url=endpoint, body;
  if(preset.protocol==='responses') {
    headers.Authorization=`Bearer ${key}`;
    body={model,instructions,input,store:false,max_output_tokens:1000};
  } else if(preset.protocol==='anthropic') {
    headers['x-api-key']=key;headers['anthropic-version']='2023-06-01';
    body={model,system:instructions,messages:[{role:'user',content:input}],max_tokens:1000};
  } else if(preset.protocol==='gemini') {
    headers['x-goog-api-key']=key;
    url=endpoint+encodeURIComponent(model)+':generateContent';
    body={systemInstruction:{parts:[{text:instructions}]},contents:[{role:'user',parts:[{text:input}]}],generationConfig:{maxOutputTokens:1000}};
  } else {
    headers.Authorization=config.provider==='yandex'?`Api-Key ${key}`:`Bearer ${key}`;
    if(config.provider==='yandex')headers['OpenAI-Project']=model.split('/')[2];
    body={model,messages:[{role:'system',content:instructions},{role:'user',content:input}],max_tokens:1000,stream:false};
  }
  let response;
  try {response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),headers,body:JSON.stringify(body)});}
  catch {throw Error('Не удалось связаться с '+preset.label+'.');}
  if (!response.ok) {
    const message=response.status===401||response.status===403?'Провайдер отклонил ключ или доступ к модели.':response.status===429?'Провайдер отклонил запрос из-за лимита или баланса API.':response.status===400||response.status===404?'Провайдер отклонил запрос. Проверьте модель и адрес API.':'Провайдер не смог обработать запрос.';
    throw Error(message);
  }
  let data;try{data=await response.json();}catch{throw Error('Провайдер вернул неподдерживаемый ответ.');}
  let parts;
  if(preset.protocol==='responses') parts=(data.output||[]).flatMap(item=>item.content||[]).filter(item=>item.type==='output_text').map(item=>item.text);
  else if(preset.protocol==='anthropic') parts=(data.content||[]).filter(item=>item.type==='text').map(item=>item.text);
  else if(preset.protocol==='gemini') parts=(data.candidates?.[0]?.content?.parts||[]).filter(item=>!item.thought).map(item=>item.text);
  else {const content=data.choices?.[0]?.message?.content;parts=typeof content==='string'?[content]:Array.isArray(content)?content.map(item=>item.text):[];}
  const reply=parts.filter(value=>typeof value==='string').join('\n').trim();
  if(!reply)throw Error('Провайдер не вернул текст ответа.');
  if(reply.includes(key))throw Error('Провайдер вернул неподходящий ответ.');
  return reply.slice(0,12000);
}

const adminHtml=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Resumetric — управление</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f2;color:#253b32;font:16px/1.5 system-ui,sans-serif}header{padding:18px 24px;border-bottom:1px solid #dfe6dc;background:white;display:flex;justify-content:space-between;align-items:center}header a{color:#254c39;text-decoration:none}strong{font-size:21px}main{max-width:760px;margin:50px auto;padding:0 20px}section{background:white;border:1px solid #dfe6dc;border-radius:20px;padding:32px}h1{font-size:30px;line-height:1.2;margin:0 0 15px}p{color:#53675d}label{display:block;font-weight:600;margin:22px 0 6px}input,select{font:inherit;width:100%;border:1px solid #cbd9ce;border-radius:10px;padding:12px;background:white;color:#253b32}.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}button{font:inherit;font-weight:600;padding:11px 18px;border:1px solid #315f48;border-radius:10px;background:#315f48;color:white;cursor:pointer}button.secondary{color:#315f48;background:white}button:disabled{opacity:.55;cursor:wait}#feedback{min-height:1.5em;color:#315f48;font-weight:600}small{display:block;color:#53675d;margin-top:9px}@media(max-width:500px){main{margin:24px auto}section{padding:22px}h1{font-size:25px}}
</style></head><body><header><a href="/"><strong>resumetric</strong></a><a href="/">Открыть сайт</a></header><main><section><h1>Подключение нейросети</h1><p id="status" role="status">Проверяем подключение…</p><form id="settings"><label for="provider">Провайдер</label><select id="provider">${Object.entries(providers).map(([id,preset])=>`<option value="${id}">${preset.label}</option>`).join('')}</select><div id="endpoint-field" hidden><label for="endpoint">Адрес API (Base URL)</label><input id="endpoint" type="url" maxlength="2000" placeholder="https://api.example.com/v1"><small>Укажите публичный HTTPS-адрес из документации провайдера.</small></div><label for="key">API-ключ</label><input id="key" type="password" autocomplete="off" placeholder="Введите ключ выбранного провайдера" maxlength="1024" required><small>Ключ сохраняется на сервере в зашифрованном виде и используется для запросов к выбранному провайдеру.</small><label for="model">Модель</label><input id="model" list="model-options" required maxlength="200" placeholder="Идентификатор модели"><datalist id="model-options"></datalist><small>Можно выбрать предложенную модель или ввести её название из документации API.</small><div class="actions"><button id="save" type="submit">Проверить и подключить</button><button type="button" class="secondary" id="remove" hidden>Отключить API</button></div><p id="feedback" role="alert"></p></form><p>Используйте только вымышленные сведения. API-запросы оплачиваются по тарифам выбранного провайдера.</p></section></main><script src="/admin.js?v=2"></script></body></html>`;
const adminJs=`
const $=id=>document.getElementById(id);
const providers=${JSON.stringify(providers)};
function renderProvider(reset=true){const preset=providers[$('provider').value];const custom=!preset.url;$('endpoint-field').hidden=!custom;$('endpoint').required=custom;$('endpoint').placeholder=preset.endpointHint||'https://api.example.com/v1';$('model').placeholder=preset.modelHint||'Идентификатор модели';const options=$('model-options');options.replaceChildren(...preset.models.map(value=>{const el=document.createElement('option');el.value=value;return el;}));if(reset){$('model').value=preset.models[0]||'';$('endpoint').value='';$('key').value='';}}
$('provider').onchange=()=>renderProvider();renderProvider();
async function refresh(){try{const r=await fetch('/api/online/status',{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();$('status').textContent=v.configured?'Подключён: '+providers[v.provider].label+' · '+v.model:'API пока не подключён.';$('remove').hidden=!v.configured;if(v.configured){$('provider').value=v.provider;renderProvider(false);$('model').value=v.model;$('endpoint').value=v.endpoint||'';}}catch{$('status').textContent='Не удалось загрузить настройки.';}}
$('settings').onsubmit=async e=>{e.preventDefault();$('save').disabled=true;$('remove').disabled=true;$('feedback').textContent='Проверяем ключ коротким тестовым запросом…';try{const r=await fetch('/api/online/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:$('provider').value,key:$('key').value,model:$('model').value,endpoint:$('endpoint').value})});const v=await r.json();if(!r.ok)throw Error(v.error||'Подключение не выполнено.');$('feedback').textContent='Подключение подтверждено.';await refresh();}catch(e){$('feedback').textContent=e.message;}finally{$('key').value='';$('save').disabled=false;$('remove').disabled=false;}};
$('remove').onclick=async()=>{if(!confirm('Отключить API и удалить сохранённый ключ?'))return;$('remove').disabled=true;$('save').disabled=true;try{const r=await fetch('/api/online/settings',{method:'DELETE',headers:{'Content-Type':'application/json'}});if(!r.ok)throw Error('Не удалось отключить API.');$('feedback').textContent='API отключён.';await refresh();}catch(e){$('feedback').textContent=e.message;}finally{$('remove').disabled=false;$('save').disabled=false;}};refresh();`;

async function frontendAsset(path) {
  if (path === '/' || path === '/index.html') {
    const response=await fetch(frontend,{headers:{Accept:'text/html'}});
    if(!response.ok)return error('Интерфейс Resumetric временно недоступен.',502);
    const source=await response.text();
    const html=source.replace(/<div id="publicDemoNotice"[^>]*>[^<]*<\/div>/,'<div id="publicDemoNotice" class="hidden" role="status">Приватная онлайн-версия. Используйте вымышленные сведения. Документы и профиль остаются в браузере. <a href="/admin/">Настроить нейросеть</a></div>')
      .replace('<div class="sidebar-bottom"></div>','<div class="sidebar-bottom"><a href="/admin/" class="admin-link">Админ</a></div>');
    return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  const article = /^\/(?:rezyume-bez-opyta|dostizheniya-v-rezyume|rezyume-smena-professii)\/$/.test(path);
  if(article||path==='/favicon.svg') {
    const upstream=await fetch(new URL(path.slice(1),frontend),{redirect:'error'});
    return new Response(upstream.body,{status:upstream.status,headers:{
      'Content-Type':article?'text/html; charset=utf-8':'image/svg+xml',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
    }});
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
    if(request.method==='GET' && url.pathname==='/api/online/status') {const row=await settings(env,userId);return json({configured:!!row,model:row?.model||null,provider:row?.provider||'openai',endpoint:row?.endpoint||''});}
    if(url.pathname.startsWith('/api/online/')) {
      if(request.headers.get('Origin')!==url.origin || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return error('Недопустимый источник запроса.',403);
      if(request.method==='POST' && url.pathname==='/api/online/settings') {
        const {key,provider,model,endpoint}=await readJson(request,8192);
        if(typeof key!=='string' || key.length>1024 || !/^[\x21-\x7e]{8,1024}$/.test(key.trim()))return error('Введите действующий API-ключ выбранного провайдера.');
        let config;try{config=configuration(provider,model,endpoint);}catch(e){return error(e.message);}
        try {await callProvider(key.trim(),config,'Вымышленный тест подключения. Ответьте одним коротким предложением.');}
        catch(e){return error(e.message.startsWith('Провайдер')||e.message.startsWith('Не удалось связаться')?e.message:'Не удалось проверить подключение.',502);}
        const {cipher,iv}=await seal(env,userId,key.trim(),config);
        await env.DB.prepare('INSERT INTO api_settings (user_id,cipher,iv,model,provider,endpoint,credential_version) VALUES (?,?,?,?,?,?,2) ON CONFLICT(user_id) DO UPDATE SET cipher=excluded.cipher,iv=excluded.iv,model=excluded.model,provider=excluded.provider,endpoint=excluded.endpoint,credential_version=2').bind(userId,cipher,iv,config.model,config.provider,config.endpoint).run();
        return json({configured:true,...config});
      }
      if(request.method==='DELETE' && url.pathname==='/api/online/settings') {await env.DB.prepare('DELETE FROM api_settings WHERE user_id = ?').bind(userId).run();return json({configured:false});}
      if(request.method==='POST' && url.pathname==='/api/online/chat') {
        const {text,consent}=await readJson(request,160000);
        if(!consent || typeof text!=='string'||!text.trim()||text.length>100000||hasObviousIdentifiers(text)) return error('Используйте вымышленные обезличенные данные.');
        const row=await settings(env,userId); if(!row)return error('Подключите API в админке.',503);
        let reply; try{reply=await callProvider(await unseal(env,userId,row),configuration(row.provider,row.model,row.endpoint),text);}
        catch(e){return error(e.message.startsWith('Провайдер')||e.message.startsWith('Не удалось связаться')?e.message:'Не удалось получить ответ нейросети.',502);}
        return json({reply,source:row.provider});
      }
      return error('Не найдено.',404);
    }
    if(request.method==='GET') return await frontendAsset(url.pathname);
    return error('Не найдено.',404);
  } catch {return error('Не удалось обработать запрос.',502);}
}};
