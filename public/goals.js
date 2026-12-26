// Единая точка для счётчика посещаемости. Сам по себе файл ничего никуда не отправляет.
// Счётчик подключают после согласия посетителя: window.resumetricAnalyticsConsent = true; window.resumetricGoal = name => { /* передать цель */ };
// Передаётся только название цели: без имён, ответов и текста резюме.
export function goal(name) {
  if (globalThis.resumetricAnalyticsConsent !== true) return;
  try { globalThis.resumetricGoal?.(name); } catch { /* Ошибка счётчика не должна мешать работе. */ }
}
