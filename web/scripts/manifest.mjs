// Runs after `vite build`. Copies the contract data into dist/ and writes dist/imd-deployment.json last,
// from the deployment handoff, with a SHA-256 for every other exported file.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { canonicalKeccak } from './canonical.mjs';

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const json = (path) => JSON.parse(readFileSync(at(path), 'utf8'));

const handoff = json('web/release/deployment.json');
const { network, walletAddChain } = json('web/release/network.json');
if (network.chainId !== handoff.chainId || Number(walletAddChain.chainId) !== handoff.chainId) {
  throw new Error('network.json is for another chain');
}

mkdirSync(at('dist/abi'), { recursive: true });
const contracts = handoff.contracts.map(({ name, address, abiHash }) => {
  const abi = json(`docs/abi/${name}.json`);
  if (canonicalKeccak(abi) !== abiHash) throw new Error(`docs/abi/${name}.json does not match the handoff hash`);
  const abiPath = `abi/${name}.json`;
  writeFileSync(at(`dist/${abiPath}`), `${JSON.stringify(abi)}\n`);
  return { name, address, abiHash, abiPath };
});
writeFileSync(at('dist/proofs.json'), readFileSync(at('tools/tree/sepolia-groups.json')));
writeFileSync(at('dist/deployment-receipt.json'), readFileSync(at('web/release/deployment-receipt.json')));

const files = readdirSync(at('dist'), { recursive: true })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path !== 'imd-deployment.json' && statSync(at(`dist/${path}`)).isFile())
  .sort();
const assets = files.map((path) => ({
  path,
  sha256: createHash('sha256').update(readFileSync(at(`dist/${path}`))).digest('hex'),
}));

const { launchId, chainId, sourceCommit, attestationHash, poolKey } = handoff;
writeFileSync(at('dist/imd-deployment.json'), `${JSON.stringify({
  version: 1, launchId, chainId, sourceCommit, attestationHash, contracts, assets,
  ...(poolKey ? { poolKey } : {}), network, walletAddChain,
}, null, 2)}\n`);
console.log(`dist/imd-deployment.json lists ${assets.length} assets`);
