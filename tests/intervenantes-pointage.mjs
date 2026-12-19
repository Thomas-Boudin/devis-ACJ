import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules');
const require=createRequire(path.join(deps,'pointage-test.cjs'));
const {JSDOM}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const indexedDB=new IDBFactory();
const company=process.env.ACJ_TEST_COMPANY==='lens'?'lens':'acj';
const appRoot=new URL(company==='lens'?'../intervenantes/lens/':'../intervenantes/',import.meta.url);
const storagePrefix=company==='lens'?'acj_lens_intervenantes_':'acj_intervenantes_';
const apiPath=company==='lens'?'/api/intervenante-lens':'/api/intervenante-pilot';
const script=fs.readFileSync(new URL('pointage-local.js',appRoot),'utf8');
const html=fs.readFileSync(new URL('index.html',appRoot),'utf8').replace(/<script[^>]+src=[\s\S]*?<\/script>/g,'');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const samplePhoto='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,...Array(32).fill(0),255,217]).toString('base64');
let clock=Date.parse('2026-10-07T09:00:00Z'),offline=false,away=false,availability=false,loseNext=false,rejectPost=false,legacyReceipt=false,failSync=false,pausedSync=null,nativeStatus=null,nativeSyncStatus=null,automaticStatus=null,automaticSyncStatus=null;const sent=[],syncCalls=[],arrivals=new Map(),finishes=new Map(),reviews=new Map();
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date(clock));
const makeState=id=>{const start=arrivals.get(id),stop=finishes.get(id),forgotten=stop?.type==='forgotten_stop',native=forgotten?{status:'review_required',confirmed:false,error:'POINTAGE_FORGOTTEN_REVIEW_REQUIRED'}:nativeStatus||(!legacyReceipt?{status:stop?'confirmed':'waiting_for_stop',confirmed:!!stop}:null),confirmed=native?.status==='confirmed'&&native.confirmed===true;return {service_id:id,employee_id:'11',scheduled_date:start.scheduled_date,status:stop?'completed':'active',started_at:start.occurred_at,ended_at:forgotten?new Date(Date.parse(stop.reported_end_local+'Z')-120*60000).toISOString():stop?.occurred_at,start_event_id:start.event_id,stop_event_id:stop?.event_id,start_photo:!!start.photo,end_photo:!!stop?.photo,ogust_synced:legacyReceipt||confirmed,ogust_destination:legacyReceipt?'ordre_de_mission':confirmed?'telegestion':null,...(!legacyReceipt?{pointage_destination:'telegestion'}:{}),validated:false,duration_minutes:stop?2:null,scheduled_start:start.scheduled_date.replace(/-/g,'')+'0800',scheduled_end:start.scheduled_date.replace(/-/g,'')+'1800',...(forgotten?{forgotten_stop:{status:reviews.has(id)?'reviewed':'review_required',reason:stop.reason,reported_end_local:stop.reported_end_local,submitted_at:stop.occurred_at,...(reviews.has(id)?{review_note:reviews.get(id).note}:{})}}:{}),...(native?{telegestion:native}:{}),...(automaticStatus?{automatic_realization:automaticStatus}:{})};};
function setup(email='employee@example.test',role='intervenante',withPlanning=true,serviceId='101'){
  const errors=[];
  const dom=new JSDOM(html,{url:'https://thomas-boudin.github.io/devis-ACJ/intervenantes/'+(company==='lens'?'lens/':''),runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
    w.indexedDB=indexedDB;w.structuredClone=structuredClone;w.AbortSignal=AbortSignal;w.meaningfulOgustNote=value=>String(value||'');
    w.Date=class extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
    Object.defineProperty(w.navigator,'onLine',{get:()=>!offline});
    Object.assign(w.URL,{createObjectURL:()=> 'blob:test-photo',revokeObjectURL(){}});
    w.Image=class{width=4000;height=3000;set src(value){setTimeout(()=>this.onload(),0);}};
    w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});w.HTMLCanvasElement.prototype.toDataURL=()=>samplePhoto;
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
    w.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}};
    w.fetch=async(input,init={})=>{const url=new URL(String(input)),action=url.searchParams.get('action');assert.equal(url.origin,'https://acj-ogust-proxy.vercel.app');assert.equal(url.pathname,apiPath,'Each company sends its pointage and native readbacks to its own route');if(offline)throw Error('offline');assert.ok(init.headers.Authorization.startsWith('Bearer acjs1.'));
      if(action==='pointage_day'){const day=url.searchParams.get('date'),active=[...arrivals.keys()].find(id=>!finishes.has(id)),activeState=active?makeState(active):null;return new Response(JSON.stringify({ok:true,pointages:[...arrivals.keys()].map(makeState).filter(s=>s.scheduled_date===day),absences:away?[{start_date:today().replace(/-/g,'')+'0000',end_date:today().replace(/-/g,'')+'2359'}]:[],availability_warnings:availability?[{start_date:'202609141600',end_date:'202612272400'}]:[],active:activeState?{service_id:activeState.service_id,scheduled_date:activeState.scheduled_date,event_id:activeState.start_event_id}:null,...(activeState&&activeState.scheduled_date!==day?{active_pointage:activeState}:{})}));}
      if(action==='pointage'){const payload=JSON.parse(init.body);sent.push(payload);if(payload.type==='forgotten_review'){reviews.set(payload.service_id,payload);return new Response(JSON.stringify({ok:true,state:makeState(payload.service_id)}));}if(rejectPost)return new Response(JSON.stringify({ok:false,error:'POINTAGE_EMPLOYEE_ABSENT'}),{status:409});(payload.type==='start'?arrivals:finishes).set(payload.service_id,payload);if(loseNext){loseNext=false;throw Error('response lost');}legacyReceipt=false;return new Response(JSON.stringify({ok:true,state:makeState(payload.service_id)}));}
      if(action==='pointage_sync'){const payload=JSON.parse(init.body);assert.equal(init.method,'POST');assert.deepEqual(Object.keys(payload).sort(),['confirm','employee_id','scheduled_date','service_id']);assert.equal(payload.confirm,true);syncCalls.push(payload);if(failSync)return new Response(JSON.stringify({ok:false,error:'POINTAGE_OGUST_NOT_CONFIRMED'}),{status:503});if(nativeSyncStatus)nativeStatus=nativeSyncStatus;if(automaticSyncStatus)automaticStatus=automaticSyncStatus;legacyReceipt=false;const state=makeState(payload.service_id);if(pausedSync)await pausedSync;return new Response(JSON.stringify({ok:true,state}));}
      if(action==='pointage_validate'){const body=JSON.parse(init.body);assert.equal(body.confirm,true);sent.push({type:'validate',...body});return new Response(JSON.stringify({ok:true,state:{...makeState(body.service_id),validated:true}}));}
      if(action==='pointage_photo')return new Response(Buffer.from(samplePhoto.split(',')[1],'base64'),{headers:{'Content-Type':'image/jpeg'}});
      return new Response(JSON.stringify({ok:true}));
    };
    w.addEventListener('error',e=>errors.push(e.message));w.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
  }});
  // This suite mounts an already-authenticated pointage screen; onboarding is tested separately.
  const w=dom.window;const token='acjs1.'+Buffer.from(JSON.stringify({email})).toString('base64url')+'.fixture';w.sessionStorage.setItem(storagePrefix+'google_token',token);w.document.getElementById('employee').innerHTML='<option value="11">Intervenante test</option>';w.document.getElementById('app').hidden=false;w.ACJ_INTERVENANTES_ROLE=role;w.loadPlanning=()=>{};
  w.eval(script);
  const render=()=>w.render(withPlanning?[{id_service:serviceId,id_employee:'11',status:'A',start_date:today().replace(/-/g,'')+'0800',end_date:today().replace(/-/g,'')+'1800',start_time:'08:00',end_time:'18:00',customer:{name:'Client test'},product:{label:'Ménage'}}]:[]);render();
  return {dom,w,errors,render};
}
async function settle(condition,description){for(let n=0;n<100;n++){if(condition())return;await pause(20);}throw Error('Timeout: '+description);}
async function readStore(name){const database=await new Promise((resolve,reject)=>{const r=indexedDB.open(storagePrefix+'pointage_v2',1);r.onsuccess=()=>resolve(r.result);r.onerror=reject;});return new Promise(resolve=>{const r=database.transaction(name).objectStore(name).getAll();r.onsuccess=()=>{database.close();resolve(r.result);};});}
function selectPhoto(w,type='image/jpeg'){const input=w.document.querySelector('dialog input[type=file]');Object.defineProperty(input,'files',{configurable:true,value:[new w.File(['fixture'],'photo.jpg',{type})]});input.dispatchEvent(new w.Event('change'));}
async function takePhotoAndConfirm(w){const d=w.document.querySelector('dialog'),input=d.querySelector('input[type=file]');assert.equal(input.getAttribute('capture'),'environment');assert.equal(input.required,true);assert.match(d.querySelector('label').textContent,/obligatoire/);assert.equal(d.querySelector('.confirm').disabled,true,'Start and end both require a prepared photo');selectPhoto(w);await settle(()=>!d.querySelector('.confirm').disabled,'photo compression');d.querySelector('.confirm').click();await settle(()=>!w.document.querySelector('dialog'),'capture persisted');}

