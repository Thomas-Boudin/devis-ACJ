import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules');
const require=createRequire(path.join(deps,'google-login-test.cjs')),{JSDOM}=require('jsdom');
const source=fs.readFileSync(new URL('../intervenantes/google-loader.js',import.meta.url),'utf8');
const app='https://acj-intervenantes.vercel.app',api='https://acj-ogust-proxy.vercel.app';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const dom=new JSDOM('<div id="login"><div id="googleButton"></div><p id="loginStatus"></p></div>',{url:app+'/',runScripts:'dangerously'}),w=dom.window;
let generation=0,accepted=0,rejected=0,closed=0,popupUrl='';const sent=[];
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
  assert.equal(url.origin,api);assert.equal(url.pathname,'/connexion-intervenantes.html');assert.match(state,/^[a-f0-9]{64}$/);
  const ready={type:'acj-login-ready',state};
  message(ready,{origin:'https://attacker.invalid'});message(ready,{source:{}});message({...ready,state:'wrong'});assert.equal(sent.length,0);
  message(ready);assert.equal(sent.length,1);assert.equal(sent[0].origin,api);assert.equal(sent[0].data.type,'acj-login-start');
  const result={type:'acj-login-result',state,session:{ok:true,token:'acjs1.issued-by-acj'}};
  message(result,{origin:'https://acj-ogust-proxy-preview.vercel.app'});await tick();assert.equal(accepted,0,'Only the exact production login origin can return a session');
  message(result);await tick();assert.equal(accepted,1);assert.equal(closed,1);message(result);await tick();assert.equal(accepted,1,'A completed attempt cannot be replayed');
  button.click();const staleState=new URLSearchParams(new URL(popupUrl).hash.slice(1)).get('state');assert.notEqual(staleState,state);generation++;
  message({...result,state:staleState});await tick();assert.equal(accepted,1,'A newer password login cancels the Google attempt');assert.equal(rejected,0);
}finally{w.close();}
console.log('Intervenantes Google login: OK (exact origin, popup source, random state, no replay or stale login, ACJ session only)');
