'use strict';
const API='https://acj-ogust-proxy.vercel.app/api/jet-intervenantes';
const KEY='acj.jet.pointage.session.v1';
const $=id=>document.getElementById(id);
let token='',busy=false,selected=null;
const stateNames={pending:'À réaliser',late:'En retard',in_progress:'En cours',in_extension:'En prolongation',paused:'En pause',finished:'Terminé dans PROPRET',interrupted:'Interrompu',not_realized:'Non réalisé',not_finished:'Non terminé'};
const errors={JET_ACCESS_INVALID:'Lien expiré, invalide ou déjà activé. Demandez un nouveau lien à votre agence.',JET_AUTH_REQUIRED:'Session expirée. Demandez un nouveau lien à votre agence.',JET_EMPLOYEE_NOT_ACTIVE:'Ce compte Jet n’est plus actif.',JET_PLANNING_NOT_SYNCED:'Le planning Jet n’a pas encore été synchronisé par l’agence.',JET_PLANNING_STALE:'Planning trop ancien. Demandez à l’agence de le synchroniser dans Connect.',JET_OTHER_ACTIVE:'Dépointage requis : une autre intervention est en cours.',JET_SERVICE_UNAVAILABLE:'Cette intervention n’est plus pointable dans le planning Jet.',JET_START_TODAY_ONLY:'Le début doit être pointé le jour de la prestation.',JET_DURATION_REVIEW_REQUIRED:'Durée hors limites. Contactez l’agence pour vérifier le pointage ; aucune heure n’a été inventée.',JET_START_REQUIRED:'Aucun début de prestation enregistré.',JET_PHOTO_REQUIRED:'Une photo est nécessaire.',JET_PHOTO_INVALID:'Photo invalide. Reprenez une photo.',JET_PHOTO_SAVE_FAILED:'La photo n’a pas pu être enregistrée. Réessayez.',JET_UNAVAILABLE:'Connexion indisponible. Réessayez sans repointer si la prestation est déjà enregistrée.'};
const msg=e=>errors[e?.message]||'Connexion indisponible. Réessayez.';
const localDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const localTime=t=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'}).format(new Date(t));
const duration=r=>Math.round((Date.parse(r.endedAt)-Date.parse(r.startedAt))/60000);
const fmt=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');
function el(tag,txt='',cls=''){const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e;}
function setToken(v){token=v;try{if(v)localStorage.setItem(KEY,v);else localStorage.removeItem(KEY);}catch{}}
async function request(action,data={},auth=true){
 const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',...(auth&&token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({action,...data}),cache:'no-store',credentials:'omit'});
 let payload={};try{payload=await res.json();}catch{}if(!res.ok||payload.ok!==true)throw new Error(payload.error||'JET_UNAVAILABLE');return payload;
}
function login(){ $('app').hidden=true;$('login').hidden=false; }
function app(person){$('login').hidden=true;$('app').hidden=false;$('person').textContent=person.name;}
function actual(r){return r?localTime(r.startedAt)+(r.endedAt?' – '+localTime(r.endedAt)+' · '+fmt(duration(r)):' · en cours'):'';}
function actionButton(label,fn){const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b;}
function openClock(type,serviceId,day,label){selected={type,serviceId,day};$('cameraTitle').textContent=(type==='start'?'Pointer le début':'Pointer la fin')+' · '+label;$('photo').value='';$('cameraError').textContent='';$('camera').showModal();}
function render(data){
 app(data.employee);$('coverage').textContent=data.synced?'Planning synchronisé le '+new Date(data.checkedAt).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'Date non synchronisée dans Connect. Ne pas considérer le planning comme vide.';
 $('active').replaceChildren();$('services').replaceChildren();const active=data.active;
 if(active){
  const card=el('section','','panel warn');card.append(el('h2',active.pending?'Pointage à reprendre':'Intervention en cours'));
  card.append(el('p',active.pending?'Le début n’a pas été entièrement enregistré. Réessayez avec la même intervention.':active.customer+' · '+active.day+' · depuis '+localTime(active.startedAt)));
  if(!active.pending)card.append(actionButton('Pointer la fin',()=>openClock('stop',active.serviceId,active.day,active.customer)));
  $('active').append(card);
 }
 for(const s of data.services){
  const r=data.pointages.find(p=>p.serviceId===s.id),card=el('section','','panel mission'+(r&&!r.endedAt?' open':''));
  card.append(el('div',s.startsAt.slice(11)+' – '+s.endsAt.slice(11),'time'),el('h2',s.customer),el('p',s.address),el('span',stateNames[s.state]||'À vérifier','state'));
  if(r)card.append(el('p','Pointage réel : '+actual(r),'actual'));
  const actions=el('div','','actions');
  if(r&&!r.endedAt)actions.append(actionButton('Pointer la fin',()=>openClock('stop',s.id,s.day,s.customer)));
  else if(!r&&s.day===localDay()&&['pending','late','in_progress','in_extension','paused'].includes(s.state)&&(!active||active.pending&&active.serviceId===s.id&&active.day===s.day))actions.append(actionButton('Pointer le début',()=>openClock('start',s.id,s.day,s.customer)));
  card.append(actions);$('services').append(card);
 }
 // Keep completed/ongoing receipts visible when a planning item was moved.
 for(const r of data.pointages.filter(p=>!data.services.some(s=>s.id===p.serviceId))){
  const card=el('section','','panel mission');card.append(el('h2',r.customer||'Intervention déplacée'),el('p','Pointage conservé : '+actual(r),'actual'));if(!r.endedAt)card.append(actionButton('Pointer la fin',()=>openClock('stop',r.serviceId,r.day,r.customer)));$('services').append(card);
 }
 if(data.synced&&!data.services.length&&!data.pointages.length)$('services').append(el('p','Aucune intervention attribuée sur cette date.','panel'));
}
async function load(){
 if(!token||busy)return;busy=true;$('refresh').disabled=true;$('status').textContent='';
 try{render(await request('planning',{day:$('day').value}));}catch(e){if(e.message==='JET_AUTH_REQUIRED'||e.message==='JET_EMPLOYEE_NOT_ACTIVE'){setToken('');login();}else{$('login').hidden=true;$('app').hidden=false;}$('status').textContent=msg(e);}finally{busy=false;$('refresh').disabled=false;}
}
async function jpeg(file){
 if(!file||file.size>30*1024*1024)throw Error('JET_PHOTO_REQUIRED');
 const image=await createImageBitmap(file);try{const scale=Math.min(1,1100/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);for(const q of [.8,.65,.45]){const data=canvas.toDataURL('image/jpeg',q);if(data.length<900000)return data;}throw Error('JET_PHOTO_INVALID');}finally{image.close();}
}
$('activate').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;$('status').textContent='Activation…';try{const data=await request('activate',{code:$('code').value.trim()},false);setToken(data.token);$('code').value='';}catch(err){$('status').textContent=msg(err);}finally{busy=false;}if(token)await load();});
$('capture').addEventListener('submit',async e=>{e.preventDefault();if(!selected||busy)return;busy=true;$('send').disabled=true;$('cancel').disabled=true;$('cameraError').textContent='Enregistrement…';try{const photo=await jpeg($('photo').files[0]);await request('clock',{...selected,photo});$('camera').close();selected=null;}catch(err){$('cameraError').textContent=msg(err);}finally{busy=false;$('send').disabled=false;$('cancel').disabled=false;}if(!$('camera').open)await load();});
$('cancel').addEventListener('click',()=>{$('camera').close();selected=null;});$('camera').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
$('day').value=localDay();$('day').addEventListener('change',load);$('refresh').addEventListener('click',load);$('today').addEventListener('click',()=>{$('day').value=localDay();load();});
$('logout').addEventListener('click',()=>{setToken('');$('services').replaceChildren();$('active').replaceChildren();$('status').textContent='';login();});
try{token=localStorage.getItem(KEY)||'';}catch{}
const fragment=new URLSearchParams(location.hash.slice(1));const code=fragment.get('activation');if(code){setToken('');$('code').value=code;history.replaceState(null,'',location.pathname);login();}else if(token)load();else login();
