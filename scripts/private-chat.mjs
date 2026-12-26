import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replyWithChatGPTPlan } from '../lib/chatgpt-plan.js';
import { hasObviousIdentifiers, OpenAIError } from '../lib/openai.js';

const pagesOrigin = 'https://maksonfantank-eng.github.io';
const port = 3038;
const maxBytes = 512 * 1024;
const testEnv = { OPENAI_SYNTHETIC_ONLY: 'true' };

export function createPrivateChatServer({ owner, reply = text => replyWithChatGPTPlan(text, testEnv) }) {
  if (!owner || typeof owner !== 'string') throw Error('Укажите владельца закрытой сети.');
  let busy = false;
  return createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    if (req.url !== '/api/private/chat') return send(404, { error: 'Страница не найдена.' });
    if (req.headers.origin !== pagesOrigin) return send(403, { error: 'Откройте Resumetric по ссылке GitHub.' });
    res.setHeader('Access-Control-Allow-Origin', pagesOrigin);
    if (req.headers['tailscale-user-login'] !== owner) {
      return send(403, { error: 'Подключитесь к Tailscale под аккаунтом владельца.' });
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true'
      });
      return res.end();
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
      return send(415, { error: 'Ожидается запрос JSON.' });
    }
    if (Number(req.headers['content-length']) > maxBytes) return send(413, { error: 'Сообщение слишком большое.' });
    if (busy) return send(429, { error: 'Предыдущий ответ ещё готовится. Попробуйте чуть позже.' });
    busy = true;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBytes) return send(413, { error: 'Сообщение слишком большое.' });
        chunks.push(chunk);
      }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return send(400, { error: 'Некорректный запрос.' }); }
      if (data?.consent !== true || typeof data.text !== 'string' || !data.text.trim() || hasObviousIdentifiers(data.text)) {
        return send(400, { error: 'Отправьте только вымышленные сведения без контактов и ссылок.' });
      }
      return send(200, { reply: await reply(data.text) });
    } catch (error) {
      if (error instanceof OpenAIError) return send(error.status, { error: error.message });
      return send(502, { error: 'Личный ChatGPT не ответил. Проверьте подключение и лимиты.' });
    } finally { busy = false; }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const executable = process.env.RESUMETRIC_TAILSCALE_EXE || 'C:/Program Files/Tailscale/tailscale.exe';
    if (!isAbsolute(executable)) throw Error();
    const status = JSON.parse(execFileSync(executable, ['status', '--json'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
    const owner = status.User?.[status.Self?.UserID]?.LoginName;
    const hostname = status.Self?.DNSName?.replace(/\.$/, '');
    if (status.BackendState !== 'Running' || !owner || !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(hostname || '')) throw Error();
    createPrivateChatServer({ owner }).listen(port, '127.0.0.1', () => {
      const setup = new URLSearchParams({ 'private-server': 'https://' + hostname });
      console.log('Личный сервер запущен. Ссылка подключения после настройки Tailscale Serve:');
      console.log(pagesOrigin + '/resumetric/#' + setup);
    });
  } catch {
    console.error('Не удалось определить владельца и HTTPS-имя Tailscale. Проверьте вход, MagicDNS и доступ к службе.');
    process.exitCode = 1;
  }
}
