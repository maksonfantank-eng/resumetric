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

export const apiFetch=createBrowserApi({storage:localStorage,docx:globalThis.docx,zip:globalThis.JSZip,pdf});
