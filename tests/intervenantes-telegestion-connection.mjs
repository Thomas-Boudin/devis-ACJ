import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules'),require=createRequire(path.join(deps,'connection-test.cjs'));
const {JSDOM}=require('jsdom'),script=fs.readFileSync(new URL('../intervenantes/telegestion-connection.js',import.meta.url),'utf8');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function settle(check){for(let i=0;i<100;i++){if(check())return;await pause(10);}throw Error('Timeout');}
function fixture(role='admin',mfa=false){
 const calls=[],errors=[];
 const dom=new JSDOM('<!doctype html><head></head><body><div id="app"><div class="pilot"></div></div></body>',{url:'https://thomas-boudin.github.io/devis-ACJ/intervenantes/',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window;w.AbortSignal=AbortSignal;w.ACJ_INTERVENANTES_ROLE=role;w.sessionStorage.setItem('acj_intervenantes_google_token','fixture-session');w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.addEventListener('error',e=>errors.push(e.message));w.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
 w.fetch=async(url,init)=>{const action=new URL(url).searchParams.get('action'),body=init.body&&JSON.parse(init.body);calls.push({action,body,headers:init.headers});assert.equal(init.headers.Authorization,'Bearer fixture-session');
  if(action==='pointage_native_status')return Response.json({ok:true,configured:false});
  if(action==='pointage_native_accounts')return mfa?Response.json({ok:false,error:'POINTAGE_NATIVE_MFA_REQUIRED'},{status:503}):Response.json({ok:true,accounts:[{id:'900',label:'Gestionnaire test',establishment:'ACJ Services'}]});
  if(action==='pointage_native_connect')return Response.json({ok:true,configured:true});throw Error('unexpected');
 };
 w.eval(script);return {dom,w,calls,errors};
}
{
 const f=fixture('intervenante');assert.equal(f.w.document.getElementById('nativeConnectionPanel'),null);assert.equal(f.calls.length,0);f.dom.window.close();
}
{
 const f=fixture(),d=f.w.document;assert.match(d.getElementById('nativeConnectionPanel').textContent,/toute l’équipe/);d.querySelector('#nativeConnectionPanel button').click();await settle(()=>f.calls.length===1);const dialog=d.getElementById('nativeConnectionDialog'),form=dialog.querySelector('form'),user=form.querySelector('input[type=text]'),password=form.querySelector('input[type=password]');
 assert.match(dialog.textContent,/toutes les intervenantes ACJ Services/);assert.match(form.querySelector('input[type=checkbox]').parentElement.textContent,/toutes les intervenantes ACJ Services/);
 user.value='fixture-manager';password.value='fixture-password';form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle(()=>form.querySelectorAll('select option').length===2);
 assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0,'Account discovery does not save credentials');
 form.querySelector('select').value='900';form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await pause(20);assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0,'Explicit consent is required before storing the connection');
 form.querySelector('input[type=checkbox]').checked=true;form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle(()=>!d.getElementById('nativeConnectionDialog'));
 const saved=f.calls.find(c=>c.action==='pointage_native_connect');assert.equal(saved.body.account_id,'900');assert.equal(saved.body.confirm,true);assert.equal(password.value,'');assert.equal(user.value,'');assert.match(d.getElementById('nativeConnectionPanel').textContent,/connectée/);assert.equal(f.w.localStorage.length,0);assert.equal(f.w.sessionStorage.length,1,'No Ogust credential is saved in browser storage');assert.deepEqual(f.errors,[]);f.dom.window.close();
}
{
 const f=fixture('admin',true),d=f.w.document;d.querySelector('#nativeConnectionPanel button').click();await settle(()=>f.calls.length===1);const form=d.querySelector('form');form.querySelector('input[type=text]').value='fixture-manager';form.querySelector('input[type=password]').value='fixture-password';form.dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle(()=>d.querySelector('[role=alert]').textContent.includes('second facteur'));
 assert.equal(f.calls.filter(c=>c.action==='pointage_native_connect').length,0);d.querySelector('footer button').click();assert.equal(d.getElementById('nativeConnectionDialog'),null);assert.deepEqual(f.errors,[]);f.dom.window.close();
}
console.log('Native connection UI: OK (admin-only, account choice, explicit consent, no local password storage, cleared fields and MFA)');


