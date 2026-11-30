import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules'),require=createRequire(path.join(deps,'payslip-ui-test.cjs')),{JSDOM}=require('jsdom');
const script=fs.readFileSync(new URL('../intervenantes/payslips.js',import.meta.url),'utf8');
const pause=()=>new Promise(r=>setTimeout(r,0));async function settle(fn){for(let i=0;i<100;i++){if(fn())return;await pause();}throw Error('UI did not settle');}
const doc={id:'101',month:'2026-11',reference:'B01',employer_label:'Bulletin de salaire',status:'published',source:'ogust'};
function fixture(role='intervenante',payrollAdmin=role==='admin'){
 const dom=new JSDOM('<!doctype html><head></head><body><div id="app"><header class="top"><h1>Ma journée</h1><button id="logout">Quitter</button></header><div class="pilot"></div><div class="datebar"></div><div class="dayStrip"></div><div class="summary"></div><div id="list">Planning</div><div id="nativeConnectionPanel"></div><div id="acjPlanningMonthPanel" hidden></div><div id="liaisonPanel" hidden></div><nav class="bottomNav"><button class="navItem active">Aujourd’hui</button><button class="navItem">Planning</button><button class="navItem">Liaison</button><button class="navItem" disabled>Moi</button></nav></div></body>',{url:'https://acj-intervenantes.vercel.app/',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,calls=[],created=[],revoked=[],clicks=[],errors=[];let route;
 w.ACJ_INTERVENANTES_ROLE=role;w.document.documentElement.dataset.acjIntervenantesRole=role;w.localStorage.setItem('acj_intervenantes_google_token','acjs1.fixture');w.AbortController=AbortController;
 w.addEventListener('error',e=>errors.push(e.message));w.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
 w.URL.createObjectURL=blob=>{const value='blob:private-fixture-'+(created.length+1);created.push({value,blob});return value;};w.URL.revokeObjectURL=url=>revoked.push(url);w.HTMLAnchorElement.prototype.click=function(){clicks.push({href:this.href,download:this.download});};
 w.fetch=async(url,options)=>{const u=new URL(url),action=u.searchParams.get('action');calls.push({url:u,action,options});assert.equal(options.method,'GET');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'omit');assert.equal(options.headers.Authorization,'Bearer acjs1.fixture');assert.ok(!u.href.includes('acjs1.'));
  if(route){const value=route(action,u,options);if(value)return await value;}
  if(action==='payslip_access')return Response.json({ok:true,can_view_others:payrollAdmin});
  if(action==='payslip_employees')return Response.json({ok:true,employees:[{id_employee:'11',label:'Alice Test'},{id_employee:'22',label:'Bob Test'}]});
  if(action==='payslip_list')return Response.json({ok:true,employee:{id_employee:u.searchParams.get('employee_id')||'11',label:'Alice Test'},documents:[doc]});
  if(action==='payslip_file')return new Response('%PDF-1.7 fixture',{headers:{'Content-Type':'application/pdf'}});throw Error('Unexpected '+action);
 };
 w.eval(script);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 return {dom,w,calls,created,revoked,clicks,errors,route:fn=>route=fn,open(){w.document.querySelectorAll('.navItem')[3].click();},close(){w.document.querySelectorAll('.navItem')[0].click();}};
}
{
 const f=fixture(),d=f.w.document;assert.equal(f.calls.length,0,'No payroll data is fetched during normal planning startup');assert.equal(d.querySelectorAll('.navItem')[3].textContent,'Paie');f.open();await settle(()=>d.querySelector('.payslipCard'));
 assert.equal(d.querySelector('.top h1').textContent,'Mes bulletins de paie');assert.equal(d.getElementById('payslipAdmin').hidden,true);assert.equal(d.querySelector('input[type=file]'),null,'Ogust bulletins do not need a second upload');assert.equal(f.calls[0].url.searchParams.has('employee_id'),false,'The employee never chooses the payroll identity');
 assert.equal(f.w.getComputedStyle(d.getElementById('list')).display,'none');assert.equal(f.w.getComputedStyle(d.getElementById('nativeConnectionPanel')).display,'none');
 d.querySelector('.payslipDownload').click();await settle(()=>f.clicks.length===1);assert.equal(f.created.length,1);assert.equal(f.clicks[0].download,'Bulletin_de_paie_2026-11.pdf');assert.ok(f.clicks[0].href.startsWith('blob:'));assert.equal(f.w.localStorage.length,1,'Documents and PDF data never enter browser storage');
 f.close();assert.equal(d.getElementById('payslipPanel').hidden,true);assert.equal(d.querySelector('.payslipCard'),null);assert.equal(d.getElementById('payslipOwner').textContent,'');assert.ok(f.revoked.includes(f.created[0].value));assert.notEqual(f.w.getComputedStyle(d.getElementById('list')).display,'none');assert.deepEqual(f.errors,[]);f.w.close();
}
{
 const f=fixture('admin'),d=f.w.document;f.open();await settle(()=>d.getElementById('payslipEmployee').options.length===3);assert.equal(f.calls.filter(c=>c.action==='payslip_list').length,0,'An administrator explicitly selects the employee');
 const select=d.getElementById('payslipEmployee');select.value='11';select.dispatchEvent(new f.w.Event('change'));await settle(()=>d.querySelector('.payslipCard'));assert.equal(f.calls.find(c=>c.action==='payslip_list').url.searchParams.get('employee_id'),'11');
 let resolveOld;f.route((action,url)=>action==='payslip_list'&&url.searchParams.get('employee_id')==='11'?new Promise(resolve=>resolveOld=resolve):undefined);
 d.getElementById('payslipReload').click();await settle(()=>resolveOld);select.value='22';select.dispatchEvent(new f.w.Event('change'));await settle(()=>d.querySelector('.payslipCard'));
 resolveOld(Response.json({ok:true,employee:{label:'OLD PRIVATE OWNER'},documents:[{...doc,reference:'OLD PRIVATE DOCUMENT'}]}));await pause();await pause();assert.ok(!d.body.textContent.includes('OLD PRIVATE'));
 f.close();assert.equal(d.getElementById('payslipEmployee').options.length,0,'A later session must not retain the previous administrator’s employee directory');assert.deepEqual(f.errors,[]);f.w.close();
}
{
 const f=fixture('admin',false),d=f.w.document;f.open();await settle(()=>d.querySelector('.payslipCard'));assert.equal(d.getElementById('payslipAdmin').hidden,true);assert.equal(f.calls.filter(c=>c.action==='payslip_employees').length,0);assert.equal(f.calls.find(c=>c.action==='payslip_list').url.searchParams.has('employee_id'),false,'An agency administrator receives only their own payroll scope');f.w.close();
}
for(const action of ['logout','year']){
 const f=fixture(),d=f.w.document;f.open();await settle(()=>d.querySelector('.payslipCard'));let release;f.route(kind=>kind==='payslip_file'?new Promise(resolve=>release=resolve):undefined);d.querySelector('.payslipDownload').click();await settle(()=>release);
 if(action==='logout'){f.w.localStorage.removeItem('acj_intervenantes_google_token');d.dispatchEvent(new f.w.Event('acj:session-changed'));}else{d.getElementById('payslipYear').value='2025';d.getElementById('payslipYear').dispatchEvent(new f.w.Event('change'));}
 release(new Response('%PDF-1.7 old-session',{headers:{'Content-Type':'application/pdf'}}));await pause();await pause();assert.equal(f.created.length,0,'A late private PDF must not download after an account/year change');assert.equal(f.clicks.length,0);assert.deepEqual(f.errors,[]);f.w.close();
}
{
 const f=fixture(),d=f.w.document;f.route(action=>action==='payslip_list'?Response.json({ok:false,error:'AUTH_INVALID'},{status:401}):undefined);f.open();await settle(()=>d.getElementById('payslipStatus').textContent.includes('expiré'));assert.equal(d.querySelector('.payslipCard'),null);assert.equal(f.created.length,0);f.w.close();
}
console.log('Ogust payslip UI: OK (lazy read-only tab, self scope, explicit admin selection, year, private download, no document storage, cleanup, stale directory/PDF responses and logout)');