let session=setup();await settle(()=>!session.w.document.querySelector('.pointage').disabled,'first day');
offline=true;session.w.document.querySelector('.pointage').click();
{
  const d=session.w.document.querySelector('dialog'),confirm=d.querySelector('.confirm');
  assert.equal(confirm.disabled,true);confirm.click();assert.equal(d.isConnected,true,'A photo-less click cannot start the service');
  await confirm.onclick();assert.match(d.querySelector('.error').textContent,/Prenez une photo/);
  assert.equal((await readStore('events')).length,0);assert.equal(sent.length,0,'A photo-less start is never queued or transmitted');
  selectPhoto(session.w);await settle(()=>!confirm.disabled,'valid preview before replacing it');
  selectPhoto(session.w,'application/pdf');await settle(()=>d.querySelector('.error').textContent.includes('ne peut pas être lue'),'invalid replacement photo');
  assert.equal(confirm.disabled,true);assert.equal(d.querySelector('img').hidden,true,'A failed replacement cannot reuse the previous photo');
  await confirm.onclick();assert.equal((await readStore('events')).length,0);
}
await takePhotoAndConfirm(session.w);
assert.match(session.w.document.querySelector('.pointageDescription').textContent,/en attente d’envoi/);assert.equal(sent.length,0);
let events=await readStore('events');assert.equal(events.length,1);assert.equal(events[0].photo,samplePhoto);assert.equal(events[0].type,'start');
clock+=120000;session.w.document.querySelector('.pointage').click();await takePhotoAndConfirm(session.w);events=await readStore('events');assert.equal(events.length,2);assert.equal(events[1].photo,samplePhoto);assert.equal(session.w.document.querySelector('.pointage').disabled,true,'A completed service cannot be restarted');
assert.deepEqual(session.errors,[]);session.dom.window.close();

