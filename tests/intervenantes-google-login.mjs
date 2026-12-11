import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules');
const require=createRequire(path.join(deps,'google-login-test.cjs')),{JSDOM}=require('jsdom');
const company=process.env.ACJ_TEST_COMPANY==='lens'?'lens':'acj';
const source=fs.readFileSync(new URL('../intervenantes/'+(company==='lens'?'lens/':'')+'google-loader.js',import.meta.url),'utf8');
const app='https://acj-intervenantes.vercel.app',api='https://acj-ogust-proxy.vercel.app';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const dom=new JSDOM('<div id="login"><div id="googleButton"></div><p id="loginStatus"></p></div>',{url:app+'/'+(company==='lens'?'lens/':''),runScripts:'dangerously'}),w=dom.window;
let generation=0,accepted=0,rejected=0,closed=0,popupUrl='',now=0,timerId=0;const sent=[],timers=new Map();
w.Date.now=()=>now;
w.setInterval=(callback,delay)=>{assert.equal(delay,500);timers.set(++timerId,callback);return timerId;};
w.clearInterval=id=>timers.delete(id);
const poll=()=>[...timers.values()].forEach(callback=>callback());
const popup={closed:false,close(){closed++;this.closed=true;},postMessage(data,origin){sent.push({data,origin});}};
w.beginSessionLogin=()=>++generation;w.sessionLoginCurrent=value=>value===generation;
w.completeSessionLogin=async session=>{assert.equal(session.token,'acjs1.issued-by-acj');accepted++;};w.rejectSession=()=>rejected++;
w.open=url=>{popupUrl=url;popup.closed=false;return popup;};
w.eval(source);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
function message(data,{origin=api,source=popup}={}){w.dispatchEvent(new w.MessageEvent('message',{origin,source,data}));}
try{
  const button=w.document.querySelector('#googleButton button');assert.ok(button);
  assert.equal(w.document.scripts.length,0,'Google is never initialized on an unregistered origin');
  button.click();const url=new URL(popupUrl),state=new URLSearchParams(url.hash.slice(1)).get('state');
  assert.equal(url.origin,api);assert.equal(url.pathname,company==='lens'?'/connexion-intervenantes-lens.html':'/connexion-intervenantes.html');assert.match(state,/^[a-f0-9]{64}$/);
  const ready={type:'acj-login-ready',state};
  message(ready,{origin:'https://attacker.invalid'});message(ready,{source:{}});message({...ready,state:'wrong'});assert.equal(sent.length,0);
  message(ready);assert.equal(sent.length,1);assert.equal(sent[0].origin,api);assert.equal(sent[0].data.type,'acj-login-start');
  const result={type:'acj-login-result',state,session:{ok:true,token:'acjs1.issued-by-acj'}};
  message(result,{origin:'https://acj-ogust-proxy-preview.vercel.app'});await tick();assert.equal(accepted,0,'Only the exact production login origin can return a session');
  message({...result,state:'wrong'});message(result,{source:{}});await tick();assert.equal(accepted,0,'A matching nonce and popup owner remain required');
  now=4*60*1000;poll();assert.equal(popup.closed,false,'A normal Google/2FA flow remains open after the old three-minute deadline');
  message(result);await tick();assert.equal(accepted,1);assert.equal(closed,1);message(result);await tick();assert.equal(accepted,1,'A completed attempt cannot be replayed');
  button.click();const staleState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');assert.notEqual(staleState,state);generation++;
  message({...result,state:staleState});await tick();assert.equal(accepted,1,'A newer password login cancels the Google attempt');assert.equal(rejected,0);poll();assert.equal(popup.closed,true);

  button.click();const expiredState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');now+=10*60*1000;poll();
  assert.equal(popup.closed,true);assert.match(w.document.getElementById('loginStatus').textContent,/La connexion a expiré/);
  message({...result,state:expiredState});await tick();assert.equal(accepted,1,'A late response after ten minutes is rejected');

  button.click();const delayedState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');now+=10*60*1000+1;
  message({...result,state:delayedState});await tick();
  assert.equal(popup.closed,true);assert.equal(accepted,1,'The expiry is enforced even when a background tab delays its interval');assert.equal(timers.size,0);

  button.click();const closedState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');popup.close();poll();
  message({...result,state:closedState});await tick();assert.equal(accepted,1);assert.match(w.document.getElementById('loginStatus').textContent,/Connexion fermée/);

  button.click();const replacedState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');button.click();
  const replacementState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');assert.notEqual(replacedState,replacementState);
  message({...result,state:replacedState});await tick();assert.equal(accepted,1,'Restarting invalidates the previous attempt');
  message({...result,state:replacementState});await tick();assert.equal(accepted,2);

  button.click();const invalidState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');
  message({...result,state:invalidState,session:{ok:true,token:'fixture-not-an-acj-session'}});await tick();
  assert.equal(accepted,2);assert.equal(rejected,1,'The bridge still accepts only an issued ACJ session');
}finally{w.close();}
console.log('Intervenantes Google login OK: '+company+' (four-minute login accepted, ten-minute deadline including delayed timers, cancellation, exact origin/popup/state, no replay or stale login)');
