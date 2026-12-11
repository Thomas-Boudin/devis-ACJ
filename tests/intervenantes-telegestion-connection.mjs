import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules');
const require=createRequire(path.join(deps,'connection-test.cjs')),{JSDOM}=require('jsdom');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function settle(check){for(let i=0;i<100;i++){if(check())return;await pause(10);}throw Error('Timeout');}

function fixture(company,{role='admin',mfa=false,status={},accounts={},connect={},holdFirstStatus=false}={}){
  const calls=[],errors=[],prefix=company==='lens'?'acj_lens_intervenantes_':'acj_intervenantes_';
  const otherPrefix=company==='lens'?'acj_intervenantes_':'acj_lens_intervenantes_';
  const root=new URL(company==='lens'?'../intervenantes/lens/':'../intervenantes/',import.meta.url);
  const label=company==='lens'?'ACJ Services Lens':'ACJ Services';
  const dom=new JSDOM('<!doctype html><head></head><body><div id="app"><div class="pilot"></div></div></body>',{url:'https://acj-intervenantes.vercel.app/'+(company==='lens'?'lens/':''),runScripts:'dangerously',pretendToBeVisual:true});
  const w=dom.window;let releaseStatus,statusCount=0;
  w.AbortSignal=AbortSignal;w.ACJ_INTERVENANTES_ROLE=role;
  w.sessionStorage.setItem(prefix+'google_token','fixture-'+company);
  w.sessionStorage.setItem(otherPrefix+'google_token','another-company-session');
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.addEventListener('error',e=>errors.push(e.message));w.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
  w.fetch=async(input,init)=>{
    const url=new URL(input),action=url.searchParams.get('action'),body=init.body&&JSON.parse(init.body);
    calls.push({action,body,headers:init.headers,method:init.method});
    assert.equal(url.origin,'https://acj-ogust-proxy.vercel.app');
    assert.equal(url.pathname,company==='lens'?'/api/intervenante-lens':'/api/intervenante-pilot');
    assert.equal(init.headers.Authorization,'Bearer fixture-'+company,'The other company session is never used');
    assert.equal(init.cache,'no-store');
    if(action==='pointage_native_status'){
      assert.equal(init.method,'GET');
      if(++statusCount===1&&holdFirstStatus)await new Promise(resolve=>{releaseStatus=resolve;});
      return Response.json({ok:true,company,enabled:false,configured:false,...status});
    }
    assert.equal(init.method,'POST');assert.equal(init.headers['Content-Type'],'application/json');
    if(action==='pointage_native_accounts')return mfa?Response.json({ok:false,error:'POINTAGE_NATIVE_MFA_REQUIRED'},{status:503}):Response.json({ok:true,company,accounts:[{id:'900',label:'Gestionnaire test',establishment:label}],...accounts});
    if(action==='pointage_native_connect')return Response.json({ok:true,company,enabled:true,configured:true,...connect});
    throw Error('Unexpected action');
  };
  assert.match(fs.readFileSync(new URL('index.html',root),'utf8'),/<script src="\.\/telegestion-connection\.js\?v=/,'Both apps load the connection control');
  w.eval(fs.readFileSync(new URL('telegestion-connection.js',root),'utf8'));
  return {dom,w,calls,errors,label,prefix,otherPrefix,releaseStatus:()=>releaseStatus()};
}
async function openForm(f){
  f.w.document.querySelector('#nativeConnectionPanel button').click();
  await settle(()=>!f.w.document.querySelector('.nativeConnectionConfirm').disabled);
  const form=f.w.document.querySelector('#nativeConnectionDialog form');
  form.querySelector('input[type=text]').value='fixture-manager';form.querySelector('input[type=password]').value='fixture-password';
  return form;
}
const submit=(f,form)=>form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));
async function discover(f,form){submit(f,form);await settle(()=>form.querySelectorAll('select option').length===2);}
function choose(form){form.querySelector('select').value='900';form.querySelector('input[type=checkbox]').checked=true;}
function cleanup(f){assert.deepEqual(f.errors,[]);f.dom.window.close();}

