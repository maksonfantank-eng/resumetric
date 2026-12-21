import { openStore } from './lib/store.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.loadEnvFile) { try { process.loadEnvFile(); } catch {} }
const root=path.dirname(fileURLToPath(import.meta.url)); const store=openStore(root);
export function statsMessage(data, command='/summary') { const total=data.payments.reduce((n,p)=>n+p.amount,0); if(command==='/payments')return `Демо-оплат: ${data.payments.length}\nСумма: ${total} ₽`;if(command==='/partners')return `Партнёров: ${data.partners.length}\nПромокодов: ${data.promos.length}`;return `Resumetric · демо\nПользователей: ${data.users.length}\nОплат: ${data.payments.length}\nСумма: ${total} ₽\nНачислено партнёрам: ${data.payments.reduce((n,p)=>n+p.commission,0)} ₽`; }
const token=process.env.TELEGRAM_BOT_TOKEN, allowed=process.env.TELEGRAM_ALLOWED_CHAT_ID;
if (process.argv[2] || !token || !allowed) { console.log(statsMessage(store.list(),process.argv[2])); store.close(); }
else {
  let offset=0; const api=`https://api.telegram.org/bot${token}/`;
  async function poll(){try{const response=await fetch(`${api}getUpdates?timeout=25&offset=${offset}`);const result=await response.json();for(const update of result.result||[]){offset=update.update_id+1;const chat=update.message?.chat?.id, command=update.message?.text?.split(' ')[0];if(String(chat)!==String(allowed)||!['/summary','/payments','/partners','/start'].includes(command))continue;await fetch(`${api}sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:statsMessage(store.list(),command)})});}}catch{console.error('Не удалось получить обновления Telegram.');}setTimeout(poll,1000);}
  console.log('Telegram-бот запущен для разрешённого чата.');poll();
}
