import { reviewResume } from './resume-review.js';
import { assessVacancy } from './ats-review.js';

export const MODES = {
  start: { label: 'Начало карьеры', educationFirst: true, prompt: 'Расскажите об учёбе, практике или проекте: что нужно было сделать, что сделали лично и что получилось?' },
  grow: { label: 'Рост в профессии', educationFirst: false, prompt: 'Вспомните результат, которым вы гордитесь: какая была задача, что вы сделали и что изменилось?' },
  change: { label: 'Смена деятельности', educationFirst: false, prompt: 'Какой опыт из прежней работы может пригодиться в новой роли? Приведите конкретный пример.' }
};

const clean = value => String(value ?? '').trim();
export function normalizeProfile(input = {}) {
  const jobs = Array.isArray(input.jobs) ? input.jobs : [];
  return {
    fullName: clean(input.fullName), role: clean(input.role), city: clean(input.city), contacts: clean(input.contacts),
    summary: clean(input.summary), education: clean(input.education), skills: clean(input.skills),
    projects: clean(input.projects), currentStatus: clean(input.currentStatus), vacancy: clean(input.vacancy),
    jobs: jobs.map(job => ({ title: clean(job.title), organization: clean(job.organization), start: clean(job.start), end: clean(job.end), details: clean(job.details) }))
  };
}

export function reviewProfile(raw = {}, mode = 'grow') {
  const p = normalizeProfile(raw); const warnings = [];
  if (!p.fullName) warnings.push('Добавьте имя и фамилию для резюме.');
  if (!p.role) warnings.push('Укажите желаемую должность.');
  if (!p.city) warnings.push('Укажите город или желаемый формат работы.');
  if (!p.currentStatus) warnings.push('Уточните текущее положение: работаете, учитесь или ищете работу.');
  if (!p.education) warnings.push('Добавьте образование или отметьте, что хотите указать его позже.');
  if (!p.jobs.length && !p.projects) warnings.push('Добавьте опыт, практику или проект.');
  for (const [i, job] of p.jobs.entries()) {
    if (!job.title || !job.organization) warnings.push(`Место работы ${i + 1}: уточните должность и организацию.`);
    if (!/^(0[1-9]|1[0-2])\.\d{4}$/.test(job.start) || !(job.end === 'н.в.' || /^(0[1-9]|1[0-2])\.\d{4}$/.test(job.end))) warnings.push(`Место работы ${i + 1}: укажите даты в формате мм.гггг или «н.в.».`);
    else if (job.end !== 'н.в.') { const dateNumber = d => Number(d.slice(3)) * 12 + Number(d.slice(0,2)); if (dateNumber(job.end) < dateNumber(job.start)) warnings.push(`Место работы ${i + 1}: окончание раньше начала.`); }
    if (!job.details) warnings.push(`Место работы ${i + 1}: добавьте задачи и результаты.`);
  }
  if (!p.skills) warnings.push('Добавьте навыки, которые сможете подтвердить.');
  if (!p.vacancy) warnings.push('Добавьте текст вакансии: без него соответствие требованиям не проверено.');
  return { profile: p, mode: MODES[mode] ? mode : 'grow', warnings };
}

export function buildResume(raw = {}, mode = 'grow') {
  const { profile: p, warnings } = reviewProfile(raw, mode);
  const education = p.education ? [{ title: 'Образование', lines: [p.education] }] : [];
  const projects = p.projects ? [{ title: 'Проекты и практика', lines: [p.projects] }] : [];
  const relevantJobs = p.jobs.filter(j => j.title || j.organization || j.details);
  // Do not guess the position of entries whose start date is missing or malformed.
  const orderedJobs = relevantJobs.every(j => /^(0[1-9]|1[0-2])\.\d{4}$/.test(j.start))
    ? [...relevantJobs].sort((a,b) => Number(b.start.slice(3)) - Number(a.start.slice(3)) || Number(b.start.slice(0,2)) - Number(a.start.slice(0,2)))
    : relevantJobs;
  const jobs = orderedJobs.map(j => ({ title: [j.title, j.organization].filter(Boolean).join(' — ') || 'Опыт работы', lines: [[j.start, j.end].filter(Boolean).join(' — '), j.details].filter(Boolean) }));
  const sections = [];
  if (p.summary) sections.push({ title: 'О себе', lines: [p.summary] });
  if (p.currentStatus) sections.push({ title: 'Текущее положение', lines: [p.currentStatus] });
  const skills = p.skills ? [{ title: 'Ключевые навыки', lines: [p.skills] }] : [];
  if (mode !== 'start') sections.push(...skills);
  if (mode === 'start') sections.push(...education, ...projects, ...jobs);
  else { if (mode === 'change') sections.push(...projects); sections.push(...jobs, ...education); if (mode !== 'change') sections.push(...projects); }
  if (mode === 'start') sections.push(...skills);
  const mentionedSkills = p.vacancy ? p.skills.split(/[,;\n]+/).map(x=>x.trim()).filter(x=>x.length>=2 && p.vacancy.toLocaleLowerCase('ru').includes(x.toLocaleLowerCase('ru'))).slice(0,20) : [];
  const resume = { name:p.fullName, title: p.role || 'Желаемая должность не указана', contacts: [p.city, p.contacts].filter(Boolean).join(' · '), sections, warnings, mentionedSkills };
  resume.qualityIssues = reviewResume(p, mode, resume);
  resume.atsReview = assessVacancy(p);
  return resume;
}

export function nextQuestion(raw = {}, mode = 'grow') {
  const p = normalizeProfile(raw);
  if (!p.role) return 'Для начала укажите желаемую должность в профиле. Если ещё выбираете, расскажите, какие задачи вам интересны.';
  if (!p.jobs.length && !p.projects) return MODES[mode]?.prompt || MODES.grow.prompt;
  if (!p.skills) return 'Какие навыки и инструменты вы применяли на практике? Добавьте только те, которые сможете подтвердить примером.';
  if (!p.education) return 'Расскажите об образовании: учреждение, специальность и год окончания или ожидаемого выпуска.';
  if (!p.vacancy) return 'Добавьте текст интересной вакансии в профиль. Так будет проще проверить условия и увидеть, какие требования ещё нужно уточнить.';
  return 'Проверьте факты и даты в профиле, затем откройте черновик резюме. Если что-то не подтверждено, лучше оставить это для уточнения.';
}
