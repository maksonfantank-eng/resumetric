import { createBrowserApi } from './browser-api.js';
import { createPrivateChatApi, privateServerOrigin } from './private-chat.js';

const pdf = options => {
  // PDF.js is loaded only when a PDF is selected.
  let task;
  const promise=import('../assets/pdf/pdf.mjs').then(module=>{
    module.GlobalWorkerOptions.workerSrc=new URL('../assets/pdf/pdf.worker.min.mjs',import.meta.url).href;
    task=module.getDocument({...options,
      standardFontDataUrl:new URL('../assets/pdf/standard_fonts/',import.meta.url).href,
      cMapUrl:new URL('../assets/pdf/cmaps/',import.meta.url).href,
      cMapPacked:true,
      wasmUrl:new URL('../assets/pdf/wasm/',import.meta.url).href,
    });
    return task.promise;
  });
  return {promise,destroy:async()=>{if(task)await task.destroy();}};
};

// Библиотеки Word весят больше мегабайта: загружаем их только при скачивании или чтении файла.
const loadScript=name=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=new URL(`../assets/${name}`,import.meta.url).href;script.onload=resolve;script.onerror=()=>{script.remove();libraries=null;reject(Error('Не удалось загрузить модуль для работы с файлами. Проверьте интернет и повторите.'));};document.head.append(script);});
let libraries=null;
const withFiles=['/api/extract','/api/resume.docx'];
const local=createBrowserApi({storage:localStorage,pdf});
const privateServerKey = 'resumetric.privateServer';
const setup = new URLSearchParams(location.hash.slice(1)).get('private-server');
const setupOrigin = setup === null ? '' : privateServerOrigin(setup);
if (setup === 'off') localStorage.removeItem(privateServerKey);
if (setupOrigin) localStorage.setItem(privateServerKey, setupOrigin);
if (setup !== null) history.replaceState(history.state, '', location.pathname + location.search);
const server = privateServerOrigin(localStorage.getItem(privateServerKey));
if (server) {
  const notice = document.getElementById('publicDemoNotice');
  notice.textContent = 'Выбран личный ChatGPT. Подключитесь к Tailscale и используйте только вымышленные сведения. ';
  const disconnect = document.createElement('a');
  disconnect.href = '#private-server=off';
  disconnect.textContent = 'Отключить';
  disconnect.addEventListener('click', event => {
    event.preventDefault();
    localStorage.removeItem(privateServerKey);
    location.reload();
  });
  notice.append(disconnect);
}
const light=createPrivateChatApi(local,server);
export async function apiFetch(url,options) {
  if(!withFiles.includes(url))return light(url,options);
  try {
    await (libraries||=Promise.all([loadScript('docx.js'),loadScript('jszip.js')]));
    return createBrowserApi({storage:localStorage,docx:globalThis.docx,zip:globalThis.JSZip,pdf})(url,options);
  } catch(error) { return new Response(JSON.stringify({error:error.message}),{status:503,headers:{'Content-Type':'application/json'}}); }
}
