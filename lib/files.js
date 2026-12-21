import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';

const maxBytes = 5 * 1024 * 1024;
const xmlText = text => text.replace(/<w:tab\b[^>]*\/?\s*>/g, '\t').replace(/<w:(?:br|cr)\b[^>]*\/?\s*>/g, '\n').replace(/<\/w:p\s*>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&#(x[0-9a-f]+|\d+);/gi, (_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x' ? parseInt(n.slice(1),16) : Number(n)));
export async function extractFile({ name, content }) {
  const bytes = Buffer.from(String(content || ''), 'base64');
  if (!bytes.length || bytes.length > maxBytes) throw Error('Размер файла должен быть от 1 байта до 5 МБ.');
  const ext = String(name || '').split('.').pop().toLowerCase(); let text = '';
  if (ext === 'txt') text = bytes.toString('utf8');
  else if (ext === 'docx') {
    const zip = await JSZip.loadAsync(bytes); const entries = Object.values(zip.files);
    if (entries.length > 2000) throw Error('В документе слишком много элементов.');
    const parts = entries.filter(x => /^word\/(document|header\d*|footer\d*)\.xml$/.test(x.name));
    if (!parts.some(x=>x.name==='word/document.xml')) throw Error('Не удалось найти текст документа.');
    if (parts.some(x => (x._data?.uncompressedSize || 0) > 4 * 1024 * 1024)) throw Error('Текст документа слишком большой.');
    for (const part of parts) text += xmlText(await part.async('string')) + '\n';
  } else if (ext === 'pdf') {
    const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, isEvalSupported: false, verbosity: 0 });
    const pdf = await task.promise;
    try { if (pdf.numPages > 30) throw Error('Поддерживается не более 30 страниц.'); for (let i=1;i<=pdf.numPages;i++) { const page=await pdf.getPage(i); const content=await page.getTextContent(); text += content.items.map(item => item.str || '').join(' ') + '\n'; } } finally { await task.destroy(); }
  } else throw Error('Поддерживаются TXT, DOCX и PDF.');
  text = text.replace(/\u0000/g,'').trim().slice(0,100000);
  if (!text) throw Error('Текст не найден. Для сканов требуется распознавание, которое пока не подключено.');
  return text;
}

export async function createDocx(resume) {
  const children = []; if(resume.name) children.push(new Paragraph({ text: resume.name, heading: HeadingLevel.TITLE })); children.push(new Paragraph({ text: resume.title, heading: resume.name ? HeadingLevel.HEADING_1 : HeadingLevel.TITLE }));
  if (resume.contacts) children.push(new Paragraph(resume.contacts));
  for (const section of resume.sections) { children.push(new Paragraph({ text: section.title, heading: HeadingLevel.HEADING_1 })); for (const line of section.lines) children.push(new Paragraph({ children: [new TextRun(line)] })); }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
