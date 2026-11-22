const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');

const htmlPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const marker = /<span id="app-version">v[^<]*<\/span>/g;
const matches = html.match(marker);
if (matches?.length !== 1) throw new Error('Expected one version label in index.html');
fs.writeFileSync(htmlPath, html.replace(marker, `<span id="app-version">v${version}</span>`));
