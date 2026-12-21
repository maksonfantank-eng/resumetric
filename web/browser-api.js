import { config } from '../config.js';
import { buildResume } from '../lib/profile.js';
import { nextInterviewQuestion } from '../public/interview.js';
import { createDocument, extractText } from '../lib/document-core.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (message, status = 400) => json({error:message}, status);
const paymentKey = 'resumetric-pages-payments-v1';

// Every operation is handled in the visitor's browser. No profile, file or answer is uploaded.
export function createBrowserApi({ storage, docx, zip, pdf }) {
  const paid = () => {
    try { return JSON.parse(storage.getItem(paymentKey) || '{}'); } catch { return {}; }
  };
  function quote(rawPromo) {
    const promo = String(rawPromo || '').trim().toUpperCase();
    if (promo && promo !== config.promo) throw Error('Промокод не найден.');
    const discount = promo ? config.discountPercent : 0;
    return { promo, discount, amount: Math.round(config.price * (100 - discount) / 100) };
  }
  return async function apiFetch(url, options = {}) {
    try {
      if (url === '/api/config') return json({ price:config.price, freeMessages:config.freeMessages, publicDemo:true, assistant:{mode:'local'} });
      if (options.method !== 'POST') return fail('Не найдено', 404);
      const data = JSON.parse(options.body || '{}');
      if (url === '/api/payment/quote') return json(quote(data.promo));
      if (url === '/api/payment/status') return json({paid:Object.hasOwn(paid(), data.userId)});
      if (url === '/api/payment') {
        if (!/^[0-9a-f-]{36}$/i.test(data.userId || '')) return fail('Проверьте профиль пользователя.');
        const payments = paid();
        if (Object.hasOwn(payments, data.userId)) return json({...payments[data.userId], alreadyPaid:true});
        const {promo, amount}=quote(data.promo);
        const result={id:Object.keys(payments).length+1, amount, commission:promo?Math.round(config.price*config.partnerPercent/100):0};
        payments[data.userId]=result;
        storage.setItem(paymentKey, JSON.stringify(payments));
        return json({...result,alreadyPaid:false});
      }
      if (!data.consent) return fail('Сначала подтвердите условия демо.');
      if (url === '/api/demo-user') return json({ok:true});
      if (url === '/api/chat') {
        if (typeof data.message !== 'string' || !data.message.trim()) return fail('Введите сообщение.');
        return json({reply:nextInterviewQuestion({mode:data.mode,history:data.history,message:data.message}),source:'local'});
      }
      if (url === '/api/extract') {
        const bytes=Uint8Array.from(atob(String(data.content || '')), c=>c.charCodeAt(0));
        return json({text:await extractText(data.name,bytes,{zip,pdf})});
      }
      if (url === '/api/resume') return json(buildResume(data.profile,data.mode));
      if (url === '/api/resume.docx') {
        const document=createDocument(buildResume(data.profile,data.mode),docx);
        const blob=await docx.Packer.toBlob(document);
        return new Response(blob,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}});
      }
      return fail('Не найдено',404);
    } catch (error) { return fail(error.message || 'Не удалось обработать запрос.'); }
  };
}
