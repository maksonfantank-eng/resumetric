import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildResume, reviewProfile, nextQuestion } from '../lib/profile.js';
import { extractFile, createDocx } from '../lib/files.js';
import { openStore } from '../lib/store.js';
import { moscowMonth } from '../lib/time.js';

const profile = {role:'Аналитик',city:'Москва',currentStatus:'Ищу работу',education:'Колледж, 2025',projects:'Учебный проект: построил отчёт',skills:'Excel',vacancy:'Нужен аналитик',jobs:[]};
test('resume contains only supplied facts and uses scenario-specific section order',()=>{
  const start=buildResume(profile,'start'), change=buildResume(profile,'change');
  assert.equal(start.title,'Аналитик'); assert.deepEqual(start.sections.map(x=>x.title),['Текущее положение','Образование','Проекты и практика','Ключевые навыки']);
  assert.deepEqual(change.sections.map(x=>x.title),['Текущее положение','Ключевые навыки','Проекты и практика','Образование']);
  assert.ok(!JSON.stringify(start).includes('лет опыта'));
});
test('date contradictions and missing vacancy remain visible',()=>{
  const result=reviewProfile({...profile,vacancy:'',jobs:[{title:'Специалист',organization:'Компания',start:'12.2025',end:'01.2025',details:'Работа'}]},'grow');
  assert.ok(result.warnings.some(x=>x.includes('раньше')));assert.ok(result.warnings.some(x=>x.includes('вакансии')));
  assert.match(nextQuestion({...profile,skills:''},'start'),/навыки/i);
});
test('DOCX output is readable and contains only supplied draft content',async()=>{
  const resume=buildResume(profile,'start');const bytes=await createDocx(resume);const zip=await JSZip.loadAsync(bytes);const xml=await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('Аналитик'));assert.ok(xml.includes('Учебный проект'));assert.ok(!xml.includes('лет опыта'));
  const text=await extractFile({name:'resume.docx',content:bytes.toString('base64')});assert.match(text,/Учебный проект/);
});
test('file extraction reads text and refuses unsupported files',async()=>{
  assert.equal(await extractFile({name:'test.txt',content:Buffer.from('Пример опыта').toString('base64')}),'Пример опыта');
  await assert.rejects(extractFile({name:'test.exe',content:Buffer.from('test').toString('base64')}),/PDF/);
  await assert.rejects(extractFile({name:'empty.txt',content:''}),/Размер/);
});
test('extracts text from a text-based PDF',async()=>{
  const stream='BT /F1 14 Tf 50 700 Td (Synthetic project) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let pdf='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const text=await extractFile({name:'resume.pdf',content:Buffer.from(pdf).toString('base64')});assert.match(text,/Synthetic project/);
});
test('demo payment tracks promotion and partner accrual without real transactions',()=>{
  const store=openStore('.', {memory:true});try{store.user('test-user','Тест');assert.equal(store.paymentStatus('test-user'),false);assert.throws(()=>store.pay('test-user','NOPE'),/не найден/);assert.deepEqual(store.quote('START25'),{promo:'START25',discount:25,amount:1500});const paid=store.pay('test-user','START25');assert.equal(paid.amount,1500);assert.equal(paid.commission,500);assert.equal(store.paymentStatus('test-user'),true);const repeated=store.pay('test-user','');assert.equal(repeated.alreadyPaid,true);assert.equal(repeated.id,paid.id);let data=store.list();assert.equal(data.payments.length,1);store.markPaid(paid.id);data=store.list();assert.equal(data.payments[0].payout_status,'выплачено');}finally{store.close();}
});
test('monthly report uses Moscow time at a month boundary',()=>{
  assert.equal(moscowMonth('2026-12-31T21:30:00Z'),'2027-01');
  assert.equal(moscowMonth('2026-12-31T20:30:00Z'),'2026-12');
});
