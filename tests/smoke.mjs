import fs from 'node:fs';

function read(path){return fs.readFileSync(path,'utf8')}
function expect(condition,message){if(!condition)throw new Error(message)}

const sw=read('sw.js');
const manifest=JSON.parse(read('manifest.json'));

expect(sw.includes("const CACHE = 'devis-acj-v74';"),'Le cache PWA doit être v74');
expect(sw.includes("const ISOLATED_SUBAPPS = ['intervenantes/', 'terrain/', 'facturation/'];"),'Les sous-apps doivent être isolées du Service Worker Devis');
expect(sw.includes("key.startsWith(CACHE_PREFIX)"),'Le Service Worker Devis ne doit supprimer que ses propres caches');
expect(sw.includes("if (isIsolatedSubapp(event.request.url)) return;"),'Le Service Worker Devis doit ignorer Terrain, Intervenantes et Facturation');
for(const asset of ['index.html','manifest.json','fast-flow-v42.js','draft-v42.js','voice-v43.js','learning-v45.js','ai-v17.js','auth-v29-2.js','ogust-write-v19.js','client-step-v21.js','multi-ogust-v28.js','prestation-sync-v24.js','costs-v28-1.js','ogust-units-v25.js','history-v29.js','history-delete-v29-1.js','ux-v30.js','contacts-v60.js','quote-pdf-v62.js','email-delivery-v62.js','vendor/jspdf-4.2.1.umd.min.js','vendor/acj-pdf-fonts-v62.js','availability-v32.js','history-reopen-v33.js']){
  expect(fs.existsSync(asset),`Asset manquant: ${asset}`);
  expect(sw.includes(`./${asset}${asset==='auth-v29-2.js'?'?v=74':asset.endsWith('.js')?'?v=71':''}`),`Asset non préchargé dans sw.js: ${asset}`);
}
for(const legacy of ['ai-v12.js','ai-v14.js','ai-v15.js','ai-v16.js']){
  expect(!fs.existsSync(legacy),`Ancien module encore présent: ${legacy}`);
  expect(!sw.includes(legacy),`Ancien module encore référencé: ${legacy}`);
}
expect(manifest.name&&manifest.short_name,'Manifest PWA incomplet');
expect(Array.isArray(manifest.icons)&&manifest.icons.length>=2,'Icônes PWA manquantes');
expect(manifest.theme_color==='#ffffff','Le thème PWA doit rester clair');
expect(read('auth-v29-2.js').includes("/api/ogust-devis"),'Détection auth v29.2 absente');
expect(read('multi-ogust-v28.js').includes('/api/ogust-quotation'),'Routage multi-Ogust devis absent');
const availability=read('availability-v32.js');
for(const name of ['JB','Vincent','Yohann'])expect(availability.includes(name),`Règle Google manquante pour ${name}`);
expect(availability.includes("id_customer"),'Le client Ogust doit être envoyé au moteur de disponibilités');
expect(availability.includes("horaires de base"),'Le module doit expliquer le croisement des horaires de base');
expect(availability.includes("absences"),'Le module doit distinguer les absences du planning de base');
const reopen=read('history-reopen-v33.js');
expect(reopen.includes('openSavedQuoteV59'),'La consultation et la modification par référence doivent être présentes');
expect(reopen.includes('reopenHistoryQuoteV33'),'La réouverture d’un devis doit être exposée');
expect(reopen.includes('acjReopenedClientIdV33'),'Le client Ogust doit être restauré pour les disponibilités');
expect(reopen.includes('/api/ogust-customer'),'Les anciens devis doivent pouvoir retrouver leur client Ogust');
expect(reopen.includes('window.quotePayload=function'),'Les prochains snapshots doivent conserver l’identifiant client Ogust');

const intervenantesLoader=read('intervenantes/google-loader.js');
const intervenantesBootstrap=read('intervenantes/note-filter.js');
new Function(intervenantesLoader);
new Function(intervenantesBootstrap);
expect(intervenantesLoader.includes('accounts.google.com/gsi/client'),'Intervenantes doit pouvoir recharger Google de façon autonome');
expect(intervenantesLoader.includes('acj_retry'),'Intervenantes doit avoir une deuxième tentative Google mobile');
expect(intervenantesLoader.includes("document.readyState === 'loading'"),'Le secours Google doit démarrer même s’il est injecté après DOMContentLoaded');
expect(intervenantesBootstrap.includes("./google-loader.js?v=20261211-google-wait-1"),'Le bootstrap Intervenantes doit charger le secours Google actuel');
await import('./intervenantes-google-loader.mjs');

console.log('Smoke tests Devis ACJ: OK');

expect(read('index.html').includes('ogust-write-v19.js?v=71'),'Le formulaire doit charger dès la première visite');
expect(read('index.html').includes('auth-v29-2.js?v=74'),'Devis doit charger la session persistante');
expect(read('facturation/index.html').includes('auth-v29-2.js?v=73'),'Facturation doit charger sa session Devis');
expect(read('index.html').includes('pwa-update-v38.js?v=73'),'Le contrôle de version doit être chargé');

expect(read('index.html').includes('notes-import-v39.js?v=71'),'Import notes manquant');
expect(sw.includes('./notes-import-v39.js?v=71'),'Import notes non préchargé');

expect(read('index.html').includes('learning-v45.js?v=71'),'Mémoire des corrections non chargée');




