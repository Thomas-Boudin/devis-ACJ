(() => {
  window.ACJ_LIAISON_SERVER = true;
  const API='https://acj-ogust-proxy.vercel.app/api/intervenante-lens', KEY='acj_lens_intervenantes_google_token';
  const $=id=>document.getElementById(id), credential=()=>sessionStorage.getItem(KEY)||localStorage.getItem(KEY)||'';
  const owner=()=>{try{return String(JSON.parse(atob(credential().split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).email||'').toLowerCase();}catch{return '';}};
  const queueKey=who=>`acj_lens_intervenantes_liaison_outbox_v2:${who}`;
  const monthNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit'}).format(new Date());
  const employee=()=>String($('employee')?.value||'');
  const node=(tag,text,parent)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(parent)parent.appendChild(n);return n;};
  const button=(text,parent,fn)=>{const n=node('button',text,parent);n.type='button';n.onclick=fn;return n;};
  const labels={message:'Message',delay:'Retard',absence:'Empêchement',client_absent:'Client absent',problem:'Problème'};
  const errors={AUTH_REQUIRED:'Reconnectez-vous pour transmettre le message.',AUTH_INVALID:'Votre session a expiré. Reconnectez-vous.',LIAISON_FORBIDDEN:'Ce message n’est pas accessible avec votre compte.',LIAISON_EMPLOYEE_REQUIRED:'Choisissez une intervenante pour lui écrire.',LIAISON_EMPLOYEE_UNAVAILABLE:'La fiche intervenante doit être vérifiée par l’agence.',LIAISON_SERVICE_FORBIDDEN:'Cette intervention ne correspond pas à l’intervenante sélectionnée.',LIAISON_CONFLICT:'Ce message a déjà été enregistré avec un autre contenu.',LIAISON_SAVE_UNCONFIRMED:'La réception du message n’est pas confirmée. Il reste en attente.',LIAISON_STORAGE:'Le stockage du téléphone est indisponible. Le texte est conservé dans le formulaire.',INPUT_INVALID:'Vérifiez le message et l’intervention sélectionnée.',EMPLOYEE_ACCOUNT_NOT_LINKED:'L’agence doit relier votre accès à votre fiche intervenante.'};
  let opened=false,sequence=0,deliveryRevision=0,controller,records=[],canManage=null,selfId='',cursor=null,reply=null,sending=false,flushing=false,timer,quickType='';
  const feedback=error=>errors[error?.message]||'Connexion indisponible. Le message reste en attente d’envoi.';
  const status=text=>{if($('liaisonDeliveryStatus'))$('liaisonDeliveryStatus').textContent=text||'';};
  const capture=()=>({sequence,token:credential(),owner:owner(),month:$('liaisonMonth')?.value||monthNow(),scope:$('liaisonInboxScope')?.value||'all',employee:employee()});
  const current=c=>opened&&c.sequence===sequence&&c.token===credential()&&c.owner===owner()&&c.month===$('liaisonMonth')?.value&&c.scope===$('liaisonInboxScope')?.value&&!$('app')?.hidden;
  function queued(who=owner()){try{const q=JSON.parse(localStorage.getItem(queueKey(who))||'[]');return Array.isArray(q)?q.filter(x=>x.owner===who):[];}catch{return [];}}
  function saveQueue(who,items){try{localStorage.setItem(queueKey(who),JSON.stringify(items));}catch{throw Error('LIAISON_STORAGE');}}
  async function call(action,data={},post=false,c=capture()){
    const url=new URL(API);url.searchParams.set('action',action);if(!post)for(const [k,v]of Object.entries(data))if(v)url.searchParams.set(k,v);
    const response=await fetch(url,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+c.token,...(post?{'Content-Type':'application/json'}:{})},...(post?{body:JSON.stringify(data)}:{}),cache:'no-store',credentials:'omit',signal:post?AbortSignal.timeout(45000):controller?.signal});
    const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw Object.assign(Error(result.error||'LIAISON_UNAVAILABLE'),{status:response.status});return result;
  }
  function composeTarget(){return reply?.employee_id||(canManage?employee():selfId);}
  function updateAudience(){
    if(!$('liaisonAudience'))return;
    const hasService=!!$('liaisonService')?.value,select=$('liaisonAudience');
    for(const value of ['client','all']){const option=select.querySelector(`option[value="${value}"]`);if(option){option.disabled=!hasService||!!reply;option.textContent=value==='client'?'Cliente · préparer un SMS':canManage?'Intervenante + SMS cliente':'Agence + SMS cliente';}}
    const agency=select.querySelector('option[value="agency"]');if(agency)agency.textContent=canManage?'Intervenante sélectionnée':'Agence ACJ';
    if(!hasService||reply)select.value='agency';
    const targetName=reply?.employee_label||$('employee')?.selectedOptions?.[0]?.textContent?.trim()||'l’intervenante';
    const send=$('liaisonSend');send.textContent=select.value==='client'?'Préparer le SMS':canManage?`Envoyer à ${targetName}`:'Envoyer à l’agence';send.disabled=sending||canManage===null||!composeTarget();
    const hint=$('liaisonPanel')?.querySelector('.liaisonHint');if(hint)hint.textContent=reply?`Réponse à ${reply.employee_label}.`:canManage?`Destinataire : ${targetName}. La réception est confirmée après enregistrement sur le serveur ACJ.`:'La réception est confirmée après enregistrement sur le serveur ACJ. Les réponses apparaissent ici.';
    const quick=$('liaisonPanel')?.querySelector('.liaisonQuick');if(quick)quick.hidden=canManage===true;
    if($('liaisonAdminControls'))$('liaisonAdminControls').hidden=canManage!==true;
  }
  function render(){
    const feed=$('liaisonFeed');if(!feed)return;feed.replaceChildren();if(!opened)return;
    const local=queued().filter(x=>x.body.month===$('liaisonMonth').value&&($('liaisonInboxScope').value!=='employee'||x.body.employee_id===employee()));
    const combined=[...local.map(x=>({...x.preview,id:x.body.id,message:x.body.message,created_at:x.created_at,kind:x.body.kind,pending:true,error:x.error,employee_id:x.body.employee_id,month:x.body.month})),...records.filter(x=>!local.some(q=>q.body.id===x.id))];
    if(!combined.length){node('p',canManage===null?'Chargement des messages…':'Aucun message pour cette période.',feed).className='liaisonEmpty';return;}
    for(const item of combined){
      const card=node('article',null,feed);card.className='liaisonItem';
      const heading=node('div',null,card);heading.className='liaisonItemTop';node('strong',labels[item.kind]||'Message',heading);
      node('time',new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'}).format(new Date(item.created_at)),heading);
      node('p',item.message,card).className='liaisonItemMsg';
      if(item.client_name)node('p',[item.client_name,item.scheduled_date,[item.start_time,item.end_time].filter(Boolean).join(' – ')].filter(Boolean).join(' · '),card).className='liaisonItemContext';
      node('p',`${item.author_label||'Vous'}${canManage&&item.employee_label?' · '+item.employee_label:''}`,card).className='liaisonItemMeta';
      node('p',item.pending?(item.error||'En attente d’envoi · pas encore reçu par l’agence'):item.author_role==='admin'?'Message de l’agence · reçu dans Liaison':'Transmis à l’agence · lecture non confirmée',card).className=item.pending?'liaisonPending':'liaisonReceipt';
      if(item.pending)button('Réessayer',card,()=>{const who=owner();saveQueue(who,queued(who).map(q=>q.body.id===item.id?{...q,blocked:false,error:''}:q));flush();});
      else button('Répondre',card,()=>{reply={id:item.id,month:item.month,employee_id:item.employee_id,employee_label:item.employee_label};$('liaisonAudience').value='agency';updateAudience();$('liaisonCancelReply').hidden=false;$('liaisonMessage').focus();});
    }
    $('liaisonMore').hidden=!cursor;
  }
  async function load(more=false){
    if(!opened||!credential())return;
    if(!more){sequence++;controller?.abort();controller=new AbortController();records=[];cursor=null;}
    const c=capture(),revision=deliveryRevision;status('Chargement des messages…');render();
    try{
      const result=await call('liaison_list',{month:c.month,employee_id:c.scope==='employee'?c.employee:'',cursor:more?cursor:''},false,c);
      if(!current(c))return;canManage=result.can_manage===true;selfId=canManage?'':String(result.employee_id||'');
      const map=new Map((more||revision!==deliveryRevision?records.filter(r=>r.month===c.month):[]).map(r=>[r.id,r]));for(const record of result.messages||[])map.set(record.id,record);records=[...map.values()];cursor=result.next_cursor||null;
      updateEmployeeOptions();updateAudience();render();status('Messages actualisés.');
    }catch(error){if(current(c)&&error.name!=='AbortError'){status(feedback(error));render();}}
  }
  function updateEmployeeOptions(){
    const source=$('employee'),select=$('liaisonEmployee');if(!source||!select)return;
    select.replaceChildren();for(const option of source.options){const copy=option.cloneNode(true);select.appendChild(copy);}select.value=source.value;
  }
  async function flush(){
    if(flushing||!opened||!owner()||navigator.onLine===false)return;flushing=true;const c=capture();
    try{
      for(const entry of queued(c.owner)){
        if(c.token!==credential()||c.owner!==owner()||!opened)break;if(entry.blocked)continue;
        try{
          const result=await call('liaison_create',entry.body,true,c);
          if(c.token!==credential()||c.owner!==owner()||!opened)break;
          if(result.received!==true||!result.message?.id)throw Error('LIAISON_SAVE_UNCONFIRMED');
          saveQueue(c.owner,queued(c.owner).filter(q=>q.body.id!==entry.body.id));
          deliveryRevision++;
          document.dispatchEvent(new CustomEvent('acj:liaison-received',{detail:{message:result.message}}));
          if(result.message.month===$('liaisonMonth').value){records=[result.message,...records.filter(r=>r.id!==result.message.id)];render();}
          status(canManage?'Message transmis à l’intervenante.':'Message transmis à l’agence.');
        }catch(error){
          if(c.token!==credential()||c.owner!==owner())break;
          const blocked=error.status>=400&&error.status<500&&![401,429].includes(error.status);
          saveQueue(c.owner,queued(c.owner).map(q=>q.body.id===entry.body.id?{...q,blocked,error:feedback(error)}:q));render();status(feedback(error));if(!blocked)break;
        }
      }
    }finally{flushing=false;}
  }
  async function enqueue(message,kind,serviceId){
    const who=owner(),eid=composeTarget();if(!who||!credential())throw Error('AUTH_REQUIRED');if(!eid)throw Error('LIAISON_EMPLOYEE_REQUIRED');
    const body={id:crypto.randomUUID(),month:monthNow(),employee_id:eid,kind,message,...(reply?{reply_to:{month:reply.month,id:reply.id}}:serviceId?{service_id:serviceId}:{})};
    const entry={owner:who,body,created_at:new Date().toISOString(),preview:{author_label:canManage?'Agence ACJ':'Vous',employee_label:$('employee')?.selectedOptions?.[0]?.textContent||'',author_role:canManage?'admin':'intervenante'}};
    saveQueue(who,[entry,...queued(who)]);$('liaisonMonth').value=body.month;records=records.filter(r=>r.month===body.month);render();await flush();
  }
  async function sms(message,serviceId,selectedToken,selectedEmployee){
    if(!serviceId)throw Error('LIAISON_SERVICE_FORBIDDEN');
    const option=[...($('liaisonService')?.options||[])].find(x=>x.value===serviceId),label=option?.textContent||'';
    const context=$('liaisonContextMeta')?.textContent||'';
    const match=context.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    let planningDate=match?.[1]||'';
    // The local module owns the canonical selected service date; no historical,
    // unscoped planning cache is used to infer another account's customer.
    for(const raw of Object.keys(localStorage).filter(k=>k===`acj_lens_intervenantes_liaison_planning_v2:${owner()}`)){
      try{for(const entry of Object.values(JSON.parse(localStorage.getItem(raw)||'{}')))for(const row of entry.contexts||[])if(row.serviceId===serviceId&&row.employeeId===selectedEmployee)planningDate=row.scheduledDate;}catch{}
    }
    if(!planningDate)planningDate=$('datePicker')?.value||'';
    const c={...capture(),token:selectedToken};const result=await call('planning',{employee_id:selectedEmployee,date:planningDate},false,c);
    if(credential()!==selectedToken||employee()!==selectedEmployee||$('liaisonService')?.value!==serviceId||!opened)return;
    const service=(result.services||[]).find(x=>String(x.id_service)===serviceId);if(!service)throw Error('LIAISON_SERVICE_FORBIDDEN');
    let phone=String(service.customer?.phone||'').replace(/[^+\d]/g,'');if(phone.startsWith('00'))phone='+'+phone.slice(2);if(/^0[67]\d{8}$/.test(phone))phone='+33'+phone.slice(1);if(/^33[67]\d{8}$/.test(phone))phone='+'+phone;
    if(!/^\+33[67]\d{8}$/.test(phone))throw Error('LIAISON_PHONE_INVALID');
    const separator=/iPad|iPhone|iPod/.test(navigator.userAgent)?'&':'?';
    status(`SMS préparé pour ${service.customer?.name||label||'la cliente'} : confirmez l’envoi dans Messages.`);
    const draft=$('liaisonSmsDraft');draft.replaceChildren();const link=node('a','Ouvrir Messages',draft);link.href=`sms:${phone}${separator}body=${encodeURIComponent(message)}`;link.className='liaisonSend liaisonSmsLink';link.style.cssText='display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;text-decoration:none';node('p','Vérifiez le texte et confirmez l’envoi dans Messages. Les réponses restent dans cette application.',draft).className='liaisonHint';
  }
  async function submit(event,quick=false){
    event.preventDefault();event.stopImmediatePropagation();if(sending||canManage===null)return;
    const sheet=quick?event.target.closest('.liaisonSheet'):null;
    if(sheet&&(sheet.dataset.syncOwner!==owner()||sheet.dataset.syncEmployee!==employee())){status('La sélection a changé. Rouvrez le signalement.');return;}
    const textarea=quick?sheet.querySelector('#liaisonQuickText'):$('liaisonMessage'),message=String(textarea?.value||'').trim();if(!message){textarea?.focus();return;}
    if(message.length>2000){status('Le message doit contenir au maximum 2 000 caractères.');return;}
    const serviceId=quick?String(sheet.querySelector('#liaisonQuickService')?.value||''):String($('liaisonService')?.value||'');
    const audience=$('liaisonAudience').value,agency=quick?!!sheet.querySelector('[data-recipient="agency"]:checked'):audience!=='client',client=quick?!!sheet.querySelector('[data-recipient="client"]:checked'):['all','client'].includes(audience);
    if(!agency&&!client){status('Choisissez un destinataire.');return;}
    sending=true;updateAudience();const c=capture();let agencyQueued=false;
    try{
      if(agency){await enqueue(message,quick?quickType||'problem':'message',serviceId);agencyQueued=true;}
      if(c.token!==credential()||c.owner!==owner()||!opened)return;
      if(client)await sms(message,serviceId,c.token,c.employee);
      if(quick)sheet.closest('.liaisonSheetBackdrop')?.remove();else if(textarea.value.trim()===message)textarea.value='';
      reply=null;$('liaisonCancelReply').hidden=true;
    }catch(error){if(c.token===credential()&&opened){
      if(agencyQueued){if(quick)sheet.closest('.liaisonSheetBackdrop')?.remove();else if(textarea.value.trim()===message)textarea.value='';reply=null;$('liaisonCancelReply').hidden=true;}
      status((agencyQueued?'Le message pour l’agence est conservé. ':'')+(error.message==='LIAISON_PHONE_INVALID'?'Cette cliente ne possède pas de numéro mobile français utilisable. Le SMS n’a pas été préparé.':feedback(error)));
    }}
    finally{sending=false;if(opened)updateAudience();}
  }
  function close(){opened=false;sequence++;controller?.abort();clearInterval(timer);records=[];reply=null;canManage=null;selfId='';cursor=null;$('liaisonFeed')?.replaceChildren();$('liaisonSmsDraft')?.replaceChildren();if($('liaisonPanel'))$('liaisonPanel').hidden=true;if($('liaisonMessage'))$('liaisonMessage').value='';document.querySelectorAll('.liaisonSheetBackdrop').forEach(n=>n.remove());}
  async function open(){if(opened||!credential())return;opened=true;reply=null;await load();await flush();clearInterval(timer);timer=setInterval(()=>{if(opened&&!document.hidden)load();},30000);}
  function init(){
    const panel=$('liaisonPanel');if(!panel)return;
    const toolbar=node('div',null,panel);toolbar.className='liaisonToolbar';panel.insertBefore(toolbar,$('liaisonFeed').closest('.liaisonBlock'));
    const monthLabel=node('label','Mois des échanges',toolbar),monthInput=node('input',null,monthLabel);monthInput.type='month';monthInput.id='liaisonMonth';monthInput.value=monthNow();monthInput.onchange=()=>load();
    const admin=node('div',null,toolbar);admin.id='liaisonAdminControls';admin.hidden=true;
    const filterLabel=node('label','Boîte de réception',admin),filter=node('select',null,filterLabel);filter.id='liaisonInboxScope';for(const [value,text]of [['all','Tous les échanges de l’agence'],['employee','Intervenante sélectionnée']]){const n=node('option',text,filter);n.value=value;}filter.onchange=()=>load();
    const employeeLabel=node('label','Écrire à',admin),select=node('select',null,employeeLabel);select.id='liaisonEmployee';select.onchange=()=>{const source=$('employee');source.value=select.value;source.dispatchEvent(new Event('change',{bubbles:true}));reply=null;updateAudience();if(filter.value==='employee')load();};
    button('Actualiser les messages',toolbar,()=>{load();flush();});
    const delivery=node('p',null,panel);delivery.id='liaisonDeliveryStatus';delivery.setAttribute('role','status');panel.insertBefore(delivery,toolbar);
    const smsDraft=node('div',null,panel);smsDraft.id='liaisonSmsDraft';panel.insertBefore(smsDraft,toolbar);
    try { const legacy=JSON.parse(localStorage.getItem('acj_lens_intervenantes_liaison_v1')||'[]');if(Array.isArray(legacy)&&legacy.length){const notice=node('p','Des anciens brouillons sont conservés sur cet appareil. Ils n’ont pas été transmis.');notice.className='liaisonHint';panel.insertBefore(notice,toolbar);} } catch {}
    const cancel=button('Annuler la réponse',$('liaisonSend').parentElement,()=>{reply=null;cancel.hidden=true;updateAudience();});cancel.id='liaisonCancelReply';cancel.hidden=true;
    const more=button('Voir les messages précédents',$('liaisonFeed').parentElement,()=>load(true));more.id='liaisonMore';more.hidden=true;
    $('liaisonAudience').value='agency';$('liaisonAudience').onchange=updateAudience;
    const quickSub=panel.querySelector('[data-liaison-action="delay"] span');if(quickSub)quickSub.textContent='Informer l’agence et préparer un SMS cliente';
    panel.querySelector('.liaisonIntro p').textContent='Échangez avec l’agence au sujet de vos interventions. Les messages et les réponses sont disponibles sur les autres appareils.';
    document.addEventListener('acj:liaison-context-changed',()=>{$('liaisonSmsDraft')?.replaceChildren();updateAudience();});
    document.addEventListener('click',event=>{
      const action=event.target.closest?.('[data-liaison-action]');if(action){quickType=action.dataset.liaisonAction;const who=owner(),eid=employee();queueMicrotask(()=>{const sheet=document.querySelector('.liaisonSheet');if(!sheet)return;sheet.dataset.syncOwner=who;sheet.dataset.syncEmployee=eid;const intro=sheet.querySelector('p');if(intro)intro.textContent='Le signalement est transmis à l’agence. Un SMS cliente doit être confirmé dans Messages.';const client=sheet.querySelector('[data-recipient="client"]');if(client){client.checked=false;client.parentElement.lastChild.textContent=' Préparer un SMS cliente';}const heading=sheet.querySelector('.liaisonRecipients strong');if(heading)heading.textContent='Destinataires :';const confirm=sheet.querySelector('.liaisonConfirm');if(confirm)confirm.textContent='Envoyer le signalement';});}
      if(event.target.closest?.('#liaisonSend'))submit(event);
      else if(event.target.closest?.('.liaisonConfirm'))submit(event,true);
    },true);
    const nav=[...document.querySelectorAll('.bottomNav .navItem')];nav.forEach((item,index)=>item.addEventListener('click',()=>{if(index===2)open();else if(opened)close();}));
    $('logout')?.addEventListener('click',close,true);document.addEventListener('acj:session-changed',close);document.addEventListener('acj:role-changed',()=>{if(opened){reply=null;canManage=null;load();}});
    window.addEventListener('storage',event=>{if(event.key===KEY)close();});window.addEventListener('online',()=>{if(opened){flush();load();}});
    document.addEventListener('visibilitychange',()=>{if(opened&&!document.hidden){load();flush();}});
    const style=node('style');style.textContent='.liaisonToolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:end}.liaisonToolbar label{display:grid;gap:6px;font-size:12px;font-weight:700}.liaisonToolbar input,.liaisonToolbar select,.liaisonToolbar button,.liaisonItem button,#liaisonMore,#liaisonCancelReply{min-height:44px;padding:9px;border:1px solid #cbd5e1;border-radius:10px;background:white;color:#334155}.liaisonToolbar select{max-width:100%}#liaisonAdminControls{display:flex;gap:12px;flex-wrap:wrap}.liaisonItemMsg{white-space:pre-wrap;overflow-wrap:anywhere}.liaisonReceipt{font-size:11px;color:#166534}.liaisonItemTop{font-size:11px}#liaisonDeliveryStatus{font-size:13px;color:#475569}#app[data-acj-view="liaison"]>#nativeConnectionPanel,#app[data-acj-view="liaison"]>#acjPlanningMonthPanel,#app[data-acj-view="liaison"]>#acjSelfMonthPanel,#app[data-acj-view="liaison"]>#payslipPanel,#app[data-acj-view="liaison"]>#requestsPanel{display:none!important}.liaisonToolbar>label,.liaisonToolbar>div{min-width:0;max-width:100%}';document.head.appendChild(style);
    $('liaisonFeed').replaceChildren();updateAudience();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
