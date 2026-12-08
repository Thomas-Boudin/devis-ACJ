(() => {
  const API='https://acj-ogust-proxy.vercel.app/api/intervenante-lens',TOKEN='acj_lens_intervenantes_google_token';
  const $=id=>document.getElementById(id),token=()=>sessionStorage.getItem(TOKEN)||localStorage.getItem(TOKEN)||'',isAdmin=()=>canViewOthers&&window.ACJ_INTERVENANTES_ROLE==='admin';
  const errors={AUTH_REQUIRED:'Reconnectez-vous pour accéder à vos bulletins.',AUTH_INVALID:'Votre session a expiré. Reconnectez-vous.',ADMIN_REQUIRED:'Cette action est réservée à l’agence.',PAYSLIP_FORBIDDEN:'Ce bulletin n’est pas accessible avec votre compte.',PAYSLIP_NOT_FOUND:'Ce bulletin n’est plus disponible dans Ogust.',PAYSLIP_EMPLOYEE_UNAVAILABLE:'Vérifiez la fiche active et l’adresse e-mail de cette intervenante dans Ogust.',PAYSLIP_INPUT_INVALID:'Vérifiez l’intervenante et l’année.',PAYSLIP_OGUST_FORMAT_CHANGED:'Ogust n’a pas confirmé la liste des bulletins. Réessayez ou contactez l’agence.',PAYSLIP_SCAN_INCOMPLETE:'La liste n’a pas pu être chargée entièrement. Réessayez.',PAYSLIP_TOO_LARGE:'Ce bulletin est trop volumineux pour le téléchargement dans l’application. Contactez l’agence.',PAYSLIP_DOCUMENT_UNSAFE:'Ogust n’a pas confirmé un lien de téléchargement utilisable.',PAYSLIP_DOCUMENT_UNAVAILABLE:'Le PDF n’est pas disponible pour le moment dans Ogust.',PAYSLIP_OGUST_UNAVAILABLE:'La connexion aux bulletins Ogust est momentanément indisponible. Réessayez.'};
  let opened=false,generation=0,selected='',documents=[],controller,previousTitle='Ma journée',canViewOthers=false,accessKnown=false;
  const downloads=new Set();
  function node(tag,text,parent){const n=document.createElement(tag);if(text)n.textContent=text;if(parent)parent.appendChild(n);return n;}
  function button(text,parent,click){const n=node('button',text,parent);n.type='button';if(click)n.onclick=click;return n;}
  function status(text){$('payslipStatus').textContent=text||'';}
  function context(){return {generation,credential:token(),employee:selected,year:$('payslipYear').value,admin:isAdmin()};}
  function current(c){return opened&&c.generation===generation&&c.credential===token()&&c.employee===selected&&c.year===$('payslipYear').value&&c.admin===isAdmin()&&!$('app')?.hidden;}
  function clearPrivate(){generation++;controller?.abort();controller=null;documents=[];$('payslipList')?.replaceChildren();for(const url of downloads)URL.revokeObjectURL(url);downloads.clear();}
  function monthLabel(month){return new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));}
  function params(extra={}){return {...(isAdmin()?{employee_id:selected}:{}),...extra};}
  async function request(action,params={},binary=false){
    const url=new URL(API);url.searchParams.set('action',action);for(const [key,value]of Object.entries(params))if(value!==undefined&&value!=='')url.searchParams.set(key,value);
    const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token()},cache:'no-store',credentials:'omit',signal:controller?.signal});
    if(binary&&response.ok){if(!/application\/pdf/i.test(response.headers.get('Content-Type')||''))throw Error('PAYSLIP_DOCUMENT_UNAVAILABLE');const blob=await response.blob();if(blob.size>4000000)throw Error('PAYSLIP_TOO_LARGE');return blob;}
    const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw Error(data.error||'PAYSLIP_OGUST_UNAVAILABLE');return data;
  }
  function render(){
    const list=$('payslipList');list.replaceChildren();
    if(!documents.length){node('p',isAdmin()&&!selected?'Choisissez une intervenante pour consulter ses bulletins.':'Aucun bulletin disponible dans Ogust pour cette année.',list).className='payslipEmpty';return;}
    for(const doc of documents){
      const card=node('article',null,list);card.className='payslipCard';node('h3',monthLabel(doc.month),card);node('p',[doc.reference,doc.employer_label].filter(Boolean).join(' · '),card);
      if(doc.contract)node('p','Contrat '+doc.contract,card);
      const download=button('Télécharger le PDF',card,()=>downloadPdf(doc,download));download.className='payslipDownload';
    }
  }
  async function load(){
    clearPrivate();controller=new AbortController();const c=context();status('Chargement des bulletins Ogust…');
    if(c.admin&&!selected){status('');render();return;}
    try{const data=await request('payslip_list',params({year:c.year}));if(!current(c))return;documents=data.documents||[];$('payslipOwner').textContent=data.employee?.label||'';render();status('');}
    catch(error){if(current(c)&&error.name!=='AbortError')status(errors[error.message]||errors.PAYSLIP_OGUST_UNAVAILABLE);}
  }
  async function directory(){
    clearPrivate();controller=new AbortController();const c=context();status('Chargement des intervenantes…');
    try{const data=await request('payslip_employees');if(!current(c))return;const select=$('payslipEmployee');select.replaceChildren();const placeholder=node('option','Choisir une intervenante',select);placeholder.value='';
      for(const employee of data.employees||[]){const option=node('option',employee.label,select);option.value=employee.id_employee;}
      select.value=selected;status('');render();
    }catch(error){if(current(c)&&error.name!=='AbortError')status(errors[error.message]||errors.PAYSLIP_OGUST_UNAVAILABLE);}
  }
  async function access(){
    clearPrivate();controller=new AbortController();const c=context();status('Vérification de l’accès aux bulletins…');
    try{const data=await request('payslip_access');if(!current(c))return;canViewOthers=data.can_view_others===true;accessKnown=true;$('payslipAdmin').hidden=!isAdmin();const title=document.querySelector('.top h1');if(title)title.textContent=isAdmin()?'Bulletins de paie':'Mes bulletins de paie';if(isAdmin())directory();else load();}
    catch(error){if(current(c)&&error.name!=='AbortError')status(errors[error.message]||errors.PAYSLIP_OGUST_UNAVAILABLE);}
  }
  function reload(){if(!accessKnown&&window.ACJ_INTERVENANTES_ROLE==='admin')access();else if(isAdmin()&&!selected)directory();else load();}
  async function downloadPdf(doc,download){
    if(download.disabled)return;const c=context();download.disabled=true;status('Préparation du PDF…');
    try{const blob=await request('payslip_file',params({id:doc.id}),true);if(!current(c))return;const url=URL.createObjectURL(blob);downloads.add(url);const link=node('a');link.href=url;link.download='Bulletin_de_paie_'+doc.month+'.pdf';document.body.appendChild(link);link.click();link.remove();status('Téléchargement lancé.');setTimeout(()=>{if(downloads.delete(url))URL.revokeObjectURL(url);},5000);}
    catch(error){if(current(c)&&error.name!=='AbortError')status(errors[error.message]||errors.PAYSLIP_OGUST_UNAVAILABLE);}
    finally{if(current(c)&&download.isConnected)download.disabled=false;}
  }
  function close(){if(!opened)return;opened=false;clearPrivate();canViewOthers=false;accessKnown=false;delete $('app').dataset.acjView;$('payslipPanel').hidden=true;$('payslipOwner').textContent='';$('payslipEmployee').replaceChildren();status('');const title=document.querySelector('.top h1');if(title)title.textContent=previousTitle;document.querySelectorAll('.bottomNav .navItem')[3]?.classList.remove('active');}
  function open(){
    document.dispatchEvent(new CustomEvent('acj:view-changed',{detail:{view:'payslips'}}));
    if(!token()||$('app')?.hidden)return;close();opened=true;selected='';documents=[];const title=document.querySelector('.top h1');previousTitle=title?.textContent||'Ma journée';if(title)title.textContent=isAdmin()?'Bulletins de paie':'Mes bulletins de paie';
    $('app').dataset.acjView='payslips';$('payslipPanel').hidden=false;$('payslipAdmin').hidden=!isAdmin();$('payslipOwner').textContent='';document.querySelectorAll('.bottomNav .navItem').forEach((n,i)=>n.classList.toggle('active',i===3));
    accessKnown=window.ACJ_INTERVENANTES_ROLE!=='admin';if(accessKnown)load();else access();
  }
  function boot(){
    const app=$('app'),nav=document.querySelector('.bottomNav'),items=[...document.querySelectorAll('.bottomNav .navItem')];if(!app||!nav||items.length<4)return;
    const panel=node('section');panel.id='payslipPanel';panel.hidden=true;panel.innerHTML='<div class="payslipIntro"><h2>Bulletins de paie</h2><p>Retrouvez et téléchargez vos bulletins de salaire disponibles dans Ogust.</p><strong id="payslipOwner"></strong></div><div id="payslipAdmin" hidden><label for="payslipEmployee">Consulter les bulletins d’une intervenante</label><select id="payslipEmployee"><option value="">Choisir une intervenante</option></select></div><div class="payslipToolbar"><label>Année <select id="payslipYear"></select></label><button id="payslipReload" type="button">Actualiser</button></div><p id="payslipStatus" role="status" aria-live="polite"></p><div id="payslipList"></div>';
    app.insertBefore(panel,nav);items[3].textContent='Paie';items[3].disabled=false;
    const year=Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Europe/Paris'}).format(new Date()));for(let n=year+1;n>=2000;n--){const option=node('option',String(n),$('payslipYear'));option.value=String(n);} $('payslipYear').value=String(year);
    for(let i=0;i<items.length;i++)items[i].addEventListener('click',()=>{if(i===3)open();else close();},true);
    $('payslipEmployee').onchange=()=>{selected=$('payslipEmployee').value;load();};$('payslipYear').onchange=reload;$('payslipReload').onclick=reload;
    $('logout')?.addEventListener('click',close,true);document.addEventListener('acj:session-changed',close);window.addEventListener('storage',event=>{if(event.key===TOKEN)close();});document.addEventListener('acj:role-changed',()=>{if(opened){close();open();}});document.addEventListener('acj:view-changed',event=>{if(event.detail?.view!=='payslips')close();});
    const css=node('style');css.textContent='html[data-acj-lens-intervenantes-role="intervenante"] .bottomNav{grid-template-columns:repeat(3,1fr)}#app[data-acj-view="payslips"]>.pilot,#app[data-acj-view="payslips"]>.datebar,#app[data-acj-view="payslips"]>.dayStrip,#app[data-acj-view="payslips"]>.summary,#app[data-acj-view="payslips"]>#list,#app[data-acj-view="payslips"]>#nativeConnectionPanel,#app[data-acj-view="payslips"]>#acjPlanningMonthPanel,#app[data-acj-view="payslips"]>#liaisonPanel,#app[data-acj-view="payslips"]>#passwordAccessOpen{display:none!important}#payslipPanel{display:grid;gap:14px;margin-top:10px}.payslipIntro{padding:20px;background:#0f172a;color:white;border-radius:20px}.payslipIntro h2{margin:0;font-size:22px}.payslipIntro p{color:#cbd5e1;font-size:13px;line-height:1.5}.payslipIntro strong{font-size:14px}#payslipAdmin,.payslipCard,.payslipEmpty{padding:18px;background:white;border:1px solid #dbe3ee;border-radius:18px}#payslipAdmin label{display:block;font-size:13px;font-weight:700;margin-bottom:8px}#payslipEmployee{width:100%;min-height:44px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;background:white}.payslipToolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:13px}.payslipToolbar select,.payslipToolbar button{min-height:42px;border:1px solid #cbd5e1;border-radius:10px;background:white;padding:8px}.payslipCard h3{margin:0;font-size:19px;text-transform:capitalize}.payslipCard p{font-size:13px;color:#475569}.payslipDownload{min-height:44px;padding:10px 14px;border:0;border-radius:11px;background:#0f766e;color:white;font-weight:750}.payslipDownload:disabled{opacity:.5}#payslipList{display:grid;gap:10px}.payslipEmpty,#payslipStatus{font-size:13px;color:#475569;line-height:1.5}';document.head.appendChild(css);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
