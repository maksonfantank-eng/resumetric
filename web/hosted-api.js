import { prepareOpenAIInput, hasObviousIdentifiers } from '../lib/openai.js';
import { restore } from '../lib/privacy.js';

const json = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
export function createHostedApi(localApi, transport=globalThis.fetch) {
  return async (url,options={}) => {
    if (url === '/api/config') {
      const local = await (await localApi(url,options)).json();
      try {
        const status = await transport('/api/online/status',{cache:'no-store'});
        if (status.ok) {const settings=await status.json();if(settings.configured)local.assistant.mode=settings.provider||'openai';}
      } catch { /* Local document tools remain available. */ }
      return json(local);
    }
    if (url !== '/api/chat') return localApi(url,options);
    try {
      const status = await transport('/api/online/status',{cache:'no-store'});
      if (!status.ok) return json({error:'Не удалось проверить подключение нейросети.'},503);
      if (!(await status.json()).configured) return localApi(url,options);
      const data=JSON.parse(options.body || '{}');
      if (!data.consent || typeof data.message!=='string' || !data.message.trim()) return json({error:'Введите сообщение и подтвердите условия.'},400);
      const {text,mapping}=prepareOpenAIInput(data);
      if (hasObviousIdentifiers(text) || Object.values(mapping).some(value=>value.length>=3 && text.toLocaleLowerCase('ru').includes(value.toLocaleLowerCase('ru')))) return json({error:'Уберите потенциальные персональные данные из сообщения.'},400);
      const response=await transport('/api/online/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,consent:true})});
      const payload=await response.json();
      if (!response.ok) return json({error:payload.error || 'Не удалось получить ответ.'},response.status);
      return json({reply:restore(payload.reply,mapping),source:payload.source||'openai'});
    } catch { return json({error:'Не удалось связаться с сервером нейросети.'},502); }
  };
}
