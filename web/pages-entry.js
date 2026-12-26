import { createBrowserApi } from './browser-api.js';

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
const light=createBrowserApi({storage:localStorage,pdf});
export async function apiFetch(url,options) {
  if(!withFiles.includes(url))return light(url,options);
  try {
    await (libraries||=Promise.all([loadScript('docx.js'),loadScript('jszip.js')]));
    return createBrowserApi({storage:localStorage,docx:globalThis.docx,zip:globalThis.JSZip,pdf})(url,options);
  } catch(error) { return new Response(JSON.stringify({error:error.message}),{status:503,headers:{'Content-Type':'application/json'}}); }
}
