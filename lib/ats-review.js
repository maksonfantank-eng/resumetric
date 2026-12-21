// Conservative local signals, not an ATS emulator or an eligibility decision.
const clean = value => String(value ?? '').trim();
const norm = value => clean(value).toLocaleLowerCase('ru').replace(/ё/g,'е');
export function assessVacancy(profile = {}) {
  const vacancy = clean(profile.vacancy);
  if (!vacancy) return {status:'not_checked',requirements:[],notice:'Добавьте текст вакансии: проверка требований не выполнена.'};
  const skills = clean(profile.skills).split(/[,;\n]+/).map(clean).filter(x=>x.length>=2);
  const allLines=vacancy.split(/[\n;.!?]+/u).map(clean).filter(Boolean);
  const lines=allLines.slice(0,20);
  const requirements=lines.map(text=>{
    const matches=skills.filter(skill=>norm(text).includes(norm(skill))).slice(0,10);
    return {text, matches, status:matches.length?'word_match':'needs_review'};
  });
  return {status:'manual_review',requirements,notice:'Проверка показывает только текстовые совпадения указанных навыков. Неизвестные требования и смысл совпадений нужно проверить вручную; прохождение ATS не гарантируется.'+(allLines.length>lines.length?' Показаны первые 20 фрагментов вакансии; остальные проверьте отдельно.':'')};
}
