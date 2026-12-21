// This rule-based module is deliberately local-only. It is not a guarantee of anonymisation.
export function mask(input, profile = {}) {
  let text = String(input ?? '');
  const mapping = {};
  let count = 0;
  const replace = (value, label) => {
    if (!value || value.length < 3) return;
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'giu');
    if (regex.test(text)) {
      const token = `[[${label}_${++count}]]`;
      mapping[token] = value;
      text = text.replace(regex, token);
    }
  };
  Object.entries(profile).forEach(([key, value]) => {
    if (typeof value === 'string') replace(value.trim(), key.toUpperCase().replace(/[^A-Z]/g, '') || 'FIELD');
  });
  const rules = [
    ['SECRET', /\bsk-[A-Za-z0-9_-]{16,}\b/g],
    ['EMAIL', /[\w.+-]+@[\w.-]+\.[a-zа-яё]{2,}/giu],
    ['PHONE', /(?<!\d)(?:\+7|8)[\s(\-]*\d{3}[\s)\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}(?!\d)/g],
    ['URL', /(?:https?:\/\/|www\.)[^\s]+/giu],
    ['SOCIAL', /(?<![\w])@[A-Za-z0-9_]{5,}/g],
    ['DOCUMENT', /(?<!\d)\d{3}[- ]?\d{3}[- ]?\d{3}[- ]?\d{2}(?!\d)/g],
    ['PASSPORT', /(?<!\d)\d{2}[ -]?\d{2}[ -]?\d{6}(?!\d)/g],
    ['TAX', /(?<!\d)\d{12}(?!\d)/g],
    ['DATE', /\b\d{2}\.\d{2}\.\d{4}\b/g]
  ];
  for (const [label, regex] of rules) text = text.replace(regex, value => {
    const token = `[[${label}_${++count}]]`;
    mapping[token] = value;
    return token;
  });
  return { text, mapping };
}

export function restore(text, mapping) {
  return Object.entries(mapping).reduce((result, [token, value]) => result.split(token).join(value), text);
}
