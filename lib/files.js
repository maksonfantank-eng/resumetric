import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as docx from 'docx';
import { createDocument, extractText } from './document-core.js';

export async function extractFile({name,content}) {
  return extractText(name, Buffer.from(String(content || ''), 'base64'), {zip:JSZip,pdf:getDocument});
}

export async function createDocx(resume) {
  return docx.Packer.toBuffer(createDocument(resume,docx));
}
