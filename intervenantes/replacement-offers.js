(() => {
  const panel = document.getElementById('replacementOffers');
  const list = document.getElementById('replacementOffersList');
  const message = document.getElementById('replacementOffersMessage');
  const labels = {
    taking: 'Attribution en cours',
    review: 'Affectation en cours de vérification par l’agence',
    booked: 'Confirmé dans le planning',
  };
  let busy = false;
  let isAdmin = false;
  let generation = 0;

  async function request(action, session, offerId) {
    const url = new URL(API);
    url.searchParams.set('action', action);
    const headers = { Authorization: `Bearer ${session}` };
    const options = { headers, cache: 'no-store', signal: AbortSignal.timeout(90000) };
    if (offerId) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify({ id: offerId });
    }
    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Les remplacements sont indisponibles.');
    return result;
  }

  function record(offer) {
    const item = document.createElement('li');
    const day = offer.startsAt.slice(0, 10);
    const dateLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(day + 'T12:00:00'));
    const start = offer.startsAt.slice(11, 16), end = offer.endsAt.slice(11, 16);
    const duration = Math.round((Date.parse(offer.endsAt + 'Z') - Date.parse(offer.startsAt + 'Z')) / 60000);
    const details = document.createElement('p');
    details.textContent = [offer.customer, offer.sector, offer.service, `${dateLabel}, ${start}–${end} (${dur(duration)})`].filter(Boolean).join(' · ');
    item.append(details);
    if (isAdmin) {
      const status = document.createElement('small');
      const label = { open: 'À pourvoir', taking: 'Attribution en cours', review: 'À vérifier dans Ogust', booked: 'Attribué' }[offer.status];
      status.textContent = [label, offer.assignee].filter(Boolean).join(' · ');
      item.append(status);
    } else if (offer.status === 'open' || offer.status === 'booked') {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = offer.status === 'open' ? 'Prendre le remplacement' : 'Voir dans mon planning';
      button.onclick = offer.status === 'open' ? () => claim(offer) : () => setDate(day);
      item.append(button);
    } else {
      const status = document.createElement('small');
      status.textContent = labels[offer.status] || '';
      item.append(status);
    }
    return item;
  }

  async function refresh() {
    const session = token();
    const version = ++generation;
    if (!session || !panel.open || panel.hidden) return;
    list.setAttribute('aria-busy', 'true');
    try {
      const { offers } = await request('replacement_offers', session);
      if (version !== generation || session !== token()) return;
      const order = { open: 0, taking: 1, review: 1, booked: 2 };
      if (isAdmin) offers.sort((a, b) => order[a.status] - order[b.status]
        || (a.status === 'booked' && b.status === 'booked'
          ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)));
      list.replaceChildren(...offers.map(record));
      if (!offers.length && !message.textContent) message.textContent = isAdmin ? 'Aucun remplacement à afficher.' : 'Aucun remplacement disponible.';
    } catch (error) {
      if (version === generation && session === token()) {
        list.replaceChildren();
        message.textContent = error.message;
      }
    } finally {
      if (version === generation) list.removeAttribute('aria-busy');
    }
  }

  async function claim(offer) {
    if (busy || isAdmin) return;
    const session = token();
    if (!session) return;
    busy = true;
    const buttons = [...list.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    message.textContent = 'Vérification et attribution en cours…';
    try {
      const result = await request('replacement_claim', session, offer.id);
      if (session !== token()) return;
      message.textContent = labels[result.offer.status] || '';
      if (result.offer.status === 'booked') setDate(offer.startsAt.slice(0, 10));
    } catch (error) {
      if (session === token()) message.textContent = error.message;
    } finally {
      if (session === token()) await refresh();
      buttons.forEach(button => { button.disabled = false; });
      busy = false;
    }
  }

  panel.addEventListener('toggle', () => {
    if (!panel.open) return;
    message.textContent = '';
    void refresh();
  });
  document.getElementById('replacementOffersRefresh').onclick = () => {
    if (busy) return;
    message.textContent = '';
    void refresh();
  };
  document.addEventListener('acj:session-changed', () => {
    generation += 1;
    isAdmin = false;
    panel.hidden = true;
    panel.open = false;
    list.replaceChildren();
    message.textContent = '';
  });
  document.addEventListener('acj:role-changed', event => {
    isAdmin = event.detail.role === 'admin';
    panel.querySelector('summary').textContent = isAdmin ? 'Suivi des remplacements' : 'Remplacements à pourvoir';
    panel.hidden = !['admin', 'intervenante'].includes(event.detail.role) || !token();
    if (!panel.hidden && panel.open) void refresh();
  });
})();
