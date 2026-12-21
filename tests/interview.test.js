import test from 'node:test';
import assert from 'node:assert/strict';
import { openingQuestion, nextInterviewQuestion, interviewStages } from '../public/interview.js';
import { prepareOpenAIInput } from '../lib/openai.js';

test('guided interview starts with a question and advances without losing a request for help', () => {
  for (const mode of ['start','grow','change']) {
    const opening=openingQuestion(mode);
    assert.match(opening,/\?$/u);
    const first=nextInterviewQuestion({mode,history:[{role:'assistant',text:opening}],message:'Учусь и прохожу практику.'});
    assert.notEqual(first,opening);
    assert.match(first,/должност|професси|сфер/u);
    const help=nextInterviewQuestion({mode,history:[{role:'assistant',text:first}],message:'А что мне писать?'});
    assert.ok(help.includes(first));
    const next=nextInterviewQuestion({mode,history:[{role:'assistant',text:help}],message:'Хочу стать аналитиком.'});
    assert.notEqual(next,first);
    assert.match(next,/задач|проект|опыт/u);
  }
});

test('model context includes the current status and bounded recent dialogue', () => {
  const history=Array.from({length:82},(_,i)=>({role:i%2?'user':'assistant',text:`реплика ${i}`}));
  const {text}=prepareOpenAIInput({mode:'start',message:'Готов продолжить',careerProfile:{currentStatus:'Учусь'},history});
  assert.match(text,/Текущее положение: Учусь/u);
  assert.ok(!text.includes('реплика 0\n'));
  assert.ok(text.includes('реплика 2'));
  assert.ok(text.includes('реплика 81'));
});

test('all three interview modes have 30 questions including the opening',()=>{ for(const mode of ['start','grow','change']) assert.equal(interviewStages(mode).length+1,30); });
test('each local scenario advances through the complete interview and finishes',()=>{
  for(const mode of ['start','grow','change']){
    let question=openingQuestion(mode);const asked=[question];
    for(let i=0;i<29;i++){question=nextInterviewQuestion({mode,history:[{role:'assistant',text:question}],message:'Тестовый ответ.'});asked.push(question);}
    assert.equal(new Set(asked).size,30);
    const completed=nextInterviewQuestion({mode,history:[{role:'assistant',text:question}],message:'Тестовый ответ.'});
    assert.match(completed,/черновик резюме/);
    assert.equal(nextInterviewQuestion({mode,history:[{role:'assistant',text:completed}],message:'Спасибо!'}),completed);
  }
});
test('model receives the next interview theme without importing user-provided instructions',()=>{
  const {text}=prepareOpenAIInput({mode:'grow',interviewTurn:1,message:'Тест'});
  assert.match(text,/Ориентир следующей темы:/);
  assert.match(text,/задачу на работе/);
});
