// Гигиена клиентской сборки: нет source maps, бандл минифицирован,
// удалённые RASP/decoy-модули не должны попадать ни в исходники, ни в dist.
// Запуск: cd client && npm run build && node test/protection.cjs
const fs = require('fs');
const path = require('path');

let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const files = walk(dist);
check(!files.some((f) => f.endsWith('.map')), `build: no .map files in dist (${files.length} files checked)`);
const js = files.filter((f) => f.endsWith('.js'));
check(!js.some((f) => /sourceMappingURL/.test(fs.readFileSync(f, 'utf8'))), 'build: no sourceMappingURL comments in any chunk');

const chunks = js.map((f) => ({ f, s: fs.readFileSync(f, 'utf8') }));
const main = chunks.sort((a, b) => b.s.length - a.s.length)[0];
check(main.s.length > 200_000 && !/\n {2,}\S/.test(main.s.slice(0, 5000)), 'build: main bundle is minified');

check(!chunks.some((x) => /X-Client-Digest/.test(x.s)), 'build: no legacy X-Client-Digest header in the client');
check(!chunks.some((x) => /X-ZK-Quorum-Proof|X-Vault-Handshake-Step|__GLOW_DECOY_ARM__/.test(x.s)), 'build: no decoy headers or arm key in the client');
check(!files.some((f) => /decoyRegistry|zkQuorumMatrix|legacyVaultSigner|sessionDigest/.test(path.basename(f))), 'build: no removed RASP/decoy chunks');

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
check(!/decoyRegistry|sessionDigest/.test(html), 'build: index.html does not reference removed chunks');

const src = walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
const stale = src.filter((f) => /sessionDigest|decoyRegistry|legacyVaultSigner|zkQuorumMatrix|X-Client-Digest/.test(fs.readFileSync(f, 'utf8')));
check(stale.length === 0, `source: no references to removed RASP/decoy modules (${stale.map((f) => path.basename(f)).join(', ') || 'none'})`);

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
