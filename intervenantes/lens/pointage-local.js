(() => {
  const API='https://acj-ogust-proxy.vercel.app/api/intervenante-lens',TOKEN='acj_lens_intervenantes_google_token';
  // Never import the old local test queue as actual worked hours.
  const DB='acj_lens_intervenantes_pointage_v2',states=new Map(),syncAttempts=new Set(),syncing=new Set();
  let dbPromise,draftDbPromise,restoringDraft=false,rows=[],cards=[],currentOwner='',busy=false,flushing=false,remoteActive=null,absences=[],availabilityWarnings=[],generation=0;
  const $=id=>document?.getElementById(id),token=()=>sessionStorage.getItem(TOKEN)||localStorage.getItem(TOKEN)||'';
  function owner(){try{return String(JSON.parse(atob(token().split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).email||'').toLowerCase();}catch{return '';}}
  const employee=()=>String($('employee')?.value||''),date=()=>String($('datePicker')?.value||''),key=id=>`${owner()}:${id}`;
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
  const time=iso=>iso?new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'}).format(new Date(iso)):'';
  const nativeReceipt=state=>state?.telegestion?.confirmed===true&&state.telegestion.status==='confirmed';
  const automaticReceipt=state=>state?.automatic_realization?.confirmed===true&&state.automatic_realization.status==='confirmed';
  const automaticReview=state=>state?.automatic_realization?.status==='review_required'&&['POINTAGE_AUTO_UNCERTAIN','POINTAGE_AUTO_UNAVAILABLE'].includes(state.automatic_realization.error);
  const needsSync=state=>!state?.forgotten_stop&&(state?.telegestion?.status==='pending'||state?.automatic_realization?.status==='pending'||(state?.status==='completed'&&!state.telegestion));
  const overdue=state=>state?.status==='active'&&Date.now()-Date.parse(state.started_at)>86400000;
  const parisMinute=iso=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso)).replace(' ','T');
  function reportedTime(local){const wall=Date.parse(local+'Z');if(!Number.isFinite(wall)||new Date(wall).toISOString().slice(0,16)!==local)return NaN;const possible=[60,120].map(o=>wall-o*60000).filter(t=>parisMinute(t)===local);return possible.length===1?possible[0]:NaN;}
  const syncKey=state=>`${state.owner}:${state.service_id}:${state.start_event_id}:${state.stop_event_id||''}:${state.telegestion?.connection_revision||''}:${state.automatic_realization?.policy||''}`;
  const elapsed=iso=>{const n=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/1000));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');};
  function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{req.result.createObjectStore('states',{keyPath:'key'});req.result.createObjectStore('events',{keyPath:'key'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});return dbPromise;}
  async function all(store){const database=await db();return new Promise((resolve,reject)=>{const req=database.transaction(store).objectStore(store).getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});}
  async function save(state,event,remove){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction(['states','events'],'readwrite');if(state)tx.objectStore('states').put(state);if(event)tx.objectStore('events').put(event);if(remove)tx.objectStore('events').delete(remove);tx.oncomplete=()=>{if(state)states.set(state.service_id,state);resolve();};tx.onerror=tx.onabort=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});}
  // Keep unconfirmed camera work separate from immutable clock events. Opening
  // or restoring a camera draft must never enqueue or transmit worked hours.
  function draftDb(){if(!draftDbPromise)draftDbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));const req=indexedDB.open('acj_lens_intervenantes_capture_v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('drafts',{keyPath:'key'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});return draftDbPromise;}
  async function readDraft(selectedOwner){const database=await draftDb();return new Promise((resolve,reject)=>{const req=database.transaction('drafts').objectStore('drafts').get(selectedOwner);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});}
  async function writeDraft(draft){const database=await draftDb();return new Promise((resolve,reject)=>{const tx=database.transaction('drafts','readwrite');tx.objectStore('drafts').put(draft);tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});}
  async function removeDraft(draft){const database=await draftDb();return new Promise((resolve,reject)=>{const tx=database.transaction('drafts','readwrite'),store=tx.objectStore('drafts'),req=store.get(draft.key);req.onsuccess=()=>{if(req.result?.capture_id===draft.capture_id)store.delete(draft.key);};tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE'));});}
  async function call(action,params={},post=false,raw=false){const u=new URL(API);u.searchParams.set('action',action);if(!post)Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,v));const headers={Authorization:`Bearer ${token()}`};if(post)headers['Content-Type']='application/json';const response=await fetch(u,{method:post?'POST':'GET',headers,body:post?JSON.stringify(params):undefined,cache:'no-store',signal:AbortSignal.timeout(45000)});if(raw&&response.ok)return response.blob();const data=await response.json().catch(()=>({}));if(!response.ok||data.ok===false)throw Object.assign(new Error(data.error||'POINTAGE_NETWORK'),{status:response.status});return data;}
  const messages={
    POINTAGE_LOCAL_STORAGE_UNAVAILABLE:'Le stockage du téléphone est indisponible. Le pointage ne peut pas être conservé.',
    POINTAGE_EMPLOYEE_ABSENT:'Absence déclarée dans Ogust. Cette prestation doit être remplacée.',
    POINTAGE_AVAILABILITY_REVIEW_REQUIRED:'Une indisponibilité de planning doit être vérifiée par l’agence. Les pointages et les photos sont conservés.',
    POINTAGE_OTHER_ACTIVE:'Une autre prestation est déjà en cours. Terminez-la avant de démarrer celle-ci.',
    POINTAGE_SERVICE_CLOSED:'Cette prestation est déjà réalisée, annulée, facturée ou passée en paie.',
    POINTAGE_SERVICE_CHANGED:'Le planning a changé dans Ogust. Les pointages sont conservés ; le gestionnaire doit vérifier la prestation.',
    POINTAGE_FORBIDDEN:'Ce pointage ne correspond pas à votre compte intervenante.',
    POINTAGE_EVENT_CONFLICT:'Un pointage existe déjà pour cette étape. Rechargez la journée pour le consulter.',
    POINTAGE_TIME_INVALID:'La date du téléphone ou du pointage est incorrecte. Vérifiez-la.',
    POINTAGE_WRONG_DAY:'Vous pouvez démarrer uniquement une prestation prévue pour aujourd’hui.',
    POINTAGE_DURATION_INVALID:'La durée doit être comprise entre une minute et 24 heures. Si vous avez oublié de dépointer, utilisez « Oubli de dépointage ».',
    POINTAGE_FORGOTTEN_TIME_INVALID:'Indiquez la date et l’heure réelles de départ, après le début, dans les 24 heures et sans date future.',
    POINTAGE_FORGOTTEN_REASON_REQUIRED:'Indiquez un motif de 5 à 300 caractères.',
    POINTAGE_FORGOTTEN_REVIEW_REQUIRED:'Heure de départ déclarée sans photo de fin : contrôle manuel par l’agence.',
    POINTAGE_START_REQUIRED:'Le début doit être enregistré sur le serveur avant de régulariser un oubli.',
    POINTAGE_BILLING_REVIEW_REQUIRED:'Cette prestation exige une vérification manuelle de la quantité à facturer dans Ogust.',
    POINTAGE_AUTO_ALREADY_REALIZED:'La prestation est déjà réalisée dans Ogust avec les horaires prévus conservés.',
    POINTAGE_AUTO_TOLERANCE_EXCEEDED:'Écart supérieur à 10 minutes : contrôle par l’agence.',
    POINTAGE_AUTO_UNCERTAIN:'Le passage en Réalisé doit être vérifié dans Ogust. Les pointages et les heures prévues sont conservés.',
    POINTAGE_AUTO_UNAVAILABLE:'Le passage en Réalisé reste à vérifier par l’agence.',
    POINTAGE_AUTO_TIME_REVIEW_REQUIRED:'Ces horaires nécessitent un contrôle par l’agence.',
    POINTAGE_PHOTO_TOO_LARGE:'La photo est trop volumineuse. Prenez une nouvelle photo.',
    POINTAGE_PHOTO_REQUIRED:'Prenez une photo pour confirmer ce pointage.',
    POINTAGE_PHOTO_INVALID:'La photo ne peut pas être lue. Prenez une nouvelle photo.',
    POINTAGE_COMMENT_TOO_LONG:'La note de la prestation Ogust est trop longue pour y ajouter les pointages. Le gestionnaire doit la vérifier.',
    POINTAGE_OGUST_NOT_CONFIRMED:'Le pointage est conservé. Son affichage dans Ogust n’a pas été confirmé.',
    POINTAGE_NATIVE_CONNECTION_REQUIRED:'La connexion à Télégestion doit être terminée par le gestionnaire. Les pointages et les photos sont conservés.',
    POINTAGE_NATIVE_ESTABLISHMENT_REQUIRED:'L’établissement Ogust de cette société doit être vérifié par l’agence. Les pointages et les photos sont conservés.',
    POINTAGE_NATIVE_ACCOUNT_MISMATCH:'La connexion Ogust doit être vérifiée pour cette société. Les pointages et les photos sont conservés.',
    POINTAGE_NATIVE_CONFIRMATION_REQUIRED:'Les pointages doivent être confirmés dans Télégestion avant de valider les heures.',
    POINTAGE_NATIVE_MFA_REQUIRED:'Ogust demande une authentification du gestionnaire. Les pointages et les photos sont conservés.',
    POINTAGE_NATIVE_UNCERTAIN:'L’envoi à Télégestion doit être vérifié. Aucun second pointage ne sera créé automatiquement.',
    POINTAGE_NATIVE_EXISTING_HOURS:'Des horaires existent déjà dans Télégestion. Le gestionnaire doit les vérifier.',
    POINTAGE_NATIVE_TIME_REVIEW_REQUIRED:'Ces horaires nécessitent une vérification du gestionnaire avant leur envoi à Télégestion.',
    AUTH_REQUIRED:'Reconnectez-vous pour envoyer les pointages.',AUTH_INVALID:'Reconnectez-vous pour envoyer les pointages.'
  };
  const message=e=>messages[e?.message]||'Envoi indisponible. Le pointage et sa photo sont conservés sur ce téléphone pour réessayer.';
  const setText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
  const banner=value=>setText(document.querySelector('.banner'),value);
  function css(){const s=document.createElement('style');s.id='acj-pointage-css';s.textContent=`
    .pointage{background:#0f766e;color:white;cursor:pointer}.pointage[data-state="active"]{background:#b91c1c}.pointage[data-state="done"]{background:#dcfce7;color:#166534}.pointage:disabled{opacity:.65;cursor:default}
    .pointageMeta{margin-top:9px;padding:11px;border-radius:12px;background:#f0fdf4;font-size:12px;line-height:1.5;color:#166534}.pointageMeta.pending{background:#fff7ed;color:#9a3412}.pointageTools{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.pointageTools button{background:white;border:1px solid #cbd5e1;border-radius:10px;min-height:40px;padding:8px 12px;color:#334155;font-weight:800}.pointageTools .pointageValidate{background:#0f766e;color:white;border:0}
    .pointageDialog{width:min(calc(100% - 24px),520px);max-height:90dvh;border:0;border-radius:22px;padding:22px;color:#0f172a;overflow:auto}.pointageDialog::backdrop{background:rgba(15,23,42,.65)}.pointageDialog h2{font-size:22px;margin:0 0 10px}.pointageDialog p{line-height:1.5}.pointageDialog button{min-height:48px;border-radius:12px;padding:12px;font-weight:800;cursor:pointer}.pointageDialog .photoButton{width:100%;background:white;border:1px solid #cbd5e1}.pointageDialog img{max-width:100%;max-height:55dvh;object-fit:contain;border-radius:12px;margin-top:12px}.pointageDialog footer{display:flex;gap:8px;margin-top:18px}.pointageDialog .confirm{flex:1;background:#0f766e;color:white;border:0}.pointageDialog .confirm:disabled{opacity:.45;cursor:default}.pointageDialog .cancel{background:#f1f5f9;color:#334155;border:0}.pointageDialog .error{color:#b91c1c;font-size:14px}.pointageDialog label{display:block;font-size:14px;color:#64748b;margin:8px 0}
    .pointageHistory{background:white;border:1px solid #dbe3ee;border-radius:19px;padding:16px}.pointageHistory h2{font-size:19px;margin:0 0 8px}.pointageHistory>p{font-size:13px;line-height:1.5;color:#64748b}.pointageHistoryEntry{border-top:1px solid #dbe3ee;padding:14px 0 0;margin-top:14px}.pointageHistoryEntry h3{font-size:15px;margin:0}
  `;document.head.appendChild(s);}
  function dialog(title){const d=document.createElement('dialog');d.className='pointageDialog';const h=document.createElement('h2');h.textContent=title;d.appendChild(h);d.addEventListener('close',()=>d.remove(),{once:true});document.body.appendChild(d);d.showModal();return d;}
  function p(d,text,cls){const n=document.createElement('p');n.textContent=text;if(cls)n.className=cls;d.appendChild(n);return n;}
  function button(text,cls,fn){const b=document.createElement('button');b.type='button';b.className=cls||'';b.textContent=text;b.onclick=fn;return b;}
  function gps(){return new Promise(resolve=>{
    if(!navigator.geolocation)return resolve({status:'unsupported'});
    // Some mobile browsers never call either geolocation callback after camera
    // use or a permission dialog. GPS is optional, so never block the photo.
    const timer=setTimeout(()=>resolve({status:'unavailable'}),7500);
    const finish=value=>{clearTimeout(timer);resolve(value);};
    try{navigator.geolocation.getCurrentPosition(pos=>finish({status:'ok',lat:Number(pos.coords.latitude.toFixed(6)),lng:Number(pos.coords.longitude.toFixed(6)),accuracy_m:Math.round(pos.coords.accuracy||0)}),e=>finish({status:e.code===1?'denied':'unavailable'}),{enableHighAccuracy:true,timeout:6000,maximumAge:30000});}catch{finish({status:'unavailable'});}
  });}
  async function compress(file){
    if(!file||!file.type.startsWith('image/'))throw new Error('POINTAGE_PHOTO_INVALID');
    let img,url,canvas;
    try{
      // Decode a reduced bitmap where supported instead of retaining the full
      // camera resolution in an Image plus a canvas on a memory-limited phone.
      if(typeof window.createImageBitmap==='function'){try{img=await window.createImageBitmap(file,{resizeWidth:1400,resizeQuality:'high',imageOrientation:'from-image'});}catch{}}
      if(!img){url=URL.createObjectURL(file);img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(new Error('POINTAGE_PHOTO_INVALID'));i.src=url;});}
      const scale=Math.min(1,1400/Math.max(img.width,img.height));canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      for(const quality of [.78,.6,.42]){const data=canvas.toDataURL('image/jpeg',quality);if(data.length<1_130_000)return data;}throw new Error('POINTAGE_PHOTO_TOO_LARGE');
    }finally{if(img?.close)img.close();else if(img)img.src='';if(canvas){canvas.width=0;canvas.height=0;}if(url)URL.revokeObjectURL(url);}
  }
  async function capture(service,restored){
    if(busy||!owner()||currentOwner!==owner())return;
    const selectedOwner=owner(),selectedEmployee=employee(),selectedDate=date();
    const previous=states.get(String(service.id_service)),phase=previous?.status==='active'?'stop':'start';
    if(previous&&(previous.owner!==selectedOwner||previous.employee_id!==selectedEmployee||previous.blocked||previous.status!=='active'))return;
    if(phase==='start'&&(!rows.some(s=>String(s.id_service)===String(service.id_service))||selectedDate!==today()))return;
    if(phase==='stop'&&overdue(previous)){if(restored)await removeDraft(restored).catch(()=>{});return declareForgotten(previous);}
    busy=true;
    const draft={key:selectedOwner,capture_id:restored?.capture_id||crypto.randomUUID(),owner:selectedOwner,employee_id:selectedEmployee,scheduled_date:selectedDate,service_id:String(service.id_service),phase,start_event_id:previous?.start_event_id||null,created_at:restored?.created_at||new Date().toISOString(),photo:restored?.photo||null};
    const sameContext=()=>owner()===selectedOwner&&currentOwner===selectedOwner&&employee()===selectedEmployee&&date()===selectedDate&&!$('app')?.hidden;
    const d=dialog(phase==='start'?'Démarrer l’intervention':'Terminer l’intervention');p(d,service.customer?.name||'Prestation');
    const label=document.createElement('label');label.textContent=phase==='start'?'Photo de début obligatoire':'Photo de fin obligatoire';d.appendChild(label);
    const input=document.createElement('input');input.type='file';input.accept='image/*';input.required=true;input.setAttribute('capture','environment');input.hidden=true;d.appendChild(input);
    const photoButton=button('Prendre une photo','photoButton',()=>input.click());d.appendChild(photoButton);
    const preview=document.createElement('img');preview.alt='Photo de la prestation';preview.hidden=true;d.appendChild(preview);
    const error=p(d,'','error'),footer=document.createElement('footer');let photo=draft.photo,processing=false,photoAttempt=0;
    photoButton.disabled=true;
    if(photo){preview.src=photo;preview.hidden=false;setText(photoButton,'Reprendre la photo');p(d,'Votre photo a été récupérée. Confirmez le pointage pour l’enregistrer.');}
    const draftReady=writeDraft(draft).then(()=>{if(d.isConnected){photoButton.disabled=false;confirm.disabled=!photo;}return true;},e=>{if(d.isConnected)setText(error,message(e));return false;});
    const cancel=button('Annuler','cancel',()=>d.close()),confirm=button(phase==='start'?'Démarrer':'Terminer','confirm',async()=>{
      if(processing)return;
      if(!photo){setText(error,messages.POINTAGE_PHOTO_REQUIRED);return;}
      if(phase==='stop'&&(Date.now()-Date.parse(previous.started_at)<60000||overdue(previous))){setText(error,messages.POINTAGE_DURATION_INVALID);return;}
      processing=true;confirm.disabled=true;cancel.disabled=true;photoButton.disabled=true;const occurred_at=new Date().toISOString();
      try{if(!sameContext())throw new Error('AUTH_REQUIRED');const position=await gps();if(!sameContext())throw new Error('AUTH_REQUIRED');
        const event_id=crypto.randomUUID(),event={key:`${selectedOwner}:${event_id}`,owner:selectedOwner,event_id,type:phase,service_id:String(service.id_service),employee_id:selectedEmployee,scheduled_date:previous?.scheduled_date||selectedDate,occurred_at,gps:position,photo};
        const state={...previous,key:key(service.id_service),owner:selectedOwner,service_id:event.service_id,employee_id:event.employee_id,scheduled_date:event.scheduled_date,status:phase==='start'?'active':'completed',ogust_synced:false,error:null,pending:true};
        if(phase==='start')Object.assign(state,{started_at:occurred_at,start_event_id:event_id,start_photo:!!photo,start_gps_status:event.gps.status});else Object.assign(state,{ended_at:occurred_at,stop_event_id:event_id,end_photo:!!photo,end_gps_status:event.gps.status});
        await save(state,event);await removeDraft(draft).catch(()=>{});d.close();paintAll();flush();
      }catch(e){setText(error,message(e));confirm.disabled=!photo;cancel.disabled=false;photoButton.disabled=false;processing=false;}
    });
    confirm.disabled=true;
    input.onchange=async()=>{if(processing||!input.files?.[0])return;const file=input.files[0],attempt=++photoAttempt;photo=null;confirm.disabled=true;photoButton.disabled=true;preview.hidden=true;preview.removeAttribute('src');setText(error,'');setText(photoButton,'Prendre une photo');try{if(!await draftReady)throw new Error('POINTAGE_LOCAL_STORAGE_UNAVAILABLE');await writeDraft({...draft,photo:null});const value=await compress(file);if(attempt!==photoAttempt||!d.isConnected||!sameContext())return;await writeDraft({...draft,photo:value});if(attempt!==photoAttempt||!d.isConnected||!sameContext())return;photo=value;preview.src=photo;preview.hidden=false;setText(photoButton,'Reprendre la photo');}catch(e){if(attempt===photoAttempt&&d.isConnected)setText(error,message(e));}finally{input.value='';if(attempt===photoAttempt&&d.isConnected){confirm.disabled=!photo;photoButton.disabled=false;}}};
    const sessionChange=()=>{if(owner()!==selectedOwner)d.close();};document.addEventListener('acj:session-changed',sessionChange);
    footer.append(cancel,confirm);d.appendChild(footer);d.addEventListener('cancel',e=>{if(processing)e.preventDefault();});d.addEventListener('close',()=>{photoAttempt++;document.removeEventListener('acj:session-changed',sessionChange);preview.removeAttribute('src');photo=null;busy=false;removeDraft(draft).catch(()=>{});paintAll();},{once:true});
  }
  async function resumeCapture(){
    if(busy||restoringDraft||!owner()||currentOwner!==owner()||$('app')?.hidden)return;
    restoringDraft=true;const selectedOwner=owner(),eid=employee(),selectedDate=date();
    try{
      const draft=await readDraft(selectedOwner);if(!draft||busy||owner()!==selectedOwner||employee()!==eid||date()!==selectedDate||$('app')?.hidden)return;
      if(!['start','stop'].includes(draft.phase)||draft.scheduled_date!==today()||!Number.isFinite(Date.parse(draft.created_at))||Date.now()-Date.parse(draft.created_at)>86400000){await removeDraft(draft);return;}
      if(draft.employee_id!==eid||draft.scheduled_date!==selectedDate)return;
      const state=states.get(draft.service_id);
      const service=rows.find(s=>String(s.id_service)===draft.service_id)||(draft.phase==='stop'&&state?.status==='active'&&state.employee_id===eid?{id_service:state.service_id}:null);
      const advanced=draft.phase==='start'?!!state?.start_event_id:state?.status!=='active'||state.start_event_id!==draft.start_event_id;
      if(!service||advanced||state?.blocked||(!state&&(absent(service)||(service.status&&service.status!=='A')||otherActive(draft.service_id)))){await removeDraft(draft);return;}
      if(draft.photo&&(!draft.photo.startsWith('data:image/jpeg;base64,')||draft.photo.length>=1_130_000))draft.photo=null;
      await capture(service,draft);
    }catch(e){banner(message(e));}finally{restoringDraft=false;}
  }
  async function declareForgotten(state){
    if(busy||!state||state.status!=='active'||state.blocked||state.pending||state.owner!==owner()||currentOwner!==owner()||state.employee_id!==employee())return;
    busy=true;const selectedOwner=owner(),selectedEmployee=employee(),selectedDate=date();
    const d=dialog('Oubli de dépointage');
    p(d,`Début enregistré le ${state.scheduled_date.split('-').reverse().join('/')} à ${time(state.started_at)}.`);
    p(d,'Indiquez votre heure réelle de départ, pas l’heure actuelle. Aucune photo de fin ne sera inventée. L’agence devra contrôler cette déclaration avant son traitement dans Ogust.');
    const field=(labelText,type,value,cls)=>{const label=document.createElement('label');label.textContent=labelText;const input=document.createElement('input');input.type=type;input.value=value;input.required=true;input.className=cls;input.style.cssText='display:block;width:100%;margin-top:5px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit';label.appendChild(input);d.appendChild(label);return input;};
    const endDay=field('Date réelle de départ','date',state.scheduled_date,'forgottenDate'),endTime=field('Heure réelle de départ (heure de Paris)','time','','forgottenTime');
    const reasonLabel=document.createElement('label');reasonLabel.textContent='Motif de l’oubli';const reason=document.createElement('textarea');reason.className='forgottenReason';reason.required=true;reason.maxLength=300;reason.rows=3;reason.placeholder='Ex. oubli en quittant le domicile';reason.style.cssText='display:block;width:100%;margin-top:5px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit';reasonLabel.appendChild(reason);d.appendChild(reasonLabel);
    const error=p(d,'','error'),footer=document.createElement('footer');let processing=false;
    const sameContext=()=>owner()===selectedOwner&&currentOwner===selectedOwner&&employee()===selectedEmployee&&date()===selectedDate&&!$('app')?.hidden;
    const cancel=button('Annuler','cancel',()=>d.close()),confirm=button('Déclarer le départ','confirm',async()=>{
      if(processing)return;
      const local=`${endDay.value}T${endTime.value}`,end=reportedTime(local),duration=end-Date.parse(state.started_at),motif=reason.value.trim().replace(/\s+/g,' ');
      if(!Number.isFinite(end)||duration<60000||duration>86400000||end>Date.now()){setText(error,messages.POINTAGE_FORGOTTEN_TIME_INVALID);return;}
      if(motif.length<5||motif.length>300){setText(error,messages.POINTAGE_FORGOTTEN_REASON_REQUIRED);return;}
      if(!sameContext()||states.get(state.service_id)?.status!=='active'){setText(error,messages.AUTH_REQUIRED);return;}
      processing=true;confirm.disabled=true;cancel.disabled=true;
      try{
        const event_id=crypto.randomUUID(),occurred_at=new Date().toISOString();
        const event={key:`${selectedOwner}:${event_id}`,owner:selectedOwner,event_id,type:'forgotten_stop',service_id:state.service_id,employee_id:state.employee_id,scheduled_date:state.scheduled_date,occurred_at,reported_end_local:local,reason:motif,confirm:true};
        const newState={...state,key:`${selectedOwner}:${state.service_id}`,status:'completed',stop_event_id:event_id,ended_at:new Date(end).toISOString(),end_photo:false,end_gps_status:null,ogust_synced:false,ogust_destination:null,telegestion:null,automatic_realization:null,validated:false,pending:true,blocked:false,error:null,forgotten_stop:{status:'review_required',reported_end_local:local,reason:motif,submitted_at:occurred_at}};
        await save(newState,event);d.close();paintAll();flush();
      }catch(e){setText(error,message(e));processing=false;confirm.disabled=false;cancel.disabled=false;}
    });
    footer.append(cancel,confirm);d.appendChild(footer);d.addEventListener('cancel',e=>{if(processing)e.preventDefault();});
    const sessionChange=()=>{if(owner()!==selectedOwner)d.close();};document.addEventListener('acj:session-changed',sessionChange);
    d.addEventListener('close',()=>{document.removeEventListener('acj:session-changed',sessionChange);busy=false;paintAll();},{once:true});
    paintAll();
  }
  async function reviewForgotten(state){
    if(busy||window.ACJ_INTERVENANTES_ROLE!=='admin'||state?.forgotten_stop?.status!=='review_required'||state.pending||state.owner!==owner()||state.employee_id!==employee())return;
    busy=true;const selectedOwner=owner(),d=dialog('Contrôler l’oubli de dépointage'),f=state.forgotten_stop;
    p(d,`Départ déclaré : ${f.reported_end_local.replace('T',' à ')} · Motif : ${f.reason}`);
    p(d,'Vérifiez les heures avec l’intervenante et traitez la situation dans Ogust si nécessaire. Cette action enregistre uniquement votre contrôle, elle ne modifie ni Ogust ni les heures facturées.');
    const label=document.createElement('label');label.textContent='Note du contrôle';const input=document.createElement('textarea');input.className='forgottenReviewNote';input.rows=3;input.maxLength=300;input.required=true;input.style.cssText='display:block;width:100%;margin-top:5px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit';label.appendChild(input);d.appendChild(label);
    const error=p(d,'','error'),footer=document.createElement('footer');let processing=false;
    const cancel=button('Annuler','cancel',()=>d.close()),confirm=button('Marquer contrôlé','confirm',async()=>{
      if(processing)return;const note=input.value.trim().replace(/\s+/g,' ');if(note.length<5||note.length>300){setText(error,'Renseignez le résultat du contrôle (5 à 300 caractères).');return;}
      if(owner()!==selectedOwner||state.employee_id!==employee()){setText(error,messages.AUTH_REQUIRED);return;}
      processing=true;confirm.disabled=true;cancel.disabled=true;
      try{const result=await call('pointage',{type:'forgotten_review',employee_id:state.employee_id,service_id:state.service_id,scheduled_date:state.scheduled_date,stop_event_id:state.stop_event_id,note,confirm:true},true);if(owner()===selectedOwner)await save({...state,...result.state,key:`${selectedOwner}:${state.service_id}`,owner:selectedOwner,pending:false,error:null});d.close();}
      catch(e){setText(error,message(e));processing=false;confirm.disabled=false;cancel.disabled=false;}
    });
    footer.append(cancel,confirm);d.appendChild(footer);d.addEventListener('cancel',e=>{if(processing)e.preventDefault();});
    d.addEventListener('close',()=>{busy=false;paintAll();},{once:true});paintAll();
  }
  async function viewPhoto(state,phase){const d=dialog(phase==='start'?'Photo de début':'Photo de fin'),status=p(d,'Chargement de la photo…');d.appendChild(button('Fermer','cancel',()=>d.close()));try{const blob=await call('pointage_photo',{service_id:state.service_id,employee_id:state.employee_id,date:state.scheduled_date,type:phase},false,true);const img=document.createElement('img'),url=URL.createObjectURL(blob);img.src=url;img.alt=phase==='start'?'Photo de début':'Photo de fin';d.insertBefore(img,status);status.remove();d.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});}catch{setText(status,'La photo sera consultable après son envoi.');}}
  async function validate(state){const d=dialog('Valider les heures réelles');p(d,`Prévu : ${state.scheduled_start?.slice(8,10)||'—'}:${state.scheduled_start?.slice(10,12)||'—'} → ${state.scheduled_end?.slice(8,10)||'—'}:${state.scheduled_end?.slice(10,12)||'—'}`);p(d,`Réalisé : ${time(state.started_at)} → ${time(state.ended_at)} · ${state.duration_minutes} min`);p(d,'La validation remplace les horaires de cette prestation dans Ogust, ajuste la quantité en heures et la marque « Réalisée ». Les pointages et le planning d’origine restent conservés.');const error=p(d,'','error'),footer=document.createElement('footer');const cancel=button('Annuler','cancel',()=>d.close()),confirm=button('Valider dans Ogust','confirm',async()=>{confirm.disabled=true;cancel.disabled=true;try{const result=await call('pointage_validate',{service_id:state.service_id,employee_id:state.employee_id,scheduled_date:state.scheduled_date,confirm:true},true);await save({...state,...result.state,key:key(state.service_id),owner:owner()});paintAll();d.close();if(typeof window.loadPlanning==='function')window.loadPlanning();}catch(e){setText(error,message(e));confirm.disabled=false;cancel.disabled=false;}});footer.append(cancel,confirm);d.appendChild(footer);}
  const absent=s=>absences.some(a=>String(a.start_date)<String(s.end_date||'')&&String(a.end_date)>String(s.start_date||''));
  const availabilityWarning=s=>availabilityWarnings.some(a=>String(a.start_date)<String(s.end_date||'')&&String(a.end_date)>String(s.start_date||''));
  const otherActive=sid=>[...states.values()].some(s=>s.owner===owner()&&s.employee_id===employee()&&s.service_id!==sid&&(s.status==='active'||(s.forgotten_stop&&s.pending)))||(remoteActive?.service_id&&remoteActive.service_id!==sid);
  async function syncExisting(state,manual=false){
    const selectedOwner=owner();if(!state||state.owner!==selectedOwner||state.employee_id!==employee()||state.scheduled_date!==date()||state.forgotten_stop||state.pending||navigator.onLine===false)return;
    const attempt=syncKey(state);if(syncing.has(attempt)||(!manual&&syncAttempts.has(attempt)))return;
    syncAttempts.add(attempt);syncing.add(attempt);paintAll();
    const stillCurrent=()=>owner()===selectedOwner&&currentOwner===selectedOwner&&employee()===state.employee_id&&date()===state.scheduled_date;
    try{const result=await call('pointage_sync',{employee_id:state.employee_id,service_id:state.service_id,scheduled_date:state.scheduled_date,confirm:true},true),latest=states.get(state.service_id);if(stillCurrent()&&latest&&!latest.pending&&latest.start_event_id===result.state.start_event_id&&(!latest.stop_event_id||latest.stop_event_id===result.state.stop_event_id))await save({...latest,...result.state,key:`${selectedOwner}:${state.service_id}`,owner:selectedOwner,pending:false,error:null});}
    catch(e){const latest=states.get(state.service_id);if(stillCurrent()&&latest&&!latest.pending&&(manual||needsSync(latest))&&syncKey(latest)===attempt)await save({...latest,...(nativeReceipt(latest)?{}:{ogust_synced:false,ogust_destination:null}),error:message(e)});}
    finally{syncing.delete(attempt);if(stillCurrent())paintAll();}
  }
  async function retry(serviceId){const selectedOwner=owner();for(const event of await all('events')){if(event.owner===selectedOwner&&event.service_id===serviceId&&event.blocked&&!event.superseded)await save(null,{...event,blocked:false});}const state=states.get(serviceId);if(state)await save({...state,blocked:false,error:null,status:state.stop_event_id?'completed':'active'});paintAll();flush();}
  function nativeDescription(state){
    const status=state.telegestion?.status;
    if(nativeReceipt(state))return ' · Télégestion confirmée';
    if(status==='waiting_for_stop')return ' · Télégestion : envoi à la fin de la prestation';
    if(status==='not_enabled')return ' · Télégestion : connexion à activer par l’agence';
    if(status==='not_in_pilot')return ' · Télégestion : pointage hors de la période activée, contrôle par l’agence';
    if(status==='connection_required')return ' · Télégestion : connexion Ogust à terminer par le gestionnaire';
    if(status==='pending')return ' · Télégestion : transmission en attente';
    if(status==='review_required')return ` · Télégestion : ${messages[state.telegestion.error]||'vérification par le gestionnaire requise'}`;
    return '';
  }
  function description(state){
    if(state.forgotten_stop){
      const f=state.forgotten_stop,mark=state.blocked?'Déclaration bloquée':state.pending?'Déclaration conservée — en attente d’envoi':f.status==='reviewed'?'Oubli contrôlé par l’agence':'Oubli déclaré — à contrôler par l’agence';
      return `${time(state.started_at)} → ${f.reported_end_local.slice(11)} (départ déclaré, sans photo de fin) · ${mark} · Motif : ${f.reason}${f.review_note?` · Contrôle : ${f.review_note}`:''}${state.error?` — ${state.error}`:''}`;
    }
    const auto=state.automatic_realization,confirmed=automaticReceipt(state);
    const main=state.blocked?'Envoi bloqué · vérification par le gestionnaire':state.validated?'Heures validées dans Ogust':confirmed?(auto.source==='existing'?'Prestation déjà réalisée dans Ogust · horaires prévus conservés':'Réalisée automatiquement dans Ogust · horaires prévus conservés'):state.pending?'Enregistré sur ce téléphone · en attente d’envoi':nativeReceipt(state)?'Pointages confirmés · Ogust : Télégestion · heures à valider':state.status==='active'?'Début enregistré dans l’application':'Pointages enregistrés · Télégestion à confirmer';
    const detail=!confirmed&&auto?.status==='review_required'?` · ${messages[auto.error]||'Contrôle par l’agence requis.'}`:auto?.status==='pending'?' · Passage en Réalisé en attente':'';
    return `${time(state.started_at)}${state.ended_at?` → ${time(state.ended_at)}`:''} · ${main}${confirmed||!nativeReceipt(state)||state.validated?nativeDescription(state):''}${detail}${state.error?` — ${state.error}`:''}`;
  }
  function paintTools(tools,sid,state,allowValidation=true){
    const transmitting=state?syncing.has(syncKey(state)):false;
    const signature=JSON.stringify([busy,state?.forgotten_stop?.status,state?.status,state?.blocked,state?.start_photo,state?.end_photo,state?.pending,nativeReceipt(state),state?.telegestion?.status,state?.automatic_realization?.status,state?.automatic_realization?.error,state?.validated,transmitting,window.ACJ_INTERVENANTES_ROLE,allowValidation]);
    if(tools.dataset.signature===signature)return;
    tools.dataset.signature=signature;tools.replaceChildren();if(state?.start_photo)tools.appendChild(button('Photo début','',()=>viewPhoto(states.get(sid),'start')));if(state?.end_photo)tools.appendChild(button('Photo fin','',()=>viewPhoto(states.get(sid),'stop')));if(state?.pending)tools.appendChild(button('Réessayer l’envoi','',()=>retry(sid)));if(state?.status==='active'&&!state.blocked&&!state.pending){const forgotten=button('Oubli de dépointage','pointageForgotten',()=>declareForgotten(states.get(sid)));forgotten.disabled=busy;tools.appendChild(forgotten);}if(state&&!state.forgotten_stop&&!state.pending&&(needsSync(state)||state.telegestion?.status==='review_required'||automaticReview(state))){const send=button(transmitting?'Transmission…':automaticReview(state)?'Vérifier le statut Ogust':state.telegestion?.status==='pending'?'Transmettre à Télégestion':'Vérifier Télégestion','pointageSync',()=>syncExisting(states.get(sid),true));send.disabled=transmitting;tools.appendChild(send);}if(state?.forgotten_stop?.status==='review_required'&&!state.pending&&window.ACJ_INTERVENANTES_ROLE==='admin'){const check=button('Contrôler l’oubli','pointageForgottenReview',()=>reviewForgotten(states.get(sid)));check.disabled=busy;tools.appendChild(check);}if(allowValidation&&!state?.forgotten_stop&&state?.status==='completed'&&nativeReceipt(state)&&!state.pending&&!state.validated&&!automaticReceipt(state)&&window.ACJ_INTERVENANTES_ROLE==='admin')tools.appendChild(button('Valider les heures réelles','pointageValidate',()=>validate(states.get(sid))));
  }
  function paint(card,service){
    const sid=String(service.id_service||''),b=card.querySelector('.pointage');if(!b||!sid)return;
    const state=states.get(sid),away=absent(service),availability=availabilityWarning(service),closed=!!service.status&&service.status!=='A';b.dataset.state=state?.status==='completed'?'done':state?.status==='active'?'active':'ready';
    b.disabled=busy||!currentOwner||state?.blocked||state?.status==='completed'||(overdue(state)&&state.pending)||(!state&&(away||closed||date()!==today()||otherActive(sid)));
    setText(b,state?.blocked?'POINTAGE À VÉRIFIER':overdue(state)?'RÉGULARISER L’OUBLI':state?.status==='active'?`TERMINER · ${elapsed(state.started_at)}`:state?.forgotten_stop?'DÉPART DÉCLARÉ':state?.status==='completed'?`TERMINÉE · ${time(state.ended_at)}`:away?'ABSENCE DÉCLARÉE':closed?'PRESTATION CLÔTURÉE':date()!==today()?'POINTAGE LE JOUR PRÉVU':'DÉMARRER');b.onclick=()=>capture(service);
    let meta=card.querySelector('.pointageMeta');if(!meta){meta=document.createElement('div');meta.className='pointageMeta';card.appendChild(meta);}
    const text=state?description(state):away?'Absente · prestation à remplacer dans le planning.':availability?'Indisponibilité de planning à vérifier par l’agence. Le pointage reste possible.':'';
    let desc=meta.querySelector('.pointageDescription');if(!desc){desc=document.createElement('div');desc.className='pointageDescription';meta.appendChild(desc);}setText(desc,text);meta.hidden=!text;meta.classList.toggle('pending',away||availability||!!state?.forgotten_stop||!!state?.pending||!!state?.error);
    let tools=meta.querySelector('.pointageTools');if(!tools){tools=document.createElement('div');tools.className='pointageTools';meta.appendChild(tools);}
    paintTools(tools,sid,state);
  }
  function paintHistory(){
    const list=$('list');if(!list)return;
    const planned=new Set(rows.map(service=>String(service.id_service))),selectedOwner=owner();
    const recorded=$('app')?.hidden?[]:[...states.values()].filter(state=>selectedOwner&&state.owner===selectedOwner&&state.employee_id===employee()&&(state.scheduled_date===date()||(date()===today()&&(state.status==='active'||(state.forgotten_stop&&(state.pending||String(parisMinute(state.forgotten_stop.submitted_at)).slice(0,10)===today())))))&&!planned.has(state.service_id)).sort((a,b)=>String(a.started_at).localeCompare(String(b.started_at)));
    let history=$('pointageHistory');const empty=list.querySelector('.empty');if(empty)empty.hidden=recorded.length>0;
    if(!recorded.length){history?.remove();return;}
    if(!history){history=document.createElement('section');history.id='pointageHistory';history.className='pointageHistory';history.setAttribute('aria-label','Pointages enregistrés');list.appendChild(history);}if(recorded.some(state=>state.status==='active'&&state.scheduled_date!==date())){if(list.firstElementChild!==history)list.prepend(history);}
    const signature=JSON.stringify([busy,recorded.map(state=>[state.service_id,state.status,state.blocked,overdue(state),state.scheduled_start,state.scheduled_end,description(state),state.start_photo,state.end_photo,syncing.has(syncKey(state))])]);
    if(history.dataset.signature===signature)return;history.dataset.signature=signature;history.replaceChildren();
    const title=document.createElement('h2');title.textContent='Pointages enregistrés';history.appendChild(title);p(history,'Ces interventions n’apparaissent plus dans le planning. Vous pouvez terminer une intervention en cours ; les heures et photos restent conservées.');
    for(const state of recorded){
      const entry=document.createElement('article');entry.className='pointageHistoryEntry';const heading=document.createElement('h3'),start=String(state.scheduled_start||''),end=String(state.scheduled_end||'');heading.textContent=(state.scheduled_date!==date()?`${state.scheduled_date.split('-').reverse().join('/')} · `:'')+(start.length>=12&&end.length>=12?`Intervention prévue de ${start.slice(8,10)}:${start.slice(10,12)} à ${end.slice(8,10)}:${end.slice(10,12)}`:'Intervention pointée');entry.appendChild(heading);
      const meta=document.createElement('div');meta.className='pointageMeta';meta.classList.toggle('pending',!!state.forgotten_stop||!!state.pending||!!state.error);p(meta,description(state),'pointageDescription');const tools=document.createElement('div');tools.className='pointageTools';paintTools(tools,state.service_id,state,false);
      if(state.status==='active'&&!state.blocked){const finish=button(overdue(state)?'RÉGULARISER L’OUBLI':'TERMINER L’INTERVENTION','pointageHistoryStop',()=>capture({id_service:state.service_id}));finish.disabled=busy||!currentOwner||(overdue(state)&&state.pending);tools.prepend(finish);}
      meta.appendChild(tools);entry.appendChild(meta);history.appendChild(entry);
    }
  }
  function paintAll(){cards.forEach((card,i)=>{if(card.isConnected)paint(card,rows[i]||{});});paintHistory();}
  async function flush(){
    if(flushing||!owner()||navigator.onLine===false)return;flushing=true;const selectedOwner=owner();
    try{const events=(await all('events')).filter(e=>e.owner===selectedOwner&&!e.blocked&&!e.superseded).sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at)||(a.type==='start'?-1:1));const blockedServices=new Set();
      for(const event of events){if(owner()!==selectedOwner)break;if(blockedServices.has(event.service_id))continue;try{const {key:eventKey,owner:unused,blocked:unusedBlocked,...payload}=event,result=await call('pointage',payload,true);const old=states.get(event.service_id)||{},laterStop=old.stop_event_id&&!result.state.stop_event_id;const state=laterStop?{...old,error:null}:{...old,...result.state,pending:false,blocked:false,error:null};await save({...state,key:`${selectedOwner}:${event.service_id}`,owner:selectedOwner},null,eventKey);if(result.state.status==='completed'&&remoteActive?.service_id===event.service_id)remoteActive=null;}catch(e){const old=states.get(event.service_id),permanent=e.status>=400&&e.status<500&&![401,429].includes(e.status);if(old)await save({...old,pending:true,blocked:permanent,status:permanent&&event.type==='start'&&!old.stop_event_id?'rejected':old.status,error:message(e)},permanent?{...event,blocked:true}:null);paintAll();if(permanent){blockedServices.add(event.service_id);continue;}break;}paintAll();}
    }catch(e){banner(message(e));}finally{flushing=false;paintAll();}
  }
  async function refresh(){
    const attempt=++generation,selectedOwner=owner(),eid=employee(),selectedDate=date();if(!selectedOwner||!eid||!selectedDate)return;
    try{currentOwner=selectedOwner;const cached=await all('states');if(attempt!==generation)return;states.clear();cached.filter(s=>s.owner===selectedOwner).forEach(s=>states.set(s.service_id,s));paintAll();
      const data=await call('pointage_day',{employee_id:eid,date:selectedDate});if(attempt!==generation||owner()!==selectedOwner||employee()!==eid||date()!==selectedDate)return;remoteActive=data.active||null;absences=data.absences||[];availabilityWarnings=data.availability_warnings||[];
      const incoming=[...(data.pointages||[]),...(data.active_pointage?[data.active_pointage]:[])];
      for(const state of incoming){
        if(attempt!==generation||owner()!==selectedOwner||employee()!==eid||date()!==selectedDate)break;
        const local=states.get(state.service_id),differentStart=local?.blocked&&state.start_event_id!==local.start_event_id;
        const expiredStop=local?.blocked&&local.stop_event_id&&!local.forgotten_stop&&state.status==='active'&&Date.parse(local.ended_at)-Date.parse(local.started_at)>86400000;
        const conflictResolved=local?.blocked&&state.status==='completed'&&state.stop_event_id!==local.stop_event_id;
        if(local?.pending&&!differentStart&&!expiredStop&&!conflictResolved)continue;
        // The rejected event/photo remains durably in the blocked event queue.
        // Restore the server's real state so an old invalid finish cannot trap the employee.
        const clean=expiredStop||differentStart||conflictResolved;
        if(clean)for(const rejected of await all('events'))if(rejected.owner===selectedOwner&&rejected.service_id===state.service_id&&rejected.blocked&&!rejected.superseded)await save(null,{...rejected,superseded:true});
        await save({...local,...state,forgotten_stop:state.forgotten_stop||null,key:`${selectedOwner}:${state.service_id}`,owner:selectedOwner,pending:false,blocked:false,error:clean||state.forgotten_stop||nativeReceipt(state)?null:local?.error||null});
      }
      banner(remoteActive&&remoteActive.scheduled_date!==selectedDate?'Une intervention précédente est encore ouverte. Terminez-la ou déclarez un oubli de dépointage.':'Début et fin : tolérance de ±10 min après confirmation dans Télégestion. Les écarts et oublis restent à contrôler par l’agence.');paintAll();flush();await resumeCapture();
      for(const state of data.pointages||[]){if(attempt!==generation||owner()!==selectedOwner||employee()!==eid||date()!==selectedDate)break;const current=states.get(state.service_id);if(current&&!current.pending&&needsSync(current))await syncExisting(current);}
    }catch(e){if(attempt===generation){banner(message(e));if(e.message==='POINTAGE_LOCAL_STORAGE_UNAVAILABLE')currentOwner='';paintAll();await resumeCapture();}}
  }
  function decorate(value){rows=Array.isArray(value)?value:[];cards=[...document.querySelectorAll('#list .card')];remoteActive=null;absences=[];availabilityWarnings=[];paintAll();refresh();}
  function hook(){const original=window.render;if(typeof original!=='function'||original.__acjPointageWrapped)return false;const wrapped=function(value){const result=original.apply(this,arguments);decorate(value);return result;};wrapped.__acjPointageWrapped=true;window.render=wrapped;return true;}
  function deepLink(){const q=new URLSearchParams(location.search),eid=q.get('employee_id'),selectedDate=q.get('date');if(!q.has('pointage')||!eid||!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate||''))return;let n=0;const t=setInterval(()=>{const select=$('employee');if(owner()&&select&&[...select.options].some(o=>o.value===eid)&&!$('app')?.hidden){select.value=eid;if(typeof window.setDate==='function')window.setDate(selectedDate);else select.dispatchEvent(new Event('change'));clearInterval(t);}else if(++n>600)clearInterval(t);},500);}
  css();if(!hook()){let n=0;const t=setInterval(()=>{if(hook()||++n>40)clearInterval(t);},100);}
  window.addEventListener('online',()=>{flush();refresh();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){flush();refresh();}});
  setInterval(()=>{if(!document.hidden)paintAll();},1000);setInterval(()=>{if(!$('app')?.hidden&&owner()&&!busy){flush();refresh();}},60000);deepLink();
})();




