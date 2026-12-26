import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pages, renderPage, seoTags } from '../lib/content-page.js';

// SITE_URL — адрес сайта. SITE_OPEN=1 открывает его поисковикам; ставить только после запуска на своём домене в РФ.
const site={url:'',open:process.env.SITE_OPEN==='1'};
if(site.open) {
  const url=new URL(process.env.SITE_URL || 'invalid:');
  if(url.protocol!=='https:' || !url.hostname || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw Error('Для SITE_OPEN=1 укажите HTTPS-адрес своего сайта, например https://пример.рф/');
  site.url=url.origin+'/';
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=join(root,'pages-dist');
// Every deployment has a unique asset directory, including all module imports.
const version = /^[a-f0-9]{40}$/i.test(process.env.GITHUB_SHA || '')
  ? process.env.GITHUB_SHA.slice(0,12)
  : Date.now().toString(36);
const releaseName = `build-${version}`;
const release = join(output,releaseName);
async function copy(source,target=source) {
  const dest=join(release,target);
  await mkdir(dirname(dest),{recursive:true});
  await cp(join(root,source),dest,{recursive:true});
}
// Explicit allowlist: local data, credentials, admin and methodology are excluded.
for (const path of ['public/app.js','public/interview.js','public/conversation.js','public/answers.js','public/entry.js','public/goals.js','public/style.css','web/browser-api.js','web/pages-entry.js','web/hosted-api.js','lib/profile.js','lib/resume-review.js','lib/ats-review.js','lib/document-core.js','lib/openai.js','lib/privacy.js','config.js']) await copy(path);
await copy('web/private-chat.js');
await copy('node_modules/docx/dist/index.iife.js','assets/docx.js');
await copy('node_modules/docx/LICENSE','assets/docx-LICENSE.txt');
await copy('node_modules/jszip/dist/jszip.min.js','assets/jszip.js');
await copy('node_modules/jszip/LICENSE.markdown','assets/jszip-LICENSE.txt');
await copy('node_modules/pdfjs-dist/legacy/build/pdf.mjs','assets/pdf/pdf.mjs');
await copy('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs','assets/pdf/pdf.worker.min.mjs');
for (const dir of ['standard_fonts','cmaps','wasm']) await copy(`node_modules/pdfjs-dist/${dir}`,`assets/pdf/${dir}`);
await copy('node_modules/pdfjs-dist/LICENSE','assets/pdf/LICENSE.txt');
await writeFile(join(release,'public/api.js'),"export { apiFetch } from '../web/pages-entry.js';\n");
let html=await readFile(join(root,'public/index.html'),'utf8');
html=html.replaceAll('href="/style.css"',`href="./${releaseName}/public/style.css"`)
  .replaceAll('href="/"','href="./"')
  .replace('href="/favicon.svg"','href="./favicon.svg"')
  .replace('<!--seo-->',seoTags({site,title:html.match(/<title>(.*?)<\/title>/)[1],description:html.match(/name="description" content="(.*?)"/)[1]}))
  .replace(/href="\/([a-z-]+)\/"/g,'href="./$1/"')
  .replace(/<a[^>]*href="\/admin"[^>]*>[\s\S]*?<\/a>/g,'')
  .replace('<script type="module" src="/app.js"></script>',`<script type="module" src="./${releaseName}/public/app.js"></script>`);
await writeFile(join(output,'index.html'),html);
await cp(join(root,'public/favicon.svg'),join(output,'favicon.svg'));
await cp(join(root,'public/og.png'),join(output,'og.png'));
for (const page of pages) {
  await mkdir(join(output,page.slug),{recursive:true});
  await writeFile(join(output,page.slug,'index.html'),renderPage(page,{style:`../${releaseName}/public/style.css`,home:'../',icon:'../favicon.svg',site}));
}
if(site.open) {
  await writeFile(join(output,'robots.txt'),`User-agent: *\nDisallow: /admin/\nSitemap: ${site.url}sitemap.xml\n`);
  await writeFile(join(output,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['',...pages.map(page=>page.slug+'/')].map(path=>`<url><loc>${site.url}${path}</loc></url>`).join('\n')}\n</urlset>\n`);
} else {
  await rm(join(output,'sitemap.xml'),{force:true});
  await writeFile(join(output,'robots.txt'),'User-agent: *\nDisallow: /admin/\n');
}
await mkdir(join(output,'admin'),{recursive:true});
await writeFile(join(output,'admin/index.html'),`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Resumetric — админка</title><link rel="stylesheet" href="../${releaseName}/public/style.css"></head><body><main class="admin-wrap"><section class="card admin-login"><h1>Панель администратора</h1><p>Для управления нейросетью откройте защищённую онлайн-версию.</p><a class="primary" href="https://resumetric-online-admin.agreeablecoil1024.chatgpt.site/admin">Открыть админку</a></section></main></body></html>`);
await writeFile(join(output,'.nojekyll'),'');
console.log(`GitHub Pages build: ${output}`);
