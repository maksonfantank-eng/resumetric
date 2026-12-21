import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=join(root,'pages-dist');
async function copy(source,target=source) {
  const dest=join(output,target);
  await mkdir(dirname(dest),{recursive:true});
  await cp(join(root,source),dest,{recursive:true});
}
// Explicit allowlist: local data, credentials, admin and methodology are excluded.
for (const path of ['public/app.js','public/interview.js','public/conversation.js','public/style.css','web/browser-api.js','web/pages-entry.js','lib/profile.js','lib/resume-review.js','lib/ats-review.js','lib/document-core.js','config.js']) await copy(path);
await copy('node_modules/docx/dist/index.iife.js','assets/docx.js');
await copy('node_modules/docx/LICENSE','assets/docx-LICENSE.txt');
await copy('node_modules/jszip/dist/jszip.min.js','assets/jszip.js');
await copy('node_modules/jszip/LICENSE.markdown','assets/jszip-LICENSE.txt');
await copy('node_modules/pdfjs-dist/legacy/build/pdf.mjs','assets/pdf/pdf.mjs');
await copy('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs','assets/pdf/pdf.worker.min.mjs');
for (const dir of ['standard_fonts','cmaps','wasm']) await copy(`node_modules/pdfjs-dist/${dir}`,`assets/pdf/${dir}`);
await copy('node_modules/pdfjs-dist/LICENSE','assets/pdf/LICENSE.txt');
await writeFile(join(output,'public/api.js'),"export { apiFetch } from '../web/pages-entry.js';\n");
let html=await readFile(join(root,'public/index.html'),'utf8');
html=html.replaceAll('href="/style.css"','href="./public/style.css"')
  .replaceAll('href="/"','href="./"')
  .replace(/<a[^>]*href="\/admin"[^>]*>[\s\S]*?<\/a>/g,'')
  .replace('<script type="module" src="/app.js"></script>','<script src="./assets/docx.js"></script><script src="./assets/jszip.js"></script><script type="module" src="./public/app.js"></script>');
await writeFile(join(output,'index.html'),html);
await writeFile(join(output,'.nojekyll'),'');
console.log(`GitHub Pages build: ${output}`);
