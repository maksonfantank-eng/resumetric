import { apiFetch } from './api.js';
import { asksForHelp, openingQuestion, coreQuestions } from './interview.js';
import { migrateConversation } from './conversation.js';
import { applyAnswers, collectAnswers, fieldLabels } from './answers.js';
import { readEntry } from './entry.js';
import { goal } from './goals.js';
const $ = selector => document.querySelector(selector);
const storage = 'resumetric-demo-v1';
let state;
try { state = JSON.parse(localStorage.getItem(storage)) || {}; } catch { state = {}; }
state.mode ||= 'grow'; state.messages ||= []; state.userId ||= crypto.randomUUID(); state.resume ||= {};
migrateConversation(state);
state.career ||= {role:state.resume.role || '',education:state.resume.education || '',jobs:[],projects:state.resume.experience || ''}; state.career.jobs ||= [];
const entry=readEntry(location.search);
if(entry.mode&&!state.messages.length)state.mode=entry.mode;
if(entry.promo)state.promo=entry.promo;
let selected=null, fileText='';
const save=()=>localStorage.setItem(storage,JSON.stringify(state));
save();
const billing={price:null}; let appliedPromo='';
delete state.paymentMessageCount;
const billingReady=apiFetch('/api/config').then(r=>{if(!r.ok)throw Error();return r.json();}).then(c=>{if(!Number.isFinite(c.price)||c.price<0)throw Error();billing.price=c.price;if(c.publicDemo){$('#publicDemoNotice').classList.remove('hidden');document.querySelectorAll('a[href="/admin"]').forEach(el=>el.classList.add('hidden'));}$('#paymentPrice').textContent=formatPrice(c.price);}).catch(()=>{$('#paymentError').textContent='Не удалось загрузить стоимость. Попробуйте обновить страницу.';});
function formatPrice(value){return `${value.toLocaleString('ru-RU')} ₽`;}
function renderPayment(){const show=Boolean(state.paymentOfferOpen&&!state.paid);$('#paymentPanel').classList.toggle('hidden',!show);if(show){$('#paymentOffer').classList.remove('hidden');$('#paymentSuccess').classList.add('hidden');}}
async function postPayment(url,data){const r=await apiFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw Error(result.error||'Не удалось выполнить запрос.');return result;}
let profileReady=Promise.resolve();
async function refreshPaymentStatus(){if(!state.consent)return;try{await profileReady;const result=await postPayment('/api/payment/status',{userId:state.userId});state.paid=result.paid;if(state.paid)state.paymentOfferOpen=false;save();renderPayment();}catch{$('#paymentError').textContent='Не удалось проверить статус тестовой оплаты.';}}
const setupPage={eyebrow:'ВАША ЦЕЛЬ',title:'Что привело вас сюда?',description:'Выберите направление — мы подстроим вопросы под вашу задачу.',options:[['start','Хочу создать резюме с нуля'],['grow','Хочу расти в своей профессии'],['change','Планирую сменить деятельность']]};
function showPage(name){for(const id of ['onboarding','setup','register','workspace']) $('#'+id).classList.toggle('hidden',id!==name);$('#homeMore').classList.toggle('hidden',name!=='onboarding');$('#welcomeHeader').classList.toggle('hidden',name==='workspace');document.body.classList.toggle('in-workspace',name==='workspace');window.scrollTo(0,0);}
function renderStep(){const p=setupPage;$('#setupEyebrow').textContent=p.eyebrow;$('#setupTitle').textContent=p.title;$('#setupDescription').textContent=p.description;$('#setupOptions').replaceChildren();selected=state.mode;for(const [value,label] of p.options){const b=document.createElement('button');b.className='setup-option'+(value===selected?' selected':'');b.textContent=label;b.onclick=()=>{selected=value;document.querySelectorAll('.setup-option').forEach(x=>x.classList.remove('selected'));b.classList.add('selected');};$('#setupOptions').append(b);}}
function enterWorkspace(){if(!state.consent){showPage('register');return;}state.onboarded=true;save();showPage('workspace');$('#modeSelect').value=state.mode;$('#openingQuestion').textContent=openingQuestion(state.mode);}
$('#begin').onclick=()=>{goal('start');renderStep();showPage('setup');};
for(const button of document.querySelectorAll('[data-start-mode]'))button.onclick=()=>{goal('start');state.mode=button.dataset.startMode;save();enterWorkspace();};
$('#restartOnboarding').onclick=()=>{showPanel();showPage('onboarding');};
$('#setupNext').onclick=()=>{state.mode=selected;enterWorkspace();};
$('#setupBack').onclick=()=>showPage('onboarding');
$('#skipSetup').onclick=()=>{state.mode=selected;enterWorkspace();};
$('#consentForm').onsubmit=async e=>{e.preventDefault();const name=$('#nameInput').value.trim();try{const r=await apiFetch('/api/demo-user',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:state.userId,name,consent:$('#consent').checked})});if(!r.ok)throw Error();state.name=name;state.consent=true;save();goal('registered');enterWorkspace();refreshPaymentStatus();}catch{$('#consentError').textContent='Не удалось создать профиль. Проверьте подключение к серверу.';}};
if(state.consent&&state.name){profileReady=apiFetch('/api/demo-user',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:state.userId,name:state.name,consent:true})}).then(r=>{if(!r.ok)throw Error();});refreshPaymentStatus();}
function appendMessage(role,text,persist=true){const wrap=document.createElement('div');wrap.className=`chat-message ${role}`;const avatar=document.createElement('span');avatar.className='message-mark';avatar.textContent=role==='assistant'?'✳':'Я';const content=document.createElement('div');const label=document.createElement('div');label.className='chat-message-label';label.textContent=role==='assistant'?'RESUMETRIC':'ВЫ';const bubble=document.createElement('div');bubble.className='chat-bubble';bubble.textContent=text;content.append(label,bubble);wrap.append(avatar,content);$('#messages').append(wrap);if(persist){state.messages.push({role,text});save();}$('#emptyState').classList.add('hidden');if(!$('#conversationView').classList.contains('hidden'))$('#chatScroll').scrollTop=$('#chatScroll').scrollHeight;}
function renderMessages(){$('#messages').replaceChildren();$('#emptyState').classList.toggle('hidden',state.messages.length>0);$('#openingQuestion').textContent=openingQuestion(state.mode);for(const m of state.messages)appendMessage(m.role,m.text,false);}
async function sendMessage(){const text=$('#messageInput').value.trim();if(!text||$('#send').disabled)return;if(!state.messages.length)appendMessage('assistant',openingQuestion(state.mode));const history=state.messages.slice(-80);const interviewTurn=state.messages.filter(m=>m.role==='user'&&!asksForHelp(m.text)).length;$('#messageInput').value='';if(!state.messages.some(m=>m.role==='user'))goal('first_answer');appendMessage('user',text);$('#send').disabled=true;$('#chatFeedback').textContent='Помощник готовит ответ…';try{const r=await apiFetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text,history,interviewTurn,mode:state.mode,consent:true,profile:{name:state.name||''},careerProfile:state.career})});const result=await r.json();if(!r.ok)throw Error(result.error||'Не удалось получить ответ.');appendMessage('assistant',result.reply);$('#chatFeedback').textContent='';renderDraftBar();save();}catch(error){$('#chatFeedback').textContent=error instanceof TypeError?'Не удалось связаться с локальным сервером.':error.message;}finally{$('#send').disabled=false;}}
$('#send').onclick=sendMessage;$('#messageInput').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}};
$('#modeSelect').onchange=e=>{state.mode=e.target.value;$('#openingQuestion').textContent=openingQuestion(state.mode);save();};
$('#paymentPromo').oninput=()=>{appliedPromo='';$('#promoMessage').textContent='';$('#paymentError').textContent='';if(billing.price!==null)$('#paymentPrice').textContent=formatPrice(billing.price);};
$('#applyPromo').onclick=async()=>{const promo=$('#paymentPromo').value.trim();if(!promo){$('#promoMessage').textContent='Введите промокод.';return;}$('#applyPromo').disabled=true;try{const result=await postPayment('/api/payment/quote',{promo});if($('#paymentPromo').value.trim().toUpperCase()!==result.promo)return;appliedPromo=result.promo;$('#paymentPrice').textContent=formatPrice(result.amount);$('#promoMessage').textContent=`Промокод применён: скидка ${result.discount}%.`;$('#paymentError').textContent='';}catch(error){appliedPromo='';if(billing.price!==null)$('#paymentPrice').textContent=formatPrice(billing.price);$('#promoMessage').textContent=error.message;}finally{$('#applyPromo').disabled=false;}};
$('#continueFree').onclick=()=>{state.paymentOfferOpen=false;state.paymentOfferClosed=true;save();renderPayment();};
$('#payButton').onclick=async()=>{await billingReady;if(billing.price===null){$('#paymentError').textContent='Не удалось загрузить стоимость. Попробуйте обновить страницу.';return;}if($('#paymentPromo').value.trim().toUpperCase()!==appliedPromo){$('#paymentError').textContent='Сначала примените промокод или очистите поле.';return;}goal('payment_click');$('#payButton').disabled=true;$('#paymentError').textContent='';try{await profileReady;const result=await postPayment('/api/payment',{userId:state.userId,promo:appliedPromo});state.paid=true;state.paymentOfferOpen=false;save();goal('payment_done');$('#paymentOffer').classList.add('hidden');$('#paymentSuccess').classList.remove('hidden');$('#paymentResult').textContent=`Тестовая сумма: ${formatPrice(result.amount)}.`;}catch(error){$('#paymentError').textContent=error.message||'Не удалось выполнить тестовую оплату.';}finally{$('#payButton').disabled=false;}};
$('#closePaymentSuccess').onclick=()=>renderPayment();
let currentPanel='', profileDraft=null, pendingAnswers=null, resumeRequest=0;
function readProfileForm(){const draft={...state.career};Object.entries(profileFields).forEach(([key,id])=>{draft[key]=$('#'+id).value;});draft.jobs=[...document.querySelectorAll('.job-editor')].map(box=>Object.fromEntries([...box.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value])));return draft;}
function showPanel(id=''){
  if(currentPanel==='profilePanel'&&id!=='profilePanel')profileDraft=readProfileForm();
  currentPanel=id;
  $('#conversationView').classList.toggle('hidden',!!id);
  for(const key of ['filePanel','profilePanel','resumePanel'])$('#'+key).classList.toggle('hidden',key!==id);
  for(const [button,panel] of [['chatViewButton',''],['profileEdit','profilePanel'],['resumeButton','resumePanel']]){const active=panel===id;$('#'+button).classList.toggle('active',active);if(active)$('#'+button).setAttribute('aria-current','page');else $('#'+button).removeAttribute('aria-current');}
  $('#chatScroll').scrollTop=0;
}
$('#chatViewButton').onclick=()=>showPanel();
$('#closeFile').onclick=()=>showPanel();$('#closeProfile').onclick=()=>showPanel();$('#closeResume').onclick=()=>showPanel();
$('#uploadButton').onclick=()=>$('#fileInput').click();
$('#fileInput').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024||!/\.(txt|docx|pdf)$/i.test(file.name)){$('#chatFeedback').textContent='Поддерживаются PDF, DOCX и TXT до 5 МБ.';return;}$('#chatFeedback').textContent='Читаем документ локально…';try{const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));const r=await apiFetch('/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,content:btoa(binary),consent:true})});const result=await r.json();if(!r.ok)throw Error(result.error);fileText=result.text;$('#fileList').textContent=`Прочитан: ${file.name}. Проверьте извлечённый текст.`;$('#extractedText').value=fileText;$('#chatFeedback').textContent='';showPanel('filePanel');}catch(error){$('#chatFeedback').textContent=error.message||'Не удалось прочитать файл.';}finally{e.target.value='';}};
const profileFields={fullName:'careerName',role:'careerRole',city:'careerCity',contacts:'careerContacts',currentStatus:'careerStatus',summary:'careerSummary',education:'careerEducation',projects:'careerProjects',skills:'careerSkills',vacancy:'careerVacancy'};
function renderJobs(jobs){const list=$('#jobsList');list.replaceChildren();jobs.forEach((job,index)=>{const box=document.createElement('div');box.className='job-editor';const head=document.createElement('div');head.className='section-label';const title=document.createElement('b');title.textContent=`Место работы ${index+1}`;const remove=document.createElement('button');remove.type='button';remove.className='text-button';remove.textContent='Убрать';remove.onclick=()=>box.remove();head.append(title,remove);box.append(head);for(const [field,label,placeholder] of [['title','Должность','Название должности'],['organization','Организация','Название организации'],['start','Начало','мм.гггг'],['end','Окончание','мм.гггг или н.в.'],['details','Задачи и результаты','Что сделали лично и что получилось']]){const wrapper=document.createElement('label');wrapper.textContent=label;const input=document.createElement(field==='details'?'textarea':'input');input.dataset.field=field;input.placeholder=placeholder;input.value=job[field]||'';if(field==='details')input.rows=3;wrapper.append(input);box.append(wrapper);}list.append(box);});}
function renderConversationSources(){
  const answers=state.messages.filter(m=>m.role==='user'&&m.text.trim());const root=$('#conversationAnswers');root.replaceChildren();$('#conversationSources').classList.toggle('hidden',!answers.length);
  for(const answer of answers){const box=document.createElement('div');box.className='answer-transfer';const text=document.createElement('p');text.textContent=answer.text;const select=document.createElement('select');select.setAttribute('aria-label','Поле для ответа');for(const [id,label] of [['careerSummary','О себе'],['careerRole','Желаемая должность'],['careerStatus','Текущее положение'],['careerEducation','Образование'],['careerProjects','Практика и проекты'],['careerSkills','Подтверждённые навыки'],['careerVacancy','Текст вакансии'],['jobDetails','Задачи последнего места работы']]){const option=document.createElement('option');option.value=id;option.textContent=label;select.append(option);}const button=document.createElement('button');button.type='button';button.className='outline';button.textContent='Добавить в поле';const status=document.createElement('span');status.setAttribute('role','status');button.onclick=()=>{const field=select.value==='jobDetails'?[...document.querySelectorAll('.job-editor textarea[data-field="details"]')].at(-1):document.getElementById(select.value);if(!field){status.textContent='Сначала добавьте место работы.';return;}const value=answer.text.trim();field.value=field.value.trim()?field.value.trim()+'\n'+value:value;status.textContent='Добавлено. Проверьте текст перед сохранением профиля.';};box.append(text,select,button,status);root.append(box);}
}
function openProfile(){if(currentPanel==='profilePanel')return;const profile=profileDraft||state.career;Object.entries(profileFields).forEach(([key,id])=>{$('#'+id).value=profile[key]||'';});$('#sourceDetails').classList.toggle('hidden',!fileText);$('#profileSource').value=fileText;renderJobs(profile.jobs);renderConversationSources();showPanel('profilePanel');}
// Собирает черновик из ответов: заполняет профиль и просит человека его проверить.
function renderDraftBar(){
  const {placed,answered}=collectAnswers(state.messages);
  $('#draftBar').classList.toggle('hidden',placed.length===0);
  $('#draftProgress').textContent=answered<coreQuestions?`Главные вопросы: ${answered} из ${coreQuestions}. Черновик можно собрать и раньше.`:'Главные вопросы пройдены. Соберите черновик или расскажите ещё.';
}
function buildDraft(){
  const result=applyAnswers(profileDraft||state.career,state.messages,pendingAnswers||state.usedAnswers||[]);
  profileDraft=result.career;pendingAnswers=result.used;goal('draft_built');openProfile();
  for(const field of result.fields){const target=field==='job'?$('#jobsList'):$('#'+profileFields[field]);target?.classList.add('from-answers');}
  const notice=$('#transferNotice');notice.classList.remove('hidden');
  notice.textContent=result.fields.length?`Мы перенесли ваши ответы: ${result.fields.map(field=>fieldLabels[field]).join(', ')}. Проверьте выделенные поля. В «Желаемой должности» оставьте только название, как в вакансии.`:'Новых ответов для переноса нет. Проверьте профиль и сохраните его.';
  if(result.left.length)notice.textContent+=` Не перенесено: ${result.left.length} — эти ответы можно добавить вручную ниже.`;
}
$('#buildDraft').onclick=buildDraft;
$('#profileEdit').onclick=openProfile;$('#fileToProfile').onclick=openProfile;$('#editResume').onclick=openProfile;
$('#addJob').onclick=()=>{const jobs=[...document.querySelectorAll('.job-editor')].map(box=>Object.fromEntries([...box.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value])));jobs.push({});renderJobs(jobs);};
$('#profileForm').onsubmit=e=>{e.preventDefault();Object.entries(profileFields).forEach(([key,id])=>{state.career[key]=$('#'+id).value.trim();});state.career.jobs=[...document.querySelectorAll('.job-editor')].map(box=>Object.fromEntries([...box.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value.trim()])));if(pendingAnswers)state.usedAnswers=pendingAnswers;pendingAnswers=null;save();document.querySelectorAll('.from-answers').forEach(el=>el.classList.remove('from-answers'));$('#transferNotice').classList.add('hidden');showResume();profileDraft=null;};
function appendQualityIssues(container, issues){
  if(!Array.isArray(issues)||!issues.length)return;
  const heading=document.createElement('b');heading.textContent='Проверка черновика';container.append(heading);
  const list=document.createElement('ul');
  for(const issue of issues){const item=document.createElement('li');const title=document.createElement('strong');title.textContent=issue.title+'. ';item.append(title,document.createTextNode(issue.detail+' '+issue.action));list.append(item);}
  container.append(list);
}
function appendVacancyReview(container, review){
  if(!review)return;
  const heading=document.createElement('b');heading.textContent='Сверка с вакансией и ATS';container.append(heading);
  const note=document.createElement('p');note.textContent=review.notice;container.append(note);
  if(review.requirements?.length){const list=document.createElement('ul');for(const item of review.requirements){const li=document.createElement('li');li.textContent=item.text+' — '+(item.matches.length?'найдены слова: '+item.matches.join(', ')+'; проверьте смысл и подтверждение':'совпадение не найдено; требуется ручная проверка');list.append(li);}container.append(list);}
}
async function showResume(){const request=++resumeRequest;showPanel('resumePanel');state.paymentOfferOpen=false;renderPayment();$('#resumePreview').replaceChildren();$('#vacancyHint').textContent='';$('#resumeWarnings').textContent='Собираем черновик…';$('#downloadResume').disabled=true;try{const r=await apiFetch('/api/resume',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:state.career,mode:state.mode,consent:true})});const data=await r.json();if(!r.ok)throw Error(data.error);if(request!==resumeRequest||currentPanel!=='resumePanel')return;const warnings=$('#resumeWarnings');warnings.replaceChildren();if(data.warnings.length){const heading=document.createElement('b');heading.textContent='Что ещё стоит уточнить';warnings.append(heading);const ul=document.createElement('ul');for(const item of data.warnings){const li=document.createElement('li');li.textContent=item;ul.append(li);}warnings.append(ul);}appendQualityIssues(warnings,data.qualityIssues);appendVacancyReview(warnings,data.atsReview);$('#vacancyHint').textContent=state.career.vacancy?(data.mentionedSkills.length?`В тексте вакансии упомянуты навыки из вашего профиля: ${data.mentionedSkills.join(', ')}. Это простое совпадение слов, проверьте требования самостоятельно.`:'Совпадений навыков по точным словам не найдено. Проверьте требования вакансии вручную.'):'';const preview=$('#resumePreview');preview.replaceChildren();if(data.name){const name=document.createElement('h3');name.textContent=data.name;preview.append(name);}const title=document.createElement(data.name?'h4':'h3');title.textContent=data.title;preview.append(title);if(data.contacts){const p=document.createElement('p');p.textContent=data.contacts;preview.append(p);}for(const section of data.sections){const h=document.createElement('h4');h.textContent=section.title;preview.append(h);for(const line of section.lines){const p=document.createElement('p');p.textContent=line;preview.append(p);}}if(request!==resumeRequest||currentPanel!=='resumePanel')return;$('#downloadResume').disabled=data.sections.length===0;offerPayment(data);goal('resume_opened');}catch{if(request===resumeRequest&&currentPanel==='resumePanel')$('#resumeWarnings').textContent='Не удалось собрать черновик. Проверьте локальный сервер.';}}
// Предложение показываем один раз и только рядом с готовым черновиком: человек уже видит, за что платит.
function offerPayment(resume){
  const ready=Boolean(state.career.role&&(state.career.projects||state.career.jobs.some(job=>job.details)))&&resume.sections.length>1;
  if(!ready||state.paid||state.paymentOfferClosed)return renderPayment();
  if(!state.sawPaymentOffer)goal('payment_offer');
  state.sawPaymentOffer=true;
  state.paymentOfferOpen=true;save();renderPayment();
  if(state.promo&&!$('#paymentPromo').value){$('#paymentPromo').value=state.promo;billingReady.then(()=>$('#applyPromo').click());}
}
$('#resumeButton').onclick=()=>{
  const hasDraft=state.career.role || state.career.summary || state.career.education || state.career.projects || state.career.skills || state.career.jobs.some(job=>job.title||job.details);
  if(!hasDraft&&collectAnswers(state.messages).placed.length)buildDraft();
  else if(!hasDraft)openProfile();
  else showResume();
};
function resumeFileName(){const parts=[String(state.career.fullName||'').split(/\s+/)[0],state.career.role].map(part=>String(part||'').replace(/[^\p{L}\p{N} -]/gu,'').trim().slice(0,40)).filter(Boolean);return `${parts.join('_').replace(/\s+/g,'_')||'Резюме'}.docx`;}
$('#downloadResume').onclick=async()=>{const r=await apiFetch('/api/resume.docx',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:state.career,mode:state.mode,consent:true})});if(!r.ok){$('#resumeWarnings').textContent='Не удалось создать файл.';return;}const url=URL.createObjectURL(await r.blob());const link=document.createElement('a');link.href=url;link.download=resumeFileName();link.click();goal('docx_downloaded');setTimeout(()=>URL.revokeObjectURL(url),1000);};
renderMessages();renderDraftBar();state.paymentOfferOpen=false;renderPayment();$('#modeSelect').value=state.mode;if(state.onboarded&&state.consent)showPage('workspace');else if(state.onboarded||entry.mode)showPage('register');
