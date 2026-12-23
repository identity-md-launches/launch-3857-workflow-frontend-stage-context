// Independent check of dist/ against the handoff. Pass --live to also read the chain through the public RPCs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keccak256 } from 'viem';
import { canonicalKeccak } from './canonical.mjs';

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const json = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const site = json('dist/imd-deployment.json');
const handoff = json('web/release/deployment.json');
const chain = json('web/release/network.json');

const allowed = ['version', 'launchId', 'chainId', 'sourceCommit', 'attestationHash', 'contracts', 'assets', 'network', 'walletAddChain'];
if (handoff.poolKey) allowed.push('poolKey');
assert.deepEqual(Object.keys(site).filter((k) => !allowed.includes(k)), [], 'unexpected top-level key');
assert.equal(site.version, 1);
for (const key of ['launchId', 'chainId', 'sourceCommit', 'attestationHash', 'poolKey']) assert.deepEqual(site[key], handoff[key], key);
assert.equal(JSON.stringify(site.network), JSON.stringify(chain.network), 'network block');
assert.equal(JSON.stringify(site.walletAddChain), JSON.stringify(chain.walletAddChain), 'walletAddChain block');
assert.deepEqual(
  site.contracts.map(({ name, address, abiHash }) => ({ name, address, abiHash })),
  handoff.contracts.map(({ name, address, abiHash }) => ({ name, address, abiHash })), 'contract set');
for (const { abiHash, abiPath } of site.contracts) assert.equal(canonicalKeccak(json(`dist/${abiPath}`)), abiHash, abiPath);

const files = readdirSync(at('dist'), { recursive: true }).map((p) => p.replaceAll('\\', '/')).filter((p) => statSync(at(`dist/${p}`)).isFile());
assert.deepEqual(site.assets.map((a) => a.path).sort(), files.filter((p) => p !== 'imd-deployment.json').sort(), 'asset list');
let total = 0;
for (const { path, sha256 } of site.assets) {
  const bytes = readFileSync(at(`dist/${path}`));
  total += bytes.length;
  assert.ok(bytes.length <= 8 * 1024 * 1024, `${path} is over 8 MiB`);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, path);
}
assert.ok(site.assets.length <= 128, 'too many assets');
for (const [, url] of readFileSync(at('dist/index.html'), 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)) {
  assert.ok(url.startsWith('./') && files.includes(url.slice(2)), `index.html refers to ${url}`);
}
console.log(`export ok: ${site.assets.length} assets, ${total} bytes`);

if (process.argv.includes('--live')) {
  const expected = readFileSync(at('web/src/config.ts'), 'utf8').match(/PLACE_CODE_HASH = '(0x[0-9a-f]{64})'/)[1];
  await Promise.all(site.network.rpcUrls.map(async (url) => {
    const rpc = async (method, params = []) => (await (await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })).json()).result;
    assert.equal(Number(await rpc('eth_chainId')), site.chainId);
    assert.equal(keccak256(await rpc('eth_getCode', [site.contracts[0].address, 'latest'])), expected);
    console.log(`live ok: ${url}`);
  }));
}
