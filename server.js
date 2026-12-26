import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mask, restore } from './lib/privacy.js';
import { respond } from './lib/assistant.js';
import { buildResume } from './lib/profile.js';
import { extractFile, createDocx } from './lib/files.js';
import { config } from './config.js';
import { openStore } from './lib/store.js';
import { moscowMonth } from './lib/time.js';
import { getOpenAIStatus, callOpenAI, OpenAIError } from './lib/openai.js';
import { planStatus, startPlanSignIn, disconnectPlan, callChatGPTPlan } from './lib/chatgpt-plan.js';
import { nextInterviewQuestion } from './public/interview.js';
import { pages, renderPage } from './lib/content-page.js';

const root = path.dirname(fileURLToPath(import.meta.url));
if (process.loadEnvFile) { try { process.loadEnvFile(); } catch {} }
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const store = openStore(root, { memory: process.env.RESUMETRIC_MEMORY_DB === '1' }); const adminPassword=process.env.DEMO_ADMIN_PASSWORD || 'admin'; const sessions=new Map(); let loginFailures=0, loginBlockedUntil=0;
const providers = ['auto','chatgpt','openai','local'];
let assistantProvider = providers.includes(process.env.RESUMETRIC_ASSISTANT_PROVIDER) ? process.env.RESUMETRIC_ASSISTANT_PROVIDER : 'auto';
let apiEnv = process.env;
let updatingAssistant = false;
async function activeAssistant() {
  if (assistantProvider !== 'auto') return assistantProvider;
  if (process.env.RESUMETRIC_CHATGPT_DISABLED !== '1' && (await planStatus()).connected) return 'chatgpt';
  return getOpenAIStatus(apiEnv).mode;
}
function assistantSettings() {
  return {provider:assistantProvider, apiConfigured:!!String(apiEnv.OPENAI_API_KEY || '').trim(), model:String(apiEnv.OPENAI_MODEL || 'gpt-4.1-mini')};
}
const send = (res, status, data, type = 'application/json; charset=utf-8') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(type.startsWith('application/json') ? JSON.stringify(data) : data); };
async function body(req, limit = 200000) { let chunks = ''; for await (const chunk of req) { chunks += chunk; if (chunks.length > limit) throw Error('Слишком большой запрос.'); } return JSON.parse(chunks || '{}'); }
function adminSession(req) { const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('admin_session='))?.slice(14);const expires=sessions.get(token);if(!expires||expires<Date.now()){sessions.delete(token);return false;}return true; }
function sameOrigin(req) { const origin=req.headers.origin;return !origin || origin===`http://${req.headers.host}` || origin===`https://${req.headers.host}`; }
function loopback(req) { return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || ''); }
function localBrowserRequest(req) { return loopback(req) && !!req.headers.origin && sameOrigin(req) && /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''); }
function csvCell(value) { let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'; }
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if(req.method==='GET' && url.pathname==='/api/config') { return send(res,200,{price:config.price,freeMessages:config.freeMessages,assistant:{mode:await activeAssistant()}}); }
    if(req.method==='GET' && url.pathname==='/api/chatgpt/status') {
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) return send(res,403,{error:'Доступно только на этом компьютере.'});
      if (!adminSession(req)) return send(res,401,{error:'Войдите в админку.'});
      return send(res,200,await planStatus());
    }
    if(req.method==='POST' && url.pathname==='/api/chatgpt/connect') {
      if (!localBrowserRequest(req)) return send(res,403,{error:'Откройте сайт на этом компьютере.'});
      if (!adminSession(req)) return send(res,401,{error:'Войдите в админку.'});
      if (process.env.OPENAI_SYNTHETIC_ONLY !== 'true') return send(res,503,{error:'Включите тестовый режим в .env.'});
      const data = await body(req); if (data.newProfile !== undefined && typeof data.newProfile !== 'boolean') return send(res,400,{error:'Некорректный выбор аккаунта.'});
      startPlanSignIn({newProfile:data.newProfile === true}); return send(res,202,{ok:true});
    }
    if(req.method==='POST' && url.pathname==='/api/chatgpt/disconnect') {
      if (!localBrowserRequest(req)) return send(res,403,{error:'Откройте сайт на этом компьютере.'});
      if (!adminSession(req)) return send(res,401,{error:'Войдите в админку.'});
      try { await disconnectPlan(); return send(res,200,{ok:true}); } catch { return send(res,502,{error:'Не удалось отключить ChatGPT.'}); }
    }
    if(req.method==='POST' && url.pathname==='/api/demo-user') { const data=await body(req); if(!data.consent || !/^[0-9a-f-]{36}$/i.test(data.id||'') || !String(data.name||'').trim())return send(res,400,{error:'Укажите имя и подтвердите условия демо.'});store.user(data.id,data.name);return send(res,200,{ok:true}); }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(res,415,{error:'Ожидается запрос в формате JSON.'});
      const data = await body(req);
      if (!data.consent || typeof data.message !== 'string' || !data.message.trim()) return send(res, 400, { error: 'Нужно согласие и сообщение.' });
      if (!sameOrigin(req)) return send(res, 403, { error:'Недопустимый источник запроса.' });
      const active = await activeAssistant();
      if (active === 'chatgpt') {
        if (process.env.RESUMETRIC_CHATGPT_DISABLED === '1') return send(res,503,{error:'ChatGPT отключён в настройках сервера.'});
        if (!localBrowserRequest(req)) return send(res,403,{error:'ChatGPT доступен только на этом компьютере.'});
        try { return send(res,200,{reply:await callChatGPTPlan(data),source:'chatgpt'}); }
        catch(error) { return send(res,error instanceof OpenAIError ? error.status : 502,{error:error instanceof OpenAIError ? error.message : 'Не удалось получить ответ от ChatGPT.'}); }
      }
      if (active === 'needs_setup') return send(res,503,{error:'OpenAI не включён: укажите OPENAI_SYNTHETIC_ONLY=true в .env и перезапустите сервер.'});
      if (active === 'openai') {
        if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return send(res,403,{error:'Тестовый OpenAI доступен только на этом компьютере.'});
        try { return send(res,200,{reply:await callOpenAI(data,apiEnv),source:'openai'}); }
        catch(error) { return send(res,error instanceof OpenAIError ? error.status : 502,{error:error instanceof OpenAIError ? error.message : 'Не удалось получить ответ от OpenAI.'}); }
      }
      const sanitized = mask(data.message, data.profile || {});
      const response = data.careerProfile ? nextInterviewQuestion({ message:sanitized.text, mode:data.mode, history:data.history }) : respond({ message: sanitized.text, mode: data.mode });
      return send(res, 200, { reply: restore(response, sanitized.mapping),source:'local' });
    }
    if (req.method === 'POST' && url.pathname === '/api/extract') {
      const data = await body(req, 7 * 1024 * 1024);
      if (!data.consent) return send(res, 400, { error: 'Сначала подтвердите условия демо.' });
      try { return send(res, 200, { text: await extractFile(data) }); }
      catch (error) { return send(res, 400, { error: error.message || 'Не удалось прочитать файл.' }); }
    }
    if (req.method === 'POST' && url.pathname === '/api/resume') {
      const data = await body(req);
      if (!data.consent) return send(res, 400, { error: 'Сначала подтвердите условия демо.' });
      return send(res, 200, buildResume(data.profile, data.mode));
    }
    if (req.method === 'POST' && url.pathname === '/api/resume.docx') {
      const data = await body(req);
      if (!data.consent) return send(res, 400, { error: 'Сначала подтвердите условия демо.' });
      const result = await createDocx(buildResume(data.profile, data.mode));
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': 'attachment; filename="resumetric-draft.docx"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return res.end(result);
    }
    if (req.method === 'POST' && ['/api/payment','/api/payment/quote','/api/payment/status'].includes(url.pathname)) {
      if (!localBrowserRequest(req)) return send(res,403,{error:'Откройте сайт на этом компьютере.'});
      const data=await body(req);
      if (url.pathname==='/api/payment/quote') { try { return send(res,200,store.quote(data.promo)); } catch(error) { return send(res,400,{error:error.message}); } }
      if (!/^[0-9a-f-]{36}$/i.test(data.userId||'')) return send(res,400,{error:'Проверьте профиль пользователя.'});
      if (url.pathname==='/api/payment/status') return send(res,200,{paid:store.paymentStatus(data.userId)});
      try{return send(res,200,{ok:true,...store.pay(data.userId,data.promo)});}catch(error){return send(res,400,{error:error.message});}
    }
    if(req.method==='POST' && url.pathname==='/api/admin/login') { if(!localBrowserRequest(req))return send(res,403,{error:'Недопустимый источник.'});if(Date.now()<loginBlockedUntil)return send(res,429,{error:'Слишком много попыток. Попробуйте позже.'});const data=await body(req);const a=Buffer.from(String(data.password||'')),b=Buffer.from(adminPassword);if(data.username!=='admin'||a.length!==b.length||!timingSafeEqual(a,b)){if(++loginFailures>=5){loginBlockedUntil=Date.now()+60000;loginFailures=0;}return send(res,401,{error:'Неверный логин или пароль.'});}loginFailures=0;const token=randomBytes(32).toString('hex');sessions.set(token,Date.now()+8*3600000);res.setHeader('Set-Cookie',`admin_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`);return send(res,200,{ok:true}); }
    if(url.pathname.startsWith('/api/admin/')) { if(!adminSession(req))return send(res,401,{error:'Войдите в админку.'});if(!sameOrigin(req))return send(res,403,{error:'Недопустимый источник.'});
      if(url.pathname==='/api/admin/assistant') {
        if (!loopback(req)) return send(res,403,{error:'Доступно только на этом компьютере.'});
        if (req.method==='GET') return send(res,200,{...assistantSettings(),active:await activeAssistant()});
        if (req.method==='POST') {
          if (!localBrowserRequest(req)) return send(res,403,{error:'Недопустимый источник.'});
          const data=await body(req,4096);
          if (updatingAssistant) return send(res,409,{error:'Дождитесь окончания проверки подключения.'});
          if (!providers.includes(data.provider)) return send(res,400,{error:'Выберите нейросеть.'});
          if (data.provider !== 'openai') { assistantProvider=data.provider; return send(res,200,{...assistantSettings(),active:await activeAssistant()}); }
          const key=typeof data.apiKey==='string'?data.apiKey.trim():'';
          const model=typeof data.model==='string'?data.model.trim():'';
          if (key && (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key) || key.length>512)) return send(res,400,{error:'Проверьте формат ключа OpenAI.'});
          if (model && !/^[A-Za-z0-9._:-]{1,100}$/.test(model)) return send(res,400,{error:'Проверьте название модели.'});
          const candidate={...apiEnv,OPENAI_API_KEY:key || apiEnv.OPENAI_API_KEY,OPENAI_MODEL:model || apiEnv.OPENAI_MODEL};
          updatingAssistant=true;
          try {
            await callOpenAI({mode:'start',message:'Вымышленный тест подключения. Задайте один вопрос об учебном проекте.'},candidate);
            apiEnv=candidate; assistantProvider='openai';
            return send(res,200,{...assistantSettings(),active:'openai',tested:true});
          } catch(error) { return send(res,error instanceof OpenAIError?error.status:502,{error:error instanceof OpenAIError?error.message:'Не удалось проверить OpenAI.'}); }
          finally { updatingAssistant=false; }
        }
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/logout'){if(!localBrowserRequest(req))return send(res,403,{error:'Недопустимый источник.'});const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('admin_session='))?.slice(14);sessions.delete(token);res.setHeader('Set-Cookie','admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(res,200,{ok:true});}
      if(req.method==='GET'&&url.pathname==='/api/admin/data')return send(res,200,store.list());
      if(req.method==='POST'&&url.pathname==='/api/admin/partner'){try{store.addPartner((await body(req)).name);return send(res,200,{ok:true});}catch(error){return send(res,400,{error:error.message});}}
      if(req.method==='POST'&&url.pathname==='/api/admin/promo'){try{const d=await body(req);store.addPromo(d.code,d.partnerId,d.discount);return send(res,200,{ok:true});}catch(error){return send(res,400,{error:'Не удалось добавить промокод: проверьте поля и уникальность кода.'});}}
      if(req.method==='POST'&&url.pathname==='/api/admin/payout'){store.markPaid((await body(req)).id);return send(res,200,{ok:true});}
      if(req.method==='GET'&&url.pathname==='/api/admin/export'){const month=url.searchParams.get('month')||'';if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return send(res,400,{error:'Укажите месяц в формате ГГГГ-ММ.'});const lines=[['Дата','Промокод','Партнёр','Сумма','Начисление','Статус выплаты'],...store.list().payments.filter(p=>moscowMonth(p.date)===month).map(p=>[p.date,p.promo,p.partner,p.amount,p.commission,p.payout_status])];res.setHeader('Content-Disposition','attachment; filename="payments.csv"');return send(res,200,'\ufeff'+lines.map(row=>row.map(csvCell).join(';')).join('\r\n'),'text/csv; charset=utf-8');}
    }
    const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/api.js': ['api.js', 'text/javascript; charset=utf-8'], '/interview.js': ['interview.js', 'text/javascript; charset=utf-8'], '/conversation.js': ['conversation.js', 'text/javascript; charset=utf-8'], '/answers.js': ['answers.js', 'text/javascript; charset=utf-8'], '/goals.js': ['goals.js', 'text/javascript; charset=utf-8'], '/entry.js': ['entry.js', 'text/javascript; charset=utf-8'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/admin':['admin.html','text/html; charset=utf-8'], '/admin.js':['admin.js','text/javascript; charset=utf-8'] };
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, (await readFile(path.join(root,'public','index.html'),'utf8')).replace('<!--seo-->','<meta name="robots" content="noindex">'), 'text/html; charset=utf-8');
    const article = pages.find(page => url.pathname === `/${page.slug}/`);
    if (req.method === 'GET' && article) return send(res, 200, renderPage(article, {style:'/style.css',home:'/',icon:'/favicon.svg'}), 'text/html; charset=utf-8');
    if (req.method === 'GET' && files[url.pathname]) { const [file, type] = files[url.pathname]; return send(res, 200, await readFile(path.join(root, 'public', file)), type); }
    return send(res, 404, { error: 'Не найдено' });
  } catch { return send(res, 400, { error: 'Не удалось обработать запрос.' }); }
});
server.listen(port, host, () => {
  console.log(`Resumetric: http://${host}:${server.address().port}`);
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ALLOWED_CHAT_ID) {
    const bot = spawn(process.execPath, [path.join(root,'bot.js')], { cwd:root, stdio:'inherit', windowsHide:true });
    bot.on('error', () => console.error('Не удалось запустить Telegram-бота.'));
    for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{bot.kill();server.close(()=>process.exit(0));});
  }
});
