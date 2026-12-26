import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createPrivateChatServer } from '../scripts/private-chat.mjs';
import { createPrivateChatApi, privateServerOrigin } from '../web/private-chat.js';

const pagesOrigin = 'https://maksonfantank-eng.github.io';
const tailnet = 'https://pc.personal.ts.net';
const owner = 'owner@example.test';

test('personal chat sends prepared text and keeps its substitution table in the browser', async () => {
  assert.equal(privateServerOrigin(tailnet + '/'), tailnet);
  for (const invalid of ['http://pc.personal.ts.net', tailnet + ':9000', tailnet + '/other', tailnet + '.example.test']) {
    assert.equal(privateServerOrigin(invalid), '');
  }
  const api = createPrivateChatApi(() => assert.fail('Unexpected offline mode'), tailnet, async (url, options) => {
    assert.equal(url, tailnet + '/api/private/chat');
    const body = JSON.parse(options.body);
    assert.deepEqual(Object.keys(body), ['text', 'consent']);
    assert.doesNotMatch(body.text, /Виктор/u);
    const placeholder = body.text.match(/\[\[[^\]]+\]\]/u)[0];
    return Response.json({ reply: `Проверка: ${placeholder}` });
  });
  const response = await api('/api/chat', {
    body: JSON.stringify({ consent: true, profile: { name: 'Виктор' }, message: 'Я Виктор, умею работать с отчётами.' })
  });
  assert.deepEqual(await response.json(), { reply: 'Проверка: Виктор', source: 'chatgpt' });
});

test('private server checks owner and browser origin before calling ChatGPT', async t => {
  const calls = [];
  const server = createPrivateChatServer({ owner, reply: async text => { calls.push(text); return 'Ответ'; } });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (headers, text = 'Настроил тестовый отчёт', method = 'POST', path = '/api/private/chat') => fetch(base + path, {
    method,
    headers: { Origin: pagesOrigin, 'Content-Type': 'application/json', ...headers },
    body: method === 'POST' ? JSON.stringify({ text, consent: true }) : undefined
  });
  assert.equal((await request({})).status, 403);
  assert.equal((await request({ 'Tailscale-User-Login': 'guest@example.test' })).status, 403);
  const ownerHeaders = { 'Tailscale-User-Login': owner };
  const wrongOrigin = await request({ ...ownerHeaders, Origin: 'https://example.test' });
  assert.equal(wrongOrigin.status, 403);
  assert.equal(wrongOrigin.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal((await request(ownerHeaders, 'sample@example.test')).status, 400);
  assert.equal((await request(ownerHeaders, '', 'GET', '/admin')).status, 404);
  const preflight = await request(ownerHeaders, '', 'OPTIONS');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), pagesOrigin);
  assert.deepEqual(calls, []);
  const response = await request(ownerHeaders);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: 'Ответ' });
  assert.deepEqual(calls, ['Настроил тестовый отчёт']);
});
