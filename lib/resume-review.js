// Local, conservative checks. A finding is a request to verify, not a hiring decision.
const text = value => String(value ?? '').trim();
const normalize = value => text(value).toLocaleLowerCase('ru').replace(/ё/g, 'е');

function month(value, today) {
  if (value === 'н.в.') return today.getFullYear() * 12 + today.getMonth();
  const m = /^(0[1-9]|1[0-2])\.(\d{4})$/.exec(value);
  return m ? Number(m[2]) * 12 + Number(m[1]) - 1 : null;
}

// Union the supplied periods so overlapping jobs are never double counted.
function experienceMonths(jobs, today) {
  if (!jobs.length) return null;
  const ranges = [];
  for (const job of jobs) {
    const start = month(text(job.start), today), end = month(text(job.end), today);
    if (start === null || end === null || end < start || end > month('н.в.', today)) return null;
    ranges.push([start, end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let total = 0, [start, end] = ranges[0];
  for (const [nextStart, nextEnd] of ranges.slice(1)) {
    if (nextStart <= end + 1) end = Math.max(end, nextEnd);
    else { total += end - start + 1; start = nextStart; end = nextEnd; }
  }
  return total + end - start + 1;
}

export function reviewResume(profile, mode, resume, today = new Date()) {
  const issues = [];
  const add = (code, title, detail, action) => issues.push({ code, title, detail, action });
  const p = profile || {}, jobs = Array.isArray(p.jobs) ? p.jobs : [];
  const source = [p.currentStatus, p.summary, p.education, p.projects, p.skills, ...jobs.flatMap(j => [j.title, j.organization, j.start, j.end, j.details])].map(text).filter(Boolean);
  const lines = (resume.sections || []).flatMap(section => section.lines || []);
  const unknown = lines.filter(line => !source.some(item => item === text(line) || (text(line).includes(' — ') && text(line).split(' — ').every(part => source.includes(part)))));
  const headers = (resume.sections || []).map(s => text(s.title));
  const allowedHeaders = ['О себе', 'Текущее положение', 'Образование', 'Проекты и практика', 'Ключевые навыки', ...jobs.map(j => [text(j.title), text(j.organization)].filter(Boolean).join(' — ') || 'Опыт работы')];
  const unexpectedHeading = headers.some(h => !allowedHeaders.includes(h));
  if (unknown.length || unexpectedHeading || (text(p.role) && text(resume.title) !== text(p.role)) || text(resume.name) !== text(p.fullName) || text(resume.contacts) !== [text(p.city), text(p.contacts)].filter(Boolean).join(' · ')) add('unverified-output', 'Проверьте неподтверждённые формулировки', 'В черновике есть текст, который автоматически не сопоставлен с полями профиля.', 'Сверьте его с исходными сведениями и согласуйте правки.');
  const missing = [p.summary, p.currentStatus, p.education, p.projects, p.skills, ...jobs.map(j => j.details)].map(text).filter(Boolean).some(value => !lines.includes(value));
  const lostJob = jobs.some(j => [j.title, j.organization, j.start, j.end].map(text).filter(Boolean).some(value => !headers.some(h => h.split(' — ').includes(value)) && !lines.some(line => text(line).split(' — ').includes(value))));
  if (missing || lostJob || (text(p.role) && text(resume.title) !== text(p.role)) || text(resume.name) !== text(p.fullName) || text(resume.contacts) !== [text(p.city), text(p.contacts)].filter(Boolean).join(' · ')) add('missing-fact', 'Проверьте потерянные сведения', 'Часть заполненных полей профиля не найдена в черновике в исходной формулировке.', 'Сверьте черновик с профилем и восстановите пропущенное с согласия пользователя.');
  const expectedSections = [['О себе',p.summary], ['Текущее положение',p.currentStatus], ['Образование',p.education], ['Проекты и практика',p.projects], ['Ключевые навыки',p.skills]];
  if (expectedSections.some(([title,value]) => text(value) && !(resume.sections || []).some(section => section.title === title && (section.lines || []).includes(text(value))))) add('wrong-section', 'Проверьте расположение сведений', 'Данные профиля найдены не в соответствующих разделах черновика или отсутствуют.', 'Сверьте образование, проекты, навыки и другие сведения с их исходными разделами.');
  const remaining = [...(resume.sections || [])];
  const wrongJob = jobs.some(j => {
    if (![j.title, j.organization, j.start, j.end, j.details].some(value => text(value))) return false;
    const title = [text(j.title), text(j.organization)].filter(Boolean).join(' — ') || 'Опыт работы';
    const period = [text(j.start), text(j.end)].filter(Boolean).join(' — ');
    const index = remaining.findIndex(s => text(s.title) === title && (!period || (s.lines || []).includes(period)) && (!text(j.details) || (s.lines || []).includes(text(j.details))));
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
  if (wrongJob) add('job-attribution', 'Проверьте привязку опыта', 'Период, работодатель и описание хотя бы одного места не совпадают со связкой в профиле.', 'Сверьте каждую должность, организацию, даты и личные результаты, не приписывайте чужой опыт.');

  if (!text(p.summary)) add('summary', 'Добавьте краткое представление', 'В черновике нет раздела «О себе», предусмотренного шаблоном.', 'Укажите несколько подтверждённых фактов о цели и подходящем опыте; недостающие сведения можно оставить пустыми.');
  if (mode === 'grow' && !jobs.length) add('growth-evidence', 'Уточните опыт для роста', 'Для сценария роста пока не добавлено ни одного места работы.', 'Добавьте подтверждённый опыт или уточните, какой сценарий вам подходит.');
  if (mode === 'change' && !text(p.projects)) add('transfer-evidence', 'Проверьте переносимые навыки', 'Раздел проектов и практики пуст, поэтому связь прежнего опыта с новой ролью может быть неочевидной.', 'При наличии приведите подтверждённый пример задачи, полезной в новой сфере.');

  const vacancy = normalize(p.vacancy);
  if (vacancy) {
    add('vacancy-manual', 'Сверьте обязательные требования', 'Автоматический разбор не охватывает все условия вакансии и не подтверждает соответствие или прохождение ATS.', 'Сопоставьте каждое обязательное требование с подтверждёнными фактами и уточните неизвестное.');
    const experience = /(?:опыт(?:а)?\s+(?:работы\s+)?(?:от|не менее|минимум)\s*(\d{1,2})\s*(?:лет|года|год)|(?:от|не менее|минимум)\s*(\d{1,2})\s*(?:лет|года|год)\s+опыт[а-я]*)(?:$|\s|[.,;:])/u.exec(vacancy);
    if (experience) {
      const required = Number(experience[1] || experience[2]), months = experienceMonths(jobs, today);
      if (months === null) add('experience-unknown', 'Уточните требуемый стаж', `В вакансии найдена формулировка об опыте от ${required} лет, но имеющихся дат недостаточно для проверки.`, 'Проверьте контекст требования, уточните периоды и релевантность; не добавляйте неподтверждённый стаж.');
      else if (months < required * 12) add('experience-gap', 'Возможный разрыв по стажу', `В вакансии найдена формулировка об опыте от ${required} лет, а объединённая длительность указанных периодов меньше этого срока. Другая работа могла не быть указана.`, 'Проверьте контекст требования, уточните все периоды и какой опыт работодатель считает релевантным.');
      else add('experience-relevance', 'Проверьте релевантность стажа', `По месяцам указанные периоды могут составлять от ${required} лет, но точная продолжительность и их соответствие вакансии не установлены.`, 'Уточните точные даты, контекст требования и какие периоды работодатель засчитывает.');
    }
    if (/(?:руководств[а-я]*|управлени[а-я]*)\s+(?:команд[а-я]*|сотрудник[а-я]*|персонал[а-я]*)/u.test(vacancy)) add('leadership', 'Уточните руководство командой', 'В тексте вакансии упоминается руководство командой; автоматически установить требование и его подтверждение нельзя.', 'Проверьте контекст вакансии. Если такой опыт есть, опишите свою роль и масштаб; неизвестное оставьте открытым.');
    if (/опыт\s+(?:работы\s+)?(?:в\s+)?(?:hr|эйчар|кадров[а-я]*\s+служб[а-я]*)/iu.test(vacancy)) add('hr-experience', 'Уточните опыт в HR', 'В тексте вакансии упоминается опыт в HR; автоматически установить требование и его подтверждение нельзя.', 'Проверьте контекст вакансии, уточните опыт и не выдавайте переносимые навыки за работу в HR.');
    const workEvidence = normalize([p.summary, p.projects, ...jobs.map(job => job.details)].join(' '));
    if (/наставничеств[а-я]*/u.test(vacancy) && /(?:обучил[а-я]*|обучени[а-я]*|наставничеств[а-я]*)/u.test(workEvidence)) add('mentoring-context', 'Уточните опыт наставничества', 'В вакансии упоминается наставничество, а в описании опыта есть формулировка, связанная с обучением.', 'Уточните, что именно вы делали, для кого и в течение какого времени; не приравнивайте обучение к наставничеству без подтверждения.');
    if (/(?:разработк[а-я]*|разработать|разрабатыва[а-я]*)\s+(?:учебн[а-я]*\s+)?программ[а-я]*/u.test(vacancy) && /(?:разработ[а-я]*|создал[а-я]*)\s+(?:учебн[а-я]*\s+)?программ[а-я]*/u.test(normalize(p.projects))) add('program-context', 'Сверьте учебный проект с вакансией', 'В вакансии упоминается разработка программ; похожие слова есть в описании проекта.', 'Уточните задачи, личный вклад и результат проекта, а также подходит ли он под требования работодателя. Совпадение слов не подтверждает соответствие.');
  }
  return issues;
}
