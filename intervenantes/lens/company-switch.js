(() => {
  const API = 'https://acj-ogust-proxy.vercel.app/api/intervenante-lens';
  const TOKEN_KEY = 'acj_lens_intervenantes_google_token';
  // This key is shared only by sessions deliberately joined by an admin switch.
  // Existing, unrelated logins in the other company remain independent.
  const GROUP_KEY = ['acj', 'intervenantes', 'company', 'switch'].join('_');
  const scriptRoot = new URL('./', document.currentScript.src);
  const appRoot = /\/lens\/$/.test(scriptRoot.pathname) ? new URL('../', scriptRoot) : scriptRoot;
  const tokenKey = company => [company === 'lens' ? 'acj_lens' : 'acj', 'intervenantes', 'google', 'token'].join('_');
  const token = () => sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
  let company = '', choices = [], generation = 0, panel, select, message;

  function clearJoinedSessions() {
    let group;
    try { group = JSON.parse(localStorage.getItem(GROUP_KEY) || '{}'); } catch { group = {}; }
    for (const id of ['acj', 'lens']) {
      if (typeof group?.[id] !== 'string') continue;
      const key = tokenKey(id);
      for (const storage of [sessionStorage, localStorage]) {
        if (storage.getItem(key) === group[id]) storage.removeItem(key);
      }
    }
    localStorage.removeItem(GROUP_KEY);
  }

  function reset() {
    generation++;
    choices = [];
    if (panel) panel.hidden = true;
    if (!token()) clearJoinedSessions();
  }

  async function changeCompany() {
    const target = select.value;
    if (target === company || !choices.some(item => item.id === target)) return;
    const attempt = ++generation, currentToken = token();
    select.disabled = true;
    message.textContent = 'Changement de société…';
    try {
      const response = await fetch(API + '?action=company_switch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${currentToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: target }),
        cache: 'no-store'
      });
      const session = await response.json().catch(() => ({}));
      if (attempt !== generation || token() !== currentToken) return;
      if (!response.ok || !session.ok || session.company !== target) throw Error('SWITCH_REFUSED');
      const key = tokenKey(target);
      if (session.requires_login === true) {
        sessionStorage.removeItem(key);
        localStorage.removeItem(key);
      } else {
        if (session.role !== 'admin' || typeof session.token !== 'string' || !session.token.startsWith('acjs1.')) throw Error('SWITCH_REFUSED');
        localStorage.setItem(GROUP_KEY, JSON.stringify({ [company]: currentToken, [target]: session.token }));
        sessionStorage.setItem(key, session.token);
        localStorage.setItem(key, session.token);
      }
      // Reload the destination shell so pending requests, modules and forms
      // cannot retain the previous company's operational data.
      location.assign(new URL(target === 'lens' ? 'lens/' : './', appRoot).href);
    } catch {
      if (attempt !== generation || token() !== currentToken) return;
      select.value = company;
      message.textContent = 'Changement impossible. Réessayez.';
    } finally {
      if (attempt === generation) select.disabled = false;
    }
  }

  function applyAccess(event) {
    reset();
    const access = event.detail || {};
    if (!token() || access.role !== 'admin' || !['acj', 'lens'].includes(access.company)) return;
    choices = (Array.isArray(access.companies) ? access.companies : [])
      .filter(item => item && ['acj', 'lens'].includes(item.id));
    if (choices.length < 2 || !choices.some(item => item.id === access.company)) return;
    company = access.company;
    select.replaceChildren(...choices.map(item => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.id === 'lens' ? 'ACJ Lens' : 'ACJ Services';
      return option;
    }));
    select.value = company;
    select.disabled = false;
    message.textContent = '';
    panel.hidden = false;
  }

  function init() {
    const pilot = document.querySelector('#app .pilot');
    if (!pilot) return;
    const style = document.createElement('style');
    style.textContent = '.acjCompanySwitch{margin:8px 0;padding:12px;background:#fff;border:1px solid #dbe3ee;border-radius:16px}.acjCompanySwitch label{display:block;color:#475569;font-size:12px;font-weight:800;margin-bottom:6px}.acjCompanySwitch select{width:100%;min-height:44px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:11px;background:#f8fafc;color:#0f172a;font:inherit;font-weight:800}.acjCompanySwitch select:focus-visible{outline:3px solid #99f6e4;outline-offset:2px}.acjCompanySwitch p{margin:6px 0 0;font-size:12px;color:#475569}.acjCompanySwitch p:empty{display:none}';
    document.head.appendChild(style);
    panel = document.createElement('section');
    panel.id = 'acjCompanySwitch';
    panel.className = 'acjCompanySwitch';
    panel.hidden = true;
    const label = document.createElement('label');
    label.htmlFor = 'acjCompanySelect';
    label.textContent = 'Société';
    select = document.createElement('select');
    select.id = 'acjCompanySelect';
    select.addEventListener('change', changeCompany);
    message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.setAttribute('aria-live', 'polite');
    panel.append(label, select, message);
    pilot.before(panel);
    document.addEventListener('acj:role-changed', applyAccess);
    document.addEventListener('acj:session-changed', reset);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
