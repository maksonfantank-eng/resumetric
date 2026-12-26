import { hasObviousIdentifiers, prepareOpenAIInput } from '../lib/openai.js';
import { restore } from '../lib/privacy.js';

export function privateServerOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname)
        && !url.port && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) {
      return url.origin;
    }
  } catch { /* Invalid setup link. */ }
  return '';
}

const json = (body, status = 200) => Response.json(body, { status });

export function createPrivateChatApi(localApi, server, transport = globalThis.fetch) {
  return async (url, options = {}) => {
    if (!server || url !== '/api/chat') return localApi(url, options);
    try {
      const data = JSON.parse(options.body || '{}');
      if (!data.consent || typeof data.message !== 'string' || !data.message.trim()) {
        return json({ error: 'Введите сообщение и подтвердите условия.' }, 400);
      }
      const { text, mapping } = prepareOpenAIInput(data);
      if (hasObviousIdentifiers(text) || Object.values(mapping).some(value => value.length >= 3 && text.toLocaleLowerCase('ru').includes(value.toLocaleLowerCase('ru')))) {
        return json({ error: 'Уберите потенциальные персональные данные из сообщения.' }, 400);
      }
      const response = await transport(server + '/api/private/chat', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, consent: true }),
        signal: AbortSignal.timeout(90000)
      });
      const payload = await response.json();
      if (!response.ok) return json({ error: payload.error || 'Личный сервер не смог ответить.' }, response.status);
      if (typeof payload.reply !== 'string' || !payload.reply.trim()) throw Error();
      return json({ reply: restore(payload.reply, mapping), source: 'chatgpt' });
    } catch {
      return json({ error: 'Нет связи с личным ChatGPT. Проверьте Tailscale, доступ браузера к локальной сети и работу компьютера.' }, 502);
    }
  };
}
