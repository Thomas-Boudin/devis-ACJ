(() => {
  const API = 'https://acj-ogust-proxy.vercel.app/api/intervenante-lens';
  const KEY = 'acj_lens_intervenantes_google_token', $ = id => document.getElementById(id);
  const token = () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '';
  const ownRole = () => window.ACJ_INTERVENANTES_ROLE !== 'admin';
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const monthValid = value => /^(?:20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(value);
  const dateObject = date => new Date(date + 'T12:00:00Z');
  const dateLabel = date => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(dateObject(date));
  const monthLabel = month => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(dateObject(month + '-01'));
  const errors = { AUTH_REQUIRED: 'Reconnectez-vous pour consulter votre planning.', AUTH_INVALID: 'Votre session a expiré. Reconnectez-vous.', MONTH_INVALID: 'Choisissez un mois valide.', EMPLOYEE_ACCOUNT_NOT_LINKED: 'Votre compte doit être relié à votre fiche intervenante dans Ogust. Contactez l’agence.', EMPLOYEE_ACCOUNT_AMBIGUOUS: 'Plusieurs fiches utilisent votre adresse e-mail. Contactez l’agence.', PLANNING_INCOMPLETE: 'Le mois n’a pas pu être chargé entièrement. Actualisez le planning.' };
  let opened = false, sequence = 0, controller, data = null, month = today().slice(0, 7), selected = today();

  function node(tag, text, parent) {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    if (parent) parent.appendChild(element);
    return element;
  }
  function button(text, parent, click) {
    const element = node('button', text, parent); element.type = 'button'; element.onclick = click;
    return element;
  }
  function minutes(service) {
    if (!/^\d{2}:\d{2}$/.test(service.start_time || '') || !/^\d{2}:\d{2}$/.test(service.end_time || '')) return 0;
    const start = service.start_time.split(':').map(Number), end = service.end_time.split(':').map(Number);
    if (start[0] > 23 || end[0] > 23 || start[1] > 59 || end[1] > 59) return 0;
    return Math.max(0, end[0] * 60 + end[1] - start[0] * 60 - start[1]);
  }
  function duration(value) {
    const hours = Math.floor(value / 60), rest = value % 60;
    return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
  }
  const scheduled = services => services.filter(service => service.status !== 'N');
  const total = services => scheduled(services).reduce((sum, service) => sum + minutes(service), 0);
  const pageParts = () => [...document.querySelectorAll('#app > .pilot,#app > .datebar,#app > .dayStrip,#app > .summary,#app > #list')];
  function clear() {
    sequence++; controller?.abort(); controller = null; data = null;
    for (const id of ['selfMonthOwner', 'selfMonthSummary', 'selfMonthCalendar', 'selfMonthDay']) $(id)?.replaceChildren();
    if ($('selfMonthStatus')) $('selfMonthStatus').textContent = '';
    if ($('selfMonthRetry')) $('selfMonthRetry').hidden = true;
  }
  function close() {
    if (!opened) return;
    opened = false; clear(); $('selfMonthPanel').hidden = true;
    if ($('app').dataset.acjView === 'own-month') {
      delete $('app').dataset.acjView;
      pageParts().forEach(element => { element.hidden = false; });
      const heading = document.querySelector('.top h1'); if (heading) heading.textContent = 'Ma journée';
    }
    document.querySelectorAll('.bottomNav .navItem')[1]?.classList.remove('active');
  }
  function current(context) {
    return opened && context.sequence === sequence && context.token === token() && context.month === month
      && ownRole() && !$('app').hidden && $('app').dataset.acjView === 'own-month';
  }
  async function load() {
    if (!opened) return;
    clear(); controller = new AbortController();
    const context = { sequence, token: token(), month };
    $('selfMonthTitle').textContent = monthLabel(month); $('selfMonthInput').value = month;
    $('selfMonthPrev').disabled = month === '2000-01'; $('selfMonthNext').disabled = month === '2199-12';
    $('selfMonthStatus').textContent = 'Chargement de votre planning Ogust…';
    $('selfMonthCalendar').setAttribute('aria-busy', 'true');
    try {
      const url = new URL(API); url.searchParams.set('action', 'month'); url.searchParams.set('month', context.month);
      const response = await fetch(url, { method: 'GET', headers: { Authorization: 'Bearer ' + context.token }, cache: 'no-store', credentials: 'omit', signal: controller.signal });
      const result = await response.json().catch(() => ({}));
      if (!current(context)) return;
      if (!response.ok || result.ok !== true) throw Error(result.error || 'OGUST_UNAVAILABLE');
      if (result.scope !== 'self' || result.month !== month || !result.employee?.id_employee || !Array.isArray(result.services)) throw Error('OGUST_UNAVAILABLE');
      data = { ...result, services: result.services.filter(service => String(service.id_employee) === String(result.employee.id_employee)
        && service.date?.startsWith(month + '-') && (!service.type || service.type === 'I')) };
      $('selfMonthOwner').textContent = data.employee.label || '';
      if (!selected.startsWith(month + '-')) selected = today().startsWith(month + '-') ? today() : month + '-01';
      $('selfMonthStatus').textContent = data.services.length ? '' : 'Aucune prestation prévue ce mois-ci.';
      render();
    } catch (error) {
      if (current(context) && error.name !== 'AbortError') {
        $('selfMonthStatus').textContent = errors[error.message] || 'Votre planning est momentanément indisponible. Réessayez.';
        $('selfMonthRetry').hidden = false;
      }
    } finally { if (current(context)) $('selfMonthCalendar').setAttribute('aria-busy', 'false'); }
  }
  function render() {
    if (!data) return;
    const services = scheduled(data.services), summary = $('selfMonthSummary'); summary.replaceChildren();
    for (const [value, label] of [[services.length, 'prestations'], [duration(total(services)), 'heures prévues'], [new Set(services.map(service => service.date)).size, 'jours avec intervention']]) {
      const item = node('div', null, summary); node('strong', String(value), item); node('span', label, item);
    }
    const calendar = $('selfMonthCalendar'); calendar.replaceChildren(); calendar.setAttribute('aria-label', 'Planning de ' + monthLabel(month));
    const labels = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    for (const day of labels) node('span', day, calendar).className = 'selfMonthWeekday';
    const first = dateObject(month + '-01'), offset = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    for (let blank = 0; blank < offset; blank++) node('span', '', calendar).setAttribute('aria-hidden', 'true');
    for (let day = 1; day <= days; day++) {
      const date = month + '-' + String(day).padStart(2, '0');
      const rows = data.services.filter(service => service.date === date).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
      const count = scheduled(rows).length;
      const cell = button('', calendar, () => { selected = date; render(); }); cell.className = 'selfMonthCell'; cell.dataset.date = date;
      cell.classList.toggle('hasServices', count > 0); cell.classList.toggle('isToday', date === today());
      cell.setAttribute('aria-pressed', String(date === selected));
      const appointments = rows.map(service => `${service.start_time || '—'} à ${service.end_time || '—'}, ${service.customer?.name || 'Client'}${service.status === 'N' ? ', annulée' : ''}`);
      cell.setAttribute('aria-label', `${dateLabel(date)}, ${count} prestation${count > 1 ? 's' : ''}, ${duration(total(rows))}${appointments.length ? '. ' + appointments.join('. ') : ''}`);
      if (date === today()) cell.setAttribute('aria-current', 'date');
      node('strong', String(day), cell); node('span', count ? duration(total(rows)) : '—', cell);
      node('small', count ? `${count} prest.` : '', cell);
      for (const service of rows) {
        const appointment = node('span', null, cell); appointment.className = 'selfMonthCellSlot';
        if (service.status === 'N') appointment.classList.add('isCancelled');
        node('span', `${service.start_time || '—'} – ${service.end_time || '—'}`, appointment).className = 'selfMonthCellSlotTime';
        node('span', service.customer?.name || 'Client', appointment).className = 'selfMonthCellClient';
        if (service.status === 'N') node('span', 'Annulée', appointment).className = 'selfMonthCellCancelled';
      }
    }
    renderDay();
  }
  function renderDay() {
    const details = $('selfMonthDay'); details.replaceChildren();
    node('h3', dateLabel(selected), details);
    const rows = data.services.filter(service => service.date === selected).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    if (!rows.length) node('p', 'Aucune prestation prévue pour cette journée.', details).className = 'selfMonthEmpty';
    for (const service of rows) {
      const article = node('article', null, details); article.className = 'selfMonthService';
      if (service.status === 'N') article.classList.add('cancelled');
      const header = node('div', null, article); header.className = 'selfMonthServiceHead';
      node('strong', `${service.start_time || '—'} – ${service.end_time || '—'}`, header);
      node('span', service.status === 'N' ? 'Annulée' : service.status === 'R' ? 'Réalisée' : 'Prévue', header).className = 'selfMonthState';
      node('h4', service.customer?.name || 'Client', article);
      node('p', service.product?.label || 'Prestation', article);
      if (service.customer?.address) node('p', service.customer.address, article);
    }
    const openDay = button('Voir cette journée', details, () => {
      const date = selected;
      document.querySelectorAll('.bottomNav .navItem')[0]?.click();
      if (typeof window.setDate === 'function') window.setDate(date);
    }); openDay.className = 'selfMonthOpenDay';
  }
  function move(amount) {
    const date = dateObject(month + '-01'); date.setUTCMonth(date.getUTCMonth() + amount);
    const next = date.toISOString().slice(0, 7); if (!monthValid(next)) return;
    month = next; load();
  }
  function open() {
    if (!ownRole() || !token() || $('app')?.hidden) return;
    document.dispatchEvent(new CustomEvent('acj:view-changed', { detail: { view: 'own-month' } }));
    opened = true; $('app').dataset.acjView = 'own-month'; $('selfMonthPanel').hidden = false;
    pageParts().forEach(element => { element.hidden = true; });
    for (const id of ['liaisonPanel', 'acjPlanningMonthPanel']) if ($(id)) $(id).hidden = true;
    const heading = document.querySelector('.top h1'); if (heading) heading.textContent = 'Mon planning';
    document.querySelectorAll('.bottomNav .navItem').forEach((element, index) => element.classList.toggle('active', index === 1));
    load();
  }
  function boot() {
    const app = $('app'), nav = document.querySelector('.bottomNav'); if (!app || !nav) return;
    const panel = node('section'); panel.id = 'selfMonthPanel'; panel.hidden = true;
    panel.innerHTML = '<header class="selfMonthHeader"><h2 id="selfMonthTitle"></h2><p id="selfMonthOwner"></p></header><div class="selfMonthControls"><button id="selfMonthPrev" type="button" aria-label="Mois précédent">‹</button><button id="selfMonthNow" type="button">Ce mois</button><button id="selfMonthNext" type="button" aria-label="Mois suivant">›</button></div><div class="selfMonthTools"><label for="selfMonthInput">Mois <input id="selfMonthInput" type="month" min="2000-01" max="2199-12"></label><button id="selfMonthReload" type="button">Actualiser</button></div><div id="selfMonthSummary"></div><p id="selfMonthStatus" role="status" aria-live="polite"></p><button id="selfMonthRetry" type="button" hidden>Réessayer</button><p class="selfMonthCalendarHint">Faites glisser le calendrier horizontalement pour voir les autres jours.</p><div id="selfMonthCalendarViewport" role="region" aria-label="Calendrier mensuel défilant" tabindex="0"><div id="selfMonthCalendar" role="group"></div></div><section id="selfMonthDay" aria-live="polite"></section>';
    app.insertBefore(panel, nav);
    $('selfMonthPrev').onclick = () => move(-1); $('selfMonthNext').onclick = () => move(1);
    $('selfMonthNow').onclick = () => { month = today().slice(0, 7); selected = today(); load(); };
    $('selfMonthInput').onchange = () => { const value = $('selfMonthInput').value; if (monthValid(value)) { month = value; load(); } };
    $('selfMonthReload').onclick = load; $('selfMonthRetry').onclick = load;
    document.addEventListener('acj:own-planning-open', open);
    document.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest('.bottomNav .navItem');
      if (item && item !== nav.querySelectorAll('.navItem')[1]) close();
    }, true);
    document.addEventListener('acj:view-changed', event => { if (event.detail?.view !== 'own-month') close(); });
    document.addEventListener('acj:session-changed', () => { close(); month = today().slice(0, 7); selected = today(); });
    document.addEventListener('acj:role-changed', () => { if (!ownRole()) close(); });
    $('logout')?.addEventListener('click', close, true);
    window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) close(); });
    const style = node('style'); style.textContent = `
      html[data-acj-lens-intervenantes-role="intervenante"] .bottomNav{grid-template-columns:repeat(5,minmax(0,1fr))}
      html[data-acj-lens-intervenantes-role="intervenante"] .bottomNav .navItem{min-width:0;padding:0 2px;font-size:10px}
      #selfMonthPanel{display:grid;gap:12px;margin-top:12px;min-width:0}.selfMonthHeader h2{margin:0;text-transform:capitalize;font-size:24px}.selfMonthHeader p{margin:5px 0 0;color:#64748b;font-size:13px}.selfMonthControls{display:grid;grid-template-columns:48px 1fr 48px;gap:8px}.selfMonthControls button,.selfMonthTools button,#selfMonthRetry{min-height:44px;border:1px solid #dbe3ee;background:white;border-radius:12px;color:#0f172a;font-weight:800}.selfMonthControls button:first-child,.selfMonthControls button:last-child{font-size:26px}.selfMonthControls button:disabled{opacity:.4}.selfMonthTools{display:flex;justify-content:space-between;align-items:end;gap:10px}.selfMonthTools label{display:grid;gap:5px;font-size:12px;font-weight:700}.selfMonthTools input{min-height:44px;max-width:100%;padding:8px;border:1px solid #dbe3ee;border-radius:12px;background:white;font:inherit;font-size:16px;color:#0f172a}.selfMonthTools button{padding:8px 12px}#selfMonthSummary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}#selfMonthSummary>div{display:grid;gap:5px;padding:13px 8px;background:white;border:1px solid #dbe3ee;border-radius:14px;text-align:center}#selfMonthSummary strong{font-size:19px}#selfMonthSummary span{font-size:10px;color:#64748b}#selfMonthStatus{margin:0;font-size:13px;line-height:1.5;color:#475569}.selfMonthCalendarHint{margin:0;color:#64748b;font-size:12px;line-height:1.5}#selfMonthCalendarViewport{overflow-x:auto;min-width:0;max-width:100%;padding:2px;overscroll-behavior-x:contain;scrollbar-width:thin}#selfMonthCalendarViewport:focus-visible{outline:2px solid #0f766e;outline-offset:2px}#selfMonthCalendar{display:grid;grid-template-columns:repeat(7,minmax(96px,1fr));gap:4px;min-width:700px}.selfMonthWeekday{padding:6px 0;text-align:center;font-size:11px;color:#64748b;font-weight:800}.selfMonthCell{display:grid;align-content:start;gap:5px;min-width:0;min-height:132px;padding:8px 6px;border:1px solid #dbe3ee;background:white;border-radius:10px;color:#64748b;text-align:left;touch-action:manipulation}.selfMonthCell strong{font-size:15px}.selfMonthCell>span{font-size:10px;white-space:nowrap}.selfMonthCell .selfMonthCellSlot{display:block;min-width:0;margin-top:3px;padding:5px;border-left:3px solid #0f766e;border-radius:6px;background:rgba(255,255,255,.9);white-space:normal;color:#0f172a}.selfMonthCell .selfMonthCellSlotTime{display:block;font-size:10px;line-height:1.4;font-weight:800;white-space:normal}.selfMonthCell .selfMonthCellClient{display:block;margin-top:2px;font-size:11px;line-height:1.4;font-weight:750;white-space:normal;overflow-wrap:anywhere}.selfMonthCell .selfMonthCellSlot.isCancelled{border-left-color:#94a3b8;color:#64748b}.selfMonthCell .isCancelled .selfMonthCellClient{text-decoration:line-through}.selfMonthCell .selfMonthCellCancelled{display:block;margin-top:2px;font-size:10px;white-space:normal}.selfMonthCell small{font-size:8px;min-height:10px}.selfMonthCell.hasServices{background:#ecfdf5;border-color:#99d9c8;color:#14532d}.selfMonthCell.isToday strong{text-decoration:underline;text-underline-offset:4px}.selfMonthCell[aria-pressed="true"]{border:2px solid #0f766e;padding-top:7px;box-shadow:0 0 0 1px #0f766e}.selfMonthCell:focus-visible{outline:3px solid #0c819b;outline-offset:2px}#selfMonthDay{display:grid;gap:10px}#selfMonthDay h3{font-size:17px;margin:8px 0 0;text-transform:capitalize}.selfMonthEmpty{font-size:13px;color:#64748b}.selfMonthService{padding:14px;border:1px solid #dbe3ee;border-radius:16px;background:white}.selfMonthServiceHead{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}.selfMonthState{font-size:10px;color:#475569;background:#f1f5f9;border-radius:8px;padding:5px 7px}.selfMonthService h4{font-size:17px;margin:9px 0 5px;overflow-wrap:anywhere}.selfMonthService p{font-size:12px;line-height:1.5;color:#64748b;margin:4px 0;overflow-wrap:anywhere}.selfMonthService.cancelled{opacity:.65}.selfMonthService.cancelled h4{text-decoration:line-through}.selfMonthOpenDay{min-height:46px;border:0;border-radius:12px;background:#0f766e;color:white;font-weight:800;padding:10px}
      @media(min-width:760px){.selfMonthCalendarHint{display:none}}
      @media(max-width:360px){.selfMonthCell span{font-size:9px}.selfMonthTools input{max-width:180px}#selfMonthSummary strong{font-size:17px}}
    `; document.head.appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
