import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const deps=process.env.ACJ_DOM_TEST_DEPS||path.resolve('../dom-test/node_modules'),require=createRequire(path.join(deps,'liaison-test.cjs')),{JSDOM}=require('jsdom');
const pause=()=>new Promise(r=>setTimeout(r,30));
const saved={id:'77f0dd0b-8754-40cd-8b6c-18cdfeb25159',month:'2026-12',employee_id:'11',employee_label:'Staff Fixture',author_role:'intervenante',author_label:'Staff Fixture',kind:'message',message:'Message privé <img id="injected" src=x onerror=alert(1)>',created_at:'2026-12-01T09:00:00Z',service_id:'101',client_name:'Client Fixture'};
const row={id_service:'101',id_employee:'11',id_customer:'91',start_time:'09:00',end_time:'12:00',customer:{name:'Client Fixture',phone:'0612345678'},product:{label:'Ménage'}};
async function fixture({admin=false,initial=[],delayPlanning=false}={}){
  const dom=new JSDOM('<!doctype html><head></head><body><main id="app"><div class="top"><h1>Ma journée</h1><button id="logout">Quitter</button></div><div class="pilot"><select id="employee"><option value="11">Staff Fixture</option><option value="22">Other Fixture</option></select></div><div class="datebar"><input id="datePicker" value="2026-12-01"></div><div class="dayStrip"></div><div class="summary"></div><div id="list"></div><nav class="bottomNav"><button class="navItem">Aujourd’hui</button><button class="navItem">Planning</button><button class="navItem">Liaison</button><button class="navItem">Paie</button><button class="navItem">Demandes</button></nav></main></body>',{url:'https://acj-intervenantes.vercel.app/',runScripts:'dangerously'});
  const w=dom.window,calls=[],received=[];let records=structuredClone(initial),offline=false,createRelease,planningRelease,delayCreate=false,planDelayed=delayPlanning,listRelease,delayList=false;
  await pause();const RealDate=w.Date;w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-12-01T10:00:00Z']));}static now(){return new RealDate('2026-12-01T10:00:00Z').getTime();}};
  const credential='acjs1.'+Buffer.from(JSON.stringify({email:admin?'manager@fixture.test':'staff@fixture.test'})).toString('base64url')+'.fixture';
  w.localStorage.setItem('acj_intervenantes_google_token',credential);w.localStorage.setItem('acj_intervenantes_liaison_v1',JSON.stringify([{message:'Unowned old secret',author:'Other account',pending:true}]));
  w.ACJ_INTERVENANTES_ROLE=admin?'admin':'intervenante';w.AbortController=AbortController;w.AbortSignal=AbortSignal;
  Object.defineProperty(w.navigator,'onLine',{get:()=>!offline});
  w.render=rows=>{w.document.getElementById('list').innerHTML=rows.map(()=>'<div class="card hero"></div>').join('');};
  w.fetch=async(url,init={})=>{
    const action=new URL(url).searchParams.get('action'),body=init.body?JSON.parse(init.body):null;calls.push({action,body,url:String(url),init});
    if(offline)throw new TypeError('Network unavailable');
    let data={ok:true};
    if(action==='planning'){const deliver=()=>new Response(JSON.stringify({...data,services:[row]}));if(planDelayed){planDelayed=false;return new Promise(resolve=>planningRelease=()=>resolve(deliver()));}return deliver();}
    if(action==='liaison_list'){
      const employee=new URL(url).searchParams.get('employee_id'),snapshot=records.filter(r=>!employee||r.employee_id===employee);
      const deliver=()=>new Response(JSON.stringify({...data,can_manage:admin,employee_id:admin?employee||null:'11',messages:snapshot,next_cursor:null}));
      if(delayList){delayList=false;return new Promise(resolve=>listRelease=()=>resolve(deliver()));}return deliver();
    }
    if(action==='liaison_create'){
      assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
      const created={...saved,...body,author_role:admin?'admin':'intervenante',author_label:admin?'Agence ACJ':'Staff Fixture',employee_label:body.employee_id==='22'?'Other Fixture':'Staff Fixture'};
      if(!records.some(r=>r.id===created.id))records.unshift(created);
      const deliver=()=>new Response(JSON.stringify({...data,received:true,message:created}));if(delayCreate)return new Promise(resolve=>createRelease=()=>resolve(deliver()));return deliver();
    }
    throw Error('Unexpected network request '+action);
  };
  w.document.addEventListener('acj:liaison-received',event=>received.push(event.detail.message));
  w.eval(fs.readFileSync('intervenantes/liaison-local.js','utf8'));w.eval(fs.readFileSync('intervenantes/liaison-sync.js','utf8'));w.render([row]);
  const open=async()=>{w.document.querySelectorAll('.navItem')[2].click();await pause();await pause();};
  return {dom,w,calls,received,open,offline:v=>offline=v,delayCreate:()=>delayCreate=true,releaseCreate:()=>createRelease?.(),delayList:()=>delayList=true,releaseList:()=>listRelease?.(),releasePlanning:()=>planningRelease?.(),close:()=>w.close(),feed:()=>w.document.getElementById('liaisonFeed').textContent};
}
{
  const f=await fixture();try{
    assert.equal(f.calls.filter(c=>c.action==='liaison_list').length,0,'Private messages are read only when Liaison opens');await f.open();
    assert.ok(!f.feed().includes('Unowned old secret'),'Historical unowned drafts are neither exposed nor auto-submitted');assert.equal(f.calls.filter(c=>c.action==='liaison_create').length,0);
    assert.equal(f.w.document.querySelector('#liaisonAudience option[value="all"]').disabled,false,'SMS options update after planning context arrives asynchronously');
    const input=f.w.document.getElementById('liaisonMessage');input.value='Un vrai message fixture';const send=f.w.document.getElementById('liaisonSend');send.click();send.click();await pause();await pause();
    const posts=f.calls.filter(c=>c.action==='liaison_create');assert.equal(posts.length,1);assert.equal(posts[0].body.employee_id,'11');assert.equal(posts[0].body.service_id,'101');assert.ok(!('author_label' in posts[0].body));
    assert.match(f.feed(),/Transmis à l’agence/);assert.equal(f.received.length,1);assert.equal(input.value,'');assert.equal(JSON.parse(f.w.localStorage.getItem('acj_intervenantes_liaison_v1'))[0].message,'Unowned old secret');
    const service=f.w.document.getElementById('liaisonService');service.value='';service.dispatchEvent(new f.w.Event('change'));assert.equal(service.value,'','The general-message option is not forced back to the first client');
    input.value='Message général fixture';send.click();await pause();assert.equal(f.calls.filter(c=>c.action==='liaison_create').at(-1).body.service_id,undefined);
  }finally{f.close();}
}
{
  const f=await fixture();try{
    await f.open();f.offline(true);f.w.document.getElementById('liaisonMessage').value='Message hors ligne';f.w.document.getElementById('liaisonSend').click();await pause();
    assert.match(f.feed(),/Message hors ligne/);assert.ok(!f.feed().includes('Transmis à l’agence'));assert.equal(f.received.length,0);
    f.offline(false);f.w.dispatchEvent(new f.w.Event('online'));await pause();await pause();assert.match(f.feed(),/Transmis à l’agence/);assert.equal(f.received.length,1);
  }finally{f.close();}
}
{
  const f=await fixture({admin:true,initial:[{...saved,employee_id:'22',employee_label:'Other Fixture',service_id:'102'}]});try{
    await f.open();assert.match(f.feed(),/Message privé/);assert.equal(f.w.document.getElementById('injected'),null,'Message HTML is rendered as text');
    assert.equal(f.w.document.getElementById('liaisonAdminControls').hidden,false);assert.equal(f.w.document.querySelector('.liaisonQuick').hidden,true);
    [...f.w.document.querySelectorAll('#liaisonFeed button')].find(b=>b.textContent==='Répondre').click();assert.match(f.w.document.getElementById('liaisonSend').textContent,/Other Fixture/,'The named reply recipient can differ from the employee selected for planning');f.w.document.getElementById('liaisonMessage').value='Réponse fixture';f.w.document.getElementById('liaisonSend').click();await pause();
    const post=f.calls.find(c=>c.action==='liaison_create');assert.equal(post.body.employee_id,'22');assert.deepEqual(post.body.reply_to,{id:saved.id,month:'2026-12'});assert.match(f.feed(),/Message de l’agence/);
  }finally{f.close();}
}
{
  const f=await fixture();try{
    await f.open();f.delayCreate();f.w.document.getElementById('liaisonMessage').value='Private pending response';f.w.document.getElementById('liaisonSend').click();await pause();
    f.w.localStorage.removeItem('acj_intervenantes_google_token');f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));f.releaseCreate();await pause();
    assert.equal(f.feed(),'');assert.equal(f.w.document.getElementById('liaisonMessage').value,'');assert.equal(f.received.length,0,'An old authenticated response cannot appear under a logged-out/new identity');
  }finally{f.close();}
}
{
  const f=await fixture();try{
    await f.open();f.delayList();[...f.w.document.querySelectorAll('.liaisonToolbar button')].find(b=>b.textContent==='Actualiser les messages').click();await pause();
    f.w.document.getElementById('liaisonMessage').value='Message saved after snapshot';f.w.document.getElementById('liaisonSend').click();await pause();f.releaseList();await pause();assert.match(f.feed(),/Message saved after snapshot/,'An older GET snapshot cannot hide a newly confirmed POST receipt');
    f.w.document.querySelectorAll('.navItem')[0].click();assert.equal(f.w.document.getElementById('liaisonPanel').hidden,true);
  }finally{f.close();}
}
{
  const f=await fixture();try{
    await f.open();const audience=f.w.document.getElementById('liaisonAudience');audience.value='client';audience.dispatchEvent(new f.w.Event('change'));f.w.document.getElementById('liaisonMessage').value='SMS fixture à vérifier';f.w.document.getElementById('liaisonSend').click();await pause();await pause();
    const link=f.w.document.querySelector('#liaisonSmsDraft a');assert.ok(link);assert.match(link.getAttribute('href'),/^sms:\+33612345678\?body=/);assert.match(decodeURIComponent(link.getAttribute('href')),/SMS fixture à vérifier/);assert.equal(f.calls.filter(c=>c.action==='liaison_create').length,0,'A client-only SMS draft is not silently copied to the agency');
    f.w.localStorage.removeItem('acj_intervenantes_google_token');f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));assert.equal(f.w.document.getElementById('liaisonSmsDraft').textContent,'','A customer SMS destination is cleared on logout');
  }finally{f.close();}
}
{
  const f=await fixture();try{
    await f.open();f.w.document.querySelector('[data-liaison-action="delay"]').click();await pause();assert.equal(f.w.document.querySelector('[data-recipient="client"]').checked,false,'A quick agency alert does not silently launch an unrequested client SMS');
    f.w.document.querySelector('.liaisonConfirm').click();await pause();await pause();assert.equal(f.calls.filter(c=>c.action==='liaison_create').length,1);assert.equal(f.calls.find(c=>c.action==='liaison_create').body.kind,'delay');assert.equal(f.received.length,1);
  }finally{f.close();}
}
console.log('Liaison UI: OK (server acknowledgements, agency replies, owner-scoped offline queue, no fake sends/legacy migration, async SMS selection, XSS, duplicate clicks, logout and read/write races)');
