import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResume } from '../lib/profile.js';
import { reviewResume } from '../lib/resume-review.js';

const source = {role:'Старший специалист поддержки',summary:'Специалист поддержки, обучал новых сотрудников.',currentStatus:'Ищу работу',skills:'Поддержка клиентов, наставничество',education:'Учебный колледж',vacancy:'Требуется опыт от 4 лет, руководство командой обязательно.',jobs:[{title:'Специалист поддержки',organization:'Учебная организация',start:'01.2022',end:'12.2024',details:'До 40 обращений в неделю; обучил 2 сотрудников.'}],projects:''};
const codes = issues => issues.map(issue => issue.code);

test('review reports a possible experience gap and missing management proof without inventing facts', () => {
  const resume=buildResume(source,'grow');
  assert.ok(codes(resume.qualityIssues).includes('experience-gap'));
  assert.ok(codes(resume.qualityIssues).includes('leadership'));
  assert.ok(JSON.stringify(resume.sections).includes('До 40 обращений'));
  assert.ok(!JSON.stringify(resume.sections).includes('около 40'));
  assert.ok(!codes(resume.qualityIssues).includes('missing-fact'));
  assert.ok(!codes(resume.qualityIssues).includes('unverified-output'));
});

test('reviewer detects changed or deleted facts in a deliberately corrupted draft', () => {
  const result=buildResume(source,'grow');
  result.sections.find(s=>s.title.includes('Специалист поддержки —')).lines[1]='Около 40 обращений в неделю; обучил 2 сотрудников.';
  const resultCodes=codes(reviewResume(source,'grow',result));
  assert.ok(resultCodes.includes('unverified-output'));
  assert.ok(resultCodes.includes('missing-fact'));
});

test('overlapping work periods do not add twice to experience', () => {
  const profile={...source,jobs:[{title:'Первая',organization:'А',start:'01.2022',end:'12.2023',details:'Задачи'}, {title:'Вторая',organization:'Б',start:'01.2023',end:'12.2024',details:'Задачи'}]};
  const result=buildResume(profile,'grow');
  assert.ok(codes(result.qualityIssues).includes('experience-gap'));
  assert.deepEqual(result.sections.filter(s=>s.title.includes(' — ')).map(s=>s.title),['Вторая — Б','Первая — А']);
});

test('unknown experience and HR status are requests for verification, not claims', () => {
  const profile={role:'Специалист по обучению',projects:'Разработал программу для 20 участников.',skills:'Обучение',vacancy:'Опыт работы в HR, опыт от 3 лет.',jobs:[]};
  const result=buildResume(profile,'change');
  assert.ok(codes(result.qualityIssues).includes('experience-unknown'));
  assert.ok(codes(result.qualityIssues).includes('hr-experience'));
  assert.ok(!codes(result.qualityIssues).includes('experience-gap'));
});

test('unparseable dates preserve original job order and remain flagged', () => {
  const profile={...source,jobs:[{title:'Первое',start:'неизвестно',end:'н.в.',details:'Работа'}, {title:'Второе',start:'01.2023',end:'12.2024',details:'Работа'}]};
  const result=buildResume(profile,'grow');
  assert.ok(result.warnings.some(w=>w.includes('даты')));
  assert.deepEqual(result.sections.filter(s=>s.title==='Первое'||s.title==='Второе').map(s=>s.title),['Первое','Второе']);
  assert.ok(codes(result.qualityIssues).includes('experience-unknown'));
});

test('long user facts and all supplied jobs are not silently truncated', () => {
  const profile={...source,projects:'Ф'.repeat(10000)+' ВАЖНЫЙ КОНЕЧНЫЙ ФАКТ',jobs:Array.from({length:21},(_,i)=>({title:`Место ${i}`,organization:'Организация',start:'01.2020',end:'12.2020',details:`Факт ${i}`}))};
  const result=buildResume(profile,'grow');
  assert.ok(JSON.stringify(result.sections).includes('ВАЖНЫЙ КОНЕЧНЫЙ ФАКТ'));
  assert.ok(JSON.stringify(result.sections).includes('Факт 20'));
  assert.ok(!codes(result.qualityIssues).includes('missing-fact'));
  assert.ok(!codes(result.qualityIssues).includes('job-attribution'));
});

test('review detects swapping results between two employers', () => {
  const profile={...source,jobs:[{title:'Аналитик',organization:'А',start:'01.2022',end:'12.2022',details:'Сделал отчёт А'}, {title:'Аналитик',organization:'Б',start:'01.2023',end:'12.2023',details:'Сделал отчёт Б'}]};
  const result=buildResume(profile,'grow');
  const a=result.sections.find(s=>s.title==='Аналитик — А'), b=result.sections.find(s=>s.title==='Аналитик — Б');
  [a.lines[1],b.lines[1]]=[b.lines[1],a.lines[1]];
  assert.ok(codes(reviewResume(profile,'grow',result)).includes('job-attribution'));
});

test('review detects facts moved into the wrong resume sections', () => {
  const result=buildResume(source,'grow');
  const education=result.sections.find(s=>s.title==='Образование'), skills=result.sections.find(s=>s.title==='Ключевые навыки');
  [education.lines[0],skills.lines[0]]=[skills.lines[0],education.lines[0]];
  assert.ok(codes(reviewResume(source,'grow',result)).includes('wrong-section'));
});

test('asks for confirmation before relating staff training to mentoring', () => {
  const p={...source,vacancy:'Наставничество и опыт от 3 лет'};
  const issue=buildResume(p,'grow').qualityIssues.find(i=>i.code==='mentoring-context');
  assert.ok(issue);
  assert.match(issue.action,/без подтверждения/);
  assert.match(buildResume(p,'grow').qualityIssues.find(i=>i.code==='experience-relevance').action,/точные даты/);
});

test('asks about mentoring when training is not attributed to an employer', () => {
  const p={...source,summary:'обрабатывал до 40 обращений в неделю; обучил 2 новых сотрудников',vacancy:'Наставничество и опыт от 3 лет',jobs:[{title:'Специалист поддержки',organization:'Учебная организация',start:'01.2022',end:'12.2024',details:''}]};
  const result=buildResume(p,'grow');
  assert.ok(codes(result.qualityIssues).includes('mentoring-context'));
  assert.ok(!result.sections.find(s=>s.title.includes(' — ')).lines.some(line=>line.includes('обучил')));
});

test('asks for context before relating a project to program requirements', () => {
  const p={role:'Специалист по обучению',projects:'разработал учебную программу для 20 участников',vacancy:'обучение сотрудников и разработка программ',jobs:[]};
  const issue=buildResume(p,'change').qualityIssues.find(i=>i.code==='program-context');
  assert.ok(issue);
  assert.match(issue.action,/не подтверждает соответствие/);
});
