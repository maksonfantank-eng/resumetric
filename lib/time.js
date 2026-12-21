export function moscowMonth(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone:'Europe/Moscow', year:'numeric', month:'2-digit' }).formatToParts(new Date(value));
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}`;
}
