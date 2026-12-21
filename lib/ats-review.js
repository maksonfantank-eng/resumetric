// Conservative local signals, not an ATS emulator or an eligibility decision.
const clean = value => String(value ?? '').trim();
const norm = value => clean(value).toLocaleLowerCase('ru').replace(/ё/g,'е');
export function matchingSkills(text, skills) {
  const normalizedText = norm(text);
  return clean(skills).split(/[,;\n]+/).map(clean).filter(skill => {
    if (!skill) return false;
    const literal = norm(skill).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Keep programming-language suffixes and Unicode words intact.
    const boundary = '[\\p{L}\\p{M}\\p{N}_+#]';
    return new RegExp(`(?<!${boundary})${literal}(?!${boundary})`, 'u').test(normalizedText);
  });
}
export function assessVacancy(profile = {}) {
  const vacancy = clean(profile.vacancy);
  if (!vacancy) return {status:'not_checked',requirements:[],notice:'Добавьте текст вакансии: проверка требований не выполнена.'};
  const allLines=vacancy.split(/[\n;]+|[.!?](?=\s|$)/u).map(clean).filter(Boolean);
  const lines=allLines.slice(0,20);
  const requirements=lines.map(text=>{
    const matches=matchingSkills(text,profile.skills).slice(0,10);
    return {text, matches, status:matches.length?'word_match':'needs_review'};
  });
  return {status:'manual_review',requirements,notice:'Проверка показывает только текстовые совпадения указанных навыков. Неизвестные требования и смысл совпадений нужно проверить вручную; прохождение ATS не гарантируется.'+(allLines.length>lines.length?' Показаны первые 20 фрагментов вакансии; остальные проверьте отдельно.':'')};
}
