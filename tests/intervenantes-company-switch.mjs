import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = new URL('../intervenantes/', import.meta.url);
const deps = process.env.ACJ_DOM_TEST_DEPS || path.resolve('../dom-test/node_modules');
const require = createRequire(path.join(deps, 'company-switch-test.cjs'));
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');
const pause = () => new Promise(resolve => setTimeout(resolve, 20));
const key = company => `${company === 'lens' ? 'acj_lens' : 'acj'}_intervenantes_google_token`;
const companies = [{ id: 'acj', label: 'ACJ Services' }, { id: 'lens', label: 'ACJ Lens' }];

async function fixture({ company = 'acj', role = 'admin', allowed = companies, signedIn = true, result, hold = false } = {}) {
  const source = company === 'lens' ? 'lens/' : '';
  const url = `https://acj-intervenantes.vercel.app/${source}`;
  const calls = [], errors = [], navigation = [];
  let release;
  class Scripts extends ResourceLoader {
    fetch(url) { return Promise.resolve(fs.readFileSync(new URL(new URL(url).pathname.slice(1), root))); }
  }
  const vc = new VirtualConsole();
  vc.on('jsdomError', error => {
    if (/Not implemented: navigation/.test(error.message)) navigation.push(error.message);
    else errors.push(error.message);
  });
  const dom = new JSDOM(`<!doctype html><head></head><body><main id="app"><header class="top"></header><div class="pilot"><span class="pilotBadge"></span><select id="employee"><option value="11">Fixture employee</option><option value="12">Second employee</option></select></div></main><script src="./company-switch.js"></script><script src="./role-guard.js"></script>`, {
    url, runScripts: 'dangerously', resources: new Scripts(), virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem('acj_intervenantes_role', 'admin');
      if (signedIn) w.localStorage.setItem(key(company), 'acjs1.source-session');
      w.localStorage.setItem(key(company === 'acj' ? 'lens' : 'acj'), 'acjs1.unrelated-session');
      w.localStorage.setItem('acj_intervenantes_employee', 'acj-employee');
      w.localStorage.setItem('acj_lens_intervenantes_employee', 'lens-employee');
      w.fetch = async (input, init = {}) => {
        const request = { url: new URL(String(input)), init };
        calls.push(request);
        assert.equal(request.url.pathname, company === 'lens' ? '/api/intervenante-lens' : '/api/intervenante-pilot');
        if (request.url.searchParams.get('action') === 'role') return new Response(JSON.stringify({ ok: true, role, company, companies: allowed }));
        assert.equal(request.url.searchParams.get('action'), 'company_switch');
        assert.equal(init.method, 'POST');
        assert.equal(init.headers.Authorization, 'Bearer acjs1.source-session');
        assert.equal(init.cache, 'no-store');
        const target = JSON.parse(init.body).company;
        const response = result || { ok: true, company: target, role: 'admin', token: 'acjs1.target-session' };
        if (hold) await new Promise(resolve => { release = resolve; });
        return new Response(JSON.stringify(response), { status: response.ok ? 200 : 403 });
      };
    }
  });
  for (let i = 0; i < 30 && (!dom.window.document.getElementById('acjCompanySelect') || signedIn && !calls.length); i++) await pause();
  await pause();
  return { dom, w: dom.window, calls, errors, navigation, release: () => release?.(), select: dom.window.document.getElementById('acjCompanySelect'), panel: dom.window.document.getElementById('acjCompanySwitch') };
}

for (const options of [{ signedIn: false }, { role: 'intervenante' }, { allowed: companies.slice(0, 1) }]) {
  const f = await fixture(options);
  assert.equal(f.panel.hidden, true, 'Cached roles and unauthorized companies never expose the selector');
  assert.equal(f.calls.length, options.signedIn === false ? 0 : 1);
  assert.deepEqual(f.errors, []);
  f.w.close();
}
for (const company of ['acj', 'lens']) {
  const f = await fixture({ company });
  const target = company === 'acj' ? 'lens' : 'acj';
  assert.equal(f.panel.hidden, false);
  assert.equal(f.select.value, company);
  assert.deepEqual([...f.select.options].map(x => x.textContent), ['ACJ Services', 'ACJ Lens']);
  f.select.value = target;
  f.select.dispatchEvent(new f.w.Event('change'));
  await pause();
  assert.equal(f.w.localStorage.getItem(key(target)), 'acjs1.target-session');
  assert.equal(f.w.sessionStorage.getItem(key(target)), 'acjs1.target-session');
  assert.equal(f.w.localStorage.getItem(key(company)), 'acjs1.source-session');
  assert.equal(f.w.localStorage.getItem('acj_intervenantes_employee'), 'acj-employee');
  assert.equal(f.w.localStorage.getItem('acj_lens_intervenantes_employee'), 'lens-employee');
  assert.equal(f.navigation.length, 1, 'A full navigation discards the previous company modules and requests');
  assert.equal(f.calls[1].init.body, JSON.stringify({ company: target }));
  assert.ok(!f.w.location.href.includes('acjs1.'), 'Sessions are never carried in a URL');
  f.w.localStorage.removeItem(key(company));
  f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));
  assert.equal(f.panel.hidden, true);
  assert.equal(f.w.localStorage.getItem(key(target)), null, 'Logout closes the explicitly joined destination session');
  assert.equal(f.w.sessionStorage.getItem(key(target)), null);
  assert.deepEqual(f.errors, []);
  f.w.close();
}
{
  const f = await fixture({ result: { ok: false, error: 'ADMIN_REQUIRED' } });
  f.select.value = 'lens'; f.select.dispatchEvent(new f.w.Event('change')); await pause();
  assert.equal(f.select.value, 'acj');
  assert.equal(f.select.disabled, false);
  assert.equal(f.panel.querySelector('[role=status]').textContent, 'Changement impossible. Réessayez.');
  assert.equal(f.w.localStorage.getItem(key('lens')), 'acjs1.unrelated-session');
  assert.equal(f.navigation.length, 0);
  f.w.close();
}
{
  const f = await fixture({ hold: true });
  f.select.value = 'lens'; f.select.dispatchEvent(new f.w.Event('change')); await pause();
  f.w.localStorage.removeItem(key('acj'));
  f.w.document.dispatchEvent(new f.w.Event('acj:session-changed'));
  f.release(); await pause();
  assert.equal(f.w.localStorage.getItem(key('lens')), 'acjs1.unrelated-session', 'An obsolete response cannot restore a session after logout');
  assert.equal(f.navigation.length, 0);
  f.w.close();
}
{
  const f = await fixture({ result: { ok: true, company: 'lens', requires_login: true } });
  f.select.value = 'lens'; f.select.dispatchEvent(new f.w.Event('change')); await pause();
  assert.equal(f.w.localStorage.getItem(key('lens')), null, 'Company password authentication cannot reuse a different saved identity');
  assert.equal(f.w.localStorage.getItem(key('acj')), 'acjs1.source-session');
  assert.equal(f.navigation.length, 1);
  f.w.close();
}
const lensManifest = JSON.parse(fs.readFileSync(new URL('lens/manifest.webmanifest', root)));
assert.equal(new URL(lensManifest.scope, 'https://acj-intervenantes.vercel.app/lens/').pathname, '/', 'Both destinations are in the installed application scope');
console.log('Company selector: OK (real role guard, both company shells, isolated tokens/preferences, logout, refused/stale responses, password boundary, PWA scope)');
