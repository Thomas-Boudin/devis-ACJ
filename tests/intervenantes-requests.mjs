import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const deps = path.resolve('tests',process.env.ACJ_DOM_TEST_DEPS || '../../dom-test/node_modules');
const require = createRequire(path.join(deps,'acj-requests-test.cjs'));
const { JSDOM } = require(path.join(deps,'jsdom/lib/api.js'));
const pause = () => new Promise(resolve=>setTimeout(resolve,25));
const row = { id:'77f0dd0b-8754-40cd-8b6c-18cdfeb25159',year:'2026',employee_id:'22',employee_label:'Salariée fixture',kind:'leave',leave_type:'paid',full_day:true,start_date:'2027-01-04',end_date:'2027-01-08',start_time:'00:00',end_time:'24:00',note:'Message privé fixture',status:'pending',version:2,created_at:'2026-11-30T11:00:00Z',history:[],attachment:{name:'Justificatif.pdf',type:'application/pdf',size:20}};
async function fixture(admin=false,sourceReady=true,fullDay=true) {
 const dom=new JSDOM('<!doctype html><head></head><body><section id="login" hidden></section><main id="app"><div class="top"><h1>Ma journée</h1><button id="logout">Quitter</button></div><button id="passwordAccessOpen">Accès salariés</button><div id="list">Planning fixture</div><nav class="bottomNav"><button class="navItem">Aujourd’hui</button><button class="navItem">Planning</button><button class="navItem">Liaison</button><button class="navItem">Paie</button><button class="navItem" id="requestsNav">Demandes</button></nav></main></body>',{url:'https://acj-intervenantes.vercel.app/',runScripts:'dangerously'});
 const w=dom.window,calls=[],downloads=[];let documents=[{...structuredClone(row),full_day:fullDay}],fileResolve;
 await pause(); w.ACJ_INTERVENANTES_ROLE=admin?'admin':'intervenante';
 w.localStorage.setItem('acj_intervenantes_google_token','acjs1.fixture');
 w.URL.createObjectURL=()=>{downloads.push('created');return 'blob:fixture';};w.URL.revokeObjectURL=()=>downloads.push('revoked');
 w.HTMLAnchorElement.prototype.click=function(){downloads.push('download');};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;}; w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.AbortController=AbortController;
 w.fetch=async(url,init={})=>{
  const action=new URL(url).searchParams.get('action'),body=init.body?JSON.parse(init.body):null;calls.push({action,body,init});
  assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');
  let data={ok:true};
  if(action==='requests_info')data={...data,can_manage:admin,can_create:true,employee:{id_employee:'11',label:'Moi fixture'}};
  if(action==='requests_list')data.requests=documents;
  if(action==='requests_create'){const created={...row,...body,id:body.id,employee_id:'11',employee_label:'Moi fixture',attachment:null};documents=[created];data.request=created;}
  if(action==='requests_decide'){data.request={...row,status:body.decision==='approve'?'approved':'rejected',ogust_id:body.decision==='approve'?'501':'',version:3};documents=[data.request];}
  if(action==='requests_options'){data.options=[{value:'Y',label:'Congé payé',available:sourceReady}];data.supports_full_days=true;data.full_day_only=true;}
  if(action==='requests_file')return new Promise(resolve=>{fileResolve=()=>resolve(new Response('%PDF-fixture',{headers:{'Content-Type':'application/pdf'}}));});
  if(action==='payslip_access')data.can_view_others=false;
  if(action==='payslip_list')data={...data,employee:{id_employee:'11',label:'Moi fixture'},documents:[]};
  return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 };
 w.eval(fs.readFileSync('intervenantes/payslips.js','utf8'));w.eval(fs.readFileSync('intervenantes/requests.js','utf8'));
 return {dom,w,calls,downloads,releaseFile:()=>fileResolve?.(),open:async()=>{w.document.getElementById('requestsNav').click();await pause();},close:()=>w.close()};
}
{
 const f=await fixture(true,true,false);try{
  await f.open();[...f.w.document.querySelectorAll('#requestsList button')].find(b=>b.textContent==='Valider').click();await pause();
  const form=f.w.document.querySelector('.requestForm');assert.equal(form.querySelector('button[type=submit]').disabled,true);assert.match(form.textContent,/plage horaire nécessite une vérification/);
  form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await pause();assert.equal(f.calls.filter(c=>c.action==='requests_decide').length,0,'An unsupported hourly request stays pending');
 }finally{f.close();}
}
{
 const f=await fixture();try{
  assert.equal(f.calls.length,0,'Private requests are not fetched until their tab opens');await f.open();
  assert.equal(f.w.document.getElementById('app').dataset.acjView,'requests');
  assert.equal(f.w.document.getElementById('requestsScope').parentElement.hidden,true);
  assert.ok(![...f.w.document.querySelectorAll('#requestsList button')].some(b=>b.textContent==='Valider'));
  f.w.document.getElementById('requestsNew').click();
  const form=f.w.document.querySelector('.requestForm');form.elements.start_date.value='2027-01-04';form.elements.end_date.value='2027-01-08';
  form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await pause();await pause();
  const posts=f.calls.filter(c=>c.action==='requests_create');assert.equal(posts.length,1);assert.equal(posts[0].body.kind,'leave');assert.equal(posts[0].body.full_day,true);assert.ok(!('employee_id' in posts[0].body));
  assert.equal(f.w.localStorage.length,1,'Requests and their attachments are never persisted in local storage');
 }finally{f.close();}
}
{
 const f=await fixture(true);try{
  await f.open();const approve=[...f.w.document.querySelectorAll('#requestsList button')].find(b=>b.textContent==='Valider');assert.ok(approve);approve.click();
  const form=f.w.document.querySelector('.requestForm');assert.match(form.textContent,/ajoute cette absence dans Ogust/);
  await pause();
  form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await pause();
  const decision=f.calls.find(c=>c.action==='requests_decide');assert.equal(decision.body.employee_id,'22');assert.equal(decision.body.confirm,true);
  f.w.document.getElementById('requestsScope').value='all';f.w.document.getElementById('requestsScope').dispatchEvent(new f.w.Event('change'));await pause();
  assert.match(f.w.document.getElementById('requestsList').textContent,/Absence enregistrée dans Ogust/);
 }finally{f.close();}
}
{
 const f=await fixture(true,false);try{
  await f.open();[...f.w.document.querySelectorAll('#requestsList button')].find(b=>b.textContent==='Valider').click();await pause();
  const form=f.w.document.querySelector('.requestForm'),submit=form.querySelector('button[type=submit]');
  assert.equal(submit.disabled,true,'Unavailable paid leave templates cannot be approved');assert.match(form.textContent,/aucun modèle Ogust utilisable/);
  form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await pause();assert.equal(f.calls.filter(c=>c.action==='requests_decide').length,0);
 }finally{f.close();}
}
{
 const f=await fixture();try{
  await f.open();const download=[...f.w.document.querySelectorAll('#requestsList button')].find(b=>b.textContent==='Télécharger le justificatif');download.click();
  f.w.document.querySelectorAll('.navItem')[3].click();await pause();f.releaseFile();await pause();
  assert.equal(f.w.document.getElementById('requestsPanel').hidden,true);assert.equal(f.w.document.getElementById('app').dataset.acjView,'payslips');assert.equal(f.downloads.length,0,'A pending private attachment cannot download after switching tabs');
  await f.open();f.w.localStorage.removeItem('acj_intervenantes_google_token');f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));
  assert.equal(f.w.document.getElementById('requestsList').textContent,'');assert.equal(f.w.document.querySelector('.requestSheet'),null);
 }finally{f.close();}
}
console.log('Intervenantes requests UI: OK (private lazy reads, employee/admin controls, one submission, explicit Ogust approval, attachments suppressed after navigation/logout, no private local persistence)');

