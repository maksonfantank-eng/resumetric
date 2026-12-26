import { pages } from '../content/pages.mjs';
export { pages };
const escape=text=>String(text).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
// Метки для поиска. Пока сайт учебный, поисковикам он закрыт: site.open=false.
export function seoTags({site,path='',title,description,type='website'}) {
  if(!site?.open||!site.url)return '<meta name="robots" content="noindex">';
  const url=site.url+path;
  return [`<link rel="canonical" href="${url}">`,`<meta property="og:type" content="${type}">`,`<meta property="og:url" content="${url}">`,`<meta property="og:title" content="${escape(title)}">`,`<meta property="og:description" content="${escape(description)}">`,`<meta property="og:image" content="${site.url}og.png">`,'<meta property="og:locale" content="ru_RU">'].join('\n');
}
export function renderPage(page,{style,home,icon,site}) {
  const start=`${home}?cel=${page.mode}`;
  const others=pages.filter(item=>item!==page).map(item=>`<a href="${home}${item.slug}/">${item.h1.split(':')[0]}</a>`).join('');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(page.title)}</title>
<meta name="description" content="${escape(page.description)}">
${seoTags({site,path:page.slug+'/',title:page.title,description:page.description,type:'article'})}
<link rel="icon" href="${icon}" type="image/svg+xml"><link rel="stylesheet" href="${style}"></head>
<body><header class="topbar"><a class="brand" href="${home}" aria-label="Резюметрик, на главную"><span class="brandmark">r<span>.</span></span><span>resumetric</span></a></header>
<main class="article"><h1>${page.h1}</h1>${page.body}<h2>Соберите своё резюме</h2><p>Помощник задаст вопросы по одному и соберёт черновик в Word из ваших ответов.</p><a class="primary" href="${start}">${page.button}</a></main>
<div class="home-more"><footer class="site-footer"><span>Резюметрик (Resumetric)</span><nav aria-label="Полезные страницы">${others}</nav></footer></div></body></html>`;
}
