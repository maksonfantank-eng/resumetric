globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('В тестах внешняя сеть отключена');
  if (options.headers.Authorization.includes('rejected')) return new Response('{}',{status:401});
  const body = JSON.parse(options.body);
  if (body.input.includes('ivan@example.test') || body.input.includes('999 111')) throw new Error('Неожиданные тестовые идентификаторы');
  return new Response(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text:'Тестовый ответ модели: расскажите о подтверждённом результате.'}]}]}),{status:200,headers:{'Content-Type':'application/json'}});
};
