(() => {
  const API='https://acj-ogust-proxy.vercel.app/api/intervenante-lens',TOKEN='acj_lens_intervenantes_google_token';
  const COMPANY='lens',COMPANY_LABEL='ACJ Services Lens';
  const $=id=>document.getElementById(id);
  const token=()=>sessionStorage.getItem(TOKEN)||localStorage.getItem(TOKEN)||'';
  const current=session=>!!session&&token()===session&&window.ACJ_INTERVENANTES_ROLE==='admin'&&!$('app')?.hidden;
  const connected=data=>data?.company===COMPANY&&data.configured===true&&data.enabled===true;
  let panelSession='',panelRevision=0;
  const errors={
    POINTAGE_NATIVE_CONNECTION_REQUIRED:'Connexion Ogust refusée. Utilisez les identifiants Ogust de votre compte gestionnaire.',
    POINTAGE_NATIVE_ACCOUNT_MISMATCH:`Le compte sélectionné ne correspond pas à ${COMPANY_LABEL}.`,
    POINTAGE_NATIVE_ESTABLISHMENT_REQUIRED:`L’établissement Ogust de ${COMPANY_LABEL} doit être vérifié par l’agence avant d’activer Télégestion.`,
    POINTAGE_NATIVE_MFA_REQUIRED:'Ogust demande un second facteur. La connexion automatique n’a pas été activée.',
    POINTAGE_NATIVE_FORMAT_CHANGED:'La lecture de Télégestion n’a pas pu être vérifiée. Aucun pointage n’a été transmis.',
    POINTAGE_NATIVE_SECRET_UNAVAILABLE:'La protection de la connexion doit être configurée sur le serveur.',
    POINTAGE_NATIVE_RATE_LIMITED:'Trop de tentatives. Réessayez dans trente minutes.',
    POINTAGE_NATIVE_CONNECTION_SAVE_FAILED:'La connexion n’a pas pu être conservée. Réessayez.',
    AUTH_INVALID:'Votre session a expiré. Reconnectez-vous à l’application.',
    ADMIN_REQUIRED:'Cette connexion est réservée au gestionnaire.'
  };
  async function call(action,body) {
    const session=token();if(!current(session))throw Error(errors.ADMIN_REQUIRED);
    const u=new URL(API);u.searchParams.set('action',action);
    const response=await fetch(u,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${session}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(45000)});
    const data=await response.json().catch(()=>({}));
    if(!current(session))throw Error('La session a changé. Rouvrez la connexion Télégestion.');
    if(!response.ok||data.ok!==true)throw Error(errors[data.error]||'Connexion indisponible. Aucun pointage n’a été transmis.');
    if(data.company!==COMPANY)throw Error(`La société ${COMPANY_LABEL} n’a pas été confirmée par le serveur. Connexion interrompue.`);
    return data;
  }
  function showPanel(data){
    panelRevision++;
    const panel=$('nativeConnectionPanel');if(!panel)return;
    panel.querySelector('span').textContent=connected(data)?`Télégestion connectée · ${COMPANY_LABEL} · toute l’équipe`:`Télégestion · ${COMPANY_LABEL} · ${data?.configuration_error?'établissement à vérifier':data?.configured?'connexion inactive':'à connecter'}`;
    panel.querySelector('button').textContent=connected(data)?'Gérer la connexion':'Connecter Ogust';
  }
  async function refreshPanel(session){
    const revision=++panelRevision;
    const panel=$('nativeConnectionPanel');if(!panel)return;
    panel.querySelector('span').textContent=`Télégestion · ${COMPANY_LABEL} · vérification…`;
    panel.querySelector('button').textContent='Connecter Ogust';
    try{const data=await call('pointage_native_status');if(current(session)&&panelSession===session&&panelRevision===revision)showPanel(data);}
    catch{if(current(session)&&panelSession===session&&panelRevision===revision)panel.querySelector('span').textContent=`Télégestion · ${COMPANY_LABEL} · connexion non vérifiée`;}
  }
  function element(tag,text,parent){const node=document.createElement(tag);if(text)node.textContent=text;if(parent)parent.appendChild(node);return node;}
  function field(label,type,parent){const box=element('label',label,parent),input=element('input',null,box);input.type=type;input.required=true;return input;}
  async function open(){
    if(!current(token())||$('nativeConnectionDialog'))return;
    const dialog=element('dialog');dialog.id='nativeConnectionDialog';const form=element('form',null,dialog);
    element('h2',`Télégestion · ${COMPANY_LABEL}`,form);
    const status=element('p','Vérification de la connexion…',form);status.setAttribute('role','status');
    element('p',`Après activation, les pointages de toutes les intervenantes ${COMPANY_LABEL} seront transmis à Télégestion à la fin des prestations. Après confirmation dans Ogust, le passage en « Réalisé » est automatique si le début et la fin respectent la tolérance de ±10 minutes et si la prestation ne nécessite pas de contrôle. Les écarts restent à contrôler par l’agence.`,form);
    const username=field('Identifiant Ogust','text',form);username.autocomplete='username';username.maxLength=320;
    const password=field('Mot de passe Ogust','password',form);password.autocomplete='current-password';password.maxLength=1024;
    const choice=element('label',`Compte gestionnaire ${COMPANY_LABEL}`,form),accounts=element('select',null,choice);accounts.required=true;choice.hidden=true;
    const consent=element('label',null,form),checkbox=element('input',null,consent);checkbox.type='checkbox';checkbox.required=true;consent.appendChild(document.createTextNode(`Conserver la connexion chiffrée sur le serveur ACJ et activer Télégestion pour toutes les intervenantes ${COMPANY_LABEL}.`));consent.hidden=true;
    const error=element('p',null,form);error.className='nativeConnectionError';error.setAttribute('role','alert');
    const footer=element('footer',null,form),close=element('button','Fermer',footer),submit=element('button','Se connecter à Ogust',footer);close.type='button';submit.type='submit';submit.className='nativeConnectionConfirm';
    let busy=false,stage='accounts',statusReady=false,allowedAccounts=new Set();submit.disabled=true;
    function reset(){stage='accounts';allowedAccounts.clear();choice.hidden=true;consent.hidden=true;checkbox.checked=false;accounts.replaceChildren();accounts.required=false;checkbox.required=false;submit.textContent='Se connecter à Ogust';}
    function setBusy(value){busy=value;submit.disabled=value||!statusReady;close.disabled=value;username.disabled=value;password.disabled=value;accounts.disabled=value;checkbox.disabled=value;}
    reset();
    const closeDialog=()=>{if(!busy)dialog.close();};close.onclick=closeDialog;dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>{password.value='';username.value='';dialog.remove();},{once:true});
    username.addEventListener('input',reset);password.addEventListener('input',reset);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!statusReady||!form.reportValidity())return;
      if(stage==='save'&&(!allowedAccounts.has(accounts.value)||!checkbox.checked)){error.textContent='Choisissez un compte proposé par Ogust et confirmez la conservation de la connexion.';return;}
      setBusy(true);error.textContent='';
      try{
        if(stage==='accounts'){
          const data=await call('pointage_native_accounts',{username:username.value,password:password.value});
          if(!dialog.isConnected)return;
          if(!Array.isArray(data.accounts)||!data.accounts.length)throw Error('Aucun compte gestionnaire Ogust actif ne correspond à ces identifiants.');
          accounts.replaceChildren();const placeholder=element('option','Choisir le compte');placeholder.value='';accounts.appendChild(placeholder);
          allowedAccounts=new Set();for(const account of data.accounts){const id=String(account.id||'');if(!id)continue;const option=element('option',[account.label,account.establishment].filter(Boolean).join(' — '));option.value=id;accounts.appendChild(option);allowedAccounts.add(id);}
          if(!allowedAccounts.size)throw Error('Aucun compte gestionnaire Ogust actif ne correspond à ces identifiants.');
          stage='save';choice.hidden=false;consent.hidden=false;accounts.required=true;checkbox.required=true;submit.textContent='Activer Télégestion';status.textContent=`Choisissez votre compte ${COMPANY_LABEL} puis confirmez la conservation de la connexion.`;
        }else{
          const result=await call('pointage_native_connect',{username:username.value,password:password.value,account_id:accounts.value,confirm:checkbox.checked});
          if(!dialog.isConnected)return;
          if(!connected(result))throw Error('L’activation de Télégestion n’a pas été confirmée par le serveur.');
          password.value='';username.value='';dialog.close();
          showPanel(result);
          if(typeof window.loadPlanning==='function')window.loadPlanning();
        }
      }catch(e){if(dialog.isConnected)error.textContent=e.message;}
      finally{setBusy(false);}
    });
    document.body.appendChild(dialog);dialog.showModal();
    try{const result=await call('pointage_native_status');if(dialog.isConnected){showPanel(result);statusReady=!result.configuration_error;status.textContent=result.configuration_error?(errors[result.configuration_error]||'La configuration de Télégestion doit être vérifiée par l’agence.'):connected(result)?'Une connexion est déjà enregistrée. Saisissez des identifiants uniquement pour la remplacer.':`Saisissez les identifiants natifs Ogust du compte gestionnaire ${COMPANY_LABEL}.`;submit.disabled=!statusReady;}}catch(e){if(dialog.isConnected)status.textContent=e.message;}
  }
  function mount(){
    const app=$('app'),existing=$('nativeConnectionPanel');
    if(!app||!current(token())){panelSession='';if(existing)existing.hidden=true;$('nativeConnectionDialog')?.close();return;}
    if(existing)existing.hidden=false;
    else{const panel=element('div');panel.id='nativeConnectionPanel';element('span',`Télégestion · ${COMPANY_LABEL} · toute l’équipe`,panel);const button=element('button','Connecter Ogust',panel);button.type='button';button.onclick=open;const pilot=app.querySelector('.pilot');if(pilot)pilot.after(panel);else app.prepend(panel);}
    const session=token();if(panelSession!==session){$('nativeConnectionDialog')?.close();panelSession=session;refreshPanel(session);}
  }
  const style=element('style');style.textContent='#nativeConnectionPanel{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0;padding:10px 12px;background:#fff;border:1px solid #dbe3ee;border-radius:14px;font-size:12px}#nativeConnectionPanel[hidden]{display:none}#nativeConnectionPanel button{padding:9px 12px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:700}#nativeConnectionDialog{width:min(92vw,460px);border:1px solid #dbe3ee;border-radius:20px;padding:22px;color:#0f172a}#nativeConnectionDialog::backdrop{background:rgba(15,23,42,.45)}#nativeConnectionDialog h2{font-size:21px;margin:0 0 10px}#nativeConnectionDialog p{font-size:13px;line-height:1.5}#nativeConnectionDialog label{display:block;font-size:13px;margin-top:14px}#nativeConnectionDialog label[hidden]{display:none}#nativeConnectionDialog input:not([type=checkbox]),#nativeConnectionDialog select{display:block;box-sizing:border-box;width:100%;min-height:44px;margin-top:5px;padding:10px;border:1px solid #cbd5e1;border-radius:10px}#nativeConnectionDialog input[type=checkbox]{margin-right:8px}#nativeConnectionDialog footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}#nativeConnectionDialog button{padding:11px 14px;border:0;border-radius:10px;font-weight:700}#nativeConnectionDialog .nativeConnectionConfirm{background:#0f766e;color:#fff}#nativeConnectionDialog button:disabled{opacity:.55}#nativeConnectionDialog .nativeConnectionError{color:#b91c1c}';document.head.appendChild(style);
  mount();setInterval(mount,1000);document.addEventListener('acj:session-changed',()=>{panelSession='';mount();});
})();