for(const company of ['acj','lens']){
  {
    const f=fixture(company,{role:'intervenante'});assert.equal(f.w.document.getElementById('nativeConnectionPanel'),null);assert.equal(f.calls.length,0);cleanup(f);
  }
  {
    const f=fixture(company),d=f.w.document;
    await settle(()=>d.getElementById('nativeConnectionPanel').textContent.includes('à connecter'));
    const form=await openForm(f),user=form.querySelector('input[type=text]'),password=form.querySelector('input[type=password]');
    assert.ok(form.textContent.includes('toutes les intervenantes '+f.label));
    assert.ok(form.textContent.includes('Après confirmation dans Ogust'));assert.match(form.textContent,/±10 minutes/);
    assert.ok(form.querySelector('input[type=checkbox]').parentElement.textContent.includes('toutes les intervenantes '+f.label));
    await discover(f,form);
    assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0,'Discovery alone never saves credentials');
    form.querySelector('select').value='900';submit(f,form);await pause(20);
    assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0,'Explicit consent remains required');
    const arbitrary=d.createElement('option');arbitrary.value='999';arbitrary.textContent='Not returned by the server';form.querySelector('select').append(arbitrary);
    form.querySelector('select').value='999';form.querySelector('input[type=checkbox]').checked=true;submit(f,form);await pause(20);
    assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0,'An arbitrary account cannot be submitted');
    choose(form);submit(f,form);await settle(()=>!d.getElementById('nativeConnectionDialog'));
    const saved=f.calls.find(c=>c.action==='pointage_native_connect');
    assert.deepEqual(Object.keys(saved.body).sort(),['account_id','confirm','password','username']);
    assert.equal(saved.body.account_id,'900');assert.equal(saved.body.confirm,true);assert.equal(password.value,'');assert.equal(user.value,'');
    assert.ok(d.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée · '+f.label));
    assert.equal(f.w.localStorage.length,0);assert.equal(f.w.sessionStorage.length,2,'No Ogust credential is stored in the browser');
    assert.equal(f.w.sessionStorage.getItem(f.otherPrefix+'google_token'),'another-company-session');cleanup(f);
  }
  {
    const f=fixture(company,{mfa:true}),form=await openForm(f);submit(f,form);
    await settle(()=>form.querySelector('[role=alert]').textContent.includes('second facteur'));
    assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0);
    form.querySelector('footer button').click();assert.equal(f.w.document.getElementById('nativeConnectionDialog'),null);
    assert.equal(form.querySelector('input[type=password]').value,'');cleanup(f);
  }
  for(const badStatus of [{company:company==='lens'?'acj':'lens',configured:true,enabled:true},{company:undefined,configured:true,enabled:true},{configuration_error:'POINTAGE_NATIVE_ESTABLISHMENT_REQUIRED'}]){
    const f=fixture(company,{status:badStatus}),d=f.w.document;
    d.querySelector('#nativeConnectionPanel button').click();
    await settle(()=>!d.querySelector('#nativeConnectionDialog [role=status]').textContent.includes('Vérification'));
    const form=d.querySelector('form');form.querySelector('input[type=text]').value='fixture-manager';form.querySelector('input[type=password]').value='fixture-password';
    assert.equal(form.querySelector('.nativeConnectionConfirm').disabled,true,'An unverified tenant or establishment blocks credential submission');
    submit(f,form);await pause(10);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
    assert.ok(!d.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée'));cleanup(f);
  }
  {
    const f=fixture(company,{accounts:{company:company==='lens'?'acj':'lens'}}),form=await openForm(f);submit(f,form);
    await settle(()=>form.querySelector('[role=alert]').textContent.includes('société'));
    assert.equal(form.querySelectorAll('select option').length,0);assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0);cleanup(f);
  }
  for(const badReceipt of [{configured:false},{enabled:false},{company:company==='lens'?'acj':'lens'}]){
    const f=fixture(company,{connect:badReceipt}),form=await openForm(f);
    await discover(f,form);choose(form);submit(f,form);await settle(()=>!!form.querySelector('[role=alert]').textContent);
    assert.ok(f.w.document.getElementById('nativeConnectionDialog'));
    assert.ok(!f.w.document.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée'),'HTTP success alone is not proof of an enabled connection for this company');
    cleanup(f);
  }
  {
    const f=fixture(company,{status:{configured:true,enabled:true}});
    await settle(()=>f.w.document.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée'));
    assert.equal(f.w.document.querySelector('#nativeConnectionPanel button').textContent,'Gérer la connexion');
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0,'Reading a configured connection is read-only');cleanup(f);
  }
  {
    const f=fixture(company,{holdFirstStatus:true}),form=await openForm(f);await discover(f,form);choose(form);submit(f,form);
    await settle(()=>!f.w.document.getElementById('nativeConnectionDialog'));f.releaseStatus();await pause(20);
    assert.ok(f.w.document.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée'),'A delayed old status cannot overwrite a confirmed save');cleanup(f);
  }
  {
    const f=fixture(company,{holdFirstStatus:true,status:{configured:true,enabled:true}});
    f.w.ACJ_INTERVENANTES_ROLE='intervenante';f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));f.releaseStatus();await pause(20);
    assert.equal(f.w.document.getElementById('nativeConnectionPanel').hidden,true);assert.equal(f.w.getComputedStyle(f.w.document.getElementById('nativeConnectionPanel')).display,'none');
    assert.ok(!f.w.document.getElementById('nativeConnectionPanel').textContent.includes('Télégestion connectée'),'An old administrator response is not applied after a role/session change');cleanup(f);
  }
  console.log('Native connection UI OK: '+company+' (scoped API/token/labels, verified company and configuration, server account list, consent, no browser credentials, honest status and stale-response isolation)');
}


