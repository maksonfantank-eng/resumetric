import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAnswers, collectAnswers, parsePeriod } from '../public/answers.js';
import { readEntry } from '../public/entry.js';
import { openingQuestion, nextInterviewQuestion, interviewStages, coreQuestions } from '../public/interview.js';
import { createDocx, extractFile } from '../lib/files.js';
import { buildResume } from '../lib/profile.js';
import { pages, renderPage, seoTags } from '../lib/content-page.js';

const main=['Работаю в продажах','Руководитель отдела продаж','Запустить продажи в новом районе','Нашла и обучила двух менеджеров','Продажи выросли на 30% за год','CRM, переговоры','ВГУ, экономика, 2018','нет','Старший менеджер','ООО «Ромашка», опт','с марта 2022 по настоящее время','Вела 40 клиентов, готовила отчёты','Воронеж, гибрид'];
function interview(mode,answers) {
  const messages=[{role:'assistant',text:openingQuestion(mode)}];
  for(const text of answers){const history=[...messages];messages.push({role:'user',text});messages.push({role:'assistant',text:nextInterviewQuestion({mode,history,message:text})});}
  return messages;
}

test('основные ответы дают непустой черновик без ручного переноса',async()=>{
  assert.equal(main.length,coreQuestions);
  for(const mode of ['start','grow','change']) {
    const {career,left}=applyAnswers({jobs:[]},interview(mode,main));
    assert.equal(career.role,'Руководитель отдела продаж');
    assert.equal(career.city,'Воронеж, гибрид');
    assert.deepEqual(career.jobs,[{title:'Старший менеджер',organization:'ООО «Ромашка», опт',start:'03.2022',end:'н.в.',details:'Вела 40 клиентов, готовила отчёты'}]);
    assert.match(career.projects,/новом районе\nНашла и обучила двух менеджеров\nПродажи выросли на 30% за год/);
    assert.equal(career.vacancy,undefined);
    assert.equal(left.length,0);
    const resume=buildResume(career,mode);
    const docx=await createDocx(resume);
    assert.match(await extractFile({name:'resume.docx',content:docx.toString('base64')}),/Продажи выросли на 30% за год/);
    const titles=resume.sections.map(section=>section.title);
    assert.ok(titles.includes('Образование')&&titles.includes('Проекты и практика')&&titles.includes('Ключевые навыки'));
  }
});
test('каждый ответ всего интервью переносится или показывается как неперенесённый',()=>{
  for(const mode of ['start','grow','change']) {
    const answers=Array.from({length:30},(_,i)=>`Ответ ${i+1}`);
    const {placed,left}=collectAnswers(interview(mode,answers));
    assert.deepEqual([...placed,...left].map(item=>item.text).sort(),[...answers].sort());
    assert.ok(placed.length>=22,`${mode}: ${placed.length}`);
  }
});
test('ручные правки не перезаписываются, повторная сборка не дублирует ответы',()=>{
  const messages=interview('grow',main);
  const first=applyAnswers({role:'Коммерческий директор',jobs:[{title:'Директор'}]},messages);
  assert.equal(first.career.role,'Коммерческий директор');
  assert.deepEqual(first.career.jobs,[{title:'Директор'}]);
  assert.ok(first.left.length>=5);
  const second=applyAnswers(first.career,messages,first.used);
  assert.deepEqual(second.career,first.career);
  assert.deepEqual(second.fields,[]);
});
test('просьбы о помощи, пропуски и ответы другой модели не попадают в резюме',()=>{
  const messages=interview('start',['Учусь','А что писать?','не знаю']);
  assert.equal(applyAnswers({},messages).career.role,undefined);
  const {placed,left}=collectAnswers([{role:'assistant',text:'Свободный вопрос модели'},{role:'user',text:'Свободный ответ'}]);
  assert.equal(placed.length,0);assert.equal(left.length,1);
});
test('даты берутся только в однозначных случаях',()=>{
  assert.deepEqual(parsePeriod('03.2020 – 11.2021'),{start:'03.2020',end:'11.2021'});
  assert.deepEqual(parsePeriod('с мая 2019 и сейчас работаю'),{start:'05.2019',end:'н.в.'});
  for(const text of ['с 2019 по 2022','лет пять','март 2020','01.2018, 02.2019, 03.2020'])assert.deepEqual(parsePeriod(text),{start:'',end:''},text);
});
test('ссылка передаёт цель и промокод, лишнее отбрасывается',()=>{
  assert.deepEqual(readEntry('?cel=start&promo=asp1'),{mode:'start',promo:'ASP1'});
  assert.deepEqual(readEntry('?cel=admin&promo=<script>'),{mode:'',promo:''});
});
test('статьи закрыты от поиска до запуска и открываются настройкой',()=>{
  const paths={style:'s.css',home:'../',icon:'i.svg'};
  for(const page of pages) {
    assert.ok(page.title.length<=75&&page.description.length<=200,page.slug);
    assert.match(renderPage(page,paths),/noindex/);
    const open=renderPage(page,{...paths,site:{open:true,url:'https://example.ru/'}});
    assert.doesNotMatch(open,/noindex/);assert.match(open,new RegExp(`canonical" href="https://example.ru/${page.slug}/"`));
  }
  assert.match(seoTags({}),/noindex/);
});

test('ранее начатое интервью сохраняет порядок и переносит ответы',()=>{
  const legacyRole='На какую должность вы хотите перейти или вырасти? Если пока не решили, какие задачи вам интересны?';
  const last=interviewStages('grow')[6];
  const history=[{role:'assistant',text:legacyRole},{role:'user',text:'Аналитик'},{role:'assistant',text:last}];
  const next=nextInterviewQuestion({mode:'grow',history,message:'нет'});
  assert.match(next,/^Какой был масштаб задачи/);
  assert.equal(applyAnswers({},[...history,{role:'user',text:'нет'},{role:'assistant',text:next},{role:'user',text:'Команда из 4 человек'}]).career.projects,'Команда из 4 человек');
});

test('реплика не модели и повтор одного вопроса не завышают прогресс',()=>{
  const question=openingQuestion('grow');
  const {answered,placed}=collectAnswers([{role:'assistant',text:question},{role:'tool',text:'Служебное сообщение'},{role:'user',text:'Работаю'},{role:'user',text:'В аналитике'},{role:'assistant',text:'Свободный вопрос'},{role:'user',text:'Ответ'}]);
  assert.equal(answered,1);
  assert.deepEqual(placed.map(answer=>answer.text),['Работаю','В аналитике']);
  assert.deepEqual(parsePeriod('11.2021 – 03.2020'),{start:'',end:''});
});


test('ранний черновик можно дополнить оставшимися ответами о том же месте работы',()=>{
  const early=applyAnswers({},interview('grow',main.slice(0,9)));
  const late=applyAnswers(early.career,interview('grow',main),early.used);
  assert.equal(late.career.jobs.length,1);
  assert.equal(late.career.jobs[0].organization,'ООО «Ромашка», опт');
  assert.equal(late.career.jobs[0].start,'03.2022');
});
