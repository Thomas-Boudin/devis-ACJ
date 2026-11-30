import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const deps=path.resolve('tests',process.env.ACJ_DOM_TEST_DEPS||'../../dom-test/node_modules');
const require=createRequire(path.join(deps,'acj-reset-test.cjs'));
const {JSDOM}=require(path.join(deps,'jsdom/lib/api.js'));
const dom=new JSDOM(fs.readFileSync('intervenantes/index.html','utf8'),{url:'https://acj-intervenantes.vercel.app/',runScripts:'outside-only'}),w=dom.window,calls=[];
const pause=()=>new Promise(resolve=>setTimeout(resolve,25));
await pause(); w.loginMessage=code=>code;
let release;
w.fetch=async(url,init={})=>{
 const action=new URL(url).searchParams.get('action');calls.push({action,init});
 if(action==='password_status')return new Response(JSON.stringify({ok:true,available:true,email_available:true}));
 assert.equal(action,'password_reset');return new Promise(resolve=>{release=()=>resolve(new Response(JSON.stringify({ok:true,message:'Si cette adresse correspond à un accès actif, un lien vous sera envoyé.'})));});
};
w.eval(fs.readFileSync('intervenantes/password-login.js','utf8'));await pause();
try{
 const forgot=w.document.getElementById('passwordForgot');forgot.click();await pause();assert.equal(calls.length,1,'A blank email never triggers a reset');
 w.document.getElementById('loginEmail').value='EMPLOYEE@fixture.test';forgot.click();forgot.click();await pause();
 assert.equal(calls.filter(x=>x.action==='password_reset').length,1);const call=calls.at(-1);assert.equal(call.init.method,'POST');assert.equal(JSON.parse(call.init.body).email,'employee@fixture.test');assert.ok(!call.init.headers.Authorization);
 release();await pause();assert.match(w.document.getElementById('passwordStatus').textContent,/Si cette adresse/);assert.equal(w.localStorage.length,0);
 assert.equal(w.document.getElementById('passwordInviteLink').value,'');
}finally{w.close();}
console.log('Intervenantes password reset UI: OK (email validation, public request without a session, duplicate-click protection, generic confirmation and no activation capability in the browser)');