offline=false;loseNext=true;session=setup();await settle(()=>sent.length===1,'retry after reload');assert.equal((await readStore('events')).length,2,'Lost response keeps both events');assert.match(session.w.document.querySelector('.pointageDescription').textContent,/en attente d’envoi/);
session.w.document.querySelector('.pointageTools button:last-child').click();await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Ogust : Télégestion'),'confirmed visible end');
assert.equal((await readStore('events')).length,0);assert.deepEqual(sent.map(e=>e.type),['start','start','stop']);assert.equal(sent[0].event_id,sent[1].event_id,'Retries use the same idempotency key');
session.w.document.querySelector('.pointageTools button').click();await settle(()=>session.w.document.querySelector('dialog img'),'private photo fetched');session.w.document.querySelector('dialog .cancel').click();assert.deepEqual(session.errors,[]);session.dom.window.close();

session=setup('admin@example.test','admin');await settle(()=>session.w.document.querySelector('.pointageValidate'),'admin review action');session.w.document.querySelector('.pointageValidate').click();const before=sent.length;session.w.document.querySelector('dialog .cancel').click();assert.equal(sent.length,before,'Cancel never changes Ogust billing');session.w.document.querySelector('.pointageValidate').click();session.w.document.querySelector('dialog .confirm').click();await settle(()=>!session.w.document.querySelector('dialog'),'manager validation');assert.equal(sent.at(-1).type,'validate');assert.match(session.w.document.querySelector('.pointageDescription').textContent,/Heures validées/);assert.deepEqual(session.errors,[]);session.dom.window.close();

