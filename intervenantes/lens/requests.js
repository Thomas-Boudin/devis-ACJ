(() => {
  const API = 'https://acj-ogust-proxy.vercel.app/api/intervenante-lens';
  const PUSH = 'https://acj-ogust-proxy.vercel.app/api/intervenante-lens-alert';
  const KEY = 'acj_lens_intervenantes_google_token', $ = id => document.getElementById(id);
  const credential = () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '';
  const labels = { leave: 'Congés', absence: 'Absence', advance: 'Acompte' };
  const states = { pending: 'En attente de l’agence', processing: 'Confirmation Ogust en cours', approved: 'Validée', rejected: 'Refusée', sync_error: 'Action de l’agence nécessaire' };
  const errors = { AUTH_REQUIRED: 'Reconnectez-vous pour ouvrir vos demandes.', AUTH_INVALID: 'Votre session a expiré. Reconnectez-vous.', ADMIN_REQUIRED: 'Cette action est réservée à l’agence.', REQUEST_SELF_APPROVAL: 'Une autre responsable doit répondre à votre demande.', REQUEST_EMPLOYEE_CHANGED: 'La fiche salariée a changé. L’agence doit la vérifier avant de répondre.', REQUEST_CONFLICT: 'Cette demande a changé. Actualisez la liste avant de continuer.', REQUEST_DATES_INVALID: 'Vérifiez les dates et les horaires de votre demande.', REQUEST_AMOUNT_INVALID: 'Vérifiez le montant demandé.', REQUEST_ATTACHMENT_TOO_LARGE: 'Le justificatif doit peser moins de 850 Ko. Réduisez le PDF ou choisissez une photo.', REQUEST_ATTACHMENT_INVALID: 'Choisissez un PDF ou une photo JPEG, PNG ou WebP valide.', REQUEST_RATE_LIMIT: 'Trop de demandes ont été envoyées. Réessayez plus tard.', REQUEST_REASON_REQUIRED: 'Précisez le motif du refus.', REQUEST_ABSENCE_REASON_INVALID: 'Choisissez le motif d’absence utilisé par l’agence.', REQUEST_FORBIDDEN: 'Cette demande n’est pas accessible avec votre compte.', REQUEST_OGUST_UNAVAILABLE: 'La connexion à Ogust est momentanément indisponible. La demande reste à vérifier.', EMPLOYEE_ACCOUNT_NOT_LINKED: 'Votre compte doit être relié à une fiche salariée active dans Ogust.' };
  let opened = false, sequence = 0, controller, info, records = [], previousTitle = 'Ma journée', timer, pollCount = 0, dialog;
  const downloads = new Set();
  const node = (tag, text, parent) => { const n = document.createElement(tag); if (text) n.textContent = text; if (parent) parent.appendChild(n); return n; };
  const button = (text, parent, click) => { const n = node('button', text, parent); n.type = 'button'; if (click) n.onclick = click; return n; };
  const status = text => { $('requestsStatus').textContent = text || ''; };
  const capture = () => ({ sequence, token: credential(), year: $('requestsYear').value, scope: $('requestsScope').value });
  const current = c => opened && c.sequence === sequence && c.token === credential() && c.year === $('requestsYear').value && c.scope === $('requestsScope').value && !$('app').hidden;
  const reference = record => ({ id: record.id, year: record.year, employee_id: record.employee_id, version: record.version });
  const formatDate = date => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
  function clear() { sequence++; controller?.abort(); controller = null; clearTimeout(timer); records = []; $('requestsList')?.replaceChildren(); for (const url of downloads) URL.revokeObjectURL(url); downloads.clear(); closeDialog(); }
  async function call(action, data = {}, method = 'GET', binary = false, c = capture()) {
    const url = new URL(API); url.searchParams.set('action', action);
    if (method === 'GET') for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== '') url.searchParams.set(key, value);
    const response = await fetch(url, { method, headers: { Authorization: 'Bearer ' + c.token, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(data) } : {}), cache: 'no-store', credentials: 'omit', signal: controller?.signal });
    if (binary && response.ok) return response.blob();
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) throw Error(result.error || 'REQUEST_UNAVAILABLE');
    return result;
  }
  function feedback(error) { if (error.name !== 'AbortError') status(errors[error.message] || 'Les demandes sont momentanément indisponibles. Réessayez.'); }
  function closeDialog() { if (!dialog) return; if (dialog.open && dialog.close) dialog.close(); dialog.remove(); dialog = null; }
  function sheet(title) {
    closeDialog(); dialog = node('dialog'); dialog.className = 'requestSheet';
    const header = node('header', null, dialog); node('h2', title, header); button('Fermer', header, closeDialog).className = 'requestSecondary';
    document.body.appendChild(dialog); if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
    return dialog;
  }
  function field(form, title, type, name, required = true) {
    const label = node('label', title, form), input = node(type === 'textarea' || type === 'select' ? type : 'input', null, label);
    if (input.tagName === 'INPUT') input.type = type;
    input.name = name; input.required = required; return input;
  }
  function option(select, text, value) { const n = node('option', text, select); n.value = value; return n; }
  async function download(record) {
    const c = capture(); status('Préparation du justificatif…');
    try {
      const blob = await call('requests_file', reference(record), 'GET', true, c); if (!current(c)) return;
      const url = URL.createObjectURL(blob); downloads.add(url); const link = node('a'); link.href = url; link.download = record.attachment.name; document.body.appendChild(link); link.click(); link.remove(); status('Téléchargement lancé.');
      setTimeout(() => { if (downloads.delete(url)) URL.revokeObjectURL(url); }, 5000);
    } catch (error) { if (current(c)) feedback(error); }
  }
  function render() {
    const list = $('requestsList'); list.replaceChildren();
    const visible = $('requestsScope').value === 'pending' ? records.filter(r => ['pending', 'processing', 'sync_error'].includes(r.status)) : records;
    if (!visible.length) { node('p', 'Aucune demande dans cette sélection.', list).className = 'requestEmpty'; return; }
    for (const record of visible) {
      const card = node('article', null, list); card.className = 'requestCard';
      const heading = node('div', null, card); heading.className = 'requestHeading';
      node('h3', labels[record.kind] + (record.kind === 'leave' && record.leave_type === 'unpaid' ? ' sans solde' : ''), heading);
      const badge = node('span', states[record.status] || 'À vérifier', heading); badge.className = 'requestState state-' + record.status;
      if (info.can_manage && $('requestsScope').value !== 'mine') node('strong', record.employee_label, card);
      if (record.kind === 'advance') node('p', new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(record.amount_cents / 100), card);
      else node('p', record.full_day ? formatDate(record.start_date) + ' → ' + formatDate(record.end_date) + ' · Journées entières' : formatDate(record.start_date) + ' à ' + record.start_time + ' → ' + formatDate(record.end_date) + ' à ' + record.end_time, card);
      if (record.note) node('p', record.note, card).className = 'requestNote';
      if (record.attachment) button('Télécharger le justificatif', card, () => download(record)).className = 'requestSecondary';
      if (record.ogust_id) node('p', 'Absence enregistrée dans Ogust · référence ' + record.ogust_id, card).className = 'requestReceipt';
      const history = node('details', null, card); node('summary', 'Historique et réponses', history);
      for (const event of record.history || []) {
        const entry = node('div', null, history); entry.className = 'requestHistory';
        node('strong', event.actor, entry); node('p', event.message, entry);
        node('small', new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(event.at)), entry);
      }
      if (info.can_manage && ['pending', 'sync_error'].includes(record.status)) {
        const self = info.employee?.id_employee === record.employee_id;
        if (self) node('p', 'Une autre responsable doit valider votre demande.', card).className = 'requestHint';
        else {
          const actions = node('div', null, card); actions.className = 'requestActions';
          button(record.status === 'sync_error' ? 'Reprendre l’enregistrement' : 'Valider', actions, () => decision(record, 'approve')).className = 'requestPrimary';
          button('Refuser', actions, () => decision(record, 'reject')).className = 'requestSecondary';
        }
      }
      if (record.status === 'processing') button('Vérifier l’enregistrement', card, () => reconcile([record])).className = 'requestSecondary';
    }
  }
  async function reconcile(pending = records.filter(r => r.status === 'processing').slice(0, 3)) {
    const c = capture(); if (!current(c) || !pending.length) return;
    for (const record of pending) {
      try { const result = await call('requests_reconcile', reference(record), 'POST', false, c); if (!current(c)) return; records = records.map(r => r.id === result.request.id ? result.request : r); }
      catch (error) { if (current(c)) feedback(error); }
    }
    if (current(c)) { render(); schedule(); }
  }
  function schedule() { clearTimeout(timer); if (opened && records.some(r => r.status === 'processing') && pollCount++ < 6) timer = setTimeout(() => reconcile(), 12000); }
  async function load() {
    if (!opened) return;
    if (!info) return open();
    clear(); controller = new AbortController(); const c = capture(); status('Chargement des demandes…'); pollCount = 0;
    $('requestsYear').parentElement.hidden = c.scope === 'pending' && info?.can_manage;
    try { const result = await call('requests_list', { year: c.year, scope: c.scope }, 'GET', false, c); if (!current(c)) return; records = result.requests || []; render(); status(''); schedule(); }
    catch (error) { if (current(c)) feedback(error); }
  }
  async function readAttachment(file) {
    if (!file) return null;
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw Error('REQUEST_ATTACHMENT_INVALID');
    let blob = file;
    if (file.type.startsWith('image/') && file.size > 800000) {
      const image = new Image(), url = URL.createObjectURL(file);
      try {
        await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
        const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight)), canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale)); canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .72));
      } finally { URL.revokeObjectURL(url); }
    }
    if (!blob || blob.size > 850000) throw Error('REQUEST_ATTACHMENT_TOO_LARGE');
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob); });
    return { name: file.name, type: blob.type, data };
  }
  function createForm() {
    const c = capture(), container = sheet('Nouvelle demande'), form = node('form', null, container); form.className = 'requestForm'; const id = crypto.randomUUID();
    const kind = field(form, 'Type de demande', 'select', 'kind'); option(kind, 'Congés', 'leave'); option(kind, 'Absence', 'absence'); option(kind, 'Acompte', 'advance');
    const dates = node('div', null, form); dates.className = 'requestForm';
    const leaveLabel = field(dates, 'Type de congés', 'select', 'leave_type'); option(leaveLabel, 'Congés payés', 'paid'); option(leaveLabel, 'Congés sans solde', 'unpaid');
    const start = field(dates, 'Du', 'date', 'start_date'), end = field(dates, 'Au', 'date', 'end_date');
    const full = field(dates, 'Journées entières', 'checkbox', 'full_day', false); full.checked = true;
    const times = node('div', null, dates); times.className = 'requestColumns'; times.hidden = true;
    const from = field(times, 'Heure de début', 'time', 'start_time', false), to = field(times, 'Heure de fin', 'time', 'end_time', false); from.value = '09:00'; to.value = '17:00';
    full.onchange = () => { times.hidden = full.checked; from.required = to.required = !full.checked; };
    const amount = field(form, 'Montant demandé (€)', 'number', 'amount', false); amount.min = '.01'; amount.max = '10000'; amount.step = '.01'; amount.parentElement.hidden = true;
    const advanceHint = node('p', 'L’agence examine votre demande et organise le versement après accord.', form); advanceHint.className = 'requestHint'; advanceHint.hidden = true;
    const note = field(form, 'Message à l’agence (facultatif)', 'textarea', 'note', false); note.maxLength = 1000; note.rows = 3;
    const file = field(form, 'Justificatif PDF ou photo (facultatif)', 'file', 'attachment', false); file.accept = 'application/pdf,image/jpeg,image/png,image/webp';
    node('small', 'PDF : 850 Ko maximum. Les grandes photos sont réduites avant envoi.', form);
    kind.onchange = () => { const advance = kind.value === 'advance'; dates.hidden = advance; start.required = end.required = !advance; leaveLabel.parentElement.hidden = kind.value !== 'leave'; leaveLabel.required = kind.value === 'leave'; amount.parentElement.hidden = !advance; amount.required = advance; advanceHint.hidden = !advance; };
    const message = node('p', null, form); message.setAttribute('role', 'status');
    const send = node('button', 'Envoyer ma demande', form); send.type = 'submit'; send.className = 'requestPrimary';
    form.onsubmit = async event => {
      event.preventDefault(); if (send.disabled || !current(c)) return; send.disabled = true; message.textContent = 'Envoi de votre demande…';
      try {
        const attachment = await readAttachment(file.files?.[0]); if (!current(c)) return;
        await call('requests_create', { id, kind: kind.value, leave_type: leaveLabel.value, start_date: start.value, end_date: end.value, full_day: full.checked, start_time: from.value, end_time: to.value, amount: amount.value, note: note.value, attachment }, 'POST', false, c);
        if (!current(c)) return; closeDialog(); await load(); status('Votre demande a été transmise à l’agence.');
      } catch (error) { if (current(c) && message.isConnected) message.textContent = errors[error.message] || 'L’envoi n’a pas pu être confirmé. Réessayez avec ce formulaire.'; }
      finally { if (current(c) && send.isConnected) send.disabled = false; }
    };
  }
  async function decision(record, action) {
    const c = capture(), container = sheet(action === 'approve' ? 'Valider la demande' : 'Refuser la demande'), form = node('form', null, container); form.className = 'requestForm';
    node('p', record.employee_label + ' · ' + labels[record.kind], form);
    let reasonCode;
    if (action === 'approve') node('p', record.kind === 'advance' ? 'Cette validation confirme l’accord de l’agence. Le versement reste à organiser.' : 'La validation ajoute cette absence dans Ogust. La demande sera indiquée comme validée après confirmation de l’enregistrement.', form).className = 'requestHint';
    const reason = field(form, action === 'reject' ? 'Motif du refus' : 'Message (facultatif)', 'textarea', 'reason', action === 'reject'); reason.maxLength = 500; reason.minLength = action === 'reject' ? 3 : 0;
    const message = node('p', null, form); message.setAttribute('role', 'status');
    const send = node('button', action === 'reject' ? 'Refuser la demande' : record.kind === 'advance' ? 'Accepter l’acompte' : 'Valider et enregistrer dans Ogust', form); send.type = 'submit'; send.className = 'requestPrimary';
    if (record.kind !== 'advance' && action === 'approve') {
      if (record.kind === 'absence') { reasonCode = field(form, 'Motif d’absence dans Ogust', 'select', 'absence_status'); form.insertBefore(reasonCode.parentElement, reason.parentElement); option(reasonCode, 'Choisir un motif', ''); }
      send.disabled = true; message.textContent = 'Vérification du paramétrage Ogust…';
      try {
        const result = await call('requests_options', {}, 'GET', false, c); if (!current(c) || !form.isConnected) return;
        const available = (result.options || []).filter(item => item.available);
        if (reasonCode) for (const item of available) option(reasonCode, item.label, item.value);
        const modeReady = typeof record.full_day === 'boolean' && (record.full_day ? result.supports_full_days === true : result.full_day_only !== true);
        const ready = modeReady && (reasonCode ? available.length > 0 : available.some(item => item.value === (record.leave_type === 'unpaid' ? 'S' : 'Y')));
        send.disabled = !ready; message.textContent = ready ? '' : !modeReady ? 'Cette plage horaire nécessite une vérification par l’agence dans Ogust. La demande reste à traiter.' : 'L’enregistrement automatique est indisponible : aucun modèle Ogust utilisable pour ce motif. La demande reste à traiter.';
      }
      catch (error) { if (current(c) && message.isConnected) message.textContent = errors[error.message] || 'Les motifs Ogust sont indisponibles. Réessayez plus tard.'; }
    }
    form.onsubmit = async event => {
      event.preventDefault(); if (send.disabled || !current(c)) return; send.disabled = true; message.textContent = 'Traitement de la réponse…';
      try {
        const result = await call('requests_decide', { ...reference(record), decision: action, reason: reason.value, absence_status: reasonCode?.value, confirm: true }, 'POST', false, c);
        if (!current(c)) return; closeDialog(); records = records.map(r => r.id === result.request.id ? result.request : r); render(); status(result.request.status === 'processing' ? 'L’enregistrement est en cours de vérification dans Ogust.' : 'La réponse a été enregistrée.'); schedule();
      } catch (error) { if (current(c) && message.isConnected) message.textContent = errors[error.message] || 'La réponse n’a pas pu être confirmée. Actualisez la liste avant de réessayer.'; }
      finally { if (current(c) && send.isConnected) send.disabled = false; }
    };
  }
  async function push() {
    const c = capture(); if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) { status('Les notifications ne sont pas prises en charge par ce navigateur. Les réponses restent visibles ici.'); return; }
    try {
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (permission !== 'granted' || !current(c)) { status('Les notifications doivent être autorisées dans les réglages du navigateur.'); return; }
      await navigator.serviceWorker.register('./notification-sw.js?v=20261130-pwa-3', { scope: './', updateViaCache: 'none' });
      const reg = await navigator.serviceWorker.ready, response = await fetch(PUSH + '?action=push_config', { cache: 'no-store', credentials: 'omit' }), config = await response.json();
      if (!current(c)) return; const key = String(config.public_key || ''), raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4));
      const subscription = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, x => x.charCodeAt(0)) });
      if (!current(c)) return; await call('requests_push_subscribe', { subscription: subscription.toJSON() }, 'POST', false, c); if (current(c)) status('Les notifications de demandes sont activées pour votre compte.');
    } catch (error) { if (current(c)) status('Les notifications n’ont pas pu être activées. Les demandes et réponses restent disponibles ici.'); }
  }
  function close() {
    if (!opened) return; opened = false; clear(); info = null; $('requestsPanel').hidden = true; status('');
    if ($('app').dataset.acjView === 'requests') { delete $('app').dataset.acjView; const heading = document.querySelector('.top h1'); if (heading) heading.textContent = previousTitle; }
    $('requestsNav')?.classList.remove('active');
  }
  async function open() {
    if (!credential() || $('app')?.hidden) return; close(); document.dispatchEvent(new CustomEvent('acj:view-changed', { detail: { view: 'requests' } }));
    opened = true; controller = new AbortController(); const heading = document.querySelector('.top h1'); previousTitle = heading?.textContent || 'Ma journée'; if (heading) heading.textContent = 'Mes demandes';
    $('app').dataset.acjView = 'requests'; $('requestsPanel').hidden = false; $('requestsNew').hidden = true; $('requestsPush').hidden = true; $('requestsSourceCheck').hidden = true; $('requestsScope').parentElement.hidden = true;
    document.querySelectorAll('.bottomNav .navItem').forEach(n => n.classList.toggle('active', n.id === 'requestsNav')); status('Vérification de votre accès…'); const c = capture();
    try {
      const data = await call('requests_info', {}, 'GET', false, c); if (!current(c)) return; info = data;
      $('requestsScope').parentElement.hidden = !data.can_manage; $('requestsScope').value = data.can_manage ? 'pending' : 'mine'; $('requestsNew').hidden = !data.can_create; $('requestsPush').hidden = !data.can_create; $('requestsSourceCheck').hidden = !data.can_manage;
      $('requestsIntroTitle').textContent = data.can_manage ? 'Demandes des salariées' : 'Mes demandes';
      if (heading) heading.textContent = data.can_manage ? 'Demandes' : 'Mes demandes'; await load();
    } catch (error) { if (current(c)) feedback(error); }
  }
  function boot() {
    const app = $('app'), nav = $('requestsNav'); if (!app || !nav) return;
    const panel = node('section'); panel.id = 'requestsPanel'; panel.hidden = true;
    panel.innerHTML = '<div class="requestsIntro"><h2 id="requestsIntroTitle">Mes demandes</h2><p>Congés, absences et acomptes. Retrouvez ici les réponses de votre agence.</p></div><div class="requestsToolbar"><label>Voir <select id="requestsScope"><option value="pending">À traiter</option><option value="all">Toutes les demandes</option><option value="mine">Mes demandes</option></select></label><label>Déposées en <select id="requestsYear"></select></label><button id="requestsReload" type="button">Actualiser</button></div><div class="requestActions"><button id="requestsNew" class="requestPrimary" type="button" hidden>Nouvelle demande</button><button id="requestsPush" class="requestSecondary" type="button" hidden>Activer les notifications</button></div><p id="requestsStatus" role="status" aria-live="polite"></p><div id="requestsList"></div>';
    app.insertBefore(panel, document.querySelector('.bottomNav')); const year = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date()));
    for (let n = year; n >= Math.max(2024, year - 6); n--) option($('requestsYear'), String(n), String(n)); $('requestsYear').value = String(year);
    document.querySelectorAll('.bottomNav .navItem').forEach(item => item.addEventListener('click', () => item === nav ? open() : close(), true));
    $('requestsReload').onclick = load; $('requestsYear').onchange = load; $('requestsScope').onchange = load; $('requestsNew').onclick = createForm; $('requestsPush').onclick = push;
    const sourceCheck = button('Vérifier la liaison Ogust', panel, async () => {
      const c = capture(); sourceCheck.disabled = true; status('Vérification de la liaison avec Ogust…');
      try { const result = await call('requests_options', {}, 'GET', false, c); if (current(c)) status(result.options?.some(x => x.value === 'Y' && x.available) ? 'Connexion Ogust confirmée : le motif Congé payé est disponible.' : 'La liaison répond, mais le paramétrage des congés payés doit être vérifié par l’agence.'); }
      catch (error) { if (current(c)) feedback(error); }
      finally { sourceCheck.disabled = false; }
    }); sourceCheck.className = 'requestSecondary'; sourceCheck.id = 'requestsSourceCheck'; sourceCheck.hidden = true;
    $('logout')?.addEventListener('click', close, true); document.addEventListener('acj:session-changed', close); window.addEventListener('storage', event => { if (event.key === KEY) close(); });
    document.addEventListener('acj:view-changed', event => { if (event.detail?.view !== 'requests') close(); });
    const style = node('style'); style.textContent = '.bottomNav{grid-template-columns:repeat(5,minmax(0,1fr))}html[data-acj-lens-intervenantes-role="intervenante"] .bottomNav{grid-template-columns:repeat(4,minmax(0,1fr))}#app[data-acj-view="requests"]>.pilot,#app[data-acj-view="requests"]>.datebar,#app[data-acj-view="requests"]>.dayStrip,#app[data-acj-view="requests"]>.summary,#app[data-acj-view="requests"]>#list,#app[data-acj-view="requests"]>#nativeConnectionPanel,#app[data-acj-view="requests"]>#acjPlanningMonthPanel,#app[data-acj-view="requests"]>#liaisonPanel,#app[data-acj-view="requests"]>#payslipPanel,#app[data-acj-view="requests"]>#passwordAccessOpen{display:none!important}#requestsPanel,#requestsList{display:grid;gap:14px}.requestsIntro{padding:20px;background:#0f172a;color:white;border-radius:20px}.requestsIntro h2{margin:0;font-size:22px}.requestsIntro p{color:#cbd5e1;font-size:13px;line-height:1.5}.requestsToolbar{display:flex;align-items:end;gap:8px;flex-wrap:wrap}.requestsToolbar label{font-size:12px;display:grid;gap:6px}.requestsToolbar select,.requestsToolbar button{min-height:42px;padding:8px;border:1px solid #cbd5e1;border-radius:10px;background:white}.requestCard,.requestEmpty{padding:17px;background:white;border:1px solid #dbe3ee;border-radius:18px}.requestHeading{display:flex;justify-content:space-between;gap:10px;align-items:start}.requestHeading h3{font-size:18px;margin:0 0 10px}.requestCard p,.requestHint,#requestsStatus,.requestEmpty{font-size:13px;line-height:1.5;color:#475569}.requestNote{white-space:pre-wrap}.requestReceipt{color:#166534!important}.requestState{padding:5px 8px;border-radius:8px;background:#f1f5f9;color:#475569;font-size:11px;font-weight:700}.state-approved{background:#dcfce7;color:#166534}.state-rejected,.state-sync_error{background:#fee2e2;color:#991b1b}.state-processing{background:#fef3c7;color:#92400e}.requestActions{display:flex;gap:9px;flex-wrap:wrap;margin-top:8px}.requestPrimary,.requestSecondary{min-height:44px;border:0;border-radius:10px;padding:10px 13px;font-size:13px;font-weight:750}.requestPrimary{background:#0f766e;color:white}.requestSecondary{background:#e2e8f0;color:#334155}.requestPrimary:disabled{opacity:.5}.requestCard details{margin:12px 0;font-size:13px}.requestHistory{border-left:2px solid #dbe3ee;margin:10px 0;padding:4px 10px}.requestHistory p{margin:4px 0}.requestHistory small{color:#64748b}.requestSheet{width:min(540px,calc(100% - 24px));max-height:88vh;box-sizing:border-box;padding:20px;border:1px solid #cbd5e1;border-radius:20px;color:#0f172a}.requestSheet::backdrop{background:rgba(15,23,42,.55)}.requestSheet header{display:flex;justify-content:space-between;gap:14px;align-items:center}.requestSheet h2{font-size:20px;margin:0}.requestForm{display:grid;gap:14px;margin-top:16px}.requestForm label{display:grid;gap:7px;font-size:13px;font-weight:700}.requestForm input:not([type=checkbox]),.requestForm select,.requestForm textarea{width:100%;box-sizing:border-box;min-height:44px;border:1px solid #cbd5e1;border-radius:10px;padding:10px;background:white;font-size:16px}.requestForm input[type=checkbox]{width:22px;height:22px}.requestColumns{display:grid;grid-template-columns:1fr 1fr;gap:10px}.requestForm small{font-size:12px;color:#64748b}'; document.head.appendChild(style);
    if (location.hash === '#demandes') { let attempts = 0; const waiting = setInterval(() => { if (!$('app').hidden && credential()) { clearInterval(waiting); open(); } else if (++attempts > 120) clearInterval(waiting); }, 500); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();

