import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const deps = path.resolve('tests', process.env.ACJ_DOM_TEST_DEPS || '../../dom-test/node_modules');
const require = createRequire(path.join(deps, 'acj-month-test.cjs'));
const { JSDOM, VirtualConsole } = require(path.join(deps, 'jsdom/lib/api.js'));
const pause = () => new Promise(resolve => setTimeout(resolve, 20));
function monthData(month, admin = false) {
  const service = (id, day, start, end, extra = {}) => ({ id_service: id, id_employee: '11', date: month + '-' + day, start_time: start, end_time: end, type: 'I', status: 'A', customer: { name: 'Cliente <b>fixture</b>', address: 'Adresse fixture' }, product: { label: 'Ménage' }, ...extra });
  return { ok: true, scope: admin ? 'admin' : 'self', month, employee: { id_employee: '11', label: 'Salariée fixture' }, employees: [{ id_employee: '11', label: 'Salariée fixture' }], services: [
    service('s1', '02', '09:00', '11:30'), service('s2', '02', '14:00', '15:00', { status: 'R' }), service('s3', '03', '08:00', '09:00'),
    service('s4', '03', '10:00', '13:00', { status: 'N' }), service('foreign', '02', '10:00', '20:00', { id_employee: '22', customer: { name: 'Other employee secret' } })
  ] };
}
async function fixture(role = 'intervenante') {
  const errors = [], virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM('<!doctype html><head></head><body><main id="app"><header class="top"><h1>Ma journée</h1><button id="logout">Quitter</button></header><div class="pilot"><span class="pilotBadge"></span><select id="employee"><option value="11">Salariée fixture</option></select></div><div class="datebar"><input id="datePicker" type="date" value="2026-11-30"></div><div class="dayStrip"></div><div class="summary"></div><section id="list">Journée fixture</section><section id="liaisonPanel" hidden></section><nav class="bottomNav"><button class="navItem">Aujourd’hui</button><button class="navItem">Planning</button><button class="navItem">Liaison</button><button class="navItem">Paie</button><button class="navItem" id="requestsNav">Demandes</button></nav></main></body>', { url: 'https://acj-intervenantes.vercel.app/', runScripts: 'dangerously', virtualConsole });
  const w = dom.window, calls = [], pending = [], dates = []; let delayed = false, error = false;
  await pause(); w.AbortController = AbortController; w.setDate = date => dates.push(date);
  const observers = [], OriginalObserver = w.MutationObserver;
  w.MutationObserver = class extends OriginalObserver { constructor(callback) { super(callback); observers.push(this); } };
  if (role === 'signed-out') w.document.getElementById('app').hidden = true;
  else w.sessionStorage.setItem('acj_intervenantes_google_token', 'session-fixture');
  w.fetch = async (url, options = {}) => {
    const query = new URL(url).searchParams, action = query.get('action'); calls.push({ action, query, options });
    assert.equal(options.method || 'GET', 'GET', 'Monthly consultation must never write');
    let data = { ok: true };
    if (action === 'role') data.role = role;
    if (action === 'month') {
      assert.equal(query.has('employee_id'), false); assert.equal(options.cache, 'no-store');
      if (role !== 'admin') assert.equal(options.credentials, 'omit');
      if (delayed) return new Promise(resolve => pending.push({ month: query.get('month'), resolve: () => resolve(new Response(JSON.stringify(monthData(query.get('month'), role === 'admin')))) }));
      if (error) return new Response(JSON.stringify({ ok: false, error: 'PLANNING_INCOMPLETE' }), { status: 503 });
      data = monthData(query.get('month'), role === 'admin');
    }
    if (action === 'payslip_access') data.can_view_others = false;
    if (action === 'payslip_list') { data.documents = []; data.employee = { label: 'Salariée fixture' }; }
    if (action === 'requests_info') { data.can_manage = false; data.can_create = true; }
    if (action === 'requests_list') data.requests = [];
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
  };
  for (const file of ['role-guard.js', 'planning-month.js', 'payslips.js', 'requests.js', 'planning-self-month.js']) w.eval(fs.readFileSync('intervenantes/' + file, 'utf8'));
  await pause();
  const nav = [...w.document.querySelectorAll('.navItem')];
  nav[2].addEventListener('click', () => { w.document.getElementById('liaisonPanel').hidden = false; });
  return { dom, w, calls, pending, dates, nav, delay: () => { delayed = true; }, fail: value => { error = value; }, open: async () => { nav[1].click(); await pause(); }, month: async value => { const input = w.document.getElementById('selfMonthInput'); input.value = value; input.dispatchEvent(new w.Event('change')); await pause(); }, close: () => { observers.forEach(observer => observer.disconnect()); w.close(); assert.deepEqual(errors, [], 'Production modules run without browser errors'); } };
}
{
  const f = await fixture(); try {
    assert.equal(f.calls.filter(call => call.action === 'month').length, 0, 'The month is loaded only when opened');
    await f.open(); const doc = f.w.document;
    assert.equal(doc.getElementById('app').dataset.acjView, 'own-month'); assert.equal(doc.getElementById('acjPlanningMonthPanel').hidden, true);
    assert.equal(doc.getElementById('selfMonthPanel').hidden, false); assert.equal(doc.querySelector('.datebar').hidden, true, 'Day swipes are suspended while the month is open');
    assert.equal(doc.querySelector('.navItem:nth-child(2)').classList.contains('active'), true);
    await f.month('2028-02');
    assert.equal(doc.querySelectorAll('.selfMonthCell').length, 29, 'Leap February has 29 days');
    assert.equal(doc.querySelector('#selfMonthCalendar [aria-hidden="true"]').previousElementSibling.textContent, 'Dim', 'Weeks start on Monday');
    assert.equal(doc.getElementById('selfMonthSummary').textContent, '3prestations4 h 30heures prévues2jours avec intervention', 'Cancelled and foreign services do not inflate monthly totals');
    const februarySecond = doc.querySelector('[data-date="2028-02-02"]');
    assert.deepEqual([...februarySecond.querySelectorAll('.selfMonthCellClient')].map(element => element.textContent), ['Cliente <b>fixture</b>', 'Cliente <b>fixture</b>'], 'The month shows every client before opening a day');
    assert.deepEqual([...februarySecond.querySelectorAll('.selfMonthCellSlotTime')].map(element => element.textContent), ['09:00 – 11:30', '14:00 – 15:00']);
    assert.match(februarySecond.getAttribute('aria-label'), /Cliente <b>fixture<\/b>/);
    assert.equal(doc.querySelector('#selfMonthCalendar b'), null, 'Month cell names are text, not markup');
    assert.match(doc.querySelector('[data-date="2028-02-03"] .selfMonthCellSlot.isCancelled').textContent, /Annulée/);
    assert.equal(doc.querySelector('[data-date="2028-02-01"] .selfMonthCellClient'), null);
    doc.getElementById('selfMonthCalendarViewport').scrollLeft = 120;
    doc.querySelector('[data-date="2028-02-02"]').click();
    assert.equal(doc.getElementById('selfMonthCalendarViewport').scrollLeft, 120, 'Selecting a day preserves the monthly scroll position');
    assert.equal(doc.querySelector('[data-date="2028-02-02"]').getAttribute('aria-pressed'), 'true');
    assert.match(doc.getElementById('selfMonthDay').textContent, /09:00 – 11:30/); assert.match(doc.getElementById('selfMonthDay').textContent, /Cliente <b>fixture<\/b>/);
    assert.equal(doc.querySelector('#selfMonthDay b'), null, 'Client names stay text, not HTML');
    assert.equal(doc.getElementById('selfMonthPanel').textContent.includes('Other employee secret'), false);
    doc.querySelector('[data-date="2028-02-03"]').click(); assert.match(doc.getElementById('selfMonthDay').textContent, /Annulée/);
    doc.querySelector('.selfMonthOpenDay').click(); assert.deepEqual(f.dates, ['2028-02-03']);
    assert.equal(doc.getElementById('selfMonthPanel').hidden, true); assert.equal(doc.querySelector('.datebar').hidden, false);
    await f.open(); f.nav[3].click(); await pause();
    assert.equal(doc.getElementById('selfMonthPanel').hidden, true); assert.equal(doc.getElementById('app').dataset.acjView, 'payslips');
    await f.open(); assert.equal(doc.getElementById('payslipPanel').hidden, true); assert.equal(doc.querySelector('.top h1').textContent, 'Mon planning');
    f.nav[4].click(); await pause(); assert.equal(doc.getElementById('selfMonthPanel').hidden, true); assert.equal(doc.getElementById('app').dataset.acjView, 'requests');
    await f.open(); assert.equal(doc.getElementById('requestsPanel').hidden, true); assert.equal(doc.querySelector('.top h1').textContent, 'Mon planning');
    f.nav[2].click(); assert.equal(doc.getElementById('selfMonthPanel').hidden, true); assert.equal(doc.getElementById('liaisonPanel').hidden, false);
    await f.open(); assert.equal(doc.getElementById('liaisonPanel').hidden, true);
    assert.equal(f.w.localStorage.getItem('acj_intervenantes_liaison_planning_v1'), null, 'The month does not persist private planning in browser storage');
    await f.month('2026-12'); doc.getElementById('selfMonthNext').click(); await pause(); assert.equal(doc.getElementById('selfMonthInput').value, '2027-01');
    doc.getElementById('selfMonthPrev').click(); await pause(); assert.equal(doc.getElementById('selfMonthInput').value, '2026-12');
    await f.month('2027-02'); assert.equal(doc.querySelectorAll('.selfMonthCell').length, 28);
    await f.month('2026-10'); assert.equal(doc.querySelectorAll('.selfMonthCell').length, 31, 'DST month retains all dates');
  } finally { f.close(); }
}
{
  const f = await fixture(); try {
    await f.open(); f.fail(true); f.w.document.getElementById('selfMonthNext').click(); await pause();
    assert.equal(f.w.document.querySelectorAll('.selfMonthCell').length, 0, 'A failed new month never leaves old totals visible');
    assert.match(f.w.document.getElementById('selfMonthStatus').textContent, /entièrement/);
    assert.equal(f.w.document.getElementById('selfMonthRetry').hidden, false);
    f.fail(false); f.w.document.getElementById('selfMonthRetry').click(); await pause(); assert.ok(f.w.document.querySelector('.selfMonthCell'));
    f.delay(); f.w.document.getElementById('selfMonthNext').click(); f.w.document.getElementById('selfMonthNext').click();
    assert.equal(f.pending.length, 2); f.pending[1].resolve(); await pause(); const latest = f.w.document.getElementById('selfMonthTitle').textContent;
    f.pending[0].resolve(); await pause(); assert.equal(f.w.document.getElementById('selfMonthTitle').textContent, latest, 'Late responses cannot replace the latest month');
    f.w.document.getElementById('selfMonthNext').click(); f.w.sessionStorage.removeItem('acj_intervenantes_google_token'); f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));
    f.pending[2].resolve(); await pause();
    assert.equal(f.w.document.getElementById('selfMonthPanel').hidden, true); assert.equal(f.w.document.getElementById('selfMonthOwner').textContent, '');
    assert.equal(f.w.document.getElementById('selfMonthCalendar').textContent, ''); assert.equal(f.w.document.getElementById('selfMonthDay').textContent, '', 'Session changes discard pending private responses');
  } finally { f.close(); }
}
for (const role of ['signed-out', 'admin']) {
  const f = await fixture(role); try {
    await f.open(); assert.equal(f.w.document.getElementById('selfMonthPanel').hidden, true);
    if (role === 'signed-out') assert.equal(f.calls.length, 0);
    else {
      const doc = f.w.document, panel = doc.getElementById('acjPlanningMonthPanel');
      assert.equal(panel.hidden, false); assert.ok(f.calls.some(call => call.action === 'month'));
      assert.ok(panel.querySelectorAll('.acjDayClient').length >= 4, 'The administrator month also shows clients before opening a day');
      assert.equal(panel.querySelector('.acjDayClient').textContent, 'Cliente <b>fixture</b>');
      assert.equal(panel.querySelector('.acjDayAppointment b'), null, 'Administrator client names are escaped');
      assert.equal(panel.querySelector('.acjDayTime').textContent, '09:00 – 11:30');
      assert.ok(panel.querySelector('.acjDayAppointment.cancelled .acjDayCancelled'));
      assert.equal(panel.querySelector('.acjPlanningScroll').getAttribute('tabindex'), '0');
      assert.equal(panel.textContent.includes('Other employee secret'), false);
    }
  } finally { f.close(); }
}
console.log('Intervenantes month UI: OK (personal read-only calendar, totals, cancellations, client names, daily pointage navigation, all tabs, leap/DST/year boundaries, retry, stale responses, logout privacy, existing admin planning)');
