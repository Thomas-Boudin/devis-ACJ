(() => {
  const GOOGLE_SRC = 'https://accounts.google.com/gsi/client';
  const CLIENT_ID = '93181159242-i64qf82vtrij5c4b7l5q18ctjj48l3so.apps.googleusercontent.com';
  const MAX_WAIT_MS = 4500;
  const SIGN_IN_WAIT_MS = 25000;
  const POPUP_WAIT_MS = 10 * 60 * 1000;
  let initialized = false;
  let rendered = false;
  let signInTimer;
  // Google signs in on the existing API origin. Only the ACJ application
  // session returns to the branded frontend; Google credentials stay there.
  const APP_ORIGIN = 'https://acj-intervenantes.vercel.app';
  const LOGIN_ORIGIN = 'https://acj-ogust-proxy.vercel.app';
  let pendingLogin;

  function cancelPopup(message = '') {
    if (!pendingLogin) return;
    clearInterval(pendingLogin.timer);
    pendingLogin.popup?.close();
    pendingLogin = null;
    if (message) status(message);
  }

  function renderAcjLogin() {
    const box = document.getElementById('googleButton');
    if (!box) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Continuer avec Google';
    button.style.cssText = 'min-height:44px;width:100%;border:1px solid #cbd5e1;border-radius:999px;background:white;color:#334155;font:inherit;cursor:pointer';
    button.onclick = () => {
      cancelPopup();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const state = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const generation = window.beginSessionLogin();
      const popup = window.open(LOGIN_ORIGIN + '/connexion-intervenantes-lens.html#state=' + state, '_blank', 'popup,width=480,height=700');
      if (!popup) return status('Autorisez la fenêtre de connexion, puis appuyez de nouveau sur Continuer avec Google.');
      const expires = Date.now() + POPUP_WAIT_MS;
      pendingLogin = { popup, state, generation, expires, timer: setInterval(() => {
        if (!window.sessionLoginCurrent(generation)) return cancelPopup();
        if (popup.closed) return cancelPopup('Connexion fermée. Appuyez de nouveau sur Continuer avec Google.');
        if (Date.now() >= expires) cancelPopup('La connexion a expiré. Appuyez de nouveau sur Continuer avec Google.');
      }, 500) };
      status('Terminez la connexion dans la fenêtre ACJ.');
    };
    box.replaceChildren(button);
    window.addEventListener('message', async event => {
      const attempt = pendingLogin;
      if (!attempt || event.origin !== LOGIN_ORIGIN || event.source !== attempt.popup || event.data?.state !== attempt.state || !window.sessionLoginCurrent(attempt.generation)) return;
      if (Date.now() >= attempt.expires) return cancelPopup('La connexion a expiré. Appuyez de nouveau sur Continuer avec Google.');
      if (event.data.type === 'acj-login-ready') {
        attempt.popup.postMessage({ type: 'acj-login-start', state: attempt.state }, LOGIN_ORIGIN);
        return;
      }
      if (event.data.type !== 'acj-login-result') return;
      const session = event.data.session;
      if (!session?.ok || typeof session.token !== 'string' || !session.token.startsWith('acjs1.')) {
        cancelPopup();
        window.rejectSession(new Error(event.data.error || 'SESSION_UNAVAILABLE'), attempt.generation);
        return;
      }
      cancelPopup();
      try { await window.completeSessionLogin(session, attempt.generation); }
      catch (error) { window.rejectSession(error, attempt.generation); }
    });
  }

  function ready() {
    return Boolean(window.google?.accounts?.id);
  }

  function status(text) {
    const el = document.getElementById('loginStatus');
    if (el) el.textContent = text || '';
  }

  function startSignIn() {
    clearTimeout(signInTimer);
    const passwordStatus = document.getElementById('passwordStatus');
    if (passwordStatus) passwordStatus.textContent = '';
    status('Connexion Google…');
    signInTimer = setTimeout(() => {
      const login = document.getElementById('login');
      const message = document.getElementById('loginStatus');
      if (login && !login.hidden && message?.textContent === 'Connexion Google…') {
        status('Terminez la connexion dans la fenêtre Google. Si elle a été fermée, appuyez de nouveau sur le bouton Google.');
      }
    }, SIGN_IN_WAIT_MS);
  }

  function renderGoogleButton() {
    if (rendered) return true;
    if (!ready()) return false;
    const box = document.getElementById('googleButton');
    if (!box || typeof window.googleLogin !== 'function') return false;
    try {
      if (!initialized) {
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (response) => {
            clearTimeout(signInTimer);
            return window.googleLogin(response);
          },
          auto_select: false,
          ux_mode: 'popup',
          use_fedcm_for_button: false
        });
        initialized = true;
      }
      box.innerHTML = '';
      google.accounts.id.renderButton(box, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 300,
        click_listener: startSignIn
      });
      rendered = true;
      status('');
      return true;
    } catch (error) {
      status(`Connexion Google indisponible (${String(error?.message || error)}).`);
      return false;
    }
  }

  function injectGoogleScript({ cacheBust = false } = {}) {
    if (ready()) {
      renderGoogleButton();
      return;
    }
    const existing = [...document.scripts].some((script) => script.dataset.acjGoogleRetry === '1');
    if (existing && !cacheBust) return;

    const script = document.createElement('script');
    script.async = true;
    script.defer = true;
    script.dataset.acjGoogleRetry = '1';
    script.src = cacheBust ? `${GOOGLE_SRC}?acj_retry=${Date.now()}` : GOOGLE_SRC;
    script.onload = () => {
      if (!renderGoogleButton()) status('Connexion Google chargée, initialisation en cours…');
    };
    script.onerror = () => {
      status('Connexion Google indisponible. Vérifiez la connexion puis rechargez la page.');
    };
    document.head.appendChild(script);
  }

  function boot() {
    if (location.origin === APP_ORIGIN) { renderAcjLogin(); return; }
    if (renderGoogleButton()) return;

    injectGoogleScript();

    setTimeout(() => {
      if (renderGoogleButton()) return;
      status('Connexion Google en cours…');
      injectGoogleScript({ cacheBust: true });
    }, MAX_WAIT_MS);

    setTimeout(() => {
      if (!renderGoogleButton()) {
        status('Google ne répond pas. Rechargez cette page pour réessayer.');
      }
    }, MAX_WAIT_MS + 5000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();


