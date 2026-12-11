import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const root=new URL('../intervenantes/',import.meta.url),read=p=>fs.readFileSync(new URL(p,root),'utf8');
const manifest=JSON.parse(read('manifest.webmanifest')),html=read('index.html');
const scope='https://thomas-boudin.github.io/devis-ACJ/intervenantes/';
assert.equal(new URL(manifest.id,scope).href,scope);assert.equal(new URL(manifest.start_url,scope).href,scope);assert.equal(new URL(manifest.scope,scope).href,scope);assert.equal(manifest.display,'standalone');assert.equal(manifest.name,'ACJ Intervenantes');
assert.equal(manifest.short_name,'ACJ Intervenantes');
for(const base of [scope,'https://acj-intervenantes.vercel.app/'])for(const field of ['id','start_url','scope'])assert.equal(new URL(manifest[field],base).href,base,'The installed app keeps its own identity on either host');
assert.match(html,/<link rel="manifest" href="\.\/manifest\.webmanifest">/);assert.match(html,/pwa\.js\?v=/);
for(const icon of manifest.icons){const png=fs.readFileSync(new URL(icon.src,root)),[w,h]=icon.sizes.split('x').map(Number);assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);assert.ok([192,512].includes(w));}
const handlers={},stores=new Map(),network=[],requests=[],deleted=[];let offline=false,quota=false;
function store(name){if(!stores.has(name))stores.set(name,new Map());return stores.get(name);}
const context={URL,Request,Response,Set,Promise,Boolean,String,console,
 self:{registration:{scope,showNotification:async()=>{}},location:{href:scope+'notification-sw.js'},skipWaiting:async()=>{},clients:{claim:async()=>{}},addEventListener:(type,fn)=>handlers[type]=fn},
 caches:{async open(name){const entries=store(name);return {async addAll(list){for(const req of list){requests.push(req);entries.set(req.url,new Response('public:'+req.url));}},async put(k,v){if(quota)throw Error('quota');entries.set(k,v);},async match(k){return entries.get(k)?.clone();}};},async keys(){return [...stores.keys()];},async delete(name){deleted.push(name);return stores.delete(name);}},
 fetch:async input=>{const url=typeof input==='string'?input:input.url;network.push(url);if(offline)throw Error('offline');return new Response('fresh:'+url,{headers:{'Content-Type':'text/html'}});}
};
vm.runInNewContext(read('notification-sw.js'),context);
async function lifetime(type){let promise;handlers[type]({waitUntil:p=>promise=p});await promise;}
await lifetime('install');assert.ok(requests.length>15);for(const request of requests){assert.equal(request.credentials,'omit');assert.ok(request.url.startsWith(scope));assert.ok(fs.existsSync(new URL(request.url.slice(scope.length),root)));}
store('devis-acj-v74');store('another-project-cache');store('acj-intervenantes-pwa-v0');await lifetime('activate');assert.deepEqual(deleted,['acj-intervenantes-pwa-v0']);
assert.equal(typeof handlers.push,'function');assert.equal(typeof handlers.notificationclick,'function');
function fetchEvent(url,{navigation=false,method='GET',authorization=false}={}){const request={url,method,mode:navigation?'navigate':'cors',headers:new Headers(authorization?{Authorization:'Bearer private-fixture'}:{})};let response;handlers.fetch({request,respondWith:p=>response=p});return response;}
for(const [url,opts] of [['https://acj-ogust-proxy.vercel.app/api/intervenante-pilot?action=pointage_photo',{}],[scope+'private-photo.jpg',{}],[scope+'pointage-local.js',{authorization:true}],[scope+'index.html',{method:'POST'}],['https://thomas-boudin.github.io/devis-ACJ/index.html',{navigation:true}]])assert.equal(fetchEvent(url,opts),undefined,'Worker must not intercept authenticated requests, APIs, proofs or another app');
offline=true;const shell=await fetchEvent(scope+'?activation=private-fixture',{navigation:true});assert.match(await shell.text(),/public:.*index\.html/);assert.ok(!network.at(-1).includes('private-fixture'),'Activation and deep-link query strings do not become cached HTML keys');
const script=await fetchEvent(scope+'pointage-local.js?v=20261130-native-1');assert.match(await script.text(),/public:.*pointage-local\.js/);
offline=false;quota=true;assert.match(await(await fetchEvent(scope+'pointage-local.js?v=new')).text(),/fresh:/,'Cache quota failure cannot break online loading');
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules'),require=createRequire(path.join(deps,'pwa-test.cjs')),{JSDOM}=require('jsdom');
async function widget(standalone=false){
 const dom=new JSDOM('<!doctype html><head></head><body><div id="login"><div class="authCard"></div></div><div id="app"><div class="top"></div></div></body>',{url:scope,runScripts:'dangerously'}),w=dom.window,registrations=[];
 w.matchMedia=()=>({matches:standalone,addEventListener(){}});Object.defineProperty(w.navigator,'serviceWorker',{value:{register:async(...args)=>{registrations.push(args);return {};}}});w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new w.Event('close'));};
 w.eval(read('pwa.js'));w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await new Promise(r=>setTimeout(r,0));return {dom,w,registrations};
}
{
 const f=await widget();assert.equal(f.registrations[0][0],'./notification-sw.js?v=20261211-lens-telegestion-1');assert.equal(f.registrations[0][1].scope,'./');assert.equal(f.registrations[0][1].updateViaCache,'none');assert.equal(f.w.document.querySelectorAll('.acjInstallButton').length,2);
 const button=f.w.document.querySelector('.acjInstallButton');button.click();assert.ok(f.w.document.getElementById('acjInstallGuide'));f.w.document.querySelector('#acjInstallGuide button').click();
 let prompted=0;const event=new f.w.Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>prompted++;event.userChoice=Promise.resolve({outcome:'accepted'});f.w.dispatchEvent(event);assert.equal(event.defaultPrevented,true);button.click();await new Promise(r=>setTimeout(r,0));assert.equal(prompted,1);assert.equal(button.parentElement.hidden,false,'Acceptance alone is not a false claim that installation finished');
 f.w.dispatchEvent(new f.w.Event('appinstalled'));assert.ok([...f.w.document.querySelectorAll('.acjInstallEntry')].every(x=>x.hidden));assert.equal(f.w.localStorage.length,0);f.dom.window.close();
}
{
 const f=await widget(true);assert.ok([...f.w.document.querySelectorAll('.acjInstallEntry')].every(x=>x.hidden));f.dom.window.close();
}
console.log('Intervenantes PWA: OK (manifest/icon dimensions, scoped shared worker, shell offline, no private caching, cache isolation, notification handlers, install prompt and standalone)');
