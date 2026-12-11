import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const deps = process.env.ACJ_DOM_TEST_DEPS || path.resolve('../dom-test/node_modules');
const require = createRequire(path.join(deps, 'camera-test.cjs'));
const { JSDOM, VirtualConsole } = require('jsdom');
const { IDBFactory } = require('fake-indexeddb');
const photo = 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, 224, ...Array(32).fill(0), 255, 217]).toString('base64');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, label) {
  for (let i = 0; i < 120; i++) { if (await predicate()) return; await pause(15); }
  throw Error('Timeout: ' + label);
}

for (const company of ['acj', 'lens']) {
  const appPath = company === 'lens' ? 'intervenantes/lens/' : 'intervenantes/';
  const prefix = company === 'lens' ? 'acj_lens_intervenantes_' : 'acj_intervenantes_';
  const tokenKey = prefix + 'google_token';
  const otherKey = company === 'lens' ? 'acj_intervenantes_google_token' : 'acj_lens_intervenantes_google_token';
  const sessionToken = email => 'acjs1.' + Buffer.from(JSON.stringify({ email, company })).toString('base64url') + '.fixture';
  const savedToken = sessionToken('employee@fixture.test');
  const idb = new IDBFactory(), clocks = [], calls = [];
  const network = { mode: 'network', bitmapClosed: 0, cameraOpened: 0 };
  let clock = Date.parse('2026-12-11T08:00:00Z');
  const initialStorage = { [tokenKey]: savedToken, [otherKey]: 'independent-company-session' };
  const date = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date(clock));
  const service = () => ({ id_service: '101', id_employee: '11', status: 'A', start_time: '08:00', end_time: '18:00', start_date: date().replaceAll('-', '') + '0800', end_date: date().replaceAll('-', '') + '1800', customer: { name: 'Client fictif' }, product: { label: 'Ménage' } });
  function remoteState() {
    const start = clocks.find(x => x.type === 'start'), stop = clocks.find(x => x.type === 'stop');
    return start ? { service_id: '101', employee_id: '11', scheduled_date: date(), status: stop ? 'completed' : 'active', started_at: start.occurred_at, ended_at: stop?.occurred_at, start_event_id: start.event_id, stop_event_id: stop?.event_id, start_photo: true, end_photo: !!stop, telegestion: { status: stop ? 'confirmed' : 'waiting_for_stop', confirmed: !!stop } } : null;
  }
  function boot(storage = initialStorage) {
    const errors = [], vc = new VirtualConsole();
    vc.on('jsdomError', e => errors.push(e.message));
    const html = fs.readFileSync(new URL(appPath + 'index.html', root), 'utf8').replace(/<script[^>]+src=[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, {
      url: 'https://acj-intervenantes.vercel.app/' + (company === 'lens' ? 'lens/' : ''), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        Object.assign(w, { Response, Request, Headers, AbortController, AbortSignal, structuredClone, indexedDB: idb });
        w.Date = class extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return clock; } };
        w.meaningfulOgustNote = value => String(value || '');
        for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
        w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
        w.HTMLInputElement.prototype.click = function () { if (this.type === 'file') network.cameraOpened++; };
        w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
        w.HTMLCanvasElement.prototype.toDataURL = () => photo;
        w.createImageBitmap = async (file, options) => {
          assert.ok(options.resizeWidth <= 1400, 'Camera images are decoded at reduced resolution');
          return { width: 1400, height: 1050, close() { network.bitmapClosed++; } };
        };
        w.URL.createObjectURL = () => 'blob:fixture'; w.URL.revokeObjectURL = () => {};
        w.Image = class { width = 4000; height = 3000; set src(value) { if (value) setTimeout(() => this.onload(), 0); } };
        w.fetch = async (input, init = {}) => {
          const url = new URL(String(input)), action = url.searchParams.get('action'); calls.push(action);
          assert.equal(url.pathname, company === 'lens' ? '/api/intervenante-lens' : '/api/intervenante-pilot');
          if (action === 'config' && network.mode === 'network') throw new TypeError('Failed to fetch');
          if (action === 'config' && network.mode === '503') return new Response(JSON.stringify({ ok: false, error: 'OGUST_UNAVAILABLE' }), { status: 503 });
          if (action === 'config' && network.mode === '401') return new Response(JSON.stringify({ ok: false, error: 'AUTH_INVALID' }), { status: 401 });
          let data = { ok: true };
          if (action === 'config') data = { ok: true, self_employee_id: '11', employees: [{ id_employee: '11', label: 'Intervenante fictive' }] };
          if (action === 'planning') data.services = [service()];
          if (action === 'pointage_day') data = { ok: true, pointages: remoteState() ? [remoteState()] : [], absences: [], active: null };
          if (action === 'pointage') { clocks.push(JSON.parse(init.body)); data.state = remoteState(); }
          return new Response(JSON.stringify(data));
        };
      }
    });
    dom.window.eval(fs.readFileSync(new URL(appPath + 'pointage-local.js', root), 'utf8'));
    const w = dom.window, doc = w.document;
    return { dom, w, doc, errors, storage: () => Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => { const key = w.localStorage.key(i); return [key, w.localStorage.getItem(key)]; })) };
  }
  async function records(store) {
    const db = await new Promise((resolve, reject) => { const req = idb.open(store === 'drafts' ? prefix + 'capture_v1' : prefix + 'pointage_v2'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    if (!db.objectStoreNames.contains(store)) { db.close(); return []; }
    return new Promise((resolve, reject) => { const req = db.transaction(store).objectStore(store).getAll(); req.onsuccess = () => { db.close(); resolve(req.result); }; req.onerror = () => { db.close(); reject(req.error); }; });
  }
  async function ready(f) { await until(() => !f.doc.getElementById('app').hidden && (f.doc.querySelector('.pointage')?.disabled === false || f.doc.querySelector('dialog .photoButton')), 'Authenticated planning restored'); }
  async function close(f) {
    // Let pending fake-indexeddb transactions and response bodies finish. A real
    // renderer termination discards those callbacks; jsdom retains their realm.
    await pause(80); f.dom.window.close();
  }
  async function selectPhoto(f) {
    const input = f.doc.querySelector('dialog input[type=file]');
    Object.defineProperty(input, 'files', { configurable: true, value: [new f.w.File(['fixture'], 'camera.jpg', { type: 'image/jpeg' })] });
    input.dispatchEvent(new f.w.Event('change'));
    await until(() => f.doc.querySelector('dialog .confirm')?.disabled === false, 'Photo compressed and saved before confirmation');
  }

  let f = boot();
  await until(() => calls.includes('config'), 'Saved session restoration attempted'); await pause(40);
  assert.equal(f.w.localStorage.getItem(tokenKey), savedToken, 'A network error while returning from the camera must not erase the session');
  assert.equal(f.doc.getElementById('login').hidden, true, 'Temporary recovery does not display credential entry');
  assert.equal(f.doc.getElementById('app').hidden, true, 'An unchecked session cannot expose the planning');
  network.mode = 'ok'; f.w.dispatchEvent(new f.w.Event('online')); await ready(f);
  assert.deepEqual(f.errors, []); await close(f);

  for (const mode of ['503', '401']) {
    network.mode = mode; f = boot(); await pause(70);
    assert.equal(f.w.localStorage.getItem(tokenKey), mode === '401' ? null : savedToken, 'Only an authentication refusal clears the saved session');
    assert.equal(f.w.localStorage.getItem(otherKey), 'independent-company-session');
    if (mode === '401') assert.equal(f.doc.getElementById('login').hidden, false);
    assert.deepEqual(f.errors, []); await close(f);
  }

  network.mode = 'network'; f = boot(); await pause(50);
  f.doc.getElementById('sessionRecoveryLogout').click();
  const callsBeforeLogout = calls.length;
  network.mode = 'ok'; f.w.dispatchEvent(new f.w.Event('online')); f.w.dispatchEvent(new f.w.Event('pageshow')); await pause(50);
  assert.equal(f.w.localStorage.getItem(tokenKey), null); assert.equal(f.w.sessionStorage.getItem(tokenKey), null);
  assert.equal(calls.length, callsBeforeLogout, 'Explicit logout cancels every automatic session retry');
  assert.equal(f.doc.getElementById('login').hidden, false);
  assert.equal(f.w.localStorage.getItem(otherKey), 'independent-company-session');
  assert.deepEqual(f.errors, []); await close(f);

  network.mode = 'ok';
  for (const phase of ['start', 'stop']) {
    f = boot(); await ready(f); f.doc.querySelector('.pointage').click();
    await until(() => f.doc.querySelector('dialog .photoButton')?.disabled === false, 'Capture context saved before the camera button is enabled');
    f.doc.querySelector('dialog .photoButton').click();
    assert.ok(network.cameraOpened > 0);
    await until(async () => (await records('drafts')).length === 1, 'Capture context saved before the native camera opens');
    let storage = f.storage(); await close(f);
    f = boot(storage); await ready(f);
    await until(() => f.doc.querySelector('dialog .photoButton'), 'An interrupted camera attempt returns to the same intervention');
    assert.equal(f.doc.querySelector('dialog .confirm').disabled, true, 'An interrupted capture still requires a photo');
    assert.equal(clocks.length, phase === 'start' ? 0 : 1, 'Restoring capture never clocks the intervention automatically');
    await selectPhoto(f);
    assert.ok(network.bitmapClosed > 0, 'Decoded camera memory is released');
    assert.equal((await records('drafts'))[0].photo, photo);
    storage = f.storage(); await close(f);
    f = boot(storage); await ready(f);
    await until(() => f.doc.querySelector('dialog img')?.src === photo && f.doc.querySelector('dialog .confirm')?.disabled === false, 'The prepared photo survives an application reload and is ready to confirm');
    assert.equal(f.doc.querySelector('dialog .confirm').disabled, false);
    assert.match(f.doc.querySelector('dialog h2').textContent, phase === 'start' ? /Démarrer/ : /Terminer/);
    f.doc.querySelector('dialog .confirm').click();
    await until(() => clocks.length === (phase === 'start' ? 1 : 2), 'Explicit confirmation sends one clock event');
    assert.equal(clocks.at(-1).type, phase); assert.equal(clocks.at(-1).photo, photo);
    await until(async () => (await records('drafts')).length === 0, 'Confirmed draft removed after the clock event is safely queued');
    assert.equal(f.w.localStorage.getItem(tokenKey), savedToken);
    assert.equal(f.w.localStorage.getItem(otherKey), 'independent-company-session');
    assert.deepEqual(f.errors, []); await close(f); clock += 120000;
  }
  console.log('Camera/session recovery OK: ' + company + ' (network interruption, authentication refusal, native camera restart, start/end photo drafts, single explicit confirmation)');
}
