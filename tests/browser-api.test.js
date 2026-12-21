import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';
import * as docx from 'docx';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {createBrowserApi} from '../web/browser-api.js';

const makeApi=()=>{
  const memory=new Map();
  return createBrowserApi({storage:{getItem:key=>memory.get(key),setItem:(key,value)=>memory.set(key,value)},docx,zip:JSZip,pdf:getDocument});
};
const post=(api,route,data)=>api(route,{method:'POST',body:JSON.stringify(data)});

test('browser API extracts all three synthetic file formats locally and produces a readable DOCX',async()=>{
  const api=makeApi();
  for(const name of ['synthetic-start.txt','synthetic-grow.docx','synthetic-change.pdf']) {
    const bytes=await readFile(new URL(`../evals/cases/${name}`,import.meta.url));
    const result=await post(api,'/api/extract',{name,content:bytes.toString('base64'),consent:true});
    assert.equal(result.status,200,name);
    assert.match((await result.json()).text,/выМышленный/iu);
  }
  const profile={role:'Младший аналитик',projects:'Подготовил отчёт по 120 условным заказам',skills:'Excel',vacancy:'Требуется Excel; SQL'};
  const preview=await (await post(api,'/api/resume',{profile,mode:'start',consent:true})).json();
  assert.equal(preview.atsReview.requirements[1].status,'needs_review');
  const response=await post(api,'/api/resume.docx',{profile,mode:'start',consent:true});
  assert.equal(response.status,200);
  const reimport=await post(api,'/api/extract',{name:'resume.docx',content:Buffer.from(await response.arrayBuffer()).toString('base64'),consent:true});
  assert.match((await reimport.json()).text,/120 условным заказам/);
});

test('public browser API uses local interview, local demo payments and refuses admin routes',async()=>{
  const api=makeApi();
  const config=await (await api('/api/config')).json();
  assert.equal(config.publicDemo,true);
  const chat=await (await post(api,'/api/chat',{message:'Учусь',mode:'start',history:[],consent:true})).json();
  assert.equal(chat.source,'local');
  assert.match(chat.reply,/должность/);
  const userId='00000000-0000-4000-8000-000000000001';
  assert.equal((await (await post(api,'/api/payment/status',{userId})).json()).paid,false);
  const first=await (await post(api,'/api/payment',{userId,promo:'START25'})).json();
  assert.equal(first.amount,1500);
  const repeat=await (await post(api,'/api/payment',{userId,promo:''})).json();
  assert.equal(repeat.id,first.id);
  assert.equal(repeat.alreadyPaid,true);
  assert.equal((await api('/api/admin/data')).status,404);
  assert.equal((await post(api,'/api/resume',{profile:{}})).status,400);
});
