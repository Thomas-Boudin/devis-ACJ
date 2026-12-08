(() => {
  const API='https://acj-ogust-proxy.vercel.app/api/intervenante-lens',TOKEN='acj_lens_intervenantes_google_token';
  const $=id=>document.getElementById(id);
  const token=()=>sessionStorage.getItem(TOKEN)||localStorage.getItem(TOKEN)||'';
  const errors={
    POINTAGE_NATIVE_CONNECTION_REQUIRED:'Connexion Ogust refusée. Utilisez les identifiants Ogust de votre compte gestionnaire.',
    POINTAGE_NATIVE_ACCOUNT_MISMATCH:'Le compte sélectionné ne correspond pas à ACJ Services.',
    POINTAGE_NATIVE_MFA_REQUIRED:'Ogust demande un second facteur. La connexion automatique n’a pas été activée.',
    POINTAGE_NATIVE_FORMAT_CHANGED:'La lecture de Télégestion n’a pas pu être vérifiée. Aucun pointage n’a été transmis.',
    POINTAGE_NATIVE_SECRET_UNAVAILABLE:'La protection de la connexion doit être configurée sur le serveur.',
    POINTAGE_NATIVE_RATE_LIMITED:'Trop de tentatives. Réessayez dans trente minutes.',
    POINTAGE_NATIVE_CONNECTION_SAVE_FAILED:'La connexion n’a pas pu être conservée. Réessayez.',
    AUTH_INVALID:'Votre session a expiré. Reconnectez-vous à l’application.',
    ADMIN_REQUIRED:'Cette connexion est réservée au gestionnaire.'
  };
  async function call(action,body) {
    const u=new URL(API);u.searchParams.set('action',action);
    const response=await fetch(u,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token()}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(45000)});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true)throw Error(errors[data.error]||'Connexion indisponible. Aucun pointage n’a été transmis.');
    return data;
  }
  function element(tag,text,parent){const node=document.createElement(tag);if(text)node.textContent=text;if(parent)parent.appendChild(node);return node;}
  function field(label,type,parent){const box=element('label',label,parent),input=element('input',null,box);input.type=type;input.required=true;return input;}
  async function open(){
    if(window.ACJ_INTERVENANTES_ROLE!=='admin'||$('nativeConnectionDialog'))return;
    const dialog=element('dialog');dialog.id='nativeConnectionDialog';const form=element('form',null,dialog);
    element('h2','Connexion à Télégestion',form);
    const status=element('p','Vérification de la connexion…',form);status.setAttribute('role','status');
    element('p','Les pointages de toutes les intervenantes ACJ Services seront envoyés dans Télégestion à la fin des prestations. Si le début et la fin respectent la tolérance de ±10 minutes, la prestation passera automatiquement en « Réalisé ». Les écarts restent à contrôler par l’agence.',form);
    const username=field('Identifiant Ogust','text',form);username.autocomplete='username';username.maxLength=320;
    const password=field('Mot de passe Ogust','password',form);password.autocomplete='current-password';password.maxLength=1024;
    const choice=element('label','Compte gestionnaire ACJ Services',form),accounts=element('select',null,choice);accounts.required=true;choice.hidden=true;
    const consent=element('label',null,form),checkbox=element('input',null,consent);checkbox.type='checkbox';checkbox.required=true;consent.appendChild(document.createTextNode('Conserver la connexion chiffrée sur le serveur ACJ et activer Télégestion pour toutes les intervenantes ACJ Services.'));consent.hidden=true;
    const error=element('p',null,form);error.className='nativeConnectionError';error.setAttribute('role','alert');
    const footer=element('footer',null,form),close=element('button','Fermer',footer),submit=element('button','Se connecter à Ogust',footer);close.type='button';submit.type='submit';submit.className='nativeConnectionConfirm';
    let busy=false,stage='accounts';
    function reset(){stage='accounts';choice.hidden=true;consent.hidden=true;checkbox.checked=false;accounts.replaceChildren();accounts.required=false;checkbox.required=false;submit.textContent='Se connecter à Ogust';}
    reset();
    const closeDialog=()=>{if(!busy)dialog.close();};close.onclick=closeDialog;dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>{password.value='';username.value='';dialog.remove();},{once:true});
    username.addEventListener('input',reset);password.addEventListener('input',reset);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!form.reportValidity())return;busy=true;submit.disabled=true;close.disabled=true;error.textContent='';
      try{
        if(stage==='accounts'){
          const data=await call('pointage_native_accounts',{username:username.value,password:password.value});
          if(!data.accounts?.length)throw Error('Aucun compte gestionnaire Ogust actif ne correspond à ces identifiants.');
          accounts.replaceChildren();const placeholder=element('option','Choisir le compte');placeholder.value='';accounts.appendChild(placeholder);
          for(const account of data.accounts){const option=element('option',[account.label,account.establishment].filter(Boolean).join(' — '));option.value=account.id;accounts.appendChild(option);}
          stage='save';choice.hidden=false;consent.hidden=false;accounts.required=true;checkbox.required=true;submit.textContent='Activer Télégestion';status.textContent='Choisissez votre compte ACJ Services puis confirmez la conservation de la connexion.';
        }else{
          await call('pointage_native_connect',{username:username.value,password:password.value,account_id:accounts.value,confirm:checkbox.checked});
          password.value='';username.value='';dialog.close();
          const panel=$('nativeConnectionPanel');if(panel)panel.querySelector('span').textContent='Télégestion connectée · toute l’équipe';
          if(typeof window.loadPlanning==='function')window.loadPlanning();
        }
      }catch(e){error.textContent=e.message;}
      finally{busy=false;submit.disabled=false;close.disabled=false;}
    });
    document.body.appendChild(dialog);dialog.showModal();
    try{const current=await call('pointage_native_status');if(dialog.isConnected)status.textContent=current.configured?'Une connexion est déjà enregistrée. Saisissez des identifiants uniquement pour la remplacer.':'Saisissez les identifiants natifs Ogust de votre compte gestionnaire.';}catch(e){if(dialog.isConnected)status.textContent=e.message;}
  }
  function mount(){
    const app=$('app'),existing=$('nativeConnectionPanel');
    if(!app||app.hidden||window.ACJ_INTERVENANTES_ROLE!=='admin'){if(existing)existing.hidden=true;$('nativeConnectionDialog')?.close();return;}
    if(existing){existing.hidden=false;return;}
    const panel=element('div');panel.id='nativeConnectionPanel';element('span','Télégestion · toute l’équipe',panel);const button=element('button','Connecter Ogust',panel);button.type='button';button.onclick=open;
    const pilot=app.querySelector('.pilot');if(pilot)pilot.after(panel);else app.prepend(panel);
  }
  const style=element('style');style.textContent='#nativeConnectionPanel{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0;padding:10px 12px;background:#fff;border:1px solid #dbe3ee;border-radius:14px;font-size:12px}#nativeConnectionPanel button{padding:9px 12px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:700}#nativeConnectionDialog{width:min(92vw,460px);border:1px solid #dbe3ee;border-radius:20px;padding:22px;color:#0f172a}#nativeConnectionDialog::backdrop{background:rgba(15,23,42,.45)}#nativeConnectionDialog h2{font-size:21px;margin:0 0 10px}#nativeConnectionDialog p{font-size:13px;line-height:1.5}#nativeConnectionDialog label{display:block;font-size:13px;margin-top:14px}#nativeConnectionDialog label[hidden]{display:none}#nativeConnectionDialog input:not([type=checkbox]),#nativeConnectionDialog select{display:block;box-sizing:border-box;width:100%;min-height:44px;margin-top:5px;padding:10px;border:1px solid #cbd5e1;border-radius:10px}#nativeConnectionDialog input[type=checkbox]{margin-right:8px}#nativeConnectionDialog footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}#nativeConnectionDialog button{padding:11px 14px;border:0;border-radius:10px;font-weight:700}#nativeConnectionDialog .nativeConnectionConfirm{background:#0f766e;color:#fff}#nativeConnectionDialog button:disabled{opacity:.55}#nativeConnectionDialog .nativeConnectionError{color:#b91c1c}';document.head.appendChild(style);
  mount();setInterval(mount,1000);
})();


