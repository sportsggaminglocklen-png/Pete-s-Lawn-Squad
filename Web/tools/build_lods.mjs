// Adds two lighter versions of each player to the end of its index list. They share the full model's vertices,
// so a player can change detail between frames for free. Needs: npm install meshoptimizer
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
const { MeshoptSimplifier: M } = createRequire(path.join(process.env.GRIDIRON_NODE || process.cwd(), 'x.js'))('meshoptimizer');
await M.ready;
const dir = new URL('../site/data/', import.meta.url).pathname, info = JSON.parse(fs.readFileSync(dir + 'character.json'));
for (const [name, b] of Object.entries(info.builds)) {
  const raw = fs.readFileSync(dir + `player_${name}.bin`), v = b.verts, pad = n => (n + 3) & ~3;
  const at = v * 12 + pad(v * 6) + v * 8 + v * 4 + v * 4 + pad(v);
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const pos = new Float32Array(buf, 0, v * 3), full = new Uint32Array(buf, at, b.tris * 3);
  const parts = [full]; b.lods = [[0, full.length]];
  let start = full.length;
  for (const [ratio, error] of [[.32, .02], [.09, .08]]) {
    const [idx, err] = M.simplify(full, pos, 3, Math.floor(full.length * ratio / 3) * 3, error, ratio < .2 ? ['Permissive'] : []);
    b.lods.push([start, idx.length]); start += idx.length; parts.push(idx);
    console.log(name, idx.length / 3, 'triangles, error', err.toFixed(4));
  }
  fs.writeFileSync(dir + `player_${name}.bin`, Buffer.concat([raw.subarray(0, at), ...parts.map(p => Buffer.from(p.buffer, p.byteOffset, p.byteLength))]));
}
fs.writeFileSync(dir + 'character.json', JSON.stringify(info));
