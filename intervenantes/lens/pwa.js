(() => {
  const SW='./notification-sw.js?v=20261211-lens-telegestion-1';
  let deferred=null,installed=false,pending=false;
  const standalone=()=>window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone===true;
  function update(){document.querySelectorAll('.acjInstallEntry').forEach(node=>{node.hidden=installed||standalone();node.querySelector('button').title=deferred?'Installer ACJ Intervenantes Lens':'Afficher les instructions d’installation';});}
  function guide(){
    const existing=document.getElementById('acjInstallGuide');if(existing){existing.focus();return;}
    const dialog=document.createElement('dialog');dialog.id='acjInstallGuide';
    const title=document.createElement('h2');title.textContent='Installer ACJ Intervenantes Lens';
    const text=document.createElement('p');
    text.textContent=/iPad|iPhone|iPod/.test(navigator.userAgent)?'Dans Safari, touchez Partager, puis Sur l’écran d’accueil.':'Sur Android, ouvrez cette page dans Chrome, puis le menu ⋮, Installer et créer un raccourci, puis Installer. Selon la version, choisissez Ajouter à l’écran d’accueil. Sur ordinateur, utilisez l’icône d’installation dans la barre d’adresse.';
    const hint=document.createElement('p');hint.textContent='Si le lien est ouvert dans une autre application, utilisez son menu pour ouvrir la page dans Chrome ou Safari.';
    const close=document.createElement('button');close.type='button';close.textContent='Fermer';close.onclick=()=>dialog.close();
    dialog.append(title,text,hint,close);dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.appendChild(dialog);dialog.showModal();
  }
  async function install(){
    if(pending)return;
    if(!deferred){guide();return;}
    const event=deferred;deferred=null;pending=true;
    try{await event.prompt();const choice=await event.userChoice;if(choice?.outcome==='accepted')document.querySelectorAll('.acjInstallButton').forEach(button=>{button.textContent='Installation demandée';});}
    catch{guide();}
    finally{pending=false;update();}
  }
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferred=event;update();});
  window.addEventListener('appinstalled',()=>{installed=true;deferred=null;document.getElementById('acjInstallGuide')?.close();update();});
  function init(){
    const style=document.createElement('style');style.textContent='.acjInstallEntry{margin:12px 0}.acjInstallButton{min-height:44px;padding:10px 14px;border:1px solid #0f766e;border-radius:12px;background:#ecfdf5;color:#0f766e;font-weight:800;width:100%}#acjInstallGuide{width:min(92vw,440px);border:1px solid #cbd5e1;border-radius:18px;padding:22px;color:#0f172a}#acjInstallGuide::backdrop{background:rgba(15,23,42,.45)}#acjInstallGuide h2{font-size:20px;margin-top:0}#acjInstallGuide p{font-size:14px;line-height:1.6}#acjInstallGuide button{min-height:44px;padding:10px 18px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:700}';document.head.appendChild(style);
    for(const parent of [document.querySelector('#login .authCard'),document.querySelector('#app .top')]){
      if(!parent)continue;
      const entry=document.createElement('div');entry.className='acjInstallEntry';const button=document.createElement('button');button.type='button';button.className='acjInstallButton';button.textContent='Installer l’application';button.onclick=install;entry.appendChild(button);
      if(parent.matches('.top'))parent.after(entry);else parent.appendChild(entry);
    }
    update();window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change',update);
    // Registration requires no notification permission. Push uses this same worker.
    if('serviceWorker' in navigator && window.isSecureContext!==false)navigator.serviceWorker.register(SW,{scope:'./',updateViaCache:'none'}).catch(()=>{});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