{
  const originalStop=finishes.get('101');finishes.delete('101');legacyReceipt=false;const priorSync=syncCalls.length,priorSent=sent.length;
  session=setup('native-arrival@example.test');await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Début enregistré'),'Arrival retained in the application');
  assert.equal(syncCalls.length,priorSync,'Arrival is not repeatedly submitted while waiting for the end');assert.match(session.w.document.querySelector('.pointageDescription').textContent,/envoi à la fin/);assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('confirmés'));
  session.w.document.querySelector('.pointage').click();await takePhotoAndConfirm(session.w);await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Ogust : Télégestion')&&session.w.document.querySelector('.pointage').textContent.includes('TERMINÉE'),'Pair is confirmed in native Télégestion after the finish');
  assert.equal(sent.length,priorSent+1);assert.equal(sent.at(-1).type,'stop');assert.deepEqual(session.errors,[]);session.dom.window.close();finishes.set('101',originalStop);
}

{
 legacyReceipt=true;let release;pausedSync=new Promise(resolve=>release=resolve);const before=syncCalls.length;session=setup('legacy-destination@example.test','admin');
 await settle(()=>syncCalls.length===before+1,'Old mission-note receipt is being reconciled');assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Pointages confirmés'),'Old ogust_synced/order-of-mission metadata cannot claim a native receipt');assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Ordre de mission'));assert.equal(session.w.document.querySelector('.pointageValidate'),null);
 release();pausedSync=null;await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Ogust : Télégestion'),'Actual native confirmation shown after reconciliation');assert.deepEqual(session.errors,[]);session.dom.window.close();
}
legacyReceipt=true;const beforeMigration=sent.length,priorMigrationCalls=syncCalls.length;session=setup('migration@example.test','admin');await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Ogust : Télégestion'),'Legacy note-only evidence reconciled with native Télégestion');assert.equal(syncCalls.length,priorMigrationCalls+1);assert.equal(sent.length,beforeMigration,'Migration never creates a new clock or validates billed hours');session.render();await pause(120);assert.equal(syncCalls.length,priorMigrationCalls+1,'Refresh does not duplicate a confirmed native pair');assert.deepEqual(session.errors,[]);session.dom.window.close();
legacyReceipt=true;failSync=true;session=setup('migration-failure@example.test','admin');await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('n’a pas été confirmé'),'unconfirmed copy shown honestly');assert.equal(session.w.document.querySelector('.pointageValidate'),null,'A legacy mission-note receipt cannot authorize hour validation');failSync=false;session.w.document.querySelector('.pointageSync').click();await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Ogust : Télégestion'),'explicit migration retry');assert.equal(sent.length,beforeMigration);assert.deepEqual(session.errors,[]);session.dom.window.close();
{
  const beforeHistory=sent.length;session=setup('history@example.test','admin',false);
  await settle(()=>session.w.document.querySelector('#pointageHistory .pointageDescription')?.textContent.includes('Ogust : Télégestion'),'recorded pointage remains visible without a planned service');
  const doc=session.w.document;assert.equal(doc.querySelector('#list .empty').hidden,true);assert.match(doc.querySelector('#pointageHistory h3').textContent,/08:00 à 18:00/);assert.equal(doc.querySelectorAll('#pointageHistory .pointageTools button').length,2,'Both existing photos remain available');assert.equal(doc.querySelector('.pointage'),null,'Missing planned service cannot be started or stopped');assert.equal(doc.querySelector('.pointageValidate'),null,'No billing action for a service missing from the current planning');
  doc.querySelector('#pointageHistory .pointageTools button').click();await settle(()=>doc.querySelector('dialog img'),'private historical photo fetched');doc.querySelector('dialog .cancel').click();assert.equal(sent.length,beforeHistory,'Viewing history does not create a clock or validate hours');
  session.render();await pause(80);assert.equal(doc.querySelectorAll('#pointageHistory').length,1,'Repeated refresh does not duplicate history');
  doc.getElementById('employee').innerHTML='<option value="22">Autre intervenante</option>';session.render();await pause(80);assert.equal(doc.getElementById('pointageHistory'),null,'Do not display the previous employee’s pointages');assert.equal(doc.querySelector('#list .empty').hidden,false);
  assert.deepEqual(session.errors,[]);session.dom.window.close();
}
{
  nativeStatus={status:'connection_required',confirmed:false,error:'POINTAGE_NATIVE_CONNECTION_REQUIRED'};const before=syncCalls.length;session=setup('native-connect@example.test');
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('connexion Ogust à terminer'),'Native connection requirement displayed');
  assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Télégestion confirmée'));assert.equal(syncCalls.length,before,'An unconfigured connection is not polled by repeated writes');assert.equal(session.w.document.querySelectorAll('.pointageTools button').length,2,'Photos remain available');assert.deepEqual(session.errors,[]);session.dom.window.close();
}
{
  nativeStatus={status:'pending',confirmed:false};nativeSyncStatus={status:'confirmed',confirmed:true};const before=syncCalls.length,priorClocks=sent.length;session=setup('native-confirm@example.test');
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Ogust : Télégestion'),'Native server receipt displayed');assert.equal(syncCalls.length,before+1);assert.equal(sent.length,priorClocks,'Sync uses existing immutable clocks');session.render();await pause(100);assert.equal(syncCalls.length,before+1,'Confirmed native receipt stops retransmission');assert.deepEqual(session.errors,[]);session.dom.window.close();nativeSyncStatus=null;
}
{
  nativeStatus={status:'review_required',confirmed:false,error:'POINTAGE_NATIVE_UNCERTAIN'};const before=syncCalls.length;session=setup('native-uncertain@example.test');await settle(()=>session.w.document.querySelector('.pointageSync'),'Uncertain native upload can be reviewed');
  assert.match(session.w.document.querySelector('.pointageDescription').textContent,/Aucun second pointage/);assert.equal(syncCalls.length,before,'An uncertain native insert is not automatically replayed');session.w.document.querySelector('.pointageSync').click();await settle(()=>syncCalls.length===before+1&&session.w.document.querySelector('.pointageSync')?.disabled===false,'Explicit readback review completed');assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Pointages confirmés'));assert.deepEqual(session.errors,[]);session.dom.window.close();nativeStatus=null;
}
{
  nativeStatus={status:'confirmed',confirmed:true};automaticStatus={status:'pending',confirmed:false,policy:'endpoints-10-minutes-v1'};automaticSyncStatus={status:'confirmed',confirmed:true,source:'automatic',policy:'endpoints-10-minutes-v1'};
  const priorSync=syncCalls.length,priorSent=sent.length;session=setup('automatic-realized@example.test','admin');
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Réalisée automatiquement dans Ogust'),'Status-only realization displayed after authenticated sync');
  assert.equal(syncCalls.length,priorSync+1);assert.equal(sent.length,priorSent,'Policy reconciliation never invents a clock or calls billing validation');assert.match(session.w.document.querySelector('.pointageDescription').textContent,/horaires prévus conservés/);assert.match(session.w.document.querySelector('.pointageDescription').textContent,/Télégestion confirmée/);assert.equal(session.w.document.querySelector('.pointageValidate'),null,'No second manual hour/billing validation for an automatically realized service');assert.equal(session.w.document.querySelectorAll('.pointageTools button').length,2,'Both photo controls remain available');
  session.render();await pause(100);assert.equal(syncCalls.length,priorSync+1,'A receipt stops policy retries');assert.deepEqual(session.errors,[]);session.dom.window.close();automaticSyncStatus=null;
}
{
  automaticStatus={status:'review_required',confirmed:false,error:'POINTAGE_AUTO_TOLERANCE_EXCEEDED',policy:'endpoints-10-minutes-v1'};const before=syncCalls.length;session=setup('outside-tolerance@example.test','admin');
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Écart supérieur à 10 minutes'),'Outside tolerance is assigned to agency review');assert.equal(syncCalls.length,before,'The app cannot force a new status write for an excessive difference');assert.ok(session.w.document.querySelector('.pointageValidate'),'Manual agency review remains available');assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Réalisée automatiquement'));assert.deepEqual(session.errors,[]);session.dom.window.close();
}
{
  automaticStatus={status:'review_required',confirmed:false,error:'POINTAGE_AUTO_UNCERTAIN',policy:'endpoints-10-minutes-v1'};const before=syncCalls.length;session=setup('uncertain-realization@example.test');
  await settle(()=>session.w.document.querySelector('.pointageSync'),'Unconfirmed status offers explicit reconciliation');assert.equal(syncCalls.length,before,'An uncertain write is not retried automatically');assert.match(session.w.document.querySelector('.pointageSync').textContent,/Vérifier le statut Ogust/);assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Réalisée automatiquement'));assert.deepEqual(session.errors,[]);session.dom.window.close();automaticStatus=null;nativeStatus=null;
}
arrivals.clear();finishes.clear();
{
  availability=true;session=setup('availability@example.test');
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Le pointage reste possible'),'Planning constraint is shown as a warning');
  assert.equal(session.w.document.querySelector('.pointage').disabled,false);
  assert.equal(session.w.document.querySelector('.pointage').textContent,'DÉMARRER');
  session.w.document.querySelector('.pointage').click();await takePhotoAndConfirm(session.w);
  await settle(()=>session.w.document.querySelector('.pointage').textContent.startsWith('TERMINER'),'Arrival accepted despite the planning constraint');
  clock+=120000;automaticStatus={status:'review_required',confirmed:false,error:'POINTAGE_AVAILABILITY_REVIEW_REQUIRED'};
  session.w.document.querySelector('.pointage').click();await takePhotoAndConfirm(session.w);
  await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('indisponibilité de planning doit être vérifiée'),'Availability conflict needs agency review after saving evidence');
  assert.equal(arrivals.get('101').photo,samplePhoto);assert.equal(finishes.get('101').photo,samplePhoto);
  assert.ok(!session.w.document.querySelector('.pointageDescription').textContent.includes('Réalisée automatiquement'));
  assert.deepEqual(session.errors,[]);session.dom.window.close();automaticStatus=null;
}
arrivals.clear();finishes.clear();away=true;session=setup('another@example.test');await settle(()=>session.w.document.querySelector('.pointageDescription')?.textContent.includes('Absente'),'absence displayed');assert.equal(session.w.document.querySelector('.pointage').disabled,true);assert.equal(session.w.document.querySelector('.pointage').textContent,'ABSENCE DÉCLARÉE','A real HR absence still wins when availability warnings are present');assert.deepEqual(session.errors,[]);session.dom.window.close();availability=false;
away=false;rejectPost=true;session=setup('offline-absence@example.test');await settle(()=>!session.w.document.querySelector('.pointage').disabled,'eligible before absence update');session.w.document.querySelector('.pointage').click();await takePhotoAndConfirm(session.w);await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Envoi bloqué'),'permanent rejection distinguished from network retry');assert.equal(session.w.document.querySelector('.pointage').disabled,true);const retained=(await readStore('events')).filter(e=>e.owner==='offline-absence@example.test');assert.equal(retained.length,1);assert.equal(retained[0].blocked,true);assert.equal(retained[0].photo,samplePhoto,'Rejected clock and photo remain recoverable');rejectPost=false;session.w.document.querySelector('.pointageTools button:last-child').click();await settle(()=>session.w.document.querySelector('.pointageDescription').textContent.includes('Début enregistré'),'explicit retry after manager resolves absence');assert.equal((await readStore('events')).filter(e=>e.owner==='offline-absence@example.test').length,0);assert.deepEqual(session.errors,[]);session.dom.window.close();
// An active intervention removed from the planning remains finishable, with
// a fresh mandatory photo and only one immutable stop.
{
 const before=sent.length;session=setup('removed-planning@example.test','intervenante',false);
 await settle(()=>session.w.document.querySelector('.pointageHistoryStop'),'finish action on active intervention missing from planning');
 const doc=session.w.document;
 assert.equal(doc.querySelector('.pointage'),null);
 clock+=120000;
 Object.defineProperty(session.w.navigator,'geolocation',{configurable:true,value:{getCurrentPosition(){throw Error('GPS unavailable');}}});
 doc.querySelector('.pointageHistoryStop').click();await takePhotoAndConfirm(session.w);
 await settle(()=>doc.querySelector('#pointageHistory .pointageDescription')?.textContent.includes('Ogust : Télégestion'),'missing intervention finished');
 assert.equal(sent.length,before+1);assert.equal(sent.at(-1).type,'stop');assert.equal(sent.at(-1).photo,samplePhoto);
 assert.equal(sent.at(-1).gps.status,'unavailable');assert.equal(doc.querySelector('.pointageHistoryStop'),null);
 assert.deepEqual(session.errors,[]);session.dom.window.close();
}
// A forgotten departure older than 50 hours is recoverable on a fresh
// phone, from today's planning, without a new photo or automatic Ogust sync.
{
 arrivals.clear();finishes.clear();const before=sent.length,beforeSync=syncCalls.length;
 const oldDay=today(),oldClock=clock;arrivals.set('101',{service_id:'101',employee_id:'11',scheduled_date:oldDay,occurred_at:new Date(oldClock).toISOString(),event_id:'forgotten-start-fixture',photo:samplePhoto});
 clock+=50*3600000;
 session=setup('forgotten-50h@example.test','intervenante',true,'102');
 const doc=session.w.document;
 await settle(()=>doc.querySelector('.pointageHistoryStop')?.textContent.includes('RÉGULARISER'),'old active intervention surfaced on current day');
 assert.equal(doc.querySelector('.pointage').disabled,true,'Next visit is held until the earlier departure is declared');
 doc.querySelector('.pointageHistoryStop').click();const d=doc.querySelector('dialog');assert.ok(d);assert.match(d.querySelector('h2').textContent,/Oubli/);
 assert.equal(d.querySelector('input[type=file]'),null,'A new photo cannot be misrepresented as evidence of the old departure');
 d.querySelector('.confirm').click();assert.match(d.querySelector('.error').textContent,/date et l’heure réelles/);assert.equal(sent.length,before);
 d.querySelector('.forgottenTime').value='14:00';d.querySelector('.forgottenReason').value='Oubli en quittant le domicile';
 offline=true;d.querySelector('.confirm').click();await settle(()=>!doc.querySelector('dialog'),'forgotten departure saved locally');
 const queued=(await readStore('events')).find(e=>e.owner==='forgotten-50h@example.test');assert.equal(queued.type,'forgotten_stop');assert.equal(queued.photo,undefined);assert.equal(queued.reported_end_local,oldDay+'T14:00');
 assert.equal(doc.querySelector('.pointage').disabled,true,'Offline declaration does not pretend the server released its lock');
 offline=false;session.w.dispatchEvent(new session.w.Event('online'));
 await settle(()=>doc.querySelector('#pointageHistory .pointageDescription')?.textContent.includes('Oubli déclaré')&&!doc.querySelector('.pointage').disabled,'server acknowledgement releases next intervention');
 assert.equal(sent.length,before+1);assert.equal(sent.at(-1).type,'forgotten_stop');assert.equal(syncCalls.length,beforeSync);assert.equal(doc.querySelector('.pointageSync'),null);
 assert.match(doc.querySelector('#pointageHistory .pointageDescription').textContent,/sans photo de fin/);
 assert.equal((await readStore('events')).filter(e=>e.owner==='forgotten-50h@example.test').length,0);
 assert.deepEqual(session.errors,[]);session.dom.window.close();
 // The manager can acknowledge a declaration without transmitting times.
 session=setup('forgotten-review-admin@example.test','admin',false);
 session.w.document.getElementById('datePicker').value=oldDay;session.render();
 const adminDoc=session.w.document;
 await settle(()=>adminDoc.querySelector('.pointageForgottenReview'),'agency review on original date');
 adminDoc.querySelector('.pointageForgottenReview').click();adminDoc.querySelector('.forgottenReviewNote').value='Départ confirmé avec la salariée';
 adminDoc.querySelector('dialog .confirm').click();
 await settle(()=>adminDoc.querySelector('#pointageHistory .pointageDescription')?.textContent.includes('Oubli contrôlé'),'review acknowledgment');
 assert.equal(sent.at(-1).type,'forgotten_review');assert.equal(syncCalls.length,beforeSync);assert.equal(adminDoc.querySelector('.pointageValidate'),null);
 assert.deepEqual(session.errors,[]);session.dom.window.close();
}
// Phones that already tried to clock out >24 h late may have a rejected
// ordinary stop in IndexedDB. Recover the real active state without erasing
// or resending the rejected photo.
{
 arrivals.clear();finishes.clear();reviews.clear();
 const email='old-rejected-stop@example.test',oldDay=today(),oldClock=clock,oldEvent='old-rejected-stop-event';
 const start={service_id:'101',employee_id:'11',scheduled_date:oldDay,occurred_at:new Date(oldClock).toISOString(),event_id:'old-start-fixture',photo:samplePhoto};arrivals.set('101',start);
 clock+=51*3600000;
 const record={...makeState('101'),key:email+':101',owner:email,status:'completed',stop_event_id:oldEvent,ended_at:new Date(clock).toISOString(),pending:true,blocked:true,error:'La durée doit être comprise entre une minute et 24 heures.'};
 const abandoned={key:email+':'+oldEvent,owner:email,event_id:oldEvent,type:'stop',service_id:'101',employee_id:'11',scheduled_date:oldDay,occurred_at:new Date(clock).toISOString(),photo:samplePhoto,blocked:true};
 const database=await new Promise((resolve,reject)=>{const r=indexedDB.open(storagePrefix+'pointage_v2',1);r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
 await new Promise((resolve,reject)=>{const tx=database.transaction(['states','events'],'readwrite');tx.objectStore('states').put(record);tx.objectStore('events').put(abandoned);tx.oncomplete=resolve;tx.onerror=reject;});database.close();
 const before=sent.length;session=setup(email,'intervenante',true,'102');const doc=session.w.document;
 await settle(()=>doc.querySelector('.pointageHistoryStop')?.textContent.includes('RÉGULARISER'),'Recover overlong rejected stop from older app');
 const preserved=(await readStore('events')).find(e=>e.event_id===oldEvent);assert.equal(preserved.photo,samplePhoto);assert.equal(preserved.blocked,true);assert.equal(preserved.superseded,true);
 doc.querySelector('.pointageHistoryStop').click();doc.querySelector('.forgottenTime').value='14:00';doc.querySelector('.forgottenReason').value='Oubli de dépointage';
 doc.querySelector('dialog .confirm').click();
 await settle(()=>doc.querySelector('#pointageHistory .pointageDescription')?.textContent.includes('Oubli déclaré'),'Corrective declaration after rejected normal stop');
 assert.equal(sent.length,before+1);assert.equal(sent.at(-1).type,'forgotten_stop');assert.equal((await readStore('events')).find(e=>e.event_id===oldEvent).superseded,true);
 assert.deepEqual(session.errors,[]);session.dom.window.close();
}
console.log('Intervenantes pointage UI: OK (mandatory start/end photos, invalid-photo rejection, offline persistence, reload, idempotent retry, private photos, manager review, absences)');




