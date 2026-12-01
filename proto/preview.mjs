// Bundle the page into one HTML file, to look at from disk. Usage: node proto/preview.mjs <path to esbuild main.js> <out.html>
import fs from 'node:fs';
const [esPath, out] = process.argv.slice(2);
const es = await import(esPath), R = new URL('..', import.meta.url).pathname;
const b = async (f, o = {}) => (await es.build({ entryPoints: [R + f], bundle: true, write: false, format: 'iife', logLevel: 'error', ...o })).outputFiles[0].text;
const w = await b('worker.js');
const a = (await b('app.js', { define: { 'import.meta.url': '"x"' } })).replace(/new Worker\(new URL\("\.\/worker\.js", "x"\), \{ type: "module" \}\)/, () => `new Worker(URL.createObjectURL(new Blob([${JSON.stringify(w)}])))`);
const css = await b('style.css', { loader: { '.woff2': 'dataurl' }, format: undefined });
fs.writeFileSync(out, fs.readFileSync(R + 'index.html', 'utf8').replace(/<link rel="preload".*\n/, '')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace(/<script type="module".*<\/script>/, () => `<script>${a.replace(/<\/script/g, '<\\/script')}</script>`));
