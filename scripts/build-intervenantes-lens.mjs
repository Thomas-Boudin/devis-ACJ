import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'intervenantes');
const target = path.join(source, 'lens');
await fs.mkdir(target, { recursive: true });
const removed = ['payslips.js', 'requests.js', 'notifications-local.js'];
for (const file of await fs.readdir(source, { withFileTypes: true })) {
  if (!file.isFile()) continue;
  if (/\.png$/.test(file.name)) {
    await fs.copyFile(path.join(source, file.name), path.join(target, file.name));
    continue;
  }
  if (!/\.(?:js|webmanifest)$/.test(file.name) && !['index.html', 'reset-session.html'].includes(file.name)) continue;
  let text = await fs.readFile(path.join(source, file.name), 'utf8');
  text = text
    .replaceAll('/api/intervenante-pilot', '/api/intervenante-lens')
    .replaceAll('/api/intervenante-alert', '/api/intervenante-lens-alert')
    .replaceAll('acj_intervenantes_', 'acj_lens_intervenantes_')
    .replaceAll('acj-intervenantes-', 'acj-lens-intervenantes-')
    .replaceAll('/connexion-intervenantes.html', '/connexion-intervenantes-lens.html')
    .replaceAll('https://acj-intervenantes.vercel.app/\'', 'https://acj-intervenantes.vercel.app/lens/\'')
    .replaceAll('https://thomas-boudin.github.io/devis-ACJ/intervenantes/\'', 'https://thomas-boudin.github.io/devis-ACJ/intervenantes/lens/\'')
    .replaceAll('ACJ Intervenantes', 'ACJ Intervenantes Lens');
  if (file.name === 'telegestion-connection.js') {
    text = text.replace("COMPANY='acj',COMPANY_LABEL='ACJ Services'", "COMPANY='lens',COMPANY_LABEL='ACJ Services Lens'");
  }
  if (file.name === 'index.html') {
    text = text.replace('ACJ SERVICES', 'ACJ LENS')
      .replace('<button class="navItem" disabled>Paie</button>', '')
      .replace('<button class="navItem" id="requestsNav">Demandes</button>', '')
      .replace('repeat(4,1fr)', 'repeat(3,1fr)');
    for (const script of removed) {
      const escaped = script.replaceAll('.', '\\.');
      text = text.replace(new RegExp('<script src="\\./' + escaped + '(?:\\?[^\"]*)?"[^>]*><\\/script>\\s*', 'g'), '');
    }
  }
  if (file.name === 'manifest.webmanifest') {
    const manifest = JSON.parse(text);
    manifest.name = 'ACJ Intervenantes Lens';
    manifest.short_name = 'ACJ Lens';
    manifest.description = 'Votre planning, vos clients et vos pointages ACJ Lens.';
    // Both company routes remain inside an installed Lens administrator app.
    manifest.scope = '../';
    text = JSON.stringify(manifest, null, 2) + '\n';
  }
  await fs.writeFile(path.join(target, file.name), text);
}
