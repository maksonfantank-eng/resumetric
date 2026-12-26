// Переносит ответы из локального интервью в поля профиля.
// Только дословный текст пользователя: ничего не дописывает и не придумывает.
import { asksForHelp, interviewQuestions, unwrapQuestion } from './interview.js';

const isSkip=text=>/^(?:не\s*знаю|не\s*помню|пропу(?:сти|стить|скаю|ск)|дальше|далее|нет|никаких|[-—.]+)[.!]*$/iu.test(text);

// Порядок правил важен: берётся первое подходящее. Вопросы без правила остаются в списке «не перенесено».
const rules=[
  [/^Чем вы сейчас занимаетесь/u,'currentStatus'],
  [/^(?:На какую должность|В какую профессию)/u,'role'],
  [/^(?:Расскажите об одном учебном проекте|Вспомните (?:одну )?задачу)/u,'projects'],
  [/^Что именно вы сделали лично/u,'projects'],
  [/^Что получилось в результате/u,'projects'],
  [/^(?:Вернёмся к первому примеру|Какой был масштаб задачи)/u,'projects'],
  [/^Что (?:в этом примере сделали|в результате сделано)/u,'projects'],
  [/^Какие факты или показатели/u,'projects'],
  [/^Есть ли ещё один пример/u,'projects'],
  [/^Какую задачу нужно было решить/u,'projects'],
  [/^Что вы сделали лично/u,'projects'],
  [/^Есть ли третий пример/u,'projects'],
  [/^Какие навыки/u,'skills'],
  [/^Где и по какой специальности/u,'education'],
  [/^Какие дополнительные курсы/u,'education'],
  [/^Есть ли у вас пример вакансии/u,'vacancy'],
  [/^В каком городе и формате/u,'city'],
  [/^Какую должность вы занимали/u,'job.title'],
  [/^В какой организации/u,'job.organization'],
  [/^Когда вы начали и закончили/u,'job.period'],
  [/^Какие были ваши основные задачи/u,'job.details']
];
export const fieldLabels={currentStatus:'текущее положение',role:'желаемая должность',projects:'практика и проекты',skills:'навыки',education:'образование',vacancy:'вакансия',city:'город и формат',job:'последнее место работы'};

const months=['январ','феврал','март','апрел','ма[йяе]','июн','июл','август','сентябр','октябр','ноябр','декабр'];
const monthYear=new RegExp(`(?<!\\d)(0?[1-9]|1[0-2])[./](\\d{4})(?!\\d)|(${months.join('|')})[а-я]*\\s+(\\d{4})`,'giu');
// Возвращает даты только в однозначных случаях. Иначе поле остаётся пустым, и человек заполнит его сам.
export function parsePeriod(text) {
  const found=[...String(text).matchAll(monthYear)].map(m=>{
    const number=m[1]?Number(m[1]):months.findIndex(name=>new RegExp(`^${name}`,'iu').test(m[3]))+1;
    return `${String(number).padStart(2,'0')}.${m[2]||m[4]}`;
  });
  const now=/н\.\s*в\.|настоящее время|до сих пор|сейчас|продолжаю/iu.test(text);
  if(found.length===2&&!now&&found[0].slice(3)+found[0].slice(0,2)<=found[1].slice(3)+found[1].slice(0,2))return {start:found[0],end:found[1]};
  if(found.length===1&&now)return {start:found[0],end:'н.в.'};
  return {start:'',end:''};
}

export function collectAnswers(messages=[]) {
  const placed=[],left=[],completed=new Set();
  let question='';
  for(const message of messages) {
    if(message?.role==='assistant'){question=unwrapQuestion(message.text);continue;}
    if(message?.role!=='user')continue;
    const text=String(message.text||'').trim();
    if(!text||asksForHelp(text))continue;
    const known=interviewQuestions.has(question);
    if(known)completed.add(question);
    if(isSkip(text))continue;
    const rule=known&&rules.find(([pattern])=>pattern.test(question));
    if(rule)placed.push({field:rule[1],text});else left.push({question,text});
  }
  return {placed,left,answered:completed.size};
}

// Заполняет пустые поля и дополняет списки. Введённое вручную не перезаписывается.
export function applyAnswers(career={},messages=[],used=[]) {
  const next={...career,jobs:(career.jobs||[]).map(job=>({...job}))};
  const {placed,left}=collectAnswers(messages);
  const fields=new Set(),done=new Set(used);
  const existingJobs=next.jobs.filter(job=>Object.values(job).some(value=>String(value||'').trim()));
  const recognizedJobs=existingJobs.filter(job=>job.title && done.has('job.title|'+job.title) &&
    (!job.organization || done.has('job.organization|'+job.organization)));
  let interviewJob=recognizedJobs.length===1 ? recognizedJobs[0] : null;
  for(const {field,text} of placed) {
    const key=`${field}|${text}`;
    if(done.has(key))continue;
    if(field.startsWith('job.')) {
      if(!interviewJob&&existingJobs.length){left.push({question:'Последнее место работы',text});continue;}
      const name=field.slice(4);
      if(name==='period'){
        const period=parsePeriod(text);
        if(!period.start||interviewJob?.start||interviewJob?.end){left.push({question:'Даты работы',text});continue;}
        if(!interviewJob){interviewJob=next.jobs[0]||{};next.jobs[0]=interviewJob;}
        Object.assign(interviewJob,period);
      } else {
        if(!interviewJob){interviewJob=next.jobs[0]||{};next.jobs[0]=interviewJob;}
        if(interviewJob[name]&&interviewJob[name]!==text){left.push({question:'Последнее место работы',text});continue;}
        interviewJob[name]=text;
      }
      fields.add('job');
    } else if(['projects','skills','education'].includes(field)) {
      const current=String(next[field]||'').trim();
      if(current!==text&&!current.split('\n').includes(text)){next[field]=current?`${current}\n${text}`:text;fields.add(field);}
    } else if(!String(next[field]||'').trim()){next[field]=text;fields.add(field);}
    else if(next[field]!==text){left.push({question:fieldLabels[field],text});continue;}
    done.add(key);
  }
  return {career:next,fields:[...fields],used:[...done],left};
}
