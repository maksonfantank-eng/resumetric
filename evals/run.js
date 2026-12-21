import { mkdir, writeFile, appendFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { mask } from '../lib/privacy.js';
import { buildResume, nextQuestion } from '../lib/profile.js';

const seed = randomBytes(4).toString('hex');
const modes = ['start','grow','change']; let hidden=0, factsPreserved=0, scenarios=0;
for (let i=0;i<24;i++) {
  const suffix=i<8?`regression${i}`:`${seed}${i}`;const name=`Тестовый Кандидат${suffix}`;const email=`candidate${suffix}@example.test`;
  const input=`${name}, ${email}. Опыт: учебный проект. Цель: аналитик.`;const masked=mask(input,{name});
  if (!masked.text.includes(name) && !masked.text.includes(email)) hidden++;
  const profile={role:`Аналитик ${suffix}`,city:'Тестовый город',currentStatus:'Учусь',education:'Учебный колледж, 2025',projects:`Проект ${suffix}: подготовил отчёт`,skills:'Excel',vacancy:'Требуется Excel',jobs:[]};
  const resume=buildResume(profile,modes[i%3]);const flattened=JSON.stringify(resume);
  if(flattened.includes(profile.role)&&flattened.includes(profile.projects)&&!flattened.includes('лет опыта'))factsPreserved++;
  if(nextQuestion({...profile,projects:''},modes[i%3]))scenarios++;
}
const date=new Date().toISOString();
const report=`# Проверка локального среза ${date}\n\n- Искусственных кейсов: 24 (8 постоянных, 16 с новым суффиксом; зерно ${seed}).\n- Простое маскирование указанных имени и email: ${hidden}/24.\n- Перенос заданной должности и проекта без добавления стажа: ${factsPreserved}/24.\n- Локальная подсказка для трёх режимов: ${scenarios}/24.\n\nЭто ограниченная автоматическая проверка, а не полноценные 24 независимые персоны. Только два простых идентификатора проверены; нет доказательства отсутствия утечек и набора из 50 файлов. Внешний провайдер в этом прогоне не вызывается. Независимый эксперт и полноценная оценка качества отсутствуют: средний балл, улучшение относительно исходника и выполнение порогов качества не подтверждены.\n`;
await mkdir('evals/runs',{recursive:true});await writeFile(`evals/runs/${date.replace(/[:.]/g,'-')}.md`,report);await appendFile('evals/HISTORY.md',`\n- ${date}: демо; маскирование ${hidden}/24, перенос фактов ${factsPreserved}/24; независимое качество не измерено.\n`);console.log(report);
