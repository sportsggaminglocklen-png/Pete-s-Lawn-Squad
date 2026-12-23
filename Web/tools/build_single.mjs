// Packs the whole web game into one HTML file that runs by double-clicking it, with no server or connection.
// Usage: node build_single.mjs out.html   Needs: npm install esbuild three@0.170.0 (folder in GRIDIRON_NODE)
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const node = process.env.GRIDIRON_NODE || process.cwd(), { build } = createRequire(path.join(node, 'x.js'))('esbuild');
const site = new URL('../site/', import.meta.url).pathname, b64 = f => fs.readFileSync(site + f).toString('base64');
const type = { '.jpg': 'image/jpeg', '.json': 'application/json', '.wasm': 'application/wasm' };
const files = Object.fromEntries(fs.readdirSync(site + 'data').map(f => ['data/' + f, `data:${type[path.extname(f)] || 'application/octet-stream'};base64,${b64('data/' + f)}`]));
const { outputFiles } = await build({ entryPoints: [site + 'js/main.js'], bundle: true, format: 'iife', target: 'es2022', minify: true, write: false, nodePaths: [path.join(node, 'node_modules')], alias: { 'three/addons': 'three/examples/jsm' } });
const css = fs.readFileSync(site + 'css/game.css', 'utf8').replace(/url\(\.\.\/(fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${b64(f)})`);
// The game asks for its files by name; answer from memory.
const serve = `const FILES=${JSON.stringify(files)};{const bytes=u=>Uint8Array.from(atob(u.slice(u.indexOf(',')+1)),c=>c.charCodeAt(0)),real=window.fetch;window.fetch=(u,o)=>FILES[u]?Promise.resolve(new Response(bytes(FILES[u]))):real(u,o);
const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(v){d.set.call(this,FILES[v]||v)}})}`;
const safe = s => s.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync(site + 'index.html', 'utf8').replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`).replace(/<script type="importmap">.*?<\/script>\n/s, '')
  .replace(/<script type="module" src="js\/main.js"><\/script>/, () => `<script>${safe(serve)}</script>\n<script>${safe(outputFiles[0].text)}</script>`);
fs.writeFileSync(process.argv[2], html); console.log(process.argv[2], (html.length / 1e6).toFixed(1), 'MB');
