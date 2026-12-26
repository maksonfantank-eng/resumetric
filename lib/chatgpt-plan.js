import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { createChatGPT } from '../vendor/siwc/dist/index.js';
import { hasObviousIdentifiers, instructions, OpenAIError, prepareOpenAIInput } from './openai.js';
import { restore } from './privacy.js';

// DPAPI binds encrypted bytes to the current Windows user. No credentials are
// passed in arguments or logged; the helper receives them only via its stdin.
function dpapi(operation, value) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Windows required'));
  const command = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $data=[Convert]::FromBase64String([Console]::In.ReadLine()); $result=[System.Security.Cryptography.ProtectedData]::${operation}($data,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($result))`;
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command', command], { windowsHide:true, stdio:['pipe','pipe','ignore'] });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { output += chunk; });
    child.on('error', () => reject(new Error('DPAPI unavailable')));
    child.on('close', code => code === 0 && output ? resolve(Buffer.from(output, 'base64')) : reject(new Error('DPAPI failed')));
    child.stdin.on('error', () => {});
    child.stdin.end(Buffer.from(value).toString('base64') + '\n');
  });
}
export const windowsEncryption = {
  id:'windows-dpapi-user-v1',
  isAvailable: () => process.platform === 'win32',
  encrypt: text => dpapi('Protect', Buffer.from(text, 'utf8')),
  decrypt: async bytes => (await dpapi('Unprotect', bytes)).toString('utf8')
};

const client = createChatGPT({
  appName:'Resumetric', appId:'resumetric-local', redirectPort:0, sendHostId:true,
  storageDir:path.join(process.env.LOCALAPPDATA || homedir(), 'Resumetric', 'chatgpt'),
  credentialEncryption:windowsEncryption
});
let lastError = '';
let connecting = false;
export async function planStatus() {
  try {
    const session = await client.getSession();
    return { connected:session.status === 'connected' && session.sharing, connecting, error:lastError };
  } catch { return { connected:false, connecting:false, error:'Не удалось открыть защищённое хранилище Windows.' }; }
}
export function startPlanSignIn({ newProfile = false } = {}, planClient = client) {
  if (connecting) return;
  connecting = true; lastError = '';
  planClient.signIn({ newProfile }).then(session => {
    if (!session.sharing) lastError = 'Вход выполнен, но использование подписки не разрешено.';
  }).catch(() => { lastError = 'Не удалось подключить ChatGPT. Проверьте вход и попробуйте ещё раз.'; }).finally(() => { connecting = false; });
}
export async function disconnectPlan() { await client.disconnect(); lastError = ''; }
export async function callChatGPTPlan(data, env = process.env, planClient = client) {
  if (env.OPENAI_SYNTHETIC_ONLY !== 'true') throw new OpenAIError('Для тестирования укажите OPENAI_SYNTHETIC_ONLY=true и перезапустите сервер.',503);
  const { text, mapping } = prepareOpenAIInput(data);
  if (Object.values(mapping).some(value => value.length >= 3 && text.toLocaleLowerCase('ru').includes(value.toLocaleLowerCase('ru')))) throw new OpenAIError('В запросе остались потенциальные персональные данные. Уберите их и попробуйте снова.',400);
  return restore(await replyWithChatGPTPlan(text, env, planClient), mapping);
}
export async function replyWithChatGPTPlan(text, env = process.env, planClient = client) {
  if (env.OPENAI_SYNTHETIC_ONLY !== 'true') throw new OpenAIError('Доступен только режим с вымышленными данными.',503);
  if (hasObviousIdentifiers(text)) throw new OpenAIError('В запросе остались потенциальные персональные данные. Уберите их и попробуйте снова.',400);
  const session = await planClient.getSession();
  if (session.status !== 'connected' || !session.sharing) throw new OpenAIError('Подключите ChatGPT и разрешите использование подписки.',401);
  try {
    const models = await planClient.listModels();
    if (!models.length) throw new OpenAIError('Для этой подписки нет доступных моделей.',503);
    const response = await planClient.streamResponse({ model:models[0].slug, input:text, instructions });
    if (!response.text?.trim()) throw new OpenAIError('ChatGPT вернул пустой ответ.',502);
    return response.text.slice(0,12000);
  } catch (error) {
    if (error instanceof OpenAIError) throw error;
    throw new OpenAIError('Не удалось получить ответ ChatGPT. Проверьте подключение и лимиты подписки.',502);
  }
}
