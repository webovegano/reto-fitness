// Después de `expo export -p web`: convierte dist/ en una web app instalable en iPhone
// (ícono, pantalla completa, manifest). Uso: node scripts/pwa.mjs dist
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] || 'dist';
const base = (process.env.EXPO_BASE_URL || '').replace(/\/$/, '');

for (const f of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) {
  copyFileSync(join('assets', f), join(out, f));
}
copyFileSync(join('web', 'sw.js'), join(out, 'sw.js')); // avisos push en iPhone

writeFileSync(
  join(out, 'manifest.webmanifest'),
  JSON.stringify(
    {
      name: 'Reto Fitness',
      short_name: 'Reto',
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      background_color: '#0E1116',
      theme_color: '#0E1116',
      icons: [
        { src: `${base}/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${base}/icon-512.png`, sizes: '512x512', type: 'image/png' },
      ],
    },
    null,
    2,
  ),
);

const indexPath = join(out, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = html
  .replace('<html lang="en">', '<html lang="es">')
  .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />')
  .replace(
    '</head>',
    [
      `<link rel="manifest" href="${base}/manifest.webmanifest">`,
      `<link rel="apple-touch-icon" href="${base}/apple-touch-icon.png">`,
      '<meta name="apple-mobile-web-app-capable" content="yes">',
      '<meta name="mobile-web-app-capable" content="yes">',
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
      '<meta name="apple-mobile-web-app-title" content="Reto">',
      '<style>body{background:#0E1116}#root{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}</style>',
      '</head>',
    ].join('\n'),
  );
writeFileSync(indexPath, html);
console.log(`PWA lista en ${out}/ (base "${base || '/'}")`);

// Versión publicada de la app Android (la app la compara para avisar de actualizaciones)
{
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
  writeFileSync(`${out}/version.json`, JSON.stringify({ version: app.version, code: app.android?.versionCode ?? 0 }));
}
